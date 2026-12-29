"""Aturan kelulusan berlaku per angkatan.

Contoh: Public Test minimal 440 untuk angkatan 2025 dan 2026, lalu 500 mulai
angkatan 2027. Aturan 2027 tidak boleh mengubah hasil 2025 dan 2026.

Semua data fiktif.
"""

import copy
import importlib
import json
from datetime import date
from unittest.mock import patch

from django.apps import apps
from django.test import TestCase, override_settings

from flex.models import Admin, AturanRekomendasi, HasilRekomendasi, Jalur
from flex.services.chat_service import _tool_rule
from flex.services.errors import APIError
from flex.services.percobaan_service import aturan_kelulusan
from flex.services.rekap_pdf_service import _kandidat_data, _rekap_kegiatan
from flex.services.rekomendasi_service import (
    AturanJalur,
    angkatan_terbaru,
    calculate_recommendations,
    default_parameter,
    get_active_rule,
    rentang_mulai_angkatan,
    rentang_nilai,
    save_rule,
)
from flex.services.skor_service import get_dashboard, get_profile, get_references
from flex.test_angkatan_dashboard import _mahasiswa, _prodi, _skor, _tes


TUJUAN = 'KELULUSAN_FLEX'
# Semua kegiatan S1-S4 di atas minimal; Public Test di antara 440 dan 500.
NILAI_S1_S4 = {1: 600, 2: 90, 3: 90, 4: 600}
NILAI_PUBLIC = 460


def _parameter(minimal, **ubah):
    parameter = copy.deepcopy(default_parameter(Jalur.NON_FAI))
    parameter['nilai_min_kelulusan'] = minimal
    parameter.update(ubah)
    return parameter


