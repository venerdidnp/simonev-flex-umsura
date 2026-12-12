from django.db import migrations


# Kode NIM Fakultas Hukum (FH) dan Fakultas Psikologi (FPSI).
# Format NIM: AAAA FF PP NNN (angkatan, kode fakultas, kode prodi, urut).
KODE_NIM_FAKULTAS = {
    'FH': '14',
    'FPSI': '17',
}

KODE_NIM_PRODI = {
    'IH': '40',
    'PSI': '70',
}


def isi_kode_nim(apps, schema_editor):
    Fakultas = apps.get_model('flex', 'Fakultas')
    Prodi = apps.get_model('flex', 'Prodi')
    for kode, kode_nim in KODE_NIM_FAKULTAS.items():
        Fakultas.objects.filter(pk=kode).update(kode_nim=kode_nim)
    for kode, kode_nim in KODE_NIM_PRODI.items():
        Prodi.objects.filter(pk=kode).update(kode_nim=kode_nim)


def kosongkan_kode_nim(apps, schema_editor):
    Fakultas = apps.get_model('flex', 'Fakultas')
    Prodi = apps.get_model('flex', 'Prodi')
    Fakultas.objects.filter(pk__in=KODE_NIM_FAKULTAS).update(kode_nim=None)
    Prodi.objects.filter(pk__in=KODE_NIM_PRODI).update(kode_nim=None)


class Migration(migrations.Migration):

    dependencies = [
        ('flex', '0015_kode_nim_fpks'),
    ]

    operations = [
        migrations.RunPython(isi_kode_nim, kosongkan_kode_nim),
    ]
