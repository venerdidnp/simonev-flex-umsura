"""Semester mahasiswa dan status tes kelulusan (S5).

Tes kelulusan (TOEIC public test) adalah syarat ijazah. Mahasiswa boleh
mengambilnya mulai semester FLEX_S5_SEMESTER_MULAI sampai
FLEX_S5_SEMESTER_MAKS; jika tes ke-1 di bawah batas lulus, ada satu tes
ulang (tes ke-2) yang menjadi kesempatan terakhir.

Semester dihitung dari angkatan dan tanggal: angkatan X memulai semester 1
pada bulan FLEX_BULAN_MULAI_GANJIL tahun X; semester genap dimulai bulan
FLEX_BULAN_MULAI_GENAP tahun berikutnya.
"""

import re
from datetime import date, datetime

from django.conf import settings
from django.utils import timezone

from flex.services.errors import APIError
from flex.services.percobaan_service import status_tes_ulang


BELUM_WAKTUNYA = 'BELUM_WAKTUNYA'
BELUM_TES = 'BELUM_TES'
LULUS = 'LULUS'
PERLU_TES_ULANG = 'PERLU_TES_ULANG'
PENDAMPINGAN = 'PENDAMPINGAN'
MELEWATI_BATAS = 'MELEWATI_BATAS'

STATUS_LABEL = {
    BELUM_WAKTUNYA: 'Belum waktunya',
    BELUM_TES: 'Belum tes',
    LULUS: 'Lulus',
    PERLU_TES_ULANG: 'Perlu tes ulang',
    PENDAMPINGAN: 'Pendampingan',
    MELEWATI_BATAS: 'Melewati batas',
}

# Judul kolom tanggal tes di file impor (setelah dinormalkan).
HEADER_TANGGAL = {
    'tanggal tes',
    'tgl tes',
    'tanggal tes s5',
    'tgl tes s5',
    'tanggal tes kelulusan',
    'tanggal tes toeic',
}

_FORMAT_TANGGAL = ('%Y-%m-%d', '%d/%m/%Y', '%d-%m-%Y', '%d.%m.%Y')


def semester_mulai():
    return getattr(settings, 'FLEX_S5_SEMESTER_MULAI', 5)


def semester_maks():
    return getattr(settings, 'FLEX_S5_SEMESTER_MAKS', 14)


def hari_ini():
    return timezone.localdate()


def semester_pada(angkatan, tanggal):
    """Semester ke-berapa mahasiswa angkatan ini pada tanggal tersebut.

    Bisa 0 atau negatif jika tanggal sebelum mahasiswa masuk.
    """
    ganjil = getattr(settings, 'FLEX_BULAN_MULAI_GANJIL', 9)
    genap = getattr(settings, 'FLEX_BULAN_MULAI_GENAP', 3)
    if tanggal.month >= ganjil:
        tahun_akademik, urutan = tanggal.year, 1
    elif tanggal.month >= genap:
        tahun_akademik, urutan = tanggal.year - 1, 2
    else:
        tahun_akademik, urutan = tanggal.year - 1, 1
    return (tahun_akademik - int(angkatan)) * 2 + urutan


def semester_sekarang(angkatan, today=None):
    return semester_pada(angkatan, today or hari_ini())


def parse_tanggal(value, wajib=False):
    """Ubah input tanggal tes (teks/tanggal Excel) menjadi date.

    Kembalikan None jika kosong (dan tidak wajib). Tanggal di masa depan
    atau terlalu lama ditolak.
    """
    if value in (None, ''):
        if wajib:
            raise APIError('Tanggal tes wajib diisi.', 400)
        return None
    if isinstance(value, datetime):
        tanggal = value.date()
    elif isinstance(value, date):
        tanggal = value
    else:
        text = str(value).strip()
        if not text:
            if wajib:
                raise APIError('Tanggal tes wajib diisi.', 400)
            return None
        # "2028-03-15T00:00:00" dari Excel/JS: ambil bagian tanggal saja.
        text = re.split(r'[T ]', text, maxsplit=1)[0]
        tanggal = None
        for fmt in _FORMAT_TANGGAL:
            try:
                tanggal = datetime.strptime(text, fmt).date()
                break
            except ValueError:
                continue
        if tanggal is None:
            raise APIError(
                'Tanggal tes tidak valid. Gunakan format DD/MM/YYYY.',
                400,
            )
    if tanggal > hari_ini():
        raise APIError('Tanggal tes tidak boleh di masa depan.', 400)
    if tanggal.year < 2000:
        raise APIError('Tanggal tes tidak valid.', 400)
    return tanggal


def info_tanggal(angkatan, tanggal):
    """(semester_tes, peringatan) untuk tes kelulusan pada tanggal itu."""
    if tanggal is None or angkatan is None:
        return None, None
    semester = semester_pada(angkatan, tanggal)
    if semester < 1:
        return semester, 'Tanggal tes sebelum mahasiswa masuk'
    if semester < semester_mulai():
        return semester, (
            f'Tes di semester {semester}, sebelum semester {semester_mulai()}'
        )
    if semester > semester_maks():
        return semester, (
            f'Tes di semester {semester}, melewati batas semester '
            f'{semester_maks()}'
        )
    return semester, None


def status_s5(angkatan, nilai_per_percobaan_mhs, batas_lulus, today=None):
    """Status tes kelulusan satu mahasiswa (lihat STATUS_LABEL)."""
    nilai = nilai_per_percobaan_mhs or {}
    if nilai and max(nilai.values()) >= batas_lulus:
        return LULUS
    semester = semester_sekarang(angkatan, today)
    if semester > semester_maks():
        return MELEWATI_BATAS
    if not nilai:
        return BELUM_WAKTUNYA if semester < semester_mulai() else BELUM_TES
    return status_tes_ulang(nilai, batas_lulus)


def serialize_status_s5(angkatan, nilai_per_percobaan_mhs, batas_lulus):
    status = status_s5(angkatan, nilai_per_percobaan_mhs, batas_lulus)
    semester = semester_sekarang(angkatan)
    return {
        'status': status,
        'label': STATUS_LABEL[status],
        'semester_sekarang': semester,
        'semester_mulai': semester_mulai(),
        'semester_maks': semester_maks(),
        'sisa_semester': max(semester_maks() - semester, 0),
    }
