"""Mapping Bahasa Arab (S1 FAI) memakai skala TOAFL 310-677, bukan 0-100.

Laporan Pusat Bahasa (sheet FSIP) mencatat Mapping Arab dengan skala TOAFL
("Lulus 400-677, Tidak Lulus 310-399"). Nilai minimal rekomendasinya ikut
berubah dari 85 (skala 0-100) menjadi 400 (default di rekomendasi_service;
aturan yang sudah menyimpan minimal di bawah 310 ikut disesuaikan).
"""

from decimal import Decimal

from django.db import migrations


SKALA_BARU = (Decimal('310'), Decimal('677'))
SKALA_LAMA = (Decimal('0'), Decimal('100'))
MINIMAL_BARU = 400


def _ubah_skala(apps, skala, minimal_baru):
    JenisTes = apps.get_model('flex', 'JenisTes')
    Skor = apps.get_model('flex', 'Skor')
    AturanRekomendasi = apps.get_model('flex', 'AturanRekomendasi')
    nilai_min, nilai_maks = skala

    di_luar = Skor.objects.filter(kode_tes_id='MAPPING_ARAB').exclude(
        nilai__gte=nilai_min,
        nilai__lte=nilai_maks,
    )
    if di_luar.exists():
        raise RuntimeError(
            f'Ada {di_luar.count()} nilai Mapping Bahasa Arab di luar skala '
            f'{nilai_min}-{nilai_maks}. Hapus atau perbaiki dulu nilainya.',
        )
    JenisTes.objects.filter(kode_tes='MAPPING_ARAB').update(
        nilai_min=nilai_min,
        nilai_maks=nilai_maks,
    )

    for aturan in AturanRekomendasi.objects.filter(tujuan='KELULUSAN_FLEX_FAI'):
        minimal = (aturan.parameter or {}).get('nilai_min_kegiatan') or {}
        lama = minimal.get('MAPPING_ARAB')
        if lama is None:
            continue
        if not (nilai_min <= Decimal(str(lama)) <= nilai_maks):
            minimal['MAPPING_ARAB'] = minimal_baru
            aturan.parameter['nilai_min_kegiatan'] = minimal
            aturan.save(update_fields=['parameter'])


def maju(apps, schema_editor):
    _ubah_skala(apps, SKALA_BARU, MINIMAL_BARU)


def mundur(apps, schema_editor):
    _ubah_skala(apps, SKALA_LAMA, 85)


class Migration(migrations.Migration):

    dependencies = [
        ('flex', '0027_dosen_prodi'),
    ]

    operations = [
        migrations.RunPython(maju, mundur),
    ]
