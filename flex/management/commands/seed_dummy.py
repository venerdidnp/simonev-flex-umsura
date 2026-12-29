import random
import secrets
from decimal import Decimal

from django.conf import settings
from django.contrib.auth.hashers import make_password
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from flex.models import (
    Admin,
    AturanRekomendasi,
    BatchImpor,
    Dosen,
    Fakultas,
    HasilRekomendasi,
    Jalur,
    JenisTes,
    LogAudit,
    Mahasiswa,
    Prodi,
    Skor,
    SkorOfficeComm,
    SkorToefl,
    Tendik,
    UnitKerja,
)
from flex.services.dosen_service import KOMPONEN, hitung_skor_final
from flex.services.komponen_skor import pakai_komponen
from flex.services.rekomendasi_service import (
    KATEGORI_TOAFL,
    KATEGORI_TOEIC,
    evaluate_student,
)

FACULTIES = [
    ('FK', 'Fakultas Kedokteran'),
    ('FKG', 'Fakultas Kedokteran Gigi'),
    ('FPKS', 'Fakultas Pendidikan Komunikasi dan Sains'),
    ('FSIP', 'Fakultas Studi Islam dan Peradaban'),
    ('FT', 'Fakultas Teknik'),
    ('FEB', 'Fakultas Ekonomi dan Bisnis'),
    ('FH', 'Fakultas Hukum'),
    ('FPSI', 'Fakultas Psikologi'),
    ('FIK', 'Fakultas Ilmu Kesehatan'),
]

PRODI = [
    ('PD', 'S1 Pendidikan Dokter', 'FK'),
    ('PDG', 'S1 Pendidikan Dokter Gigi', 'FKG'),
    ('PBSI', 'S1 Pendidikan Bahasa dan Sastra Indonesia', 'FPKS'),
    ('PBI', 'S1 Pendidikan Bahasa Inggris', 'FPKS'),
    ('PMAT', 'S1 Pendidikan Matematika', 'FPKS'),
    ('PBIO', 'S1 Pendidikan Biologi', 'FPKS'),
    ('PGPAUD', 'S1 Pendidikan Guru - Pendidikan Anak Usia Dini', 'FPKS'),
    ('PGSD', 'S1 Pendidikan Guru Sekolah Dasar', 'FPKS'),
    ('DKV', 'S1 Desain Komunikasi Visual', 'FPKS'),
    ('FID', 'S1 Film dan Industri Digital', 'FPKS'),
    ('TE', 'S1 Teknik Elektro', 'FT'),
    ('TM', 'S1 Teknik Mesin', 'FT'),
    ('TS', 'S1 Teknik Sipil', 'FT'),
    ('TI', 'S1 Teknik Industri', 'FT'),
    ('IF', 'S1 Informatika', 'FT'),
    ('ARS', 'S1 Teknik Arsitektur', 'FT'),
    ('TP', 'S1 Teknik Perkapalan', 'FT'),
    ('MN', 'S1 Manajemen', 'FEB'),
    ('AK', 'S1 Akuntansi', 'FEB'),
    ('IH', 'S1 Ilmu Hukum', 'FH'),
    ('PSI', 'S1 Psikologi', 'FPSI'),
    ('D3KP', 'D3 Keperawatan', 'FIK'),
    ('D3TLM', 'D3 Teknologi Laboratorium Medis', 'FIK'),
    ('D4TLM', 'D4 Teknologi Laboratorium Medis', 'FIK'),
    ('KP', 'S1 Keperawatan', 'FIK'),
    ('KB', 'S1 Kebidanan', 'FIK'),
    ('FAR', 'S1 Farmasi', 'FIK'),
    ('FIS', 'S1 Fisioterapi', 'FIK'),
    ('PAI', 'S1 Pendidikan Agama Islam', 'FSIP'),
    ('HKI', 'S1 Hukum Keluarga Islam', 'FSIP'),
    ('SAA', 'S1 Studi Agama-Agama', 'FSIP'),
    ('PBS', 'S1 Perbankan Syariah', 'FSIP'),
    ('PBA', 'S1 Pendidikan Bahasa Arab', 'FSIP'),
]

