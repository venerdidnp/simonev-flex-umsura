"""Komponen Listening/Reading untuk tes berskala TOEIC (jalur Non-FSIP).

Mapping (S1), TOEIC Pembelajaran (S4), dan Public Test Non-FSIP dinilai
dari dua bagian: Listening dan Reading (masing-masing 0-495). Total selalu
dihitung sistem (Listening + Reading), walau file impor punya kolom Total;
Total di file yang berbeda ditandai di pratinjau.

Jalur FSIP (TOAFL, skala 310-677) belum memakai komponen: tetap total saja.
"""

from decimal import Decimal, InvalidOperation

from flex.models import Jalur
from flex.services.errors import APIError

SEMESTER_KOMPONEN = frozenset({1, 4, 5})
KOMPONEN_MIN = 0
KOMPONEN_MAKS = 495
TEKS_KOSONG = {'', '-', '--', '–', '—'}


def pakai_komponen(jenis_tes):
    """True untuk tes yang diinput per bagian (Listening + Reading)."""
    return (
        jenis_tes is not None
        and jenis_tes.jalur == Jalur.NON_FAI
        and jenis_tes.semester in SEMESTER_KOMPONEN
    )


def kosong(value):
    return value is None or (isinstance(value, str) and value.strip() in TEKS_KOSONG)


def parse_komponen(value, label):
    """Skor satu bagian sebagai int; None bila kosong; APIError bila salah."""
    if kosong(value):
        return None
    if isinstance(value, bool):
        raise APIError(f'Skor {label} harus berupa angka.', 400)
    text = str(value).strip().replace(',', '.')
    try:
        angka = Decimal(text)
    except (InvalidOperation, ValueError) as error:
        raise APIError(f'Skor {label} harus berupa angka.', 400) from error
    if not angka.is_finite() or angka != angka.to_integral_value():
        raise APIError(f'Skor {label} harus bilangan bulat.', 400)
    angka = int(angka)
    if not KOMPONEN_MIN <= angka <= KOMPONEN_MAKS:
        raise APIError(
            f'Skor {label} harus {KOMPONEN_MIN}\u2013{KOMPONEN_MAKS}.',
            400,
        )
    return angka


def baca_komponen(listening, reading):
    """(listening, reading, alasan) dari dua sel; (None, None, None) bila kosong."""
    if kosong(listening) and kosong(reading):
        return None, None, None
    if kosong(listening) or kosong(reading):
        return None, None, 'Listening dan Reading harus diisi keduanya'
    try:
        return (
            parse_komponen(listening, 'Listening'),
            parse_komponen(reading, 'Reading'),
            None,
        )
    except APIError as error:
        return None, None, error.detail.rstrip('.')


def total_komponen(listening, reading):
    return Decimal(listening + reading).quantize(Decimal('0.01'))


def label_komponen(listening, reading):
    """'L 300 + R 340' untuk log; '' bila tidak ada komponen."""
    if listening is None or reading is None:
        return ''
    return f'L {listening} + R {reading}'