@override_settings(FLEX_ANGKATAN_AWAL=2025)
class AturanPerAngkatan(TestCase):
    def setUp(self):
        self.admin = Admin.objects.create(username='admin_uji', password_hash='x')
        self.prodi = _prodi(Jalur.NON_FAI)
        self.mahasiswa = {}
        for angkatan in (2025, 2026, 2027):
            mahasiswa = _mahasiswa(self.prodi, angkatan, 1)
            for semester, nilai in {**NILAI_S1_S4, 5: NILAI_PUBLIC}.items():
                _skor(mahasiswa, _tes(Jalur.NON_FAI, semester), nilai)
            self.mahasiswa[angkatan] = mahasiswa
        self.versi_lama = save_rule(
            TUJUAN, _parameter(440), self.admin, mulai_angkatan=2025,
        )['versi']

    def _tambah_2027(self, minimal=500, **ubah):
        return save_rule(
            TUJUAN,
            _parameter(minimal, **ubah),
            self.admin,
            mulai_angkatan=2027,
        )['versi']

    def _tahunan(self):
        data = get_dashboard({'jalur': Jalur.NON_FAI})
        return data, {item['angkatan']: item for item in data['tahunan']}

    def test_dashboard_angkatan_lama_tidak_berubah(self):
        _, sebelum = self._tahunan()
        self._tambah_2027()
        data, sesudah = self._tahunan()

        # Seluruh statistik 2025 dan 2026 persis sama.
        self.assertEqual(sesudah[2025], sebelum[2025])
        self.assertEqual(sesudah[2026], sebelum[2026])
        self.assertEqual(sesudah[2025]['lulus'], 1)
        self.assertEqual(sesudah[2026]['direkomendasikan'], 1)
        # Hanya 2027 yang memakai 500.
        self.assertEqual(sebelum[2027]['lulus'], 1)
        self.assertEqual(sesudah[2027]['lulus'], 0)
        self.assertEqual(sesudah[2027]['direkomendasikan'], 0)
        self.assertEqual(sesudah[2027]['batas_lulus'], '500.00')
        # Gabungan = jumlah per angkatan.
        self.assertEqual(data['capaian']['lulus'], 2)
        self.assertEqual(data['kelulusan_semua_angkatan']['lulus'], 2)

    def test_minimal_bawaan_toeic_440_semua_angkatan(self):
        """Aturan lama tanpa minimal kegiatan: S1, S4, Public Test = 440."""
        parameter = _parameter(440)
        del parameter['nilai_min_kegiatan']
        AturanRekomendasi.objects.filter(pk=self.versi_lama).update(
            parameter=parameter,
        )
        _, tahunan = self._tahunan()
        for angkatan in (2025, 2026, 2027):
            with self.subTest(angkatan=angkatan):
                self.assertEqual(
                    [k['minimal'] for k in tahunan[angkatan]['kegiatan']],
                    ['440.00', '85.00', '85.00', '440.00', '440.00'],
                )

    def test_dashboard_menampilkan_batas_per_angkatan(self):
        data, _ = self._tahunan()
        self.assertEqual(
            data['kelulusan']['batas_angkatan'],
            [{'angkatan': '2025–2027', 'minimal': '440.00'}],
        )
        self._tambah_2027()
        data, _ = self._tahunan()
        self.assertEqual(
            data['kelulusan']['batas_angkatan'],
            [
                {'angkatan': '2025–2026', 'minimal': '440.00'},
                {'angkatan': '2027', 'minimal': '500.00'},
            ],
        )
        public = data['capaian']['kegiatan'][-1]
        self.assertIsNone(public['minimal'])
        self.assertEqual(len(public['minimal_angkatan']), 2)

        satu = get_dashboard({'jalur': Jalur.NON_FAI, 'angkatan': '2026'})
        self.assertEqual(satu['capaian']['kegiatan'][-1]['minimal'], '440.00')

    def test_target_berbeda_dihitung_sesuai_jumlah_peserta(self):
        """2025/2026 target 100%, 2027 target 1%: butuh 2,01 lulus dari 3."""
        for angkatan in (2025, 2026):
            save_rule(
                TUJUAN,
                _parameter(440, target_persen=100),
                self.admin,
                mulai_angkatan=angkatan,
            )
        self._tambah_2027(target_persen=1)
        data, tahunan = self._tahunan()
        self.assertTrue(tahunan[2025]['tercapai'])
        self.assertFalse(tahunan[2027]['tercapai'])
        self.assertFalse(data['capaian']['tercapai'])
        self.assertEqual(
            data['kelulusan_semua_angkatan']['tercapai'],
            data['capaian']['tercapai'],
        )

    def test_profil_memakai_aturan_angkatannya(self):
        self._tambah_2027()
        for angkatan, status, batas in (
            (2025, 'RECOMMENDED', '440.00'),
            (2026, 'RECOMMENDED', '440.00'),
            (2027, 'NOT_RECOMMENDED', '500.00'),
        ):
            with self.subTest(angkatan=angkatan):
                profil = get_profile(self.mahasiswa[angkatan].nim)
                self.assertEqual(profil['status_rekomendasi'], status)
                self.assertEqual(profil['kelulusan']['batas_lulus'], batas)
                self.assertEqual(profil['semester'][-1]['minimal'], batas)

    def test_kandidat_dan_hasil_tersimpan(self):
        versi_baru = self._tambah_2027()
        data = calculate_recommendations(self.admin, {'jalur': 'NON_FAI'})
        status = {item['angkatan']: item['status'] for item in data['hasil']}
        self.assertEqual(
            status,
            {
                2025: 'RECOMMENDED',
                2026: 'RECOMMENDED',
                2027: 'NOT_RECOMMENDED',
            },
        )
        calculate_recommendations(self.admin, {'jalur': 'NON_FAI'})
        tersimpan = sorted(
            HasilRekomendasi.objects.values_list('nim__angkatan', 'versi_id'),
        )
        self.assertEqual(
            tersimpan,
            [
                (2025, self.versi_lama),
                (2026, self.versi_lama),
                (2027, versi_baru),
            ],
        )

    def test_kegiatan_wajib_berbeda_per_angkatan(self):
        """2027 hanya mewajibkan S1; angkatan lama tetap semua kegiatan."""
        self._tambah_2027(450, semester_wajib=[1])
        for angkatan in (2025, 2027):
            self.mahasiswa[angkatan].skor_set.filter(
                kode_tes=_tes(Jalur.NON_FAI, 2),
            ).delete()
        for kegiatan in (None, [1, 2, 3, 4, 5]):
            with self.subTest(kegiatan=kegiatan):
                data = calculate_recommendations(
                    self.admin,
                    {'jalur': 'NON_FAI', 'kegiatan': kegiatan},
                )
                status = {i['angkatan']: i['status'] for i in data['hasil']}
                self.assertEqual(status[2025], 'DATA_BELUM_LENGKAP')
                self.assertEqual(status[2027], 'RECOMMENDED')
                self.assertEqual(data['kegiatan_wajib'], [1, 2, 3, 4, 5])

    def test_pdf_kegiatan_dan_kandidat(self):
        self._tambah_2027()
        rekap = _rekap_kegiatan({'jalur': 'NON_FAI'}, _tes(Jalur.NON_FAI, 5))
        info = dict((baris[0], baris[1]) for baris in rekap['info'])
        self.assertEqual(
            info['Nilai Minimal'],
            '≥ 440 (2025–2026), ≥ 500 (2027)',
        )
        self.assertEqual(info['Capai Minimal'], '2 dari 3 yang sudah tes')

        kandidat = _kandidat_data({'jalur': 'NON_FAI'})
        syarat = dict((b[0], b[1]) for b in kandidat['info'])['Syarat']
        self.assertIn('≥ 440 (2025–2026), ≥ 500 (2027)', syarat)

        satu = _rekap_kegiatan(
            {'jalur': 'NON_FAI', 'angkatan': '2026'}, _tes(Jalur.NON_FAI, 5),
        )
        self.assertIn('Capai ≥ 440', satu['table']['headers'])

    def test_mengubah_aturan_lama_tidak_mematikan_aturan_2027(self):
        versi_2027 = self._tambah_2027()
        save_rule(TUJUAN, _parameter(450), self.admin, mulai_angkatan=2025)
        self.assertEqual(self._batas(), [450, 440, 500, 500])
        self.assertEqual(get_active_rule(TUJUAN, 2028).versi, versi_2027)

    def _batas(self):
        return [
            aturan_kelulusan(Jalur.NON_FAI, angkatan)[1]
            for angkatan in (2025, 2026, 2027, 2028)
        ]

    def test_ubah_angkatan_lama_hanya_angkatan_itu(self):
        """2026 lupa diganti: diubah belakangan, 2027 tidak ikut."""
        save_rule(TUJUAN, _parameter(480), self.admin, mulai_angkatan=2026)
        self.assertEqual(self._batas(), [440, 480, 440, 440])
        # Diulang: tidak menambah aturan lanjutan lagi.
        save_rule(TUJUAN, _parameter(470), self.admin, mulai_angkatan=2026)
        self.assertEqual(self._batas(), [440, 470, 440, 440])
        self.assertEqual(
            AturanRekomendasi.objects.filter(tujuan=TUJUAN, aktif=True).count(),
            3,
        )
        # Angkatan terbaru: berlaku seterusnya, angkatan lama tetap.
        self._tambah_2027(500)
        self.assertEqual(self._batas(), [440, 470, 500, 500])

    def test_ubah_2026_setelah_2027_diganti(self):
        self._tambah_2027(500)
        save_rule(TUJUAN, _parameter(480), self.admin, mulai_angkatan=2026)
        self.assertEqual(self._batas(), [440, 480, 500, 500])

    def test_ubah_2025_tidak_mengubah_2026(self):
        save_rule(TUJUAN, _parameter(450), self.admin, mulai_angkatan=2025)
        self.assertEqual(self._batas(), [450, 440, 440, 440])

    def test_aturan_baru_tanpa_aturan_dasar(self):
        """Belum ada aturan 2025: angkatan lama memakai default, bukan 500."""
        AturanRekomendasi.objects.all().delete()
        self._tambah_2027()
        self.assertEqual(aturan_kelulusan(Jalur.NON_FAI, 2026)[1], 440)
        calculate_recommendations(self.admin, {'jalur': 'NON_FAI'})
        self.assertIsNotNone(get_active_rule(TUJUAN, 2025))
        self.assertEqual(aturan_kelulusan(Jalur.NON_FAI, 2027)[1], 500)

    def test_tanpa_angkatan_hanya_mengubah_angkatan_terbaru(self):
        """Simpan tanpa memilih angkatan: angkatan lama tetap 440."""
        with patch(
            'flex.services.rekomendasi_service.timezone.localdate',
            return_value=date(2026, 12, 29),
        ):
            hasil = save_rule(TUJUAN, _parameter(500), self.admin)
        self.assertEqual(hasil['mulai_angkatan'], 2027)
        self.assertEqual(aturan_kelulusan(Jalur.NON_FAI, 2025)[1], 440)
        self.assertEqual(aturan_kelulusan(Jalur.NON_FAI, 2026)[1], 440)
        self.assertEqual(aturan_kelulusan(Jalur.NON_FAI, 2027)[1], 500)

    def test_angkatan_terbaru_menurut_tanggal(self):
        for tanggal, harapan in (
            (date(2026, 8, 31), 2026),
            (date(2026, 12, 29), 2027),
            (date(2027, 1, 1), 2027),
            (date(2027, 9, 1), 2028),
        ):
            with self.subTest(tanggal=tanggal), patch(
                'flex.services.rekomendasi_service.timezone.localdate',
                return_value=tanggal,
            ):
                self.assertEqual(angkatan_terbaru(), harapan)

    def test_validasi_angkatan_mulai(self):
        _, akhir = rentang_mulai_angkatan()
        for salah in (2024, akhir + 1, 'abc'):
            with self.subTest(salah=salah), self.assertRaises(APIError):
                save_rule(
                    TUJUAN, _parameter(500), self.admin, mulai_angkatan=salah,
                )

    def test_aturan_dosen_tanpa_angkatan(self):
        parameter = {
            'nama': 'Dosen', 'batas_lulus': 500, 'target_persen': 80,
            'target_tahun': rentang_mulai_angkatan()[1],
        }
        for batas in (500, 510):
            hasil = save_rule(
                'TOEFL_DOSEN',
                {**parameter, 'batas_lulus': batas},
                self.admin,
                mulai_angkatan=2027,
            )
            self.assertIsNone(hasil['mulai_angkatan'])
        self.assertEqual(
            get_active_rule('TOEFL_DOSEN').parameter['batas_lulus'], 510,
        )

    def test_referensi_dan_chat(self):
        self._tambah_2027()
        public = next(
            item
            for item in get_references()['jenis_tes']
            if item['jalur'] == 'NON_FAI' and item['semester'] == 5
        )
        self.assertEqual(
            public['minimal_angkatan'],
            [
                {'mulai_angkatan': 2025, 'minimal': '440.00'},
                {'mulai_angkatan': 2027, 'minimal': '500.00'},
            ],
        )
        aturan = _tool_rule({})
        json.dumps(aturan)
        self.assertEqual(
            [
                (i['angkatan'], i['parameter']['nilai_min_kelulusan'])
                for i in aturan['aturan_per_angkatan']
            ],
            [('2025–2026', 440), ('2027 ke atas', 500)],
        )

    def test_migrasi_mengisi_aturan_lama(self):
        AturanRekomendasi.objects.update(mulai_angkatan=None)
        dosen = AturanRekomendasi.objects.create(
            tujuan='TOEFL_DOSEN',
            parameter={'batas_lulus': 500},
            berlaku_sejak='2026-01-01T00:00:00Z',
            dibuat_oleh=self.admin,
        )
        migrasi = importlib.import_module(
            'flex.migrations.0035_aturan_mulai_angkatan',
        )
        migrasi.isi_mulai_angkatan(apps, None)
        self.assertEqual(
            AturanRekomendasi.objects.get(pk=self.versi_lama).mulai_angkatan,
            2025,
        )
        dosen.refresh_from_db()
        self.assertIsNone(dosen.mulai_angkatan)


class RentangNilai(TestCase):
    def test_nilai_sama_digabung(self):
        self.assertEqual(
            rentang_nilai({2027: 500, 2025: 440, 2026: 440}),
            [
                {'angkatan': '2025–2026', 'nilai': 440},
                {'angkatan': '2027', 'nilai': 500},
            ],
        )

    def test_angkatan_sebelum_awal_memakai_aturan_pertama(self):
        aturan = AturanJalur(Jalur.NON_FAI)
        self.assertEqual(aturan.untuk(2020), aturan.untuk(2025))
