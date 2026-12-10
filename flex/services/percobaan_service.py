"""Aturan tes ulang untuk tes kelulusan (S5).

- Tes ke-1 selalu boleh diinput (sekali).
- Tes ke-2 hanya boleh jika tes ke-1 di bawah batas lulus, dan merupakan
  kesempatan terakhir. Nilai tes ke-1 tetap disimpan.
- Jika tes ke-2 masih di bawah batas, mahasiswa ditangani Pusat Bahasa
  (pendampingan).
- Untuk perhitungan, yang dipakai adalah nilai tertinggi dari semua
  percobaan (kolom Skor.dipakai).
"""

from collections import defaultdict
from decimal import Decimal

from flex.models import Jalur, Skor
from flex.services.errors import APIError
from flex.services.rekomendasi_service import active_rule_parameter
from flex.services.utils import format_decimal


MAKS_PERCOBAAN = 2


def aturan_kelulusan(jalur=Jalur.NON_FAI):
    """(kode_tes_kelulusan, batas_lulus) dari aturan aktif jalur."""
    _, parameter = active_rule_parameter(jalur)
    kode_tes = parameter.get('kode_tes_kelulusan', 'TOEIC_INTERNASIONAL')
    batas = parameter.get(
        'nilai_min_kelulusan',
        parameter.get('nilai_min', 440),
    )
    return kode_tes, Decimal(str(batas))


def parse_percobaan(value):
    """Ubah input percobaan (kosong, '1', 2, ...) menjadi 1 atau 2."""
    if value in (None, ''):
        return 1
    try:
        percobaan = int(value)
    except (TypeError, ValueError) as error:
        raise APIError('Percobaan harus 1 atau 2.', 400) from error
    if percobaan not in range(1, MAKS_PERCOBAAN + 1):
        raise APIError('Percobaan harus 1 atau 2.', 400)
    return percobaan


def pastikan_boleh_diulang(jenis_tes, percobaan):
    """Tes ke-2 hanya untuk tes kelulusan."""
    if percobaan == 1:
        return
    kode_tes_kelulusan, _ = aturan_kelulusan(jenis_tes.jalur)
    if jenis_tes.kode_tes != kode_tes_kelulusan:
        raise APIError(
            f'Tes ulang (tes ke-2) hanya berlaku untuk tes kelulusan, '
            f'bukan {jenis_tes.nama}.',
            400,
        )


def nilai_per_percobaan(nims, jenis_tes):
    """{nim: {percobaan: nilai}} untuk satu jenis tes."""
    result = defaultdict(dict)
    rows = Skor.objects.filter(
        nim_id__in=nims,
        kode_tes=jenis_tes,
    ).values_list('nim_id', 'percobaan', 'nilai')
    for nim, percobaan, nilai in rows:
        result[nim][percobaan] = nilai
    return result


def alasan_ditolak(percobaan, existing, batas_lulus):
    """Cek satu skor baru terhadap skor yang sudah ada.

    existing: {percobaan: nilai} milik mahasiswa untuk jenis tes ini.
    Kembalikan alasan penolakan, atau None jika boleh disimpan.
    """
    if percobaan == 1:
        if 1 in existing:
            return 'Skor ganda untuk NIM dan jenis tes yang sama'
        return None

    if 1 not in existing:
        return 'Belum ada nilai tes ke-1, tes ulang belum bisa diinput'
    if existing[1] >= batas_lulus:
        return (
            f'Tes ke-1 sudah lulus ({format_decimal(existing[1])} '
            f'≥ {format_decimal(batas_lulus)}), tidak perlu tes ulang'
        )
    if 2 in existing:
        return 'Skor tes ke-2 sudah ada (tes ulang hanya satu kali)'
    return None


def refresh_dipakai(pairs):
    """Tandai skor tertinggi per (nim, kode_tes) sebagai dipakai.

    pairs: iterable (nim, kode_tes). Dipanggil setelah skor ditambah,
    diubah, atau dihapus.
    """
    pairs = {(str(nim), str(kode_tes)) for nim, kode_tes in pairs}
    if not pairs:
        return

    nims = {nim for nim, _ in pairs}
    kode_tes_set = {kode_tes for _, kode_tes in pairs}
    grouped = defaultdict(list)
    rows = Skor.objects.filter(
        nim_id__in=nims,
        kode_tes_id__in=kode_tes_set,
    ).values_list('id_skor', 'nim_id', 'kode_tes_id', 'nilai', 'percobaan')
    for id_skor, nim, kode_tes, nilai, percobaan in rows:
        if (nim, kode_tes) in pairs:
            grouped[(nim, kode_tes)].append((nilai, percobaan, id_skor))

    dipakai_ids = []
    tidak_dipakai_ids = []
    for items in grouped.values():
        # Nilai tertinggi; jika sama, percobaan terakhir.
        items.sort(reverse=True)
        dipakai_ids.append(items[0][2])
        tidak_dipakai_ids.extend(item[2] for item in items[1:])

    if dipakai_ids:
        Skor.objects.filter(pk__in=dipakai_ids).update(dipakai=True)
    if tidak_dipakai_ids:
        Skor.objects.filter(pk__in=tidak_dipakai_ids).update(dipakai=False)


def status_tes_ulang(nilai_per_percobaan_mhs, batas_lulus):
    """Status tes ulang satu mahasiswa untuk tes kelulusan.

    Kembalikan salah satu:
      None              - belum ada nilai, atau sudah lulus
      'PERLU_TES_ULANG' - tes ke-1 di bawah batas, tes ke-2 belum ada
      'PENDAMPINGAN'    - tes ke-2 juga di bawah batas (ditangani Pusba)
    """
    if not nilai_per_percobaan_mhs:
        return None
    if max(nilai_per_percobaan_mhs.values()) >= batas_lulus:
        return None
    if len(nilai_per_percobaan_mhs) >= MAKS_PERCOBAAN:
        return 'PENDAMPINGAN'
    return 'PERLU_TES_ULANG'
