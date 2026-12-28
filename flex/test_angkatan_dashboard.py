"""Filter angkatan berbasis data dan kartu target kelulusan semua angkatan.

- 'angkatan_jalur' = angkatan yang sudah punya nilai Mapping S1 (per jalur).
  Yang terakhir menjadi default Dashboard, jadi angkatan baru (mis. 2027)
  baru menjadi default setelah nilai Mapping-nya masuk.
- 'angkatan_pilihan' = pilihan filter: angkatan awal s.d. tahun ini, juga yang
  belum ada nilainya.
- Kartu target (lulus Public Test >= batas) memakai semua angkatan dalam
  lingkup yang sama, tidak ikut filter angkatan, tetapi tetap ikut
  fakultas/prodi.

Semua data fiktif.
"""

from datetime import date
from decimal import Decimal
from unittest.mock import patch

from django.test import TestCase, override_settings

from flex.models import Jalur, JenisTes, Mahasiswa, Prodi, Skor
from flex.services.percobaan_service import refresh_dipakai
from flex.services.skor_service import get_dashboard, get_references


def _prodi(jalur, kecuali_fakultas=None):
    queryset = Prodi.objects.filter(
        kode_fakultas__jalur=jalur,
        kode_nim__isnull=False,
    ).order_by('kode_prodi')
    if kecuali_fakultas is not None:
        queryset = queryset.exclude(kode_fakultas=kecuali_fakultas)
    prodi = queryset.first()
    assert prodi is not None, f'tidak ada prodi untuk jalur {jalur}'
    return prodi


def _mahasiswa(prodi, angkatan, urut):
    return Mahasiswa.objects.create(
        nim=(
            f'{angkatan}{prodi.kode_nim_fakultas_efektif}{prodi.kode_nim}'
            f'{urut:03d}'
        ),
        nama=f'Mahasiswa Fiktif {angkatan}-{urut:03d}',
        kode_prodi=prodi,
        angkatan=angkatan,
    )


def _tes(jalur, semester):
    return JenisTes.objects.get(jalur=jalur, semester=semester)


def _skor(mahasiswa, jenis_tes, nilai):
    Skor.objects.create(
        nim=mahasiswa,
        kode_tes=jenis_tes,
        nilai=Decimal(str(nilai)),
        sumber=Skor.Sumber.MANUAL,
        dipakai=True,
    )
    refresh_dipakai([(mahasiswa.nim, jenis_tes.kode_tes)])


@override_settings(FLEX_ANGKATAN_AWAL=2025)
class PilihanAngkatan(TestCase):
    def setUp(self):
        self.prodi = _prodi(Jalur.NON_FAI)
        self.mapping = _tes(Jalur.NON_FAI, 1)
        self.mku = _tes(Jalur.NON_FAI, 2)

    def test_hanya_angkatan_yang_punya_mapping(self):
        """2027 belum punya nilai Mapping (hanya MKU): tidak muncul."""
        _skor(_mahasiswa(self.prodi, 2025, 1), self.mapping, 500)
        _skor(_mahasiswa(self.prodi, 2026, 1), self.mapping, 450)
        tanpa_mapping = _mahasiswa(self.prodi, 2027, 1)
        _skor(tanpa_mapping, self.mku, 80)
        _mahasiswa(self.prodi, 2027, 2)  # terdaftar, belum ada nilai

        referensi = get_references()

        self.assertEqual(referensi['angkatan_jalur'][Jalur.NON_FAI], [2025, 2026])
        self.assertNotIn(2027, referensi['angkatan'])

    def test_angkatan_baru_muncul_setelah_mapping_masuk(self):
        """Begitu satu nilai Mapping 2027 masuk, 2027 jadi angkatan terakhir."""
        _skor(_mahasiswa(self.prodi, 2026, 1), self.mapping, 450)
        baru = _mahasiswa(self.prodi, 2027, 1)
        self.assertEqual(
            get_references()['angkatan_jalur'][Jalur.NON_FAI],
            [2026],
        )

        _skor(baru, self.mapping, 300)

        self.assertEqual(
            get_references()['angkatan_jalur'][Jalur.NON_FAI],
            [2026, 2027],
        )

    def test_angkatan_sebelum_angkatan_awal_tidak_muncul(self):
        """FLEX_ANGKATAN_AWAL tetap jadi batas bawah seperti sebelumnya."""
        _skor(_mahasiswa(self.prodi, 2024, 1), self.mapping, 500)
        _skor(_mahasiswa(self.prodi, 2025, 1), self.mapping, 500)

        self.assertEqual(
            get_references()['angkatan_jalur'][Jalur.NON_FAI],
            [2025],
        )

    def test_daftar_terpisah_per_jalur(self):
        """FSIP punya daftar sendiri; 'angkatan' = gabungan kedua jalur."""
        _skor(_mahasiswa(self.prodi, 2026, 1), self.mapping, 450)
        prodi_fsip = _prodi(Jalur.FAI)
        _skor(_mahasiswa(prodi_fsip, 2025, 1), _tes(Jalur.FAI, 1), 400)

        referensi = get_references()

        self.assertEqual(referensi['angkatan_jalur'][Jalur.NON_FAI], [2026])
        self.assertEqual(referensi['angkatan_jalur'][Jalur.FAI], [2025])
        self.assertEqual(referensi['angkatan'], [2025, 2026])

    def test_tanpa_data_daftar_kosong(self):
        referensi = get_references()
        self.assertEqual(referensi['angkatan_jalur'][Jalur.NON_FAI], [])
        self.assertEqual(referensi['angkatan_jalur'][Jalur.FAI], [])
        self.assertEqual(referensi['angkatan'], [])

    def _pilihan_pada(self, tanggal):
        with patch(
            'flex.services.nim_service.timezone.localdate',
            return_value=tanggal,
        ):
            return get_references()

    def test_pilihan_memuat_angkatan_yang_masih_kosong(self):
        """FSIP 2026 tetap bisa dipilih walaupun belum ada nilainya."""
        _skor(_mahasiswa(self.prodi, 2025, 1), self.mapping, 500)

        referensi = self._pilihan_pada(date(2026, 12, 31))

        self.assertEqual(referensi['angkatan_pilihan'], [2025, 2026])
        self.assertEqual(referensi['angkatan_jalur'][Jalur.FAI], [])

    def test_angkatan_baru_masuk_pilihan_saat_tahun_berganti(self):
        """1 Januari 2027: 2027 bisa dipilih, tetapi belum menjadi default."""
        _skor(_mahasiswa(self.prodi, 2026, 1), self.mapping, 450)

        referensi = self._pilihan_pada(date(2027, 1, 1))

        self.assertEqual(referensi['angkatan_pilihan'], [2025, 2026, 2027])
        self.assertEqual(referensi['angkatan_jalur'][Jalur.NON_FAI], [2026])


