from django.db import migrations, models


# NIM FKG 12 digit: AAAA FFF PP NNN, mis. 2025 110 90 020
# (kode fakultas 3 digit '110', kode prodi '90' = S1 Pendidikan Dokter Gigi).
# NIM fakultas lain tetap 11 digit: AAAA FF PP NNN.
KODE_NIM_FAKULTAS = {
    'FKG': '110',
}
KODE_NIM_PRODI = {
    'PDG': '90',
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
        ('flex', '0021_kode_nim_fsip'),
    ]

    operations = [
        migrations.AlterField(
            model_name='mahasiswa',
            name='nim',
            field=models.CharField(max_length=12, primary_key=True, serialize=False),
        ),
        migrations.AlterField(
            model_name='perubahanskorimpor',
            name='nim',
            field=models.CharField(max_length=12),
        ),
        migrations.AlterField(
            model_name='fakultas',
            name='kode_nim',
            field=models.CharField(blank=True, max_length=3, null=True, unique=True),
        ),
        migrations.AlterField(
            model_name='prodi',
            name='kode_nim_fakultas',
            field=models.CharField(blank=True, max_length=3, null=True),
        ),
        migrations.RunPython(isi_kode_nim, kosongkan_kode_nim),
    ]
