"""Impor gabungan: satu file Excel berisi beberapa kolom nilai (S1-S5).

Kolom tes dikenali dari judulnya (S1..S5, "Semester 1", nama atau kode tes,
dan "S5 Tes 2" untuk tes ulang), lalu dipetakan ke jenis tes sesuai jalur
mahasiswa (Non-FAI / FAI). File boleh berisi semua kolom atau hanya satu.

Setiap sel dibandingkan dengan data di sistem:
  BARU     belum ada di sistem          -> disimpan
  SAMA     sama dengan di sistem        -> dilewati
  BERUBAH  berbeda dengan di sistem     -> diterapkan hanya jika disetujui
  DITOLAK  data tidak valid             -> tidak disimpan
  KOSONG   sel kosong                   -> dilewati (nilai lama tetap)
"""

import re
import time
from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal
from io import BytesIO
from pathlib import Path

from django.conf import settings
from django.db import IntegrityError, transaction
from django.utils import timezone
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

from flex.models import (
    BatchImpor,
    Jalur,
    JenisTes,
    LogAudit,
    Mahasiswa,
    PerubahanSkorImpor,
    Peserta,
    Skor,
)
from flex.services.audit_logger import log_action
from flex.services.errors import APIError
from flex.services.impor_service import (
    _delete_preview_files,
    _load_preview,
    _new_student,
    _normalize_name,
    _normalize_nim,
    _parse_nilai,
    _paths_for_token,
    _save_upload,
    _token,
    _write_metadata,
    serialize_batch,
)
from flex.services.nim_service import (
    NIM_PATTERN,
    PESAN_FORMAT_NIM,
    NimResolver,
)
from flex.services.periode_service import (
    HEADER_TANGGAL,
    info_tanggal,
    parse_tanggal,
)
from flex.services.percobaan_service import aturan_kelulusan, refresh_dipakai
from flex.services.utils import format_decimal


MODE = 'gabungan'

BARU = 'BARU'
SAMA = 'SAMA'
BERUBAH = 'BERUBAH'
DITOLAK = 'DITOLAK'
KOSONG = 'KOSONG'

# Isi sel yang dianggap kosong (belum ada nilai).
TEKS_KOSONG = {'', '-', '--', '–', '—'}
HEADER_NIM = {'nim', 'no nim', 'nomor induk mahasiswa'}
HEADER_NAMA = {'nama', 'nama mahasiswa'}
TES_2 = re.compile(r'\s+(?:tes\s*(?:ke\s*)?2|ulang|remedial|percobaan\s*2)$')
TES_1 = re.compile(r'\s+(?:tes\s*(?:ke\s*)?1|percobaan\s*1)$')
SEMESTER = re.compile(r'^(?:s|sem|smt|semester)\s*([1-9])(?:\s|$)')
# Batas jumlah kunci perubahan yang boleh dikirim saat konfirmasi.
MAKS_TERAPKAN = 50000
# Detail perubahan yang ditulis di satu entri log audit.
MAKS_DETAIL_LOG = 300
DUA_DESIMAL = Decimal('0.01')


class _Konflik(Exception):
    """Skor di database berubah antara pratinjau dan konfirmasi."""


def _norm_header(value):
    text = str(value if value is not None else '').strip().lower()
    text = re.sub(r'[\s_\-–—()\[\].:/]+', ' ', text)
    return text.strip()


def _angka(value):
    """Decimal tanpa nol di belakang: 100.00 -> 100, 2.50 -> 2.5."""
    return f'{Decimal(value).normalize():f}'


def _label_kolom(semester, percobaan):
    return f'S{semester}' + (' Tes 2' if percobaan > 1 else '')


def kunci(nim, kode_tes, percobaan):
    return f'{nim}|{kode_tes}|{percobaan}'


def _referensi():
    """Jenis tes per (jalur, semester), alias judul kolom, aturan lulus."""
    jenis_by = {}
    alias = {}
    for jenis in JenisTes.objects.all():
        jenis_by[(jenis.jalur, jenis.semester)] = jenis
        alias[_norm_header(jenis.nama)] = jenis.semester
        alias[_norm_header(jenis.kode_tes)] = jenis.semester
    lulus = {}
    for jalur in Jalur.values:
        kode_tes, batas = aturan_kelulusan(jalur)
        lulus[jalur] = (kode_tes, batas)
    semester_lulus = {
        jenis.semester
        for jenis in jenis_by.values()
        if lulus.get(jenis.jalur, (None,))[0] == jenis.kode_tes
    }
    return jenis_by, alias, lulus, semester_lulus


