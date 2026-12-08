from flex.api.common import api_view, json_response, parse_body
from flex.services.chat_service import answer_question


@api_view('POST')
def chat(request):
    data = parse_body(request)
    return json_response(
        answer_question(
            request.flex_admin,
            data.get('message'),
            data.get('history'),
        ),
    )
