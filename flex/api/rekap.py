from django.http import HttpResponse

from flex.api.common import api_view, parse_body
from flex.services.errors import APIError
from flex.services.rekap_pdf_service import generate_pdf


@api_view('GET', 'POST')
def rekap_pdf(request):
    data = (
        request.GET.dict()
        if request.method == 'GET'
        else parse_body(request)
    )
    jenis = str(data.get('jenis') or data.get('tipe') or '').strip().lower()
    if not jenis:
        raise APIError('Jenis rekap PDF wajib diisi.', 400)

    filters = data.get('filters')
    if not isinstance(filters, dict):
        filters = data

    pdf_bytes, filename = generate_pdf(
        jenis,
        filters,
        request.flex_admin,
    )
    response = HttpResponse(pdf_bytes, content_type='application/pdf')
    response['Content-Disposition'] = (
        f'attachment; filename="{filename}"'
    )
    return response
