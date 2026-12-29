"""Aturan percobaan untuk tes kelulusan (Public Test).

Public Test cukup diikuti satu kali; tidak ada tes ulang. Kolom
Skor.percobaan tetap ada (selalu 1) supaya skema dan data lama aman.
Untuk perhitungan dipakai skor dengan Skor.dipakai=True.
"""

from collections import defaultdict
from decimal import Decimal

from flex.models import Jalur, Skor
from flex.services.errors import APIError
from flex.services.rekomendasi_service import active_rule_parameter


MAKS_PERCOBAAN = 1
PESAN_SEKALI = 'Public Test hanya satu kali, tidak ada tes ulang (tes ke-2).'


def aturan_kelulusan(jalur=Jalur.NON_FAI, angkatan=None):
    """(kode_tes_kelulusan, batas_lulus) aturan aktif untuk angkatan.

    Tanpa angkatan: aturan untuk angkatan tahun ini.
    """
    _, parameter = active_rule_parameter(jalur, angkatan)
    kode_tes = parameter.get('kode_tes_kelulusan', 'TOEIC_INTERNASIONAL')
    batas = parameter.get(
        'nilai_min_kelulusan',
        parameter.get('nilai_min', 440),
    )
    return kode_tes, Decimal(str(batas))


def parse_percobaan(value):
    """Input percobaan (kosong atau '1') selalu menjadi 1."""
    if value in (None, ''):
        return 1
    try:
        percobaan = int(value)
    except (TypeError, ValueError) as error:
        raise APIError(PESAN_SEKALI, 400) from error
    if percobaan != 1:
        raise APIError(PESAN_SEKALI, 400)
    return percobaan


def pastikan_boleh_diulang(jenis_tes, percobaan):
    """Tidak ada tes yang boleh diulang."""
    if percobaan != 1:
        raise APIError(PESAN_SEKALI, 400)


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


def alasan_ditolak(percobaan, existing, batas_lulus=None):
    """Cek satu skor baru terhadap skor yang sudah ada.

    existing: {percobaan: nilai} milik mahasiswa untuk jenis tes ini.
    Kembalikan alasan penolakan, atau None jika boleh disimpan.
    """
    if percobaan != 1:
        return PESAN_SEKALI.rstrip('.')
    if existing:
        return 'Skor ganda untuk NIM dan jenis tes yang sama'
    return None


def refresh_dipakai(pairs):
    """Tandai skor tertinggi per (nim, kode_tes) sebagai dipakai.

    pairs: iterable (nim, kode_tes). Dipanggil setelah skor ditambah,
    diubah, atau dihapus. (Data lama bisa punya tes ke-2.)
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
