"""Pembuatan PDF di latar belakang.

PDF besar bisa makan beberapa menit di server kecil (STB), padahal Vercel
memutus permintaan setelah 120 detik, dan permintaan yang lama menahan
thread gunicorn sampai web tidak merespons. Karena itu:

1. POST membuat tugas lalu langsung menjawab dengan id tugas.
2. Thread latar membuat PDF. Antar-worker dijaga kunci berkas, jadi
   hanya satu PDF yang dikerjakan dalam satu waktu; sisanya antre.
3. Frontend menanyakan status berkala lalu mengunduh hasilnya. Berkas PDF
   dihapus setelah diunduh, atau setelah FLEX_PDF_TUGAS_TTL detik.

Status tugas disimpan sebagai berkas JSON (bukan memori) agar terbaca dari
worker gunicorn mana pun.
"""
import json
import logging
import os
import threading
import time
import uuid
from pathlib import Path

from django.conf import settings
from django.db import connections

from flex.models import Admin
from flex.services.errors import APIError
from flex.services.rekap_pdf_service import JENIS_PDF, generate_pdf

try:
    import fcntl
except ImportError:  # Windows: cukup kunci antar-thread satu proses.
    fcntl = None

logger = logging.getLogger(__name__)

ANTRE = 'antre'
PROSES = 'proses'
SELESAI = 'selesai'
GAGAL = 'gagal'
AKTIF = (ANTRE, PROSES)

_kunci_lokal = threading.Lock()
_kunci_meta = threading.Lock()


def _folder():
    folder = Path(settings.FLEX_PDF_TUGAS_DIR)
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    return folder


def _id_valid(tugas_id):
    try:
        return uuid.UUID(str(tugas_id)).hex == tugas_id
    except ValueError:
        return False


def _berkas_meta(tugas_id):
    return _folder() / f'{tugas_id}.json'


def _berkas_pdf(tugas_id):
    return _folder() / f'{tugas_id}.pdf'


def _tulis_privat(path, data):
    """Tulis atomik dengan izin 600 (PDF berisi data mahasiswa)."""
    sementara = path.with_name(f'.{path.name}.{uuid.uuid4().hex}')
    fd = os.open(sementara, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, 'wb') as berkas:
        berkas.write(data)
    os.replace(sementara, path)


def _baca(tugas_id):
    try:
        return json.loads(_berkas_meta(tugas_id).read_text(encoding='utf-8'))
    except (FileNotFoundError, json.JSONDecodeError):
        return None


def _simpan(meta):
    _tulis_privat(
        _berkas_meta(meta['id']),
        json.dumps(meta, ensure_ascii=False).encode('utf-8'),
    )


def _ubah(tugas_id, **nilai):
    with _kunci_meta:
        meta = _baca(tugas_id)
        if meta is None:
            return None
        meta.update(nilai)
        _simpan(meta)
        return meta


def _penanda_proses(pid=None):
    """pid + waktu mulai proses. Setelah container restart pid bisa sama,
    waktu mulainya tidak, jadi tugas yatim tetap terdeteksi."""
    pid = os.getpid() if pid is None else pid
    try:
        with open(f'/proc/{pid}/stat', encoding='ascii') as stat:
            mulai = stat.read().rsplit(')', 1)[1].split()[19]
    except (OSError, IndexError):
        mulai = ''
    return f'{pid}:{mulai}'


def _proses_hidup(penanda):
    try:
        pid = int(str(penanda).split(':', 1)[0])
        os.kill(pid, 0)
    except (ValueError, ProcessLookupError):
        return False
    except PermissionError:
        pass
    return _penanda_proses(pid) == penanda


def _periksa_yatim(meta):
    """Tugas aktif yang prosesnya sudah mati (worker/container restart)."""
    if meta['status'] in AKTIF and not _proses_hidup(meta['penanda']):
        return _ubah(
            meta['id'],
            status=GAGAL,
            detail='Server dimulai ulang saat membuat PDF. Silakan coba lagi.',
            selesai=time.time(),
        ) or meta
    return meta


def _semua_tugas():
    hasil = []
    for path in _folder().glob('*.json'):
        meta = _baca(path.stem)
        if meta is not None:
            hasil.append(_periksa_yatim(meta))
    return hasil


def _hapus(tugas_id):
    for path in (_berkas_pdf(tugas_id), _berkas_meta(tugas_id)):
        path.unlink(missing_ok=True)


def bersihkan_lama():
    batas = time.time() - settings.FLEX_PDF_TUGAS_TTL
    for meta in _semua_tugas():
        if meta['status'] not in AKTIF and meta.get('selesai', 0) < batas:
            _hapus(meta['id'])


def _posisi_antrean(meta, semua):
    if meta['status'] != ANTRE:
        return 0
    return sum(
        1
        for lain in semua
        if lain['status'] in AKTIF and lain['dibuat'] < meta['dibuat']
    )


