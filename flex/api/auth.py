from django.middleware.csrf import get_token, rotate_token
from django.views.decorators.csrf import ensure_csrf_cookie

from flex.api.common import api_view, json_response, parse_body
from flex.services.auth_service import (
    authenticate_admin,
    logout_admin,
    serialize_admin,
)


@ensure_csrf_cookie
@api_view('GET', 'POST')
def login(request):
    if request.method == 'GET':
        return json_response(
            {
                'detail': 'Gunakan POST untuk masuk.',
                'csrfToken': get_token(request),
            },
        )

    data = parse_body(request)
    admin = authenticate_admin(
        request,
        data.get('username'),
        data.get('password'),
    )
    rotate_token(request)
    return json_response(
        {
            'authenticated': True,
            'admin': serialize_admin(admin),
            'csrfToken': get_token(request),
        },
    )


@ensure_csrf_cookie
@api_view('GET')
def me(request):
    admin = request.flex_admin
    return json_response(
        {
            'authenticated': True,
            'admin': serialize_admin(admin),
            'csrfToken': get_token(request),
        },
    )


@api_view('POST')
def logout(request):
    logout_admin(request)
    return json_response({'detail': 'Sesi berhasil diakhiri.'})