def _kolom_tes(header_cells, alias, semester_valid, semester_lulus):
    """Kenali kolom NIM, Nama, dan kolom nilai dari baris judul."""
    nim_col = None
    nama_col = None
    tanggal_col = None
    kolom = []
    diabaikan = []
    dipakai = {}
    for index, cell in enumerate(header_cells):
        judul = str(cell.value).strip() if cell.value is not None else ''
        h = _norm_header(judul)
        if not h:
            continue
        if h in HEADER_NIM and nim_col is None:
            nim_col = index
            continue
        if h in HEADER_NAMA and nama_col is None:
            nama_col = index
            continue
        if h in HEADER_TANGGAL and tanggal_col is None:
            tanggal_col = index
            continue

        percobaan = 1
        cocok = TES_2.search(h)
        if cocok:
            percobaan = 2
            h = h[:cocok.start()].strip()
        else:
            cocok = TES_1.search(h)
            if cocok:
                h = h[:cocok.start()].strip()
        if h.startswith('nilai '):
            h = h[len('nilai '):]

        cocok = SEMESTER.match(h)
        semester = int(cocok.group(1)) if cocok else alias.get(h)
        if semester is None or semester not in semester_valid:
            diabaikan.append(judul)
            continue
        if percobaan > 1 and semester not in semester_lulus:
            raise APIError(
                (
                    f'Kolom "{judul}": tes ulang (tes ke-2) hanya berlaku '
                    'untuk tes kelulusan '
                    f'({", ".join(f"S{s}" for s in sorted(semester_lulus))}).'
                ),
                400,
            )
        key = (semester, percobaan)
        if key in dipakai:
            raise APIError(
                (
                    f'Kolom {_label_kolom(*key)} muncul dua kali: '
                    f'"{dipakai[key]}" dan "{judul}".'
                ),
                400,
            )
        dipakai[key] = judul
        kolom.append(
            {
                'index': index,
                'judul': judul,
                'semester': semester,
                'percobaan': percobaan,
                'kolom': _label_kolom(semester, percobaan),
            },
        )

    if nim_col is None:
        raise APIError('Template tidak valid: kolom NIM wajib ada.', 400)
    # Tanpa kolom nilai, file hanya mendaftarkan mahasiswa (NIM + Nama).
    if not kolom and nama_col is None:
        raise APIError(
            (
                'Tidak ada kolom nilai yang dikenali. Gunakan judul kolom '
                'S1-S5 (atau nama tes, mis. Mapping, TOEIC Pembelajaran) dan '
                '"S5 Tes 2" untuk tes ulang, atau kolom NIM dan Nama saja '
                'untuk mendaftarkan mahasiswa. File dengan satu kolom "Nilai" '
                'diimpor lewat mode Per Jenis Tes.'
            ),
            400,
        )
    kolom.sort(key=lambda item: (item['semester'], item['percobaan']))
    return nim_col, nama_col, tanggal_col, kolom, diabaikan


def _baca_nilai(value):
    """Kembalikan (Decimal, None), (None, None) untuk kosong, atau alasan."""
    if value is None:
        return None, None
    if isinstance(value, str) and value.strip() in TEKS_KOSONG:
        return None, None
    if isinstance(value, str):
        value = value.strip().replace(',', '.')
    nilai = _parse_nilai(value)
    if nilai is None or not nilai.is_finite():
        return None, 'Nilai harus berupa angka'
    return nilai.quantize(DUA_DESIMAL, rounding=ROUND_HALF_UP), None


def _teks_sel(value):
    if value is None:
        return None
    text = str(value).strip()
    return text[:20] if text else None


