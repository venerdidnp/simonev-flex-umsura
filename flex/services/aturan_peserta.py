"""Aturan kelulusan dosen (TOEFL) dan tendik (Office Communication).

Disimpan di tabel AturanRekomendasi (berversi, tercatat di log audit) dengan
tujuan TOEFL_DOSEN / OFFICE_TENDIK. Bila belum ada aturan aktif, nilai dari
settings dipakai sebagai default.
"""

from django.conf import settings
from django.utils import timezone

from flex.models import AturanRekomendasi
from flex.services.errors import APIError


TUJUAN_DOSEN = AturanRekomendasi.Tujuan.TOEFL_DOSEN
TUJUAN_TENDIK = AturanRekomendasi.Tujuan.OFFICE_TENDIK
TUJUAN_PESERTA = (TUJUAN_DOSEN, TUJUAN_TENDIK)

# Rentang batas lulus mengikuti skala nilai masing-masing.
SKALA = {
    TUJUAN_DOSEN: (310, 677),
    TUJUAN_TENDIK: (0, 100),
}
NAMA_DEFAULT = {
    TUJUAN_DOSEN: 'Standar TOEFL Dosen',
    TUJUAN_TENDIK: 'Standar Office Communication Tendik',
}
TARGET_TAHUN_RENTANG = 30


def default_parameter_peserta(tujuan):
    if tujuan == TUJUAN_DOSEN:
        return {
            'nama': NAMA_DEFAULT[tujuan],
            'batas_lulus': int(settings.FLEX_DOSEN_BATAS_LULUS),
            'target_persen': int(settings.FLEX_DOSEN_TARGET_PERSEN),
            'target_tahun': int(settings.FLEX_DOSEN_TARGET_TAHUN),
        }
    return {
        'nama': NAMA_DEFAULT[tujuan],
        'batas_lulus': int(settings.FLEX_TENDIK_BATAS_LULUS),
        'target_persen': int(settings.FLEX_TENDIK_TARGET_PERSEN),
    }


def _bulat(value, label):
    if isinstance(value, bool):
        raise APIError(f'{label} harus berupa bilangan bulat.', 400)
    try:
        number = float(str(value).strip().replace(',', '.'))
    except (TypeError, ValueError) as error:
        raise APIError(f'{label} harus berupa bilangan bulat.', 400) from error
    if not number.is_integer():
        raise APIError(f'{label} harus berupa bilangan bulat.', 400)
    return int(number)


def validasi_parameter_peserta(tujuan, parameter):
    """Kembalikan parameter yang sudah dibersihkan, atau APIError 400."""
    minimum, maksimum = SKALA[tujuan]
    batas = _bulat(parameter.get('batas_lulus'), 'Batas lulus')
    if not minimum <= batas <= maksimum:
        raise APIError(
            f'Batas lulus harus antara {minimum} dan {maksimum}.',
            400,
        )
    target = _bulat(parameter.get('target_persen'), 'Target persentase')
    if not 1 <= target <= 100:
        raise APIError('Target persentase harus antara 1 dan 100.', 400)

    nama = str(parameter.get('nama') or '').strip()[:100] or NAMA_DEFAULT[tujuan]
    hasil = {'nama': nama, 'batas_lulus': batas, 'target_persen': target}

    if tujuan == TUJUAN_DOSEN:
        tahun = _bulat(parameter.get('target_tahun'), 'Tahun target')
        tahun_ini = timezone.localdate().year
        if not tahun_ini <= tahun <= tahun_ini + TARGET_TAHUN_RENTANG:
            raise APIError(
                f'Tahun target harus antara {tahun_ini} dan '
                f'{tahun_ini + TARGET_TAHUN_RENTANG}.',
                400,
            )
        hasil['target_tahun'] = tahun
    return hasil


def parameter_aktif(tujuan):
    """Parameter aturan aktif; default dari settings bila belum ada."""
    rule = (
        AturanRekomendasi.objects.filter(tujuan=tujuan, aktif=True)
        .order_by('-berlaku_sejak', '-versi')
        .first()
    )
    default = default_parameter_peserta(tujuan)
    if rule is None:
        return {**default, 'versi': None}
    # Kunci yang hilang (mis. versi lama) diisi dari default.
    parameter = {**default, **rule.parameter}
    return {
        'nama': parameter['nama'],
        'batas_lulus': int(parameter['batas_lulus']),
        'target_persen': int(parameter['target_persen']),
        **(
            {'target_tahun': int(parameter['target_tahun'])}
            if tujuan == TUJUAN_DOSEN
            else {}
        ),
        'versi': rule.versi,
    }
