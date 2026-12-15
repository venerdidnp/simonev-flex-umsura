"""Prodi D4 Teknologi Laboratorium Medis (FIK), kode NIM 06 67.

NIM D4 TLM memakai kode fakultas D3/D4 FIK (06) dan kode prodi 67, mis.
2026 06 67 001. Sebelumnya kode ini belum terdaftar sehingga impor menolak
mahasiswanya ("Kode prodi 67 pada NIM belum terdaftar").
"""

from django.db import migrations


KODE = 'D4TLM'
NAMA = 'D4 Teknologi Laboratorium Medis'


def tambah(apps, schema_editor):
    Fakultas = apps.get_model('flex', 'Fakultas')
    Prodi = apps.get_model('flex', 'Prodi')
    fakultas = Fakultas.objects.filter(pk='FIK').first()
    if fakultas is None:
        return
    Prodi.objects.update_or_create(
        kode_prodi=KODE,
        defaults={
            'nama': NAMA,
            'kode_fakultas': fakultas,
            'kode_nim_fakultas': '06',
            'kode_nim': '67',
        },
    )


def hapus(apps, schema_editor):
    # Hanya dihapus bila belum dipakai mahasiswa/dosen (relasi PROTECT).
    Prodi = apps.get_model('flex', 'Prodi')
    Mahasiswa = apps.get_model('flex', 'Mahasiswa')
    Dosen = apps.get_model('flex', 'Dosen')
    if Mahasiswa.objects.filter(kode_prodi_id=KODE).exists() or Dosen.objects.filter(
        kode_prodi_id=KODE,
    ).exists():
        Prodi.objects.filter(pk=KODE).update(kode_nim=None, kode_nim_fakultas=None)
        return
    Prodi.objects.filter(pk=KODE).delete()


class Migration(migrations.Migration):

    dependencies = [
        ('flex', '0028_skala_mapping_arab'),
    ]

    operations = [
        migrations.RunPython(tambah, hapus),
    ]
