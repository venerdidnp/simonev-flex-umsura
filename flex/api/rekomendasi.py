from flex.api.common import api_view, json_response, parse_body
from flex.services.rekomendasi_service import calculate_recommendations


@api_view('POST')
def hitung(request):
    data = parse_body(request)
    return json_response(
        calculate_recommendations(request.flex_admin, data),
    )
