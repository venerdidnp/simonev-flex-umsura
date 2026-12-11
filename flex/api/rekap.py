from django.http import HttpResponse
from django.utils.http import content_disposition_header

from flex.api.common import api_view, json_response, parse_body
from flex.services.errors import APIError
from flex.services.rekap_pdf_service import (
    JENIS_PDF,
    catat_ekspor,
    generate_pdf,
)

TRUTHY = {True, 1, '1', 'true', 'ya'}


def _jenis_filters(data):
    jenis = str(data.get('jenis') or data.get('tipe') or '').strip().lower()
    if not jenis:
        raise APIError('Jenis rekap PDF wajib diisi.', 400)

    filters = data.get('filters')
    if not isinstance(filters, dict):
        filters = data
    return jenis, filters


# Hanya POST: membuat PDF juga menulis log audit, dan POST dilindungi CSRF
# (GET bisa dipicu dari situs lain lewat link biasa).
@api_view('POST')
def rekap_pdf(request):
    data = parse_body(request)
    jenis, filters = _jenis_filters(data)
    pratinjau = data.get('pratinjau') in TRUTHY

    pdf_bytes, filename = generate_pdf(
        jenis,
        filters,
        request.flex_admin,
        catat=not pratinjau,
    )
    response = HttpResponse(pdf_bytes, content_type='application/pdf')
    response['Content-Disposition'] = content_disposition_header(
        not pratinjau,
        filename,
    )
    return response


@api_view('POST')
def rekap_pdf_catat(request):
    """Catat ekspor PDF yang diunduh dari jendela pratinjau."""
    data = parse_body(request)
    jenis, filters = _jenis_filters(data)
    if jenis not in JENIS_PDF:
        raise APIError('Jenis rekap PDF tidak valid.', 400)
    filename = str(data.get('filename') or f'rekap_{jenis}.pdf').strip()
    catat_ekspor(request.flex_admin, jenis, filters, filename[:150])
    return json_response({'detail': 'Ekspor PDF dicatat.'})
