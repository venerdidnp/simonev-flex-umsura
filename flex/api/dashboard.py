from flex.api.common import api_view, json_response
from flex.services.skor_service import (
    get_comparison,
    get_dashboard,
    get_references,
)


@api_view('GET')
def dashboard(request):
    return json_response(get_dashboard(request.GET))


@api_view('GET')
def perbandingan(request):
    return json_response(get_comparison(request.GET))


@api_view('GET')
def referensi(request):
    return json_response(get_references())
