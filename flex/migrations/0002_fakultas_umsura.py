from django.db import migrations


# Daftar fakultas Universitas Muhammadiyah Surabaya (kode, nama).
FAKULTAS_UMSURA = [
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


def tambah_fakultas(apps, schema_editor):
    Fakultas = apps.get_model('flex', 'Fakultas')
    for kode, nama in FAKULTAS_UMSURA:
        if Fakultas.objects.filter(kode_fakultas=kode).exists():
            continue
        # Lewati jika nama yang sama sudah ada dengan kode lain
        # (nama fakultas bersifat unik).
        if Fakultas.objects.filter(nama__iexact=nama).exists():
            continue
        Fakultas.objects.create(kode_fakultas=kode, nama=nama)


class Migration(migrations.Migration):

    dependencies = [
        ('flex', '0001_initial'),
    ]

    operations = [
        # Tidak dihapus saat rollback: fakultas mungkin sudah punya prodi
        # dan mahasiswa (relasi CASCADE).
        migrations.RunPython(tambah_fakultas, migrations.RunPython.noop),
    ]
