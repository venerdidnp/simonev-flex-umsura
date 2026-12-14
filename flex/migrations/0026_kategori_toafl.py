"""Level TOAFL (FAI) resmi: Dha'if, Maqbul, Jayyid, Jayyid Jiddan, Mumtaz.

Menggantikan rentang TOAFL sementara dari migrasi 0025. Hasil rekomendasi
FAI yang tersimpan dihitung ulang kategorinya dari rincian.nilai_akhir:
<400 Dha'if, 400-449 Maqbul, 450-499 Jayyid, 500-599 Jayyid Jiddan,
600-677 Mumtaz. Angka disalin (bukan diimpor) supaya migrasi tetap sama
walau default di kode berubah.
"""

from decimal import Decimal, InvalidOperation

from django.db import migrations


TUJUAN_FAI = 'KELULUSAN_FLEX_FAI'
LEVEL = (
    (0, "Dha'if (Dasar)"),
    (400, 'Maqbul (Diterima)'),
    (450, 'Jayyid (Baik)'),
    (500, 'Jayyid Jiddan (Baik Sekali)'),
    (600, 'Mumtaz (Istimewa)'),
)


def _level(nilai):
    hasil = LEVEL[0][1]
    for minimum, nama in LEVEL:
        if nilai >= minimum:
            hasil = nama
    return hasil


def hitung_ulang(apps, schema_editor):
    HasilRekomendasi = apps.get_model('flex', 'HasilRekomendasi')
    for hasil in HasilRekomendasi.objects.filter(tujuan=TUJUAN_FAI):
        rincian = hasil.rincian if isinstance(hasil.rincian, dict) else {}
        mentah = rincian.get('nilai_akhir')
        if mentah in (None, ''):
            continue
        try:
            nilai = Decimal(str(mentah))
        except (InvalidOperation, TypeError, ValueError):
            continue
        level = _level(nilai)
        rincian['kategori'] = level
        hasil.kategori = level
        hasil.rincian = rincian
        hasil.save(update_fields=['kategori', 'rincian'])


class Migration(migrations.Migration):

    dependencies = [
        ('flex', '0025_kategori_level'),
    ]

    operations = [
        migrations.RunPython(hitung_ulang, migrations.RunPython.noop),
    ]
