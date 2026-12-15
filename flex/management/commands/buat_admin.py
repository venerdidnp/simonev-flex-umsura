from getpass import getpass

from django.contrib.auth.hashers import make_password
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.core.management.base import BaseCommand, CommandError

from flex.models import Admin


class Command(BaseCommand):
    help = (
        'Buat akun admin FLEX, atau ganti password akun yang sudah ada '
        '(sekaligus membuka kunci dan mengaktifkannya). Password diketik '
        'tanpa ditampilkan.'
    )

    def add_arguments(self, parser):
        parser.add_argument('username')
        parser.add_argument(
            '--nonaktifkan',
            action='store_true',
            help='Nonaktifkan akun ini (tidak bisa masuk lagi).',
        )

    def handle(self, *args, **options):
        username = options['username'].strip()
        if not username or len(username) > 50:
            raise CommandError('Username wajib diisi, maksimal 50 karakter.')
        # Username boleh nama biasa atau email (mis. pusba@um-surabaya.ac.id).
        if '@' in username:
            try:
                validate_email(username)
            except ValidationError as error:
                raise CommandError(
                    'Username berisi "@" harus berupa email yang valid.',
                ) from error

        admin = Admin.objects.filter(username__iexact=username).first()

        if options['nonaktifkan']:
            if admin is None:
                raise CommandError(f'Akun "{username}" tidak ditemukan.')
            admin.aktif = False
            admin.save(update_fields=['aktif'])
            self.stdout.write(
                self.style.SUCCESS(f'Akun "{admin.username}" dinonaktifkan.'),
            )
            return

        password = getpass('Password baru: ')
        if password != getpass('Ulangi password: '):
            raise CommandError('Password tidak sama.')

        calon = admin or Admin(username=username)
        try:
            validate_password(password, user=calon)
        except ValidationError as error:
            raise CommandError(' '.join(error.messages)) from error

        calon.password_hash = make_password(password)
        calon.aktif = True
        calon.gagal_masuk = 0
        calon.terkunci_hingga = None
        calon.save()

        aksi = 'diperbarui' if admin else 'dibuat'
        self.stdout.write(
            self.style.SUCCESS(f'Akun admin "{calon.username}" {aksi}.'),
        )
