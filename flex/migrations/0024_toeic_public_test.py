"""Ganti nama "TOEIC Internasional" menjadi "TOEIC Public Test".

Kode tes (TOEIC_INTERNASIONAL) tidak diubah karena dipakai sebagai kunci
di tabel Skor dan di parameter aturan; hanya nama tampilannya yang berubah.
"""

from django.db import migrations


KODE = 'TOEIC_INTERNASIONAL'


def ke_public_test(apps, schema_editor):
    JenisTes = apps.get_model('flex', 'JenisTes')
    JenisTes.objects.filter(kode_tes=KODE).update(nama='TOEIC Public Test')


def ke_internasional(apps, schema_editor):
    JenisTes = apps.get_model('flex', 'JenisTes')
    JenisTes.objects.filter(kode_tes=KODE).update(nama='TOEIC Internasional')


class Migration(migrations.Migration):

    dependencies = [
        ('flex', '0023_skala_mapping_toeic'),
    ]

    operations = [
        migrations.RunPython(ke_public_test, ke_internasional),
    ]
