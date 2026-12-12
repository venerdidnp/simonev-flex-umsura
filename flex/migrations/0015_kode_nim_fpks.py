from django.db import migrations


# Kode NIM Fakultas Pendidikan Komunikasi dan Sains (FPKS).
# Format NIM: AAAA FF PP NNN (angkatan, kode fakultas, kode prodi, urut).
KODE_NIM_FAKULTAS = {
    'FPKS': '11',
}

KODE_NIM_PRODI = {
    'PBSI': '10',
    'PBI': '11',
    'PMAT': '12',
    'PBIO': '13',
    'PGPAUD': '14',
    'PGSD': '15',
    'DKV': '16',
    'FID': '17',
}

# Prodi baru di FPKS (kode prodi, nama, kode fakultas).
PRODI_BARU = [
    ('FID', 'S1 Film dan Industri Digital', 'FPKS'),
]


def isi_kode_nim(apps, schema_editor):
    Fakultas = apps.get_model('flex', 'Fakultas')
    Prodi = apps.get_model('flex', 'Prodi')
    for kode, nama, kode_fakultas in PRODI_BARU:
        fakultas = Fakultas.objects.filter(pk=kode_fakultas).first()
        if fakultas is None:
            continue
        Prodi.objects.update_or_create(
            kode_prodi=kode,
            defaults={'nama': nama, 'kode_fakultas': fakultas},
        )
    for kode, kode_nim in KODE_NIM_FAKULTAS.items():
        Fakultas.objects.filter(pk=kode).update(kode_nim=kode_nim)
    for kode, kode_nim in KODE_NIM_PRODI.items():
        Prodi.objects.filter(pk=kode).update(kode_nim=kode_nim)


def kosongkan_kode_nim(apps, schema_editor):
    # Prodi baru tidak dihapus saat rollback: mungkin sudah punya mahasiswa
    # (relasi CASCADE).
    Fakultas = apps.get_model('flex', 'Fakultas')
    Prodi = apps.get_model('flex', 'Prodi')
    Fakultas.objects.filter(pk__in=KODE_NIM_FAKULTAS).update(kode_nim=None)
    Prodi.objects.filter(pk__in=KODE_NIM_PRODI).update(kode_nim=None)


class Migration(migrations.Migration):

    dependencies = [
        ('flex', '0014_skor_tanggal_tes'),
    ]

    operations = [
        migrations.RunPython(isi_kode_nim, kosongkan_kode_nim),
    ]
