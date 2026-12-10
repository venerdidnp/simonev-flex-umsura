from django.http import HttpResponse

from flex.api.common import api_view, json_response, parse_body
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


@api_view('GET')
def template(request):
    file_bytes, filename = generate_template(request.GET.get('kode_tes'))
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