def serialisasi(meta, semua=None):
    semua = _semua_tugas() if semua is None else semua
    return {
        'id': meta['id'],
        'status': meta['status'],
        'detail': meta.get('detail', ''),
        'posisi_antrean': _posisi_antrean(meta, semua),
        'kemajuan': meta.get('kemajuan'),
        'detik': int(time.time() - meta['dibuat']),
        'filename': meta.get('filename', ''),
    }


def buat_tugas(admin, jenis, filters, pratinjau):
    if jenis not in JENIS_PDF:
        raise APIError('Jenis rekap PDF tidak valid.', 400)
    bersihkan_lama()
    semua = _semua_tugas()
    kunci = json.dumps(
        [admin.pk, jenis, filters, bool(pratinjau)],
        sort_keys=True,
        default=str,
    )
    # Klik ganda / muat ulang: pakai tugas yang sama, jangan antre lagi.
    for meta in semua:
        if meta['status'] in AKTIF and meta.get('kunci') == kunci:
            return serialisasi(meta, semua)
    aktif = [meta for meta in semua if meta['status'] in AKTIF]
    if len(aktif) >= settings.FLEX_PDF_TUGAS_MAKS_AKTIF:
        raise APIError(
            f'Sedang ada {len(aktif)} PDF yang dibuat. '
            'Tunggu sampai selesai lalu coba lagi.',
            429,
        )

    meta = {
        'id': uuid.uuid4().hex,
        'kunci': kunci,
        'admin': admin.pk,
        'jenis': jenis,
        'filters': filters,
        'pratinjau': bool(pratinjau),
        'status': ANTRE,
        'detail': '',
        'kemajuan': None,
        'dibuat': time.time(),
        'penanda': _penanda_proses(),
    }
    _simpan(meta)
    threading.Thread(
        target=_jalankan,
        args=(meta['id'],),
        name=f'pdf-{meta["id"][:8]}',
        daemon=True,
    ).start()
    return serialisasi(meta, semua + [meta])


def _kunci_antrean():
    """Kunci satu-PDF-satu-waktu yang berlaku antar-worker gunicorn."""
    if fcntl is None:
        _kunci_lokal.acquire()
        return None
    fd = os.open(_folder() / 'antrean.lock', os.O_WRONLY | os.O_CREAT, 0o600)
    berkas = os.fdopen(fd, 'w')
    fcntl.flock(berkas, fcntl.LOCK_EX)
    return berkas


def _lepas_antrean(berkas):
    if berkas is None:
        _kunci_lokal.release()
    else:
        fcntl.flock(berkas, fcntl.LOCK_UN)
        berkas.close()


def _jalankan(tugas_id):
    kunci = _kunci_antrean()
    try:
        meta = _ubah(tugas_id, status=PROSES, mulai=time.time())
        if meta is None:
            return
        admin = Admin.objects.filter(pk=meta['admin']).first()

        def kemajuan(selesai, total):
            _ubah(tugas_id, kemajuan={'selesai': selesai, 'total': total})

        pdf_bytes, filename = generate_pdf(
            meta['jenis'],
            meta['filters'],
            admin,
            catat=not meta['pratinjau'],
            kemajuan=kemajuan,
        )
        _tulis_privat(_berkas_pdf(tugas_id), pdf_bytes)
        _ubah(
            tugas_id,
            status=SELESAI,
            filename=filename,
            selesai=time.time(),
        )
    except APIError as error:
        _ubah(tugas_id, status=GAGAL, detail=error.detail, selesai=time.time())
    except Exception:
        logger.exception('Tugas PDF %s gagal.', tugas_id)
        _ubah(
            tugas_id,
            status=GAGAL,
            detail='Gagal membuat PDF. Silakan coba lagi.',
            selesai=time.time(),
        )
    finally:
        _lepas_antrean(kunci)
        connections.close_all()


def _tugas_milik(admin, tugas_id):
    meta = _baca(tugas_id) if _id_valid(tugas_id) else None
    if meta is None or meta['admin'] != admin.pk:
        raise APIError('Tugas PDF tidak ditemukan atau sudah kedaluwarsa.', 404)
    return _periksa_yatim(meta)


def status_tugas(admin, tugas_id):
    return serialisasi(_tugas_milik(admin, tugas_id))


def ambil_hasil(admin, tugas_id):
    """(bytes PDF, nama berkas, pratinjau); berkas dihapus setelah diambil."""
    meta = _tugas_milik(admin, tugas_id)
    if meta['status'] != SELESAI:
        raise APIError('PDF belum selesai dibuat.', 409)
    try:
        pdf_bytes = _berkas_pdf(tugas_id).read_bytes()
    except FileNotFoundError as error:
        raise APIError(
            'PDF sudah diunduh atau kedaluwarsa. Silakan buat ulang.',
            404,
        ) from error
    _hapus(tugas_id)
    return pdf_bytes, meta['filename'], meta['pratinjau']