# Kode NIM (digit 5-6 fakultas, 7-8 prodi). Juga diisi oleh migration
# 0005_isi_kode_nim dan 0015-0021 (kode_nim_*); diisi ulang di sini karena
# --reset menghapus semua fakultas/prodi.
KODE_NIM_FAKULTAS = {
    'FT': '13',
    'FPKS': '11',
    'FH': '14',
    'FPSI': '17',
    'FIK': '16',
    'FEB': '12',
    'FK': '18',
    'FSIP': '15',
    # FKG 3 digit: NIM-nya 12 digit, mis. 2025 110 90 020.
    'FKG': '110',
}
# Prodi yang memakai kode fakultas berbeda di NIM (D3/D4 FIK = 06).
KODE_NIM_FAKULTAS_PRODI = {'D3KP': '06', 'D3TLM': '06', 'D4TLM': '06'}
KODE_NIM_PRODI = {
    'D3KP': '60',
    'D3TLM': '62',
    'D4TLM': '67',
    'KP': '60',
    'KB': '64',
    'FAR': '66',
    'FIS': '68',
    'TE': '30',
    'TM': '31',
    'ARS': '32',
    'TS': '33',
    'TP': '34',
    'TI': '36',
    'IF': '37',
    'AK': '20',
    'MN': '21',
    'PD': '80',
    'PDG': '90',
    'PAI': '50',
    'HKI': '51',
    'SAA': '52',
    'PBS': '53',
    'PBA': '56',
    'IH': '40',
    'PSI': '70',
    'PBSI': '10',
    'PBI': '11',
    'PMAT': '12',
    'PBIO': '13',
    'PGPAUD': '14',
    'PGSD': '15',
    'DKV': '16',
    'FID': '17',
}

# Fakultas jalur FAI (TOAFL). Juga diatur oleh migration 0008_isi_jalur_fai.
FAKULTAS_FAI = ('FSIP',)

# Prodi untuk mahasiswa dummy jalur FAI.
PRODI_DUMMY_FAI = ('PAI', 'S1 Pendidikan Agama Islam', 'FSIP')

JENIS_TES = [
    # Mapping = pre-test TOEIC, skalanya sama dengan S4/S5.
    ('MAPPING', 1, 'Mapping', '10', '990', Jalur.NON_FAI),
    ('MKU', 2, 'MKU', '0', '100', Jalur.NON_FAI),
    ('CONVERSATION', 3, 'Conversation', '0', '100', Jalur.NON_FAI),
    ('TOEIC_PEMBELAJARAN', 4, 'TOEIC Pembelajaran', '10', '990', Jalur.NON_FAI),
    ('TOEIC_INTERNASIONAL', 5, 'TOEIC Public Test', '10', '990', Jalur.NON_FAI),
    # Juga dibuat oleh migration 0008_isi_jalur_fai.
    ('MAPPING_ARAB', 1, 'Mapping Bahasa Arab', '0', '677', Jalur.FAI),
    ('MKU_ARAB', 2, 'MKU Bahasa Arab', '0', '100', Jalur.FAI),
    ('CONVERSATION_ARAB', 3, 'Conversation Bahasa Arab', '0', '100', Jalur.FAI),
    ('TOAFL_PEMBELAJARAN', 4, 'TOAFL Pembelajaran', '0', '677', Jalur.FAI),
    ('TOAFL_PUBLIC', 5, 'TOAFL Public Test', '0', '677', Jalur.FAI),
]

RULE_PARAMETER_FAI = {
    'nama': 'Standar Kelulusan Program FLEX FAI',
    'kode_tes_kelulusan': 'TOAFL_PUBLIC',
    'nilai_min_kelulusan': 400,
    'semester_wajib': [1, 2, 3, 4, 5],
    'kategori': KATEGORI_TOAFL,
}

