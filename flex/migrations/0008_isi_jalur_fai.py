"""FSIP menjadi jalur FAI dan tambahkan jenis tes Bahasa Arab (S1-S5).

Nama dan skala tes FAI masih sementara dan bisa diubah lewat admin.
Tes yang sudah ada tidak ditimpa.
"""

from decimal import Decimal

from django.db import migrations


FAKULTAS_FAI = ('FSIP',)

JENIS_TES_FAI = [
    ('MAPPING_ARAB', 1, 'Mapping Bahasa Arab', '0', '100'),
    ('MKU_ARAB', 2, 'MKU Bahasa Arab', '0', '100'),
    ('CONVERSATION_ARAB', 3, 'Conversation Bahasa Arab', '0', '100'),
    ('TOAFL_PEMBELAJARAN', 4, 'TOAFL Pembelajaran', '310', '677'),
    ('TOAFL_PUBLIC', 5, 'TOAFL Public Test', '310', '677'),
]


def isi_jalur_fai(apps, schema_editor):
    Fakultas = apps.get_model('flex', 'Fakultas')
    JenisTes = apps.get_model('flex', 'JenisTes')

    Fakultas.objects.filter(kode_fakultas__in=FAKULTAS_FAI).update(
        jalur='FAI',
    )
    for kode, semester, nama, nilai_min, nilai_maks in JENIS_TES_FAI:
        JenisTes.objects.get_or_create(
            kode_tes=kode,
            defaults={
                'semester': semester,
                'jalur': 'FAI',
                'nama': nama,
                'nilai_min': Decimal(nilai_min),
                'nilai_maks': Decimal(nilai_maks),
            },
        )


def kosongkan_jalur_fai(apps, schema_editor):
    Fakultas = apps.get_model('flex', 'Fakultas')
    JenisTes = apps.get_model('flex', 'JenisTes')
    Skor = apps.get_model('flex', 'Skor')
    BatchImpor = apps.get_model('flex', 'BatchImpor')

    Fakultas.objects.filter(jalur='FAI').update(jalur='NON_FAI')
    kode_fai = [item[0] for item in JENIS_TES_FAI]
    # Hanya hapus tes FAI yang belum dipakai.
    dipakai = set(
        Skor.objects.filter(kode_tes_id__in=kode_fai).values_list(
            'kode_tes_id',
            flat=True,
        ),
    ) | set(
        BatchImpor.objects.filter(kode_tes_id__in=kode_fai).values_list(
            'kode_tes_id',
            flat=True,
        ),
    )
    JenisTes.objects.filter(kode_tes__in=kode_fai).exclude(
        kode_tes__in=dipakai,
    ).delete()


class Migration(migrations.Migration):

    dependencies = [
        ('flex', '0007_jalur_fai'),
    ]

    operations = [
        migrations.RunPython(isi_jalur_fai, kosongkan_jalur_fai),
    ]
