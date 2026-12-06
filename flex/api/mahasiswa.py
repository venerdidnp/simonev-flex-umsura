from flex.api.common import api_view, json_response
from flex.services.skor_service import (
    get_profile,
    get_trend,
    search_students,
)


@api_view('GET')
def mahasiswa_list(request):
    keyword = request.GET.get('q', '')
    results = search_students(keyword)
    return json_response(
        {
            'query': keyword,
            'count': len(results),
            'results': results,
        },
    )


@api_view('GET')
def mahasiswa_detail(request, nim):
    return json_response(get_profile(nim))


@api_view('GET')
def mahasiswa_tren(request, nim):
    return json_response(get_trend(nim))
