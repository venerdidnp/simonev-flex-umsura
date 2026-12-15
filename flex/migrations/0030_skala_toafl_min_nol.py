"""Tes FAI berskala TOAFL menerima nilai di bawah 310.

Data Pusat Bahasa berisi skor TOAFL di bawah 310 (mis. 240). Skor itu tetap
sah dan masuk kategori Dha'if (Dasar, < 400), jadi batas bawah skala menjadi
0; batas atas tetap 677.
"""

from decimal import Decimal

from django.db import migrations

KODE_TOAFL = ('MAPPING_ARAB', 'TOAFL_PEMBELAJARAN', 'TOAFL_PUBLIC')
MIN_LAMA = Decimal('310')
MIN_BARU = Decimal('0')


def turunkan_min(apps, schema_editor):
    JenisTes = apps.get_model('flex', 'JenisTes')
    JenisTes.objects.filter(
        kode_tes__in=KODE_TOAFL,
        nilai_min=MIN_LAMA,
    ).update(nilai_min=MIN_BARU)


def kembalikan_min(apps, schema_editor):
    JenisTes = apps.get_model('flex', 'JenisTes')
    Skor = apps.get_model('flex', 'Skor')
    if Skor.objects.filter(
        kode_tes_id__in=KODE_TOAFL,
        nilai__lt=MIN_LAMA,
    ).exists():
        raise RuntimeError(
            'Masih ada skor TOAFL di bawah 310; hapus atau ubah dulu sebelum '
            'mengembalikan batas bawah skala ke 310.',
        )
    JenisTes.objects.filter(
        kode_tes__in=KODE_TOAFL,
        nilai_min=MIN_BARU,
    ).update(nilai_min=MIN_LAMA)


class Migration(migrations.Migration):
    dependencies = [
        ('flex', '0029_prodi_d4_tlm'),
    ]

    operations = [
        migrations.RunPython(turunkan_min, kembalikan_min),
    ]
