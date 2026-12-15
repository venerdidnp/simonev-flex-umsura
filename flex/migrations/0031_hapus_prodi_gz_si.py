"""Hapus prodi Gizi (FIK) dan Sistem Informasi (FT) yang tidak ada di UMSurabaya.

Keduanya sisa data lama: tanpa kode NIM, tanpa mahasiswa, tanpa dosen. Hanya
dihapus bila memang belum dipakai; reverse membuatnya kembali.
"""

from django.db import migrations

PRODI = {
    'GZ': ('Gizi', 'FIK'),
    'SI': ('Sistem Informasi', 'FT'),
}


def hapus(apps, schema_editor):
    Prodi = apps.get_model('flex', 'Prodi')
    Mahasiswa = apps.get_model('flex', 'Mahasiswa')
    Dosen = apps.get_model('flex', 'Dosen')
    for kode, (nama, _) in PRODI.items():
        prodi = Prodi.objects.filter(pk=kode, nama=nama).first()
        if prodi is None:
            continue
        if (
            Mahasiswa.objects.filter(kode_prodi=prodi).exists()
            or Dosen.objects.filter(kode_prodi=prodi).exists()
        ):
            raise RuntimeError(
                f'Prodi {kode} ({nama}) masih dipakai mahasiswa/dosen; '
                'pindahkan dulu sebelum dihapus.',
            )
        prodi.delete()


def kembalikan(apps, schema_editor):
    Prodi = apps.get_model('flex', 'Prodi')
    for kode, (nama, fakultas) in PRODI.items():
        Prodi.objects.get_or_create(
            pk=kode,
            defaults={'nama': nama, 'kode_fakultas_id': fakultas},
        )


class Migration(migrations.Migration):
    dependencies = [
        ('flex', '0030_skala_toafl_min_nol'),
    ]

    operations = [
        migrations.RunPython(hapus, kembalikan),
    ]
