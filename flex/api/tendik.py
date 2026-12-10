from django.http import HttpResponse

from flex.api.common import api_view, json_response, parse_body
from flex.services import tendik_service


@api_view('GET')
def tendik_list(request):
    return json_response(tendik_service.list_tendik(request.GET))


@api_view('GET')
def tendik_detail(request, nip):
    return json_response(tendik_service.get_tendik(nip))


@api_view('GET')
def dashboard(request):
    return json_response(
        tendik_service.get_dashboard(request.GET.get('unit')),
    )


@api_view('POST')
def skor_baru(request):
    return json_response(
        tendik_service.create_office_score(
            request.flex_admin,
            parse_body(request),
        ),
    )


@api_view('PUT')
def skor_ubah(request, id_skor):
    return json_response(
        tendik_service.update_office_score(
            request.flex_admin,
            id_skor,
            parse_body(request),
        ),
    )


@api_view('GET')
def template(request):
    file_bytes, filename = tendik_service.generate_template()
    response = HttpResponse(
        file_bytes,
        content_type=(
            'application/vnd.openxmlformats-officedocument.'
            'spreadsheetml.sheet'
        ),
    )
    response['Content-Disposition'] = f'attachment; filename="{filename}"'
    return response


@api_view('POST')
def pratinjau(request):
    uploaded_file = request.FILES.get('file') or request.FILES.get('berkas')
    return json_response(
        tendik_service.preview_import(uploaded_file, request.flex_admin),
    )


@api_view('POST')
def konfirmasi(request, token):
    return json_response(
        tendik_service.confirm_import(token, request.flex_admin),
    )
