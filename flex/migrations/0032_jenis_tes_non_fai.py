"""Jenis tes Non-FAI (S1-Public Test) dibuat oleh migration.

Sebelumnya kelima tes Non-FAI hanya dibuat oleh seed_dummy, sehingga
database produksi yang baru (tanpa seed) tidak punya tes Non-FAI dan
impor nilai Mapping/TOEIC gagal. Tes yang sudah ada tidak diubah.
"""

from decimal import Decimal

from django.db import migrations

JENIS_TES_NON_FAI = [
    ('MAPPING', 1, 'Mapping', '10', '990'),
    ('MKU', 2, 'MKU', '0', '100'),
    ('CONVERSATION', 3, 'Conversation', '0', '100'),
    ('TOEIC_PEMBELAJARAN', 4, 'TOEIC Pembelajaran', '10', '990'),
    ('TOEIC_INTERNASIONAL', 5, 'TOEIC Public Test', '10', '990'),
]


def isi_non_fai(apps, schema_editor):
    JenisTes = apps.get_model('flex', 'JenisTes')
    for kode, semester, nama, nilai_min, nilai_maks in JENIS_TES_NON_FAI:
        # Lewati bila kode atau slot (jalur, semester) sudah terisi.
        if JenisTes.objects.filter(kode_tes=kode).exists():
            continue
        if JenisTes.objects.filter(jalur='NON_FAI', semester=semester).exists():
            continue
        JenisTes.objects.create(
            kode_tes=kode,
            semester=semester,
            jalur='NON_FAI',
            nama=nama,
            nilai_min=Decimal(nilai_min),
            nilai_maks=Decimal(nilai_maks),
        )


class Migration(migrations.Migration):
    dependencies = [
        ('flex', '0031_hapus_prodi_gz_si'),
    ]

    operations = [
        # Reverse dibiarkan kosong: tes mungkin sudah dipakai nilai.
        migrations.RunPython(isi_non_fai, migrations.RunPython.noop),
    ]
