from flex.api.common import api_view, json_response, parse_body
from flex.models import AturanRekomendasi
from flex.services.aturan_peserta import (
    TUJUAN_PESERTA,
    default_parameter_peserta,
)
from flex.services.errors import APIError
from flex.services.rekomendasi_service import (
    default_parameter,
    get_active_rule,
    jalur_for_tujuan,
    list_rules,
    rentang_mulai_angkatan,
    save_rule,
    serialize_rule,
)


VALID_TUJUAN = {choice[0] for choice in AturanRekomendasi.Tujuan.choices}


def _normalize_tujuan(value):
    tujuan = str(value or '').strip().upper()
    if tujuan and tujuan not in VALID_TUJUAN:
        raise APIError('Tujuan aturan tidak valid.', 400)
    return tujuan or None


def _update_rule(request, tujuan, data):
    parameter = data.get('parameter') if 'parameter' in data else data
    return json_response(
        {
            'detail': 'Aturan baru berhasil disimpan.',
            'aturan': save_rule(
                tujuan,
                parameter,
                request.flex_admin,
                mulai_angkatan=(
                    data.get('mulai_angkatan') if 'parameter' in data else None
                ),
            ),
        },
    )


@api_view('GET', 'PUT')
def aturan_list(request):
    if request.method == 'PUT':
        data = parse_body(request)
        tujuan = _normalize_tujuan(
            data.get('tujuan') or 'KELULUSAN_FLEX',
        )
        return _update_rule(request, tujuan, data)

    tujuan = _normalize_tujuan(request.GET.get('tujuan'))
    active = get_active_rule(tujuan or 'KELULUSAN_FLEX')
    if tujuan in TUJUAN_PESERTA:
        return json_response(
            {
                'aktif': serialize_rule(active) if active else None,
                'versi': list_rules(tujuan),
                'jalur': None,
                'default': default_parameter_peserta(tujuan),
            },
        )
    jalur = jalur_for_tujuan(tujuan or 'KELULUSAN_FLEX')
    angkatan_awal, angkatan_akhir = rentang_mulai_angkatan()
    return json_response(
        {
            # 'aktif' = aturan untuk angkatan tahun ini; aturan angkatan lain
            # yang juga aktif ada di 'versi'. Pilihan terakhir = angkatan
            # terbaru, bawaan untuk perubahan aturan.
            'angkatan_pilihan': list(range(angkatan_awal, angkatan_akhir + 1)),
            'aktif': serialize_rule(active) if active else None,
            'versi': list_rules(tujuan),
            'jalur': jalur,
            # Dipakai bila jalur ini belum punya aturan aktif.
            'default': default_parameter(jalur),
        },
    )


@api_view('PUT')
def aturan_update(request, tujuan):
    tujuan = _normalize_tujuan(tujuan)
    if tujuan is None:
        raise APIError('Tujuan aturan wajib diisi.', 400)

    data = parse_body(request)
    return _update_rule(request, tujuan, data)
