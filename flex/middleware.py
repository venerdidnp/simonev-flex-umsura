import time

from django.conf import settings

from flex.api.common import json_error
from flex.models import Admin


LOGIN_PATHS = {
    '/api/v1/auth/login',
    '/api/v1/auth/login/',
}

# Public read access for embedded dashboard widgets.
PUBLIC_READ_PREFIXES = (
    '/api/v1/mahasiswa',
)


class AdminSessionMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        path = request.path_info
        if (
            path.startswith('/api/v1/')
            and path not in LOGIN_PATHS
            and not path.startswith(PUBLIC_READ_PREFIXES)
        ):
            response = self._authenticate_request(request)
            if response is not None:
                return response

        return self.get_response(request)

    def _authenticate_request(self, request):
        admin_id = request.session.get('flex_admin_id')
        if not admin_id:
            return json_error(
                'Sesi admin tidak ditemukan. Silakan masuk terlebih dahulu.',
                status=401,
            )

        now = time.time()
        last_activity = request.session.get('flex_last_activity')
        try:
            last_activity = float(last_activity)
        except (TypeError, ValueError):
            last_activity = None

        if (
            last_activity is None
            or now - last_activity > settings.SESSION_COOKIE_AGE
        ):
            request.session.flush()
            return json_error(
                'Sesi berakhir karena tidak aktif selama 30 menit.',
                status=401,
            )

        admin = Admin.objects.filter(pk=admin_id, aktif=True).first()
        if admin is None:
            request.session.flush()
            return json_error(
                'Sesi admin tidak valid atau akun sudah tidak aktif.',
                status=401,
            )

        request.flex_admin = admin
        request.session['flex_last_activity'] = now
        request.session.modified = True
        return None