class KartuTargetSemuaAngkatan(TestCase):
    def setUp(self):
        self.prodi = _prodi(Jalur.NON_FAI)
        self.mapping = _tes(Jalur.NON_FAI, 1)
        self.public = _tes(Jalur.NON_FAI, 5)
        # 2025: dua mahasiswa sudah Public Test (satu lulus, satu tidak).
        lulus = _mahasiswa(self.prodi, 2025, 1)
        _skor(lulus, self.mapping, 500)
        _skor(lulus, self.public, 900)
        gagal = _mahasiswa(self.prodi, 2025, 2)
        _skor(gagal, self.mapping, 300)
        _skor(gagal, self.public, 100)
        # 2026: baru Mapping, belum Public Test.
        _skor(_mahasiswa(self.prodi, 2026, 1), self.mapping, 450)

    def test_filter_angkatan_tidak_mengubah_kartu(self):
        """Angkatan 2026 belum Public Test, tetapi kartu tetap berisi."""
        semua = get_dashboard({'jalur': Jalur.NON_FAI})
        angkatan_2026 = get_dashboard({'jalur': Jalur.NON_FAI, 'angkatan': '2026'})

        # Capaian lingkup ikut filter: 2026 belum punya nilai Public Test.
        self.assertEqual(angkatan_2026['capaian']['n_tes'], 0)
        # Kartu target tidak ikut filter angkatan.
        kartu = angkatan_2026['kelulusan_semua_angkatan']
        self.assertEqual(kartu, semua['kelulusan_semua_angkatan'])
        self.assertEqual(kartu['angkatan'], [2025, 2026])
        self.assertEqual(kartu['jumlah_mahasiswa'], 3)
        self.assertEqual(kartu['n_tes'], 2)
        self.assertEqual(kartu['lulus'], 1)
        self.assertFalse(kartu['tercapai'])

    def test_sama_dengan_capaian_tanpa_filter_angkatan(self):
        """Hasil jumlahan per angkatan = capaian lingkup semua angkatan."""
        data = get_dashboard({'jalur': Jalur.NON_FAI})
        kartu = data['kelulusan_semua_angkatan']
        capaian = data['capaian']

        self.assertEqual(kartu['jumlah_mahasiswa'], capaian['jumlah_mahasiswa'])
        self.assertEqual(kartu['n_tes'], capaian['n_tes'])
        self.assertEqual(kartu['lulus'], capaian['lulus'])
        self.assertEqual(kartu['persen_lulus'], capaian['persen_lulus'])
        self.assertEqual(kartu['tercapai'], capaian['tercapai'])
        self.assertEqual(kartu['belum_tes'], capaian['status_s5']['belum_tes'])
        self.assertEqual(kartu['direkomendasikan'], capaian['direkomendasikan'])

    def test_kartu_tetap_ikut_fakultas(self):
        """Lingkup fakultas lain tidak ikut terhitung."""
        prodi_lain = _prodi(Jalur.NON_FAI, kecuali_fakultas=self.prodi.kode_fakultas)
        lain = _mahasiswa(prodi_lain, 2025, 1)
        _skor(lain, self.mapping, 500)
        _skor(lain, self.public, 900)

        data = get_dashboard(
            {
                'jalur': Jalur.NON_FAI,
                'tingkat': 'fakultas',
                'kode': self.prodi.kode_fakultas_id,
                'angkatan': '2026',
            },
        )

        # Hanya 2 peserta Public Test fakultas ini; yang dari fakultas lain
        # (lulus) tidak ikut, jadi tetap 1 dari 2.
        kartu = data['kelulusan_semua_angkatan']
        self.assertEqual(kartu['n_tes'], 2)
        self.assertEqual(kartu['lulus'], 1)