# Mahasiswa dummy FAI: (angkatan, S1, S2, S3, S4, S5).
# Kolom: angkatan, S1 Mapping Arab (TOAFL 0-677), S2 MKU, S3 Conversation
# (0-100), S4 TOAFL Pembelajaran, Public Test TOAFL.
FAI_SCORES = [
    (2024, 390, 78, 80, 420, 455),
    (2024, 450, 85, 88, 480, 530),
    (2024, 330, 70, 72, 360, 385),
    (2024, 400, 80, 83, 430, 410),
    (2024, 320, 66, 69, 340, 372),
    (2024, 470, 90, 91, 500, 560),
    (2025, 410, 79, 81, 440, 470),
    (2025, 440, 84, 86, 470, 505),
    (2025, 350, 73, 75, 380, 398),
    (2025, 420, 82, 84, 450, 445),
    (2025, 460, 88, 90, 490, 540),
    (2025, 380, 74, 78, 410, 430),
]

# Dosen dummy per fakultas (jumlah). TOEFL tahun 2024-2026, sebagian
# belum pernah tes. Nilai dibangkitkan acak dengan seed tetap.
DOSEN_PER_FAKULTAS = {
    'FT': 8,
    'FEB': 6,
    'FIK': 6,
    'FK': 4,
    'FPKS': 5,
    'FSIP': 4,
    'FH': 3,
}
TAHUN_TOEFL_DOSEN = (2024, 2025, 2026)

# Tendik dummy per unit kerja (jumlah). Nilai Office Communication 0-100.
TENDIK_PER_UNIT = {
    'Biro Akademik': 9,
    'Biro Keuangan & SDM': 8,
    'Unit Layanan Kampus': 7,
    'Biro Kemahasiswaan': 5,
    'Perpustakaan': 4,
}
TAHUN_OFFICE_TENDIK = (2024, 2025, 2026)

RULE_PARAMETER = {
    'kode_tes_kelulusan': 'TOEIC_INTERNASIONAL',
    'nilai_min_kelulusan': 440,
    'semester_wajib': [1, 2, 3, 4, 5],
    'kategori': KATEGORI_TOEIC,
}

# S1 Mapping dan S4/S5 berskala TOEIC (10-990); S2/S3 berskala 0-100.
GROUP_A_SCORES = {
    1: (450, 86, 91, 720, 815),
    2: (430, 84, 89, 695, 465),
    3: (340, 78, 80, 610, 390),
    4: (390, 85, 88, 650, 510),
    5: (435, 79, 84, 600, 455),
    6: (355, 74, 77, 560, 428),
    7: (470, 90, 92, 710, 540),
    8: (400, 82, 86, 640, 470),
    9: (375, 76, 79, 580, 415),
    10: (480, 88, 93, 730, 525),
    11: (415, 81, 83, 620, 448),
    12: (330, 70, 72, 500, 399),
    13: (455, 87, 90, 690, 505),
    14: (425, 80, 85, 630, 460),
    15: (380, 75, 78, 550, 435),
}

GROUP_A_LETTERS = 'ABCDEFGHIJKLMNO'