def _baca_baris(worksheet, nim_col, nama_col, tanggal_col, kolom):
    raw_rows = []
    max_col = max(
        [nim_col, nama_col or 0, tanggal_col or 0]
        + [k['index'] for k in kolom],
    )
    for row_number, row in enumerate(
        worksheet.iter_rows(min_row=2, values_only=True),
        start=2,
    ):
        values = list(row)
        while len(values) <= max_col:
            values.append(None)
        raw_nim = _normalize_nim(values[nim_col])
        raw_nama = _normalize_name(values[nama_col]) if nama_col is not None else ''
        sel = [values[k['index']] for k in kolom]
        tanggal = values[tanggal_col] if tanggal_col is not None else None
        if raw_nim == '' and raw_nama == '' and all(
            v is None or str(v).strip() == '' for v in sel
        ):
            continue
        raw_rows.append((row_number, raw_nim, raw_nama, sel, tanggal))
        if len(raw_rows) > settings.FLEX_IMPORT_MAX_ROWS:
            raise APIError(
                (
                    'Jumlah baris melebihi batas maksimal '
                    f'{settings.FLEX_IMPORT_MAX_ROWS} baris.'
                ),
                400,
            )
    if not raw_rows:
        raise APIError('File tidak berisi data mahasiswa.', 400)
    return raw_rows


def _skor_sistem(nims):
    """{(nim, kode_tes, percobaan): (id_skor, nilai, tanggal_tes)}."""
    result = {}
    rows = Skor.objects.filter(nim_id__in=nims).values_list(
        'id_skor', 'nim_id', 'kode_tes_id', 'percobaan', 'nilai', 'tanggal_tes',
    )
    for id_skor, nim, kode_tes, percobaan, nilai, tanggal in rows:
        result[(nim, kode_tes, percobaan)] = (id_skor, nilai, tanggal)
    return result


