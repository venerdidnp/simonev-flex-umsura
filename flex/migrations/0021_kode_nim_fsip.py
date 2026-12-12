from django.db import migrations


# Kode NIM Fakultas Studi Islam dan Peradaban (FSIP, jalur FAI / TOAFL),
# beserta prodinya (sebelumnya belum ditetapkan).
# Format NIM: AAAA FF PP NNN (angkatan, kode fakultas, kode prodi, urut).
KODE_NIM_FAKULTAS = {
    'FSIP': '15',
}

# (kode prodi, nama, kode fakultas, kode prodi NIM)
PRODI_FSIP = [
    ('PAI', 'S1 Pendidikan Agama Islam', 'FSIP', '50'),
    ('HKI', 'S1 Hukum Keluarga Islam', 'FSIP', '51'),
    ('SAA', 'S1 Studi Agama-Agama', 'FSIP', '52'),
    ('PBS', 'S1 Perbankan Syariah', 'FSIP', '53'),
    ('PBA', 'S1 Pendidikan Bahasa Arab', 'FSIP', '56'),
]


def isi_kode_nim(apps, schema_editor):
    Fakultas = apps.get_model('flex', 'Fakultas')
    Prodi = apps.get_model('flex', 'Prodi')
    for kode, kode_nim in KODE_NIM_FAKULTAS.items():
        Fakultas.objects.filter(pk=kode).update(kode_nim=kode_nim)
    for kode, nama, kode_fakultas, kode_nim in PRODI_FSIP:
        fakultas = Fakultas.objects.filter(pk=kode_fakultas).first()
        if fakultas is None:
            continue
        # PAI mungkin sudah ada dari data dummy; mahasiswanya tetap terhubung.
        Prodi.objects.update_or_create(
            kode_prodi=kode,
            defaults={
                'nama': nama,
                'kode_fakultas': fakultas,
                'kode_nim': kode_nim,
            },
        )


def kosongkan_kode_nim(apps, schema_editor):
    # Prodi tidak dihapus saat rollback: mungkin sudah punya mahasiswa
    # (relasi CASCADE).
    Fakultas = apps.get_model('flex', 'Fakultas')
    Prodi = apps.get_model('flex', 'Prodi')
    Fakultas.objects.filter(pk__in=KODE_NIM_FAKULTAS).update(kode_nim=None)
    Prodi.objects.filter(
        pk__in=[item[0] for item in PRODI_FSIP],
    ).update(kode_nim=None)


class Migration(migrations.Migration):

    dependencies = [
        ('flex', '0020_kode_nim_fk'),
    ]

    operations = [
        migrations.RunPython(isi_kode_nim, kosongkan_kode_nim),
    ]
