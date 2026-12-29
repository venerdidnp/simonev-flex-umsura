import time
from datetime import timedelta

from django.conf import settings
from django.contrib.auth.hashers import check_password, make_password
from django.utils import timezone

from flex.models import Admin, LogAudit
from flex.services.audit_logger import log_action
from flex.services.errors import APIError


def peran_admin(admin):
    """Label akun di sidebar; tidak memengaruhi hak akses.

    Akun lama tanpa "@" dicocokkan dengan bagian sebelum "@", sama seperti
    saat login (lihat _cari_admin).
    """
    username = admin.username.strip().lower()
    for email in settings.FLEX_AKUN_DEVELOPER:
        email = email.lower()
        if username in (email, email.split('@', 1)[0]):
            return 'Developer'
    return 'Staf Internal'


def serialize_admin(admin):
    return {
        'id_admin': admin.id_admin,
        'username': admin.username,
        'peran': peran_admin(admin),
        'aktif': admin.aktif,
        'gagal_masuk': admin.gagal_masuk,
        'terkunci_hingga': (
            admin.terkunci_hingga.isoformat()
            if admin.terkunci_hingga
            else None
        ),
    }


# Pesan yang sama untuk username tidak dikenal dan password salah, supaya
# respons login tidak membocorkan username mana yang terdaftar.
PESAN_GAGAL = 'Username atau password salah.'
_DUMMY_HASH = None


def _samakan_waktu(password):
    """Jalankan hashing walau username tidak ada agar lama respons sama."""
    global _DUMMY_HASH
    if _DUMMY_HASH is None:
        _DUMMY_HASH = make_password('flex-dummy-password')
    check_password(password, _DUMMY_HASH)


def _pesan_gagal():
    return (
        f'{PESAN_GAGAL} Akun terkunci {settings.FLEX_LOGIN_LOCK_MINUTES} '
        f'menit setelah {settings.FLEX_LOGIN_MAX_ATTEMPTS} kali gagal.'
    )


def _normalize_username(value):
    return str(value or '').strip()


def _cari_admin(username):
    """Username boleh berupa email (mis. pusba@um-surabaya.ac.id).

    Cocokkan persis dulu; untuk akun lama tanpa "@", email yang diketik
    tetap dicocokkan dengan bagian sebelum "@" seperti sebelumnya.
    """
    admin = Admin.objects.filter(username__iexact=username).first()
    if admin is None and '@' in username:
        lokal = username.split('@', 1)[0].strip()
        if lokal:
            admin = (
                Admin.objects.filter(username__iexact=lokal)
                .exclude(username__contains='@')
                .first()
            )
    return admin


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

    admin = _cari_admin(username_input)
    now = timezone.now()

    if admin is None:
        _samakan_waktu(password)
        log_action(
            None,
            LogAudit.Aksi.GAGAL_MASUK,
            f'Percobaan masuk gagal untuk username "{username_input[:150]}".',
        )
        raise APIError(_pesan_gagal(), 401)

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
        raise APIError(_pesan_gagal(), 401)

    # Status nonaktif baru diberitahukan setelah password terbukti benar.
    if not admin.aktif:
        log_action(
            admin,
            LogAudit.Aksi.GAGAL_MASUK,
            f'Percobaan masuk ditolak karena akun "{admin.username}" tidak aktif.',
        )
        raise APIError('Akun admin tidak aktif.', 403)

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
