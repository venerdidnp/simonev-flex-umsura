"""Label jalur FAI tampil sebagai FSIP (Fakultas Agama Islam kini FSIP).

Kode di database tetap FAI/NON_FAI; hanya label pilihan dan nama aturan
FAI yang masih bernama bawaan yang diganti.
"""

from django.db import migrations, models

NAMA_LAMA = 'Standar Kelulusan Program FLEX FAI'
NAMA_BARU = 'Standar Kelulusan Program FLEX FSIP'


def _ubah_nama(apps, dari, ke):
    # Nama aturan disimpan di parameter (JSON), bukan kolom sendiri.
    Aturan = apps.get_model('flex', 'AturanRekomendasi')
    for aturan in Aturan.objects.filter(tujuan='KELULUSAN_FLEX_FAI'):
        parameter = aturan.parameter
        if isinstance(parameter, dict) and parameter.get('nama') == dari:
            aturan.parameter = {**parameter, 'nama': ke}
            aturan.save(update_fields=['parameter'])


def ganti_nama(apps, schema_editor):
    _ubah_nama(apps, NAMA_LAMA, NAMA_BARU)


def kembalikan_nama(apps, schema_editor):
    _ubah_nama(apps, NAMA_BARU, NAMA_LAMA)


class Migration(migrations.Migration):

    dependencies = [
        ('flex', '0032_jenis_tes_non_fai'),
    ]

    operations = [
        migrations.AlterField(
            model_name='aturanrekomendasi',
            name='tujuan',
            field=models.CharField(choices=[('KATEGORI', 'Kategori'), ('KELULUSAN_FLEX', 'Kelulusan FLEX'), ('KELULUSAN_FLEX_FAI', 'Kelulusan FLEX FSIP'), ('TOEFL_DOSEN', 'TOEFL Dosen'), ('OFFICE_TENDIK', 'Office Communication Tendik')], max_length=30),
        ),
        migrations.AlterField(
            model_name='fakultas',
            name='jalur',
            field=models.CharField(choices=[('NON_FAI', 'Non-FSIP (TOEIC)'), ('FAI', 'FSIP (TOAFL)')], default='NON_FAI', max_length=10),
        ),
        migrations.AlterField(
            model_name='jenistes',
            name='jalur',
            field=models.CharField(choices=[('NON_FAI', 'Non-FSIP (TOEIC)'), ('FAI', 'FSIP (TOAFL)')], default='NON_FAI', max_length=10),
        ),
        migrations.RunPython(ganti_nama, kembalikan_nama),
    ]