def _validasi(file_path, terapkan=None, tanggal_tes=None):
    """Baca dan bandingkan isi file dengan data di sistem.

    terapkan: kumpulan kunci sel BERUBAH yang disetujui admin, atau None
    (pratinjau: anggap semua perubahan akan diterapkan).
    tanggal_tes: tanggal tes kelulusan (S5) untuk nilai S5 baru; kolom
    "Tanggal Tes S5" di file (jika ada) mengalahkannya per baris.
    """
    try:
        workbook = load_workbook(
            file_path,
            read_only=True,
            data_only=True,
            keep_links=False,
        )
    except Exception as error:
        raise APIError('Berkas Excel tidak valid.', 400) from error

    try:
        worksheet = workbook.active
        if worksheet is None:
            raise APIError('Berkas Excel tidak memiliki lembar kerja.', 400)
        try:
            header_cells = next(worksheet.iter_rows(min_row=1, max_row=1))
        except StopIteration as error:
            raise APIError('Berkas Excel tidak memiliki header.', 400) from error

        jenis_by, alias, lulus, semester_lulus = _referensi()
        semester_valid = {semester for _, semester in jenis_by}
        nim_col, nama_col, tanggal_col, kolom, diabaikan = _kolom_tes(
            header_cells,
            alias,
            semester_valid,
            semester_lulus,
        )
        raw_rows = _baca_baris(
            worksheet, nim_col, nama_col, tanggal_col, kolom,
        )
    finally:
        workbook.close()

    nim_counts = {}
    for _, raw_nim, _, _, _ in raw_rows:
        if raw_nim:
            nim_counts[raw_nim] = nim_counts.get(raw_nim, 0) + 1
    valid_nims = {
        nim for _, nim, _, _, _ in raw_rows if NIM_PATTERN.match(nim)
    }
    mahasiswa_map = {
        mahasiswa.nim: mahasiswa
        for mahasiswa in Mahasiswa.objects.filter(
            nim__in=valid_nims,
        ).select_related('kode_prodi__kode_fakultas')
    }
    sistem = _skor_sistem(valid_nims)
    resolver = NimResolver()

    ringkasan = {
        'total': len(raw_rows),
        'baris_ditolak': 0,
        'mahasiswa_baru': 0,
        BARU: 0,
        SAMA: 0,
        BERUBAH: 0,
        DITOLAK: 0,
        's5_tanpa_tanggal': 0,
        'peringatan': 0,
    }
    rows = []
    simpan = []
    ubah = []
    mahasiswa_baru = {}

    for row_number, raw_nim, raw_nama, sel_mentah, tanggal_mentah in raw_rows:
        alasan = None
        info_baru = None
        mahasiswa = mahasiswa_map.get(raw_nim)
        if not raw_nim:
            alasan = 'NIM kosong'
        elif not NIM_PATTERN.match(raw_nim):
            alasan = PESAN_FORMAT_NIM
        elif nim_counts.get(raw_nim, 0) > 1:
            alasan = 'NIM muncul lebih dari sekali di file'
        elif mahasiswa is None:
            # NIM baru didaftarkan walau belum ada nilai (cukup NIM + Nama).
            info_baru, alasan = _new_student(resolver, raw_nim, raw_nama)

        nama = raw_nama or (mahasiswa.nama if mahasiswa else '')
        row_payload = {
            'baris': row_number,
            'nim': raw_nim,
            'nama': nama,
            'valid': alasan is None,
            'alasan': alasan,
            'mahasiswa_baru': False,
            'keterangan': None,
            'sel': [],
        }
        if alasan is not None:
            ringkasan['baris_ditolak'] += 1
            row_payload['sel'] = [
                {
                    'kolom': k['kolom'],
                    'kode_tes': None,
                    'percobaan': k['percobaan'],
                    'nilai': _teks_sel(v),
                    'nilai_lama': None,
                    'status': KOSONG if _teks_sel(v) is None else DITOLAK,
                    'alasan': None,
                    'kunci': None,
                    'tanggal_tes': None,
                    'semester_tes': None,
                    'peringatan': None,
                }
                for k, v in zip(kolom, sel_mentah)
            ]
            rows.append(row_payload)
            continue

        if mahasiswa is not None:
            jalur = mahasiswa.kode_prodi.kode_fakultas.jalur
            angkatan = mahasiswa.angkatan
        else:
            jalur = info_baru['prodi'].kode_fakultas.jalur
            angkatan = info_baru['angkatan']

        # Tanggal tes S5 untuk baris ini: kolom di file, atau dari form.
        tanggal_baris = tanggal_tes
        alasan_tanggal = None
        if tanggal_mentah not in (None, '') and str(tanggal_mentah).strip():
            try:
                tanggal_baris = parse_tanggal(tanggal_mentah)
            except APIError as error:
                tanggal_baris = None
                alasan_tanggal = str(error).rstrip('.')

        # Isi file per (semester, percobaan) untuk aturan tes ulang.
        isi_file = {
            (k['semester'], k['percobaan']): _baca_nilai(v)[0]
            for k, v in zip(kolom, sel_mentah)
        }
        # Nilai tes ke-1 yang berlaku setelah impor, per semester.
        tes1_efektif = {}
        ada_simpan = False

        for k, value in zip(kolom, sel_mentah):
            semester, percobaan = k['semester'], k['percobaan']
            jenis = jenis_by.get((jalur, semester)) if jalur else None
            cell = {
                'kolom': k['kolom'],
                'kode_tes': jenis.kode_tes if jenis else None,
                'percobaan': percobaan,
                'nilai': None,
                'nilai_lama': None,
                'status': KOSONG,
                'alasan': None,
                'kunci': None,
                'tanggal_tes': None,
                'semester_tes': None,
                'peringatan': None,
            }
            row_payload['sel'].append(cell)
            nilai, alasan_nilai = _baca_nilai(value)
            lama = (
                sistem.get((raw_nim, jenis.kode_tes, percobaan))
                if jenis
                else None
            )
            if jenis is not None and percobaan == 1:
                tes1_efektif[semester] = lama[1] if lama else None
            kode_lulus, batas = lulus.get(jalur, (None, None))
            s5 = jenis is not None and jenis.kode_tes == kode_lulus
            if lama is not None:
                cell['nilai_lama'] = format_decimal(lama[1])
                if s5 and lama[2] is not None:
                    cell['tanggal_tes'] = lama[2].isoformat()
                    cell['semester_tes'], _ = info_tanggal(angkatan, lama[2])
            if nilai is None and alasan_nilai is None:
                continue

            cell['nilai'] = (
                format_decimal(nilai) if nilai is not None else _teks_sel(value)
            )
            if jenis is None:
                cell['status'] = DITOLAK
                cell['alasan'] = (
                    f'Tidak ada tes S{semester} untuk jalur mahasiswa ini'
                )
                continue
            cell['kunci'] = kunci(raw_nim, jenis.kode_tes, percobaan)
            if alasan_nilai is None and not (
                jenis.nilai_min <= nilai <= jenis.nilai_maks
            ):
                alasan_nilai = (
                    f'Di luar rentang {_angka(jenis.nilai_min)}'
                    f'\u2013{_angka(jenis.nilai_maks)}'
                )

            if alasan_nilai is None and s5:
                if percobaan == 1:
                    tes2_lama = sistem.get((raw_nim, jenis.kode_tes, 2))
                    ada_tes2 = tes2_lama is not None or (
                        isi_file.get((semester, 2)) is not None
                    )
                    berubah = lama is None or lama[1] != nilai
                    if berubah and ada_tes2 and nilai >= batas:
                        alasan_nilai = (
                            'Tes ke-1 tidak bisa menjadi lulus karena sudah '
                            'ada nilai tes ke-2'
                        )
                else:
                    if semester in tes1_efektif:
                        tes1 = tes1_efektif[semester]
                    else:
                        tes1_lama = sistem.get((raw_nim, jenis.kode_tes, 1))
                        tes1 = tes1_lama[1] if tes1_lama else None
                    if tes1 is None:
                        alasan_nilai = (
                            'Belum ada nilai tes ke-1, tes ulang belum bisa '
                            'diinput'
                        )
                    elif tes1 >= batas:
                        alasan_nilai = (
                            f'Tes ke-1 sudah lulus ({format_decimal(tes1)} '
                            f'≥ {format_decimal(batas)}), tidak perlu '
                            'tes ulang'
                        )

            if alasan_nilai is None and s5 and lama is None and alasan_tanggal:
                alasan_nilai = alasan_tanggal

            if alasan_nilai is not None:
                cell['status'] = DITOLAK
                cell['alasan'] = alasan_nilai
                ringkasan[DITOLAK] += 1
                continue

            if lama is None:
                cell['status'] = BARU
                tanggal_sel = tanggal_baris if s5 else None
                if s5:
                    if tanggal_sel is None:
                        ringkasan['s5_tanpa_tanggal'] += 1
                    else:
                        cell['tanggal_tes'] = tanggal_sel.isoformat()
                        semester_tes, peringatan = info_tanggal(
                            angkatan,
                            tanggal_sel,
                        )
                        cell['semester_tes'] = semester_tes
                        cell['peringatan'] = peringatan
                        if peringatan:
                            ringkasan['peringatan'] += 1
                simpan.append(
                    {
                        'nim': raw_nim,
                        'jenis': jenis,
                        'percobaan': percobaan,
                        'nilai': nilai,
                        'tanggal_tes': tanggal_sel,
                    },
                )
                ada_simpan = True
                if percobaan == 1:
                    tes1_efektif[semester] = nilai
            elif lama[1] == nilai:
                cell['status'] = SAMA
            else:
                cell['status'] = BERUBAH
                if terapkan is None or cell['kunci'] in terapkan:
                    if percobaan == 1:
                        tes1_efektif[semester] = nilai
                    if terapkan is not None:
                        ubah.append(
                            {
                                'id_skor': lama[0],
                                'nim': raw_nim,
                                'kode_tes': jenis.kode_tes,
                                'percobaan': percobaan,
                                'lama': lama[1],
                                'baru': nilai,
                            },
                        )
            ringkasan[cell['status']] += 1

        if info_baru is not None:
            row_payload['mahasiswa_baru'] = True
            row_payload['keterangan'] = (
                f"Mahasiswa baru: {info_baru['prodi'].nama}, "
                f"angkatan {info_baru['angkatan']}"
                + ('' if ada_simpan else ' (belum ada nilai)')
            )
            ringkasan['mahasiswa_baru'] += 1
            mahasiswa_baru[raw_nim] = {
                'nama': raw_nama,
                'kode_prodi': info_baru['prodi'].kode_prodi,
                'angkatan': info_baru['angkatan'],
            }
        elif all(cell['status'] == KOSONG for cell in row_payload['sel']):
            row_payload['keterangan'] = 'Sudah terdaftar, tidak ada nilai di file'
        rows.append(row_payload)

    return {
        'kolom': [
            {
                'kolom': k['kolom'],
                'judul': k['judul'],
                'semester': k['semester'],
                'percobaan': k['percobaan'],
            }
            for k in kolom
        ],
        'kolom_diabaikan': diabaikan,
        'ringkasan': {
            'total': ringkasan['total'],
            'baris_ditolak': ringkasan['baris_ditolak'],
            'mahasiswa_baru': ringkasan['mahasiswa_baru'],
            'baru': ringkasan[BARU],
            'sama': ringkasan[SAMA],
            'berubah': ringkasan[BERUBAH],
            'ditolak': ringkasan[DITOLAK],
            's5_tanpa_tanggal': ringkasan['s5_tanpa_tanggal'],
            'peringatan': ringkasan['peringatan'],
        },
        'ada_kolom_tanggal': tanggal_col is not None,
        'rows': rows,
        'simpan': simpan,
        'ubah': ubah,
        'mahasiswa_baru': mahasiswa_baru,
    }