class Command(BaseCommand):
    help = 'Mengisi database dengan data dummy Program FLEX.'

    def add_arguments(self, parser):
        parser.add_argument(
            '--reset',
            action='store_true',
            help='Hapus data FLEX yang ada sebelum membuat data dummy baru.',
        )

    def handle(self, *args, **options):
        if not settings.DEBUG:
            raise CommandError(
                'seed_dummy hanya untuk pengembangan (DEBUG=True). Data dummy '
                'membuat akun admin_pusba; untuk server '
                'produksi buat akun dengan "python manage.py buat_admin".',
            )
        with transaction.atomic():
            if options['reset']:
                self._reset_data()
            elif self._has_existing_data():
                raise CommandError(
                    'Data FLEX sudah tersedia. Gunakan --reset untuk membuat ulang.',
                )

            self._seed_data()

        self.stdout.write(
            self.style.SUCCESS(
                'Seed selesai: '
                f'{Fakultas.objects.count()} fakultas, '
                f'{Prodi.objects.count()} prodi, '
                f'{JenisTes.objects.count()} jenis tes, '
                f'{Mahasiswa.objects.count()} mahasiswa, '
                f'{Skor.objects.count()} skor, '
                f'{HasilRekomendasi.objects.count()} hasil rekomendasi, '
                f'{BatchImpor.objects.count()} batch, '
                f'{Dosen.objects.count()} dosen, '
                f'{SkorToefl.objects.count()} skor TOEFL dosen, '
                f'{Tendik.objects.count()} tendik, '
                f'{SkorOfficeComm.objects.count()} nilai Office Comm., '
                f'{LogAudit.objects.count()} log audit.',
            ),
        )
        self.stdout.write(
            self.style.WARNING(
                'Akun admin dummy: admin_pusba | password (acak, hanya '
                f'ditampilkan sekali ini): {self._sandi_admin}',
            ),
        )

    def _has_existing_data(self):
        return any(
            model.objects.exists()
            for model in (
                Mahasiswa,
                Dosen,
                Tendik,
                Admin,
                BatchImpor,
                Skor,
                AturanRekomendasi,
                HasilRekomendasi,
                LogAudit,
            )
        )

    def _reset_data(self):
        LogAudit.objects.all().delete()
        HasilRekomendasi.objects.all().delete()
        Skor.objects.all().delete()
        SkorToefl.objects.all().delete()
        Dosen.objects.all().delete()
        SkorOfficeComm.objects.all().delete()
        Tendik.objects.all().delete()
        UnitKerja.objects.all().delete()
        BatchImpor.objects.all().delete()
        AturanRekomendasi.objects.all().delete()
        Mahasiswa.objects.all().delete()
        Prodi.objects.all().delete()
        Fakultas.objects.all().delete()
        JenisTes.objects.all().delete()
        Admin.objects.all().delete()

    def _seed_data(self):
        fakultas_by_code = {}
        # Fakultas juga dibuat oleh migration 0002_fakultas_umsura.
        for code, name in FACULTIES:
            fakultas_by_code[code], _ = Fakultas.objects.update_or_create(
                kode_fakultas=code,
                defaults={
                    'nama': name,
                    'jalur': (
                        Jalur.FAI if code in FAKULTAS_FAI else Jalur.NON_FAI
                    ),
                },
            )

        prodi_by_code = {}
        # Prodi juga dibuat oleh migration 0003_prodi_umsura.
        for code, name, fakultas_code in PRODI:
            prodi_by_code[code], _ = Prodi.objects.update_or_create(
                kode_prodi=code,
                defaults={
                    'nama': name,
                    'kode_fakultas': fakultas_by_code[fakultas_code],
                },
            )
        for code, kode_nim in KODE_NIM_FAKULTAS.items():
            Fakultas.objects.filter(pk=code).update(kode_nim=kode_nim)
        for code, kode_nim in KODE_NIM_PRODI.items():
            Prodi.objects.filter(pk=code).update(
                kode_nim=kode_nim,
                kode_nim_fakultas=KODE_NIM_FAKULTAS_PRODI.get(code),
            )

        jenis_tes_by_code = {}
        jenis_tes_by_semester = {}
        jenis_fai_by_semester = {}
        for code, semester, name, nilai_min, nilai_maks, jalur in JENIS_TES:
            jenis_tes, _ = JenisTes.objects.update_or_create(
                kode_tes=code,
                defaults={
                    'semester': semester,
                    'jalur': jalur,
                    'nama': name,
                    'nilai_min': Decimal(nilai_min),
                    'nilai_maks': Decimal(nilai_maks),
                },
            )
            jenis_tes_by_code[code] = jenis_tes
            if jalur == Jalur.FAI:
                jenis_fai_by_semester[semester] = jenis_tes
            else:
                jenis_tes_by_semester[semester] = jenis_tes

        # Password acak, dibuat tiap seed dan hanya dicetak sekali ke terminal.
        self._sandi_admin = secrets.token_urlsafe(12)
        admin = Admin.objects.create(
            username='admin_pusba',
            password_hash=make_password(self._sandi_admin),
            aktif=True,
        )

        aturan = AturanRekomendasi.objects.create(
            tujuan=AturanRekomendasi.Tujuan.KELULUSAN_FLEX,
            parameter=RULE_PARAMETER,
            mulai_angkatan=settings.FLEX_ANGKATAN_AWAL,
            berlaku_sejak=timezone.now(),
            dibuat_oleh=admin,
            aktif=True,
        )

        batch_s1 = BatchImpor.objects.create(
            kode_tes=jenis_tes_by_code['MAPPING'],
            nama_berkas='impor_mapping_s1.xlsx',
            id_admin=admin,
            jumlah_valid=100,
            jumlah_ditolak=0,
            status=BatchImpor.Status.AKTIF,
        )
        batch_s2 = BatchImpor.objects.create(
            kode_tes=jenis_tes_by_code['MKU'],
            nama_berkas='impor_mku_s2.xlsx',
            id_admin=admin,
            jumlah_valid=75,
            jumlah_ditolak=2,
            status=BatchImpor.Status.AKTIF,
        )
        batch_s3 = BatchImpor.objects.create(
            kode_tes=jenis_tes_by_code['CONVERSATION'],
            nama_berkas='impor_conversation_s3.xlsx',
            id_admin=admin,
            jumlah_valid=75,
            jumlah_ditolak=1,
            status=BatchImpor.Status.AKTIF,
        )
        batch_by_semester = {
            1: batch_s1,
            2: batch_s2,
            3: batch_s3,
        }

        prodi_codes = [item[0] for item in PRODI]
        for nomor in range(1, 101):
            nim = f'{nomor:011d}'
            prodi = prodi_by_code[prodi_codes[(nomor - 1) % len(prodi_codes)]]

            if nomor <= 15:
                angkatan = 2024
                nama = f'Nama Contoh {GROUP_A_LETTERS[nomor - 1]}'
                nilai_per_semester = {
                    semester: Decimal(str(nilai))
                    for semester, nilai in enumerate(
                        GROUP_A_SCORES[nomor],
                        start=1,
                    )
                }
            elif nomor <= 75:
                angkatan = 2025
                nama = f'Mahasiswa Aktif {nomor:03d}'
                index = nomor - 16
                nilai_per_semester = {
                    1: Decimal(str(300 + (index * 37) % 200)),
                    2: Decimal(str(65 + (index * 5) % 26)),
                    3: Decimal(str(60 + (index * 11) % 31)),
                }
            else:
                angkatan = 2026
                nama = f'Mahasiswa Baru {nomor:03d}'
                index = nomor - 76
                nilai_per_semester = {
                    1: Decimal(str(280 + (index * 53) % 221)),
                }

            mahasiswa = Mahasiswa.objects.create(
                nim=nim,
                nama=nama,
                kode_prodi=prodi,
                angkatan=angkatan,
            )

            for semester, nilai in nilai_per_semester.items():
                jenis_tes = jenis_tes_by_semester[semester]
                batch = batch_by_semester.get(semester)
                # Tes berskala TOEIC: pecah total jadi Listening + Reading.
                listening = reading = None
                if pakai_komponen(jenis_tes):
                    total = int(nilai)
                    listening = min(495, total * 11 // 20)
                    reading = total - listening
                    if reading > 495:
                        listening, reading = total - 495, 495
                Skor.objects.create(
                    nim=mahasiswa,
                    kode_tes=jenis_tes,
                    nilai=nilai,
                    listening=listening,
                    reading=reading,
                    id_batch=batch,
                    sumber=(
                        Skor.Sumber.IMPOR
                        if batch is not None
                        else Skor.Sumber.MANUAL
                    ),
                )

            status, kategori = self._evaluate(mahasiswa, aturan)
            HasilRekomendasi.objects.create(
                nim=mahasiswa,
                tujuan='KELULUSAN_FLEX',
                status=status,
                kategori=kategori,
                rincian={
                    'semester_wajib': [1, 2, 3, 4, 5],
                    'semester_terisi': sorted(nilai_per_semester),
                    'semester_kosong': [
                        semester
                        for semester in range(1, 6)
                        if semester not in nilai_per_semester
                    ],
                    'nilai': {
                        jenis_tes_by_semester[semester].kode_tes: str(nilai)
                        for semester, nilai in sorted(
                            nilai_per_semester.items(),
                        )
                    },
                    'ambang_kelulusan': aturan.parameter[
                        'nilai_min_kelulusan'
                    ],
                    'kategori': kategori,
                    'aturan_versi': aturan.versi,
                },
                versi=aturan,
            )

        LogAudit.objects.create(
            id_admin=admin,
            aksi=LogAudit.Aksi.MASUK,
            detail='Admin admin_pusba berhasil masuk ke sistem.',
        )
        LogAudit.objects.create(
            id_admin=admin,
            aksi=LogAudit.Aksi.IMPOR,
            detail=(
                f'Impor batch #{batch_s1.id_batch} '
                f'({batch_s1.nama_berkas}) untuk Semester 1.'
            ),
        )
        LogAudit.objects.create(
            id_admin=admin,
            aksi=LogAudit.Aksi.IMPOR,
            detail=(
                f'Impor batch #{batch_s2.id_batch} '
                f'({batch_s2.nama_berkas}) untuk Semester 2.'
            ),
        )
        LogAudit.objects.create(
            id_admin=admin,
            aksi=LogAudit.Aksi.IMPOR,
            detail=(
                f'Impor batch #{batch_s3.id_batch} '
                f'({batch_s3.nama_berkas}) untuk Semester 3.'
            ),
        )
        LogAudit.objects.create(
            id_admin=admin,
            aksi=LogAudit.Aksi.UBAH_ATURAN,
            detail=f'Aturan rekomendasi versi {aturan.versi} diaktifkan.',
        )
        self._seed_fai(admin, fakultas_by_code, jenis_fai_by_semester)
        self._seed_dosen(fakultas_by_code)
        self._seed_tendik()
        LogAudit.objects.create(
            id_admin=admin,
            aksi=LogAudit.Aksi.EKSPOR_PDF,
            detail='Ekspor rekap PDF dashboard oleh admin_pusba.',
        )
        LogAudit.objects.create(
            id_admin=None,
            aksi=LogAudit.Aksi.GAGAL_MASUK,
            detail='Percobaan masuk gagal untuk username tidak dikenal.',
        )

    def _seed_dosen(self, fakultas_by_code):
        """Dosen dummy dengan skor TOEFL beberapa tahun."""
        rng = random.Random(2029)
        nomor = 0
        for kode_fakultas, jumlah in DOSEN_PER_FAKULTAS.items():
            daftar_prodi = list(
                Prodi.objects.filter(kode_fakultas_id=kode_fakultas).order_by(
                    'kode_prodi',
                ),
            )
            for urutan in range(jumlah):
                nomor += 1
                # Prodi bergiliran; 1 dari 8 dosen belum punya prodi.
                prodi = (
                    daftar_prodi[urutan % len(daftar_prodi)]
                    if daftar_prodi and nomor % 8 != 0
                    else None
                )
                dosen = Dosen.objects.create(
                    nidn=f'00001000{nomor:02d}',
                    nama=f'Dosen Dummy {nomor:02d}',
                    kode_fakultas=fakultas_by_code[kode_fakultas],
                    kode_prodi=prodi,
                )
                # 1 dari 6 dosen belum pernah tes.
                if nomor % 6 == 0:
                    continue
                kemampuan = rng.randint(36, 51)
                tahun_mulai = rng.choice(TAHUN_TOEFL_DOSEN)
                for tahun in TAHUN_TOEFL_DOSEN:
                    if tahun < tahun_mulai:
                        continue
                    kemampuan = min(64, kemampuan + rng.randint(0, 3))
                    komponen = {
                        kode: max(
                            minimum,
                            min(maksimum, kemampuan + rng.randint(-4, 4)),
                        )
                        for kode, _, minimum, maksimum in KOMPONEN
                    }
                    SkorToefl.objects.create(
                        nidn=dosen,
                        tahun=tahun,
                        skor_final=hitung_skor_final(**komponen),
                        sumber=Skor.Sumber.MANUAL,
                        **komponen,
                    )

    def _seed_tendik(self):
        """Tendik dummy dengan nilai Office Communication beberapa tahun."""
        rng = random.Random(75)
        nomor = 0
        for nama_unit, jumlah in TENDIK_PER_UNIT.items():
            unit = UnitKerja.objects.create(
                nama=nama_unit,
                kunci=nama_unit.lower(),
            )
            for _ in range(jumlah):
                nomor += 1
                tendik = Tendik.objects.create(
                    nip=f'990000{nomor:03d}',
                    nama=f'Tendik Dummy {nomor:02d}',
                    id_unit=unit,
                )
                # 1 dari 8 tendik belum ikut pelatihan.
                if nomor % 8 == 0:
                    continue
                nilai = Decimal(rng.randint(620, 860)) / 10
                tahun_mulai = rng.choice(TAHUN_OFFICE_TENDIK)
                for tahun in TAHUN_OFFICE_TENDIK:
                    if tahun < tahun_mulai:
                        continue
                    SkorOfficeComm.objects.create(
                        nip=tendik,
                        tahun=tahun,
                        nilai=min(Decimal(100), nilai),
                        sumber=Skor.Sumber.MANUAL,
                    )
                    # Yang sudah lulus tidak ikut lagi; remedial naik.
                    if nilai >= 75:
                        break
                    nilai += Decimal(rng.randint(30, 90)) / 10

    def _seed_fai(self, admin, fakultas_by_code, jenis_by_semester):
        """Mahasiswa dummy jalur FAI (FSIP, TOAFL)."""
        code, name, fakultas_code = PRODI_DUMMY_FAI
        prodi, _ = Prodi.objects.update_or_create(
            kode_prodi=code,
            defaults={
                'nama': name,
                'kode_fakultas': fakultas_by_code[fakultas_code],
            },
        )
        aturan = AturanRekomendasi.objects.create(
            tujuan=AturanRekomendasi.Tujuan.KELULUSAN_FLEX_FAI,
            parameter=RULE_PARAMETER_FAI,
            mulai_angkatan=settings.FLEX_ANGKATAN_AWAL,
            berlaku_sejak=timezone.now(),
            dibuat_oleh=admin,
            aktif=True,
        )
        for index, (angkatan, *nilai) in enumerate(FAI_SCORES, start=1):
            mahasiswa = Mahasiswa.objects.create(
                nim=f'{100 + index:011d}',
                nama=f'Mahasiswa FAI {index:03d}',
                kode_prodi=prodi,
                angkatan=angkatan,
            )
            nilai_per_semester = {
                semester: Decimal(str(value))
                for semester, value in enumerate(nilai, start=1)
            }
            for semester, value in nilai_per_semester.items():
                Skor.objects.create(
                    nim=mahasiswa,
                    kode_tes=jenis_by_semester[semester],
                    nilai=value,
                    sumber=Skor.Sumber.MANUAL,
                )
            status, kategori = self._evaluate(mahasiswa, aturan)
            HasilRekomendasi.objects.create(
                nim=mahasiswa,
                tujuan=AturanRekomendasi.Tujuan.KELULUSAN_FLEX_FAI,
                status=status,
                kategori=kategori,
                rincian={
                    'semester_wajib': [1, 2, 3, 4, 5],
                    'semester_terisi': sorted(nilai_per_semester),
                    'semester_kosong': [],
                    'nilai': {
                        jenis_by_semester[semester].kode_tes: str(value)
                        for semester, value in nilai_per_semester.items()
                    },
                    'kode_tes_kelulusan': 'TOAFL_PUBLIC',
                    'ambang_kelulusan': aturan.parameter[
                        'nilai_min_kelulusan'
                    ],
                    'kategori': kategori,
                    'aturan_versi': aturan.versi,
                },
                versi=aturan,
            )
        LogAudit.objects.create(
            id_admin=admin,
            aksi=LogAudit.Aksi.UBAH_ATURAN,
            detail=f'Aturan rekomendasi FAI versi {aturan.versi} diaktifkan.',
        )

    def _evaluate(self, mahasiswa, aturan):
        """Status dan level memakai logika rekomendasi yang sama dengan aplikasi."""
        evaluation = evaluate_student(mahasiswa, rule=aturan)
        return evaluation['status'], evaluation['kategori']
