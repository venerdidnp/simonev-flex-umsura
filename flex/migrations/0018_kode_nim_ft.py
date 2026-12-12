from django.db import migrations


# Kode NIM prodi Fakultas Teknik (FT = 13; S1 Informatika = 37 sudah diisi
# oleh 0005_isi_kode_nim).
# Format NIM: AAAA FF PP NNN (angkatan, kode fakultas, kode prodi, urut).
KODE_NIM_PRODI = {
    'TE': '30',
    'TM': '31',
    'ARS': '32',
    'TS': '33',
    'TP': '34',
    'TI': '36',
}


def isi_kode_nim(apps, schema_editor):
    Prodi = apps.get_model('flex', 'Prodi')
    for kode, kode_nim in KODE_NIM_PRODI.items():
        Prodi.objects.filter(pk=kode).update(kode_nim=kode_nim)


def kosongkan_kode_nim(apps, schema_editor):
    Prodi = apps.get_model('flex', 'Prodi')
    Prodi.objects.filter(pk__in=KODE_NIM_PRODI).update(kode_nim=None)


class Migration(migrations.Migration):

    dependencies = [
        ('flex', '0017_kode_nim_fik'),
    ]

    operations = [
        migrations.RunPython(isi_kode_nim, kosongkan_kode_nim),
    ]