def preview_gabungan(uploaded_file, admin, tanggal_tes=None):
    if uploaded_file is None:
        raise APIError('Berkas Excel wajib diunggah.', 400)
    filename = Path(uploaded_file.name or '').name
    if Path(filename).suffix.lower() != '.xlsx':
        raise APIError('Berkas harus berformat .xlsx.', 400)
    if uploaded_file.size is None or uploaded_file.size > settings.FLEX_IMPORT_MAX_BYTES:
        raise APIError('Ukuran berkas maksimal 5 MB.', 400)

    tanggal = parse_tanggal(tanggal_tes)
    token = _token()
    file_path, metadata_path = _paths_for_token(token)
    created_at = time.time()
    try:
        _save_upload(uploaded_file, file_path)
        parsed = _validasi(file_path, tanggal_tes=tanggal)
        _write_metadata(
            metadata_path,
            {
                'token': token,
                'mode': MODE,
                'tanggal_tes': tanggal.isoformat() if tanggal else None,
                'peserta': Peserta.MAHASISWA,
                'nama_berkas': filename[:255],
                'created_at': created_at,
                'admin_id': admin.pk,
            },
        )
    except Exception:
        for path in (file_path, metadata_path):
            try:
                path.unlink()
            except FileNotFoundError:
                pass
        raise

    return {
        'token': token,
        'mode': MODE,
        'nama_berkas': filename,
        'kedaluwarsa_pada': datetime.fromtimestamp(
            created_at + settings.FLEX_IMPORT_TOKEN_TTL,
            tz=timezone.get_current_timezone(),
        ).isoformat(),
        'kolom': parsed['kolom'],
        'kolom_diabaikan': parsed['kolom_diabaikan'],
        'tanggal_tes': tanggal.isoformat() if tanggal else None,
        'ada_kolom_tanggal': parsed['ada_kolom_tanggal'],
        'ringkasan': parsed['ringkasan'],
        'baris': parsed['rows'],
    }


