import time
from datetime import timedelta

from django.conf import settings
from django.contrib.auth.hashers import check_password
from django.utils import timezone

from flex.models import Admin, LogAudit
from flex.services.audit_logger import log_action
from flex.services.errors import APIError


def serialize_admin(admin):
    return {
        'id_admin': admin.id_admin,
        'username': admin.username,
        'aktif': admin.aktif,
        'gagal_masuk': admin.gagal_masuk,
        'terkunci_hingga': (
            admin.terkunci_hingga.isoformat()
            if admin.terkunci_hingga
            else None
        ),
    }


def _normalize_username(value):
    username = str(value or '').strip()
    if '@' in username:
        username = username.split('@', 1)[0].strip()
    return username


def _lock_message(admin):
    locked_until = timezone.localtime(admin.terkunci_hingga)
    return (
        'Akun terkunci sementara karena terlalu banyak percobaan gagal. '
        f'Coba lagi setelah {locked_until:%d-%m-%Y %H:%M}.'
    )


def authenticate_admin(request, username, password):
    username_input = _normalize_username(username)
    password = str(password or '')

    if not username_input or not password:
        raise APIError('Username dan password wajib diisi.', 400)

    admin = Admin.objects.filter(username__iexact=username_input).first()
    now = timezone.now()

    if admin is None:
        log_action(
            None,
            LogAudit.Aksi.GAGAL_MASUK,
            f'Percobaan masuk gagal untuk username "{username_input}".',
        )
        raise APIError('Username atau password salah.', 401)

    if admin.terkunci_hingga and admin.terkunci_hingga > now:
        log_action(
            admin,
            LogAudit.Aksi.GAGAL_MASUK,
            f'Percobaan masuk ditolak karena akun "{admin.username}" terkunci.',
        )
        raise APIError(
            _lock_message(admin),
            423,
            extra={'terkunci_hingga': admin.terkunci_hingga.isoformat()},
        )

    if admin.terkunci_hingga and admin.terkunci_hingga <= now:
        admin.terkunci_hingga = None
        admin.gagal_masuk = 0
        admin.save(update_fields=['terkunci_hingga', 'gagal_masuk'])

    if not admin.aktif:
        log_action(
            admin,
            LogAudit.Aksi.GAGAL_MASUK,
            f'Percobaan masuk ditolak karena akun "{admin.username}" tidak aktif.',
        )
        raise APIError('Akun admin tidak aktif.', 403)

    if not check_password(password, admin.password_hash):
        admin.gagal_masuk += 1
        max_attempts = settings.FLEX_LOGIN_MAX_ATTEMPTS

        if admin.gagal_masuk >= max_attempts:
            admin.terkunci_hingga = now + timedelta(
                minutes=settings.FLEX_LOGIN_LOCK_MINUTES,
            )
            admin.save(
                update_fields=['gagal_masuk', 'terkunci_hingga'],
            )
            log_action(
                admin,
                LogAudit.Aksi.GAGAL_MASUK,
                (
                    f'Akun "{admin.username}" terkunci setelah '
                    f'{admin.gagal_masuk} percobaan gagal.'
                ),
            )
            raise APIError(
                (
                    'Terlalu banyak percobaan gagal. Akun terkunci '
                    f'{settings.FLEX_LOGIN_LOCK_MINUTES} menit.'
                ),
                423,
                extra={
                    'terkunci_hingga': admin.terkunci_hingga.isoformat(),
                },
            )

        admin.save(update_fields=['gagal_masuk'])
        remaining = max_attempts - admin.gagal_masuk
        log_action(
            admin,
            LogAudit.Aksi.GAGAL_MASUK,
            (
                f'Password salah untuk akun "{admin.username}". '
                f'Sisa percobaan: {remaining}.'
            ),
        )
        raise APIError(
            f'Username atau password salah. Sisa percobaan: {remaining}.',
            401,
            extra={'sisa_percobaan': remaining},
        )

    admin.gagal_masuk = 0
    admin.terkunci_hingga = None
    admin.save(update_fields=['gagal_masuk', 'terkunci_hingga'])

    request.session.cycle_key()
    request.session['flex_admin_id'] = admin.id_admin
    request.session['flex_last_activity'] = time.time()
    request.session.modified = True

    log_action(
        admin,
        LogAudit.Aksi.MASUK,
        f'Admin "{admin.username}" berhasil masuk.',
    )
    return admin


def logout_admin(request):
    request.session.flush()
