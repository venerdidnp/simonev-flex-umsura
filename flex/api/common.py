import json
from functools import wraps
from json import JSONDecodeError

from django.http import JsonResponse
from django.core.serializers.json import DjangoJSONEncoder

from flex.services.errors import APIError


def json_response(data, status=200, headers=None):
    response = JsonResponse(
        data,
        status=status,
        safe=False,
        encoder=DjangoJSONEncoder,
        json_dumps_params={'ensure_ascii': False},
    )
    for key, value in (headers or {}).items():
        response[key] = value
    return response


def json_error(detail, status=400, extra=None):
    payload = {'detail': detail}
    payload.update(extra or {})
    return json_response(payload, status=status)


def csrf_failure(request, reason=''):
    return json_error('CSRF token tidak valid atau tidak dikirim.', status=403)


def parse_body(request):
    content_type = (request.content_type or '').lower()
    if content_type.startswith('application/json'):
        raw_body = request.body.decode('utf-8', errors='replace').strip()
        if not raw_body:
            return {}
        try:
            data = json.loads(raw_body)
        except JSONDecodeError as error:
            raise APIError('Body JSON tidak valid.', 400) from error
        if not isinstance(data, dict):
            raise APIError('Body JSON harus berupa objek.', 400)
        return data

    if request.method in ('GET', 'DELETE'):
        return {}

    return request.POST.dict()


def api_view(*methods):
    def decorator(view_func):
        @wraps(view_func)
        def wrapped(request, *args, **kwargs):
            if methods and request.method not in methods:
                return json_error(
                    'Metode HTTP tidak diizinkan.',
                    status=405,
                    extra={'metode': request.method},
                )
            try:
                return view_func(request, *args, **kwargs)
            except APIError as error:
                return json_error(
                    error.detail,
                    status=error.status_code,
                    extra=error.extra,
                )

        return wrapped

    return decorator


def parse_int(value, default=None, minimum=None, maximum=None):
    if value in (None, ''):
        return default
    try:
        parsed = int(value)
    except (TypeError, ValueError) as error:
        raise APIError('Parameter bilangan bulat tidak valid.', 400) from error
    if minimum is not None and parsed < minimum:
        raise APIError(
            f'Nilai minimal adalah {minimum}.',
            400,
        )
    if maximum is not None and parsed > maximum:
        raise APIError(
            f'Nilai maksimal adalah {maximum}.',
            400,
        )
    return parsed
