"""Aturan kelulusan mahasiswa berlaku mulai angkatan tertentu.

Aturan yang sudah ada berlaku sejak angkatan FLEX pertama (2025), jadi hasil
semua angkatan tidak berubah sampai admin menambah aturan angkatan baru.
"""

from django.db import migrations, models


ANGKATAN_PERTAMA = 2025
TUJUAN_MAHASISWA = ('KELULUSAN_FLEX', 'KELULUSAN_FLEX_FAI')


def isi_mulai_angkatan(apps, schema_editor):
    AturanRekomendasi = apps.get_model('flex', 'AturanRekomendasi')
    AturanRekomendasi.objects.filter(
        tujuan__in=TUJUAN_MAHASISWA,
        mulai_angkatan__isnull=True,
    ).update(mulai_angkatan=ANGKATAN_PERTAMA)


class Migration(migrations.Migration):

    dependencies = [
        ('flex', '0034_skor_listening_reading'),
    ]

    operations = [
        migrations.AddField(
            model_name='aturanrekomendasi',
            name='mulai_angkatan',
            field=models.PositiveSmallIntegerField(blank=True, null=True),
        ),
        migrations.RunPython(isi_mulai_angkatan, migrations.RunPython.noop),
    ]