def _parse_terapkan(value):
    if value in (None, ''):
        return set()
    if not isinstance(value, list) or len(value) > MAKS_TERAPKAN:
        raise APIError('Daftar perubahan yang diterapkan tidak valid.', 400)
    result = set()
    for item in value:
        if not isinstance(item, str) or len(item) > 60:
            raise APIError('Daftar perubahan yang diterapkan tidak valid.', 400)
        result.add(item)
    return result


def _detail_log(batch, parsed, ubah):
    ringkasan = parsed['ringkasan']
    detail = (
        f'Impor gabungan batch #{batch.id_batch} ({batch.nama_berkas}): '
        f'{len(parsed["simpan"])} nilai baru, {len(ubah)} nilai diubah, '
        f'{ringkasan["ditolak"]} sel dan {ringkasan["baris_ditolak"]} baris '
        f'ditolak, {len(parsed["mahasiswa_baru"])} mahasiswa baru '
        'didaftarkan.'
    )
    if ubah:
        items = [
            f'{item["nim"]} {item["kode_tes"]}'
            f'{" (tes ke-2)" if item["percobaan"] > 1 else ""} '
            f'{format_decimal(item["lama"])} → '
            f'{format_decimal(item["baru"])}'
            for item in ubah[:MAKS_DETAIL_LOG]
        ]
        detail += ' Perubahan: ' + '; '.join(items)
        if len(ubah) > MAKS_DETAIL_LOG:
            detail += f'; dan {len(ubah) - MAKS_DETAIL_LOG} lainnya'
        detail += '.'
    return detail


