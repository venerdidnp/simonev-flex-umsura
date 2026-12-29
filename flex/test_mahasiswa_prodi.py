"""Daftar mahasiswa satu prodi di Dashboard, urut rata-rata capaian.

Semua data fiktif.
"""

from django.contrib.auth.hashers import make_password
from django.test import TestCase

from flex.models import Admin, Jalur
from flex.services.errors import APIError
from flex.services.rekomendasi_service import default_parameter, save_rule
from flex.services.skor_service import get_mahasiswa_prodi
from flex.test_angkatan_dashboard import _mahasiswa, _prodi, _skor, _tes


class MahasiswaProdiTests(TestCase):
    def setUp(self):
        self.admin = Admin.objects.create(
            username='uji',
            password_hash=make_password('uji-palsu-123'),
        )
        self.prodi = _prodi(Jalur.NON_FAI)

    def _buat(self, urut, nilai, angkatan=2025, prodi=None):
        prodi = prodi or self.prodi
        mahasiswa = _mahasiswa(prodi, angkatan, urut)
        for semester, angka in nilai.items():
            _skor(mahasiswa, _tes(prodi.kode_fakultas.jalur, semester), angka)
        return mahasiswa.nim

    def _daftar(self, prodi=None, **filters):
        kode = (prodi or self.prodi).kode_prodi
        return get_mahasiswa_prodi({'kode': kode, **filters})['hasil']

    def test_hanya_mapping_urut_nilai_dan_tanpa_nilai_di_akhir(self):
        kosong = self._buat(1, {})
        rendah = self._buat(2, {1: 330})
        tinggi = self._buat(3, {1: 660})
        hasil = self._daftar()
        self.assertEqual(
            [(item['nim'], item['peringkat'], item['rata_persen']) for item in hasil],
            [(tinggi, 1, '150.00'), (rendah, 2, '75.00'), (kosong, None, None)],
        )

    def test_rata_rata_skala_berbeda_dibanding_minimal(self):
        # 440/440 dan 85/85 = 100%; 550/440 dan 68/85 = (125 + 80) / 2.
        pas = self._buat(1, {1: 440, 2: 85})
        campur = self._buat(2, {1: 550, 2: 68})
        hasil = self._daftar()
        self.assertEqual(
            [(item['nim'], item['rata_persen']) for item in hasil],
            [(campur, '102.50'), (pas, '100.00')],
        )
        self.assertEqual(
            [tes['label'] for tes in hasil[0]['rincian']],
            ['S1', 'S2'],
        )

    def test_minimal_mengikuti_angkatan(self):
        parameter = default_parameter(Jalur.NON_FAI)
        minimal = {**parameter['nilai_min_kegiatan']}
        minimal[_tes(Jalur.NON_FAI, 1).kode_tes] = 500
        save_rule(
            'KELULUSAN_FLEX',
            {**parameter, 'nilai_min_kegiatan': minimal},
            self.admin,
            mulai_angkatan=2026,
        )
        lama = self._buat(1, {1: 440})
        baru = self._buat(1, {1: 440}, angkatan=2026)
        persen = {item['nim']: item['rata_persen'] for item in self._daftar()}
        self.assertEqual(persen, {lama: '100.00', baru: '88.00'})
        self.assertEqual(
            [item['nim'] for item in self._daftar(angkatan='2026')],
            [baru],
        )

    def test_kegiatan_tanpa_minimal_tidak_dihitung(self):
        prodi = _prodi(Jalur.FAI)
        self._buat(1, {1: 400, 4: 100}, prodi=prodi)
        item = self._daftar(prodi=prodi)[0]
        self.assertEqual(item['rata_persen'], '100.00')
        self.assertEqual(len(item['rincian']), 2)

    def test_hanya_mahasiswa_prodi_itu(self):
        lain = _prodi(
            Jalur.NON_FAI,
            kecuali_fakultas=self.prodi.kode_fakultas_id,
        )
        self._buat(1, {1: 900}, prodi=lain)
        self.assertEqual(self._daftar(), [])

    def test_prodi_wajib_dan_harus_ada(self):
        for kode, status in (('', 400), ('TIDAK-ADA', 404)):
            with self.assertRaises(APIError) as galat:
                get_mahasiswa_prodi({'kode': kode})
            self.assertEqual(galat.exception.status_code, status)

    def test_api_wajib_masuk(self):
        self._buat(1, {1: 440})
        url = f'/api/v1/dashboard/mahasiswa?kode={self.prodi.kode_prodi}'
        self.assertEqual(self.client.get(url).status_code, 401)
        self.client.post(
            '/api/v1/auth/login',
            {'username': 'uji', 'password': 'uji-palsu-123'},
            content_type='application/json',
        )
        respons = self.client.get(url)
        self.assertEqual(respons.status_code, 200)
        self.assertEqual(respons.json()['total'], 1)
