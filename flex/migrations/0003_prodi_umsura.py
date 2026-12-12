from django.db import migrations


# Daftar program studi Universitas Muhammadiyah Surabaya
# (kode prodi, nama, kode fakultas).
PRODI_UMSURA = [
    # Fakultas Kedokteran
    ('PD', 'S1 Pendidikan Dokter', 'FK'),
    # Fakultas Kedokteran Gigi
    ('PDG', 'S1 Pendidikan Dokter Gigi', 'FKG'),
    # Fakultas Pendidikan Komunikasi dan Sains
    ('PBSI', 'S1 Pendidikan Bahasa dan Sastra Indonesia', 'FPKS'),
    ('PBI', 'S1 Pendidikan Bahasa Inggris', 'FPKS'),
    ('PMAT', 'S1 Pendidikan Matematika', 'FPKS'),
    ('PBIO', 'S1 Pendidikan Biologi', 'FPKS'),
    ('PGPAUD', 'S1 Pendidikan Guru - Pendidikan Anak Usia Dini', 'FPKS'),
    ('PGSD', 'S1 Pendidikan Guru Sekolah Dasar', 'FPKS'),
    ('DKV', 'S1 Desain Komunikasi Visual', 'FPKS'),
    ('FID', 'S1 Film & Industri Digital', 'FPKS'),
    # Fakultas Teknik
    ('TE', 'S1 Teknik Elektro', 'FT'),
    ('TM', 'S1 Teknik Mesin', 'FT'),
    ('TS', 'S1 Teknik Sipil', 'FT'),
    ('TI', 'S1 Teknik Industri', 'FT'),
    ('IF', 'S1 Informatika', 'FT'),
    ('ARS', 'S1 Teknik Arsitektur', 'FT'),
    ('TP', 'S1 Teknik Perkapalan', 'FT'),
    # Fakultas Ekonomi dan Bisnis
    ('MN', 'S1 Manajemen', 'FEB'),
    ('AK', 'S1 Akuntansi', 'FEB'),
    # Fakultas Hukum
    ('IH', 'S1 Ilmu Hukum', 'FH'),
    # Fakultas Psikologi
    ('PSI', 'S1 Psikologi', 'FPSI'),
    # Fakultas Ilmu Kesehatan
    ('KP', 'S1 Keperawatan', 'FIK'),
    ('KB', 'S1 Kebidanan', 'FIK'),
    ('FAR', 'S1 Farmasi', 'FIK'),
    ('FIS', 'S1 Fisioterapi', 'FIK'),
]


def tambah_prodi(apps, schema_editor):
    Fakultas = apps.get_model('flex', 'Fakultas')
    Prodi = apps.get_model('flex', 'Prodi')
    for kode, nama, kode_fakultas in PRODI_UMSURA:
        fakultas = Fakultas.objects.filter(pk=kode_fakultas).first()
        if fakultas is None:
            continue
        # Prodi dengan kode yang sama (mis. dari data lama) diperbarui
        # nama dan fakultasnya; mahasiswanya tetap terhubung.
        Prodi.objects.update_or_create(
            kode_prodi=kode,
            defaults={'nama': nama, 'kode_fakultas': fakultas},
        )


class Migration(migrations.Migration):

    dependencies = [
        ('flex', '0002_fakultas_umsura'),
    ]

    operations = [
        # Tidak dihapus saat rollback: prodi mungkin sudah punya mahasiswa
        # (relasi CASCADE).
        migrations.RunPython(tambah_prodi, migrations.RunPython.noop),
    ]
