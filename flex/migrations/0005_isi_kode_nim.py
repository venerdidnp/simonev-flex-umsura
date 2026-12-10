from django.db import migrations


# Kode NIM yang sudah diketahui. Format NIM: AAAA FF PP NNN
# (angkatan, kode fakultas, kode prodi, nomor urut).
# Kode fakultas/prodi lain ditambahkan lewat migration baru.
KODE_NIM_FAKULTAS = {
    'FT': '13',
}

KODE_NIM_PRODI = {
    'IF': '37',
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
        ('flex', '0004_kode_nim'),
    ]

    operations = [
        migrations.RunPython(isi_kode_nim, kosongkan_kode_nim),
    ]
