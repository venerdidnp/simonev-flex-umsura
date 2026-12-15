from django.http import HttpResponse

from flex.api.common import api_view, json_response, parse_body
from flex.services.impor_gabungan_service import (
    confirm_gabungan,
    generate_template_gabungan,
    koreksi_gabungan,
    preview_gabungan,
)
from flex.services.impor_service import (
    cancel_batch,
    cancel_preview,
    confirm_import,
    create_manual_score,
    generate_template,
    list_batches,
    preview_import,
    update_manual_score,
)


def _excel_response(file_bytes, filename):
    response = HttpResponse(
        file_bytes,
        content_type=(
            'application/vnd.openxmlformats-officedocument.'
            'spreadsheetml.sheet'
        ),
    )
    response['Content-Disposition'] = (
        f'attachment; filename="{filename}"'
    )
    return response


@api_view('GET')
def template(request):
    return _excel_response(*generate_template(request.GET.get('kode_tes')))


@api_view('GET')
def template_gabungan(request):
    return _excel_response(*generate_template_gabungan())


@api_view('POST')
def pratinjau_gabungan(request):
    uploaded_file = request.FILES.get('file') or request.FILES.get('berkas')
    return json_response(
        preview_gabungan(
            uploaded_file,
            request.flex_admin,
            tanggal_tes=request.POST.get('tanggal_tes'),
            kegiatan_total=request.POST.get('kegiatan_total'),
        ),
    )


@api_view('POST')
def koreksi_gabungan_view(request, token):
    """Betulkan NIM salah ketik di pratinjau impor gabungan."""
    data = parse_body(request)
    return json_response(
        koreksi_gabungan(token, request.flex_admin, data.get('koreksi')),
    )


@api_view('POST')
def konfirmasi_gabungan(request, token):
    data = parse_body(request)
    return json_response(
        confirm_gabungan(token, request.flex_admin, data.get('terapkan')),
    )


@api_view('POST')
def pratinjau(request):
    uploaded_file = request.FILES.get('file') or request.FILES.get('berkas')
    kode_tes = (
        request.POST.get('kode_tes')
        or request.GET.get('kode_tes')
    )
    percobaan = (
        request.POST.get('percobaan')
        or request.GET.get('percobaan')
    )
    return json_response(
        preview_import(
            uploaded_file,
            kode_tes,
            request.flex_admin,
            percobaan=percobaan,
            tanggal_tes=request.POST.get('tanggal_tes'),
        ),
    )


@api_view('POST')
def konfirmasi(request, token):
    return json_response(confirm_import(token, request.flex_admin))


@api_view('DELETE')
def batalkan_pratinjau(request, token):
    return json_response(cancel_preview(token, request.flex_admin))


@api_view('GET')
def batch_list(request):
    results = list_batches(request.GET.get('peserta'))
    return json_response({'count': len(results), 'results': results})


@api_view('POST')
def batch_batal(request, id_batch):
    return json_response(cancel_batch(id_batch, request.flex_admin))


@api_view('POST')
def skor_baru(request):
    data = parse_body(request)
    return json_response(create_manual_score(request.flex_admin, data))


@api_view('PUT')
def skor_ubah(request, id_skor):
    data = parse_body(request)
    return json_response(
        update_manual_score(request.flex_admin, id_skor, data),
    )
