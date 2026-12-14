"""Kategori Sangat Bagus/Bagus/Cukup diganti level Elementary-Expert.

Hasil rekomendasi yang sudah tersimpan dihitung ulang kategorinya dari
nilai akhir (rincian.nilai_akhir) memakai rentang default jalurnya:
- TOEIC (Non-FAI): <440, 440-604, 605-784, 785-904, 905-990.
- TOAFL (FAI): rentang sementara; diganti level resmi di migrasi 0026.
Aturan lama yang masih memakai nama kategori lama otomatis memakai rentang
default ini sampai admin menyimpan aturan baru (lihat kategori_level()).
Angka di sini disalin, bukan diimpor, supaya migrasi tidak berubah bila
default di kode diubah nanti.
"""

from decimal import Decimal, InvalidOperation

from django.db import migrations


LEVEL = (
    'Elementary',
    'Intermediate',
    'Upper Intermediate',
    'Advanced',
    'Expert',
)
BATAS = {
    'KELULUSAN_FLEX': (0, 440, 605, 785, 905),
    'KELULUSAN_FLEX_FAI': (0, 471, 533, 600, 645),
}


def _level(nilai, batas):
    hasil = LEVEL[0]
    for level, minimum in zip(LEVEL, batas):
        if nilai >= minimum:
            hasil = level
    return hasil


def hitung_ulang(apps, schema_editor):
    HasilRekomendasi = apps.get_model('flex', 'HasilRekomendasi')
    for hasil in HasilRekomendasi.objects.filter(tujuan__in=BATAS):
        rincian = hasil.rincian if isinstance(hasil.rincian, dict) else {}
        try:
            nilai = Decimal(str(rincian.get('nilai_akhir')))
        except (InvalidOperation, TypeError, ValueError):
            nilai = None
        if rincian.get('nilai_akhir') in (None, '') or nilai is None:
            if hasil.kategori is not None:
                hasil.kategori = None
                hasil.save(update_fields=['kategori'])
            continue
        level = _level(nilai, BATAS[hasil.tujuan])
        rincian['kategori'] = level
        hasil.kategori = level
        hasil.rincian = rincian
        hasil.save(update_fields=['kategori', 'rincian'])


class Migration(migrations.Migration):

    dependencies = [
        ('flex', '0024_toeic_public_test'),
    ]

    operations = [
        migrations.RunPython(hitung_ulang, migrations.RunPython.noop),
    ]