def confirm_gabungan(token, admin, terapkan=None):
    file_path, _, metadata = _load_preview(token, admin)
    if metadata.get('mode') != MODE:
        raise APIError('Pratinjau ini bukan impor gabungan.', 400)
    tanggal = metadata.get('tanggal_tes')
    parsed = _validasi(
        file_path,
        _parse_terapkan(terapkan),
        date.fromisoformat(tanggal) if tanggal else None,
    )
    simpan = parsed['simpan']
    ubah = parsed['ubah']
    if not simpan and not ubah and not parsed['mahasiswa_baru']:
        raise APIError(
            (
                'Tidak ada mahasiswa baru, nilai baru, atau perubahan yang '
                'disetujui untuk disimpan.'
            ),
            400,
        )

    ringkasan = parsed['ringkasan']
    try:
        with transaction.atomic():
            batch = BatchImpor.objects.create(
                peserta=Peserta.MAHASISWA,
                kode_tes=None,
                nama_berkas=metadata.get('nama_berkas', 'impor.xlsx')[:255],
                id_admin=admin,
                jumlah_valid=len(simpan) + len(ubah),
                jumlah_ditolak=ringkasan['ditolak'] + ringkasan['baris_ditolak'],
                percobaan=1,
                status=BatchImpor.Status.AKTIF,
            )
            Mahasiswa.objects.bulk_create(
                [
                    Mahasiswa(
                        nim=nim,
                        nama=info['nama'],
                        kode_prodi_id=info['kode_prodi'],
                        angkatan=info['angkatan'],
                        id_batch_daftar=batch,
                    )
                    for nim, info in parsed['mahasiswa_baru'].items()
                ],
                batch_size=500,
            )
            Skor.objects.bulk_create(
                [
                    Skor(
                        nim_id=item['nim'],
                        kode_tes=item['jenis'],
                        nilai=item['nilai'],
                        id_batch=batch,
                        sumber=Skor.Sumber.IMPOR,
                        percobaan=item['percobaan'],
                        tanggal_tes=item['tanggal_tes'],
                        dipakai=False,
                    )
                    for item in simpan
                ],
                batch_size=500,
            )

            skor_map = Skor.objects.select_for_update().in_bulk(
                [item['id_skor'] for item in ubah],
            )
            diubah = []
            for item in ubah:
                skor = skor_map.get(item['id_skor'])
                if skor is None or skor.nilai != item['lama']:
                    raise _Konflik
                skor.nilai = item['baru']
                diubah.append(skor)
            Skor.objects.bulk_update(diubah, ['nilai'], batch_size=500)
            PerubahanSkorImpor.objects.bulk_create(
                [
                    PerubahanSkorImpor(
                        id_batch=batch,
                        id_skor_id=item['id_skor'],
                        nim=item['nim'],
                        kode_tes=item['kode_tes'],
                        percobaan=item['percobaan'],
                        nilai_lama=item['lama'],
                        nilai_baru=item['baru'],
                    )
                    for item in ubah
                ],
                batch_size=500,
            )

            refresh_dipakai(
                {(item['nim'], item['jenis'].kode_tes) for item in simpan}
                | {(item['nim'], item['kode_tes']) for item in ubah},
            )
            log_action(admin, LogAudit.Aksi.IMPOR, _detail_log(batch, parsed, ubah))
    except (IntegrityError, _Konflik) as error:
        raise APIError(
            (
                'Sebagian skor sudah berubah sejak pratinjau dibuat. '
                'Silakan unggah ulang file.'
            ),
            409,
        ) from error

    _delete_preview_files(token)
    return {
        'batch': serialize_batch(batch),
        'ringkasan': {
            'disimpan': len(simpan),
            'diubah': len(ubah),
            'mahasiswa_baru': len(parsed['mahasiswa_baru']),
            'ditolak': ringkasan['ditolak'],
            'baris_ditolak': ringkasan['baris_ditolak'],
        },
    }


