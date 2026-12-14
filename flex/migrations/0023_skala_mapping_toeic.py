"""Mapping S1 (jalur Non-FAI) memakai skala TOEIC 10-990, sama dengan S4/S5.

Mapping adalah pre-test TOEIC, jadi skalanya disamakan dengan TOEIC
Pembelajaran (S4) dan TOEIC Internasional (S5). Dengan skala yang sama,
peningkatan skor otomatis dihitung dari S1 ke S5.

Nilai Mapping yang sudah tersimpan berskala 0-100 dan tidak bisa dikonversi
tanpa rumus resmi. Karena itu migrasi berhenti bila sudah ada nilai Mapping:
hapus atau impor ulang nilainya dengan skala TOEIC dulu.
"""

from decimal import Decimal

from django.db import migrations


KODE_MAPPING = 'MAPPING'


def _pastikan_belum_ada_nilai(apps, skala_tujuan):
    Skor = apps.get_model('flex', 'Skor')
    jumlah = Skor.objects.filter(kode_tes_id=KODE_MAPPING).count()
    if jumlah:
        raise RuntimeError(
            f'Ada {jumlah} nilai Mapping tersimpan. Skala Mapping tidak '
            f'diubah ke {skala_tujuan} karena nilai lama akan salah dibaca. '
            'Hapus atau impor ulang nilai Mapping dengan skala baru, lalu '
            'jalankan migrasi lagi.',
        )


def ke_skala_toeic(apps, schema_editor):
    JenisTes = apps.get_model('flex', 'JenisTes')
    _pastikan_belum_ada_nilai(apps, '10-990')
    JenisTes.objects.filter(kode_tes=KODE_MAPPING).update(
        nilai_min=Decimal('10'),
        nilai_maks=Decimal('990'),
    )


def ke_skala_100(apps, schema_editor):
    JenisTes = apps.get_model('flex', 'JenisTes')
    _pastikan_belum_ada_nilai(apps, '0-100')
    JenisTes.objects.filter(kode_tes=KODE_MAPPING).update(
        nilai_min=Decimal('0'),
        nilai_maks=Decimal('100'),
    )


class Migration(migrations.Migration):

    dependencies = [
        ('flex', '0022_nim_12_digit_fkg'),
    ]

    operations = [
        migrations.RunPython(ke_skala_toeic, ke_skala_100),
    ]
