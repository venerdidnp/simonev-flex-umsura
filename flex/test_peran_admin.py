from django.contrib.auth.hashers import make_password
from django.test import TestCase, override_settings

from flex.models import Admin


@override_settings(FLEX_AKUN_DEVELOPER=('dev.uji@example.com',))
class PeranAdminTests(TestCase):
    def _peran(self, username):
        Admin.objects.create(
            username=username,
            password_hash=make_password('uji-palsu-123'),
        )
        masuk = self.client.post(
            '/api/v1/auth/login',
            {'username': username, 'password': 'uji-palsu-123'},
            content_type='application/json',
        )
        self.assertEqual(masuk.status_code, 200)
        saya = self.client.get('/api/v1/auth/me')
        peran = masuk.json()['admin']['peran']
        self.assertEqual(saya.json()['admin']['peran'], peran)
        return peran

    def test_akun_developer(self):
        self.assertEqual(self._peran('Dev.Uji@example.com'), 'Developer')

    def test_akun_developer_lama_tanpa_email(self):
        self.assertEqual(self._peran('dev.uji'), 'Developer')

    def test_akun_lain_tetap_staf_internal(self):
        self.assertEqual(self._peran('dev.uji@lain.example'), 'Staf Internal')