def generate_template_gabungan():
    workbook = Workbook()
    worksheet = workbook.active
    worksheet.title = 'Template Impor'
    jenis_by, _, lulus, semester_lulus = _referensi()
    semesters = sorted({semester for _, semester in jenis_by})
    headers = ['NIM', 'Nama'] + [f'S{s}' for s in semesters] + [
        f'S{s} Tes 2' for s in sorted(semester_lulus)
    ]
    fill = PatternFill('solid', fgColor='E2F0D9')
    for column, header in enumerate(headers, start=1):
        cell = worksheet.cell(row=1, column=column, value=header)
        cell.font = Font(bold=True)
        cell.fill = fill
        cell.alignment = Alignment(horizontal='center')
    worksheet.column_dimensions['A'].width = 18
    worksheet.column_dimensions['B'].width = 32
    for column in range(3, len(headers) + 1):
        worksheet.column_dimensions[get_column_letter(column)].width = 13
    worksheet['A2'].number_format = '@'
    worksheet.freeze_panes = 'C2'

    info = workbook.create_sheet('Informasi')
    info.append(['Kolom', 'Non-FAI', 'FAI'])
    for cell in info[1]:
        cell.font = Font(bold=True)
        cell.fill = fill
    for semester in semesters:
        baris = [f'S{semester}']
        for jalur in (Jalur.NON_FAI, Jalur.FAI):
            jenis = jenis_by.get((jalur, semester))
            baris.append(
                f'{jenis.nama} ({_angka(jenis.nilai_min)}\u2013'
                f'{_angka(jenis.nilai_maks)})'
                if jenis
                else '-'
            )
        info.append(baris)
    for semester in sorted(semester_lulus):
        info.append(
            [
                f'S{semester} Tes 2',
                f'Tes ulang, hanya jika tes ke-1 < '
                f'{_angka(lulus[Jalur.NON_FAI][1])}',
                f'Tes ulang, hanya jika tes ke-1 < '
                f'{_angka(lulus[Jalur.FAI][1])}',
            ],
        )
    info.append([])
    catatan = [
        'Satu file untuk semua semester. Isi kolom yang sudah ada nilainya; '
        'kolom atau sel yang kosong dilewati dan tidak menghapus nilai lama.',
        'File yang sama boleh diunggah ulang setiap semester: nilai yang '
        'sama dilewati, nilai baru disimpan, dan nilai yang berbeda '
        'ditandai kuning untuk disetujui dulu.',
        'Judul kolom boleh S1-S5, "Semester 1", atau nama tes '
        '(mis. Mapping, TOEIC Pembelajaran).',
        'Kolom diterjemahkan sesuai jalur mahasiswa (Non-FAI / FAI).',
        'NIM 11 digit: angkatan (4) + kode fakultas (2) + kode prodi (2) + '
        'nomor urut (3); FKG 12 digit (kode fakultas 3 digit, mis. '
        '202511090020). NIM baru didaftarkan otomatis; kolom Nama wajib.',
        'Untuk mendaftarkan mahasiswa sebelum ada nilai, cukup isi NIM dan '
        'Nama dan biarkan kolom nilai kosong (atau hapus kolom S1-S5).',
        'Tanggal tes S5 (TOEIC public test) diisi di form unggah dan berlaku '
        'untuk nilai S5 baru di file. Jika tanggalnya berbeda per mahasiswa, '
        'tambahkan kolom "Tanggal Tes S5" (DD/MM/YYYY).',
        'S5 boleh diambil mulai semester 5 sampai semester 14; semester '
        'tes dihitung otomatis dari angkatan dan tanggal tes.',
    ]
    for text in catatan:
        info.append([text])
    info.column_dimensions['A'].width = 16
    info.column_dimensions['B'].width = 45
    info.column_dimensions['C'].width = 45

    output = BytesIO()
    workbook.save(output)
    return output.getvalue(), 'template_impor_gabungan_s1_s5.xlsx'
