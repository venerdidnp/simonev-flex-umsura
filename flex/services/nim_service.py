"""Membaca struktur NIM UMSURA.

Format NIM (11 digit): AAAA FF PP NNN
  AAAA = angkatan        (mis. 2024)
  FF   = kode fakultas   (mis. 13 = Fakultas Teknik)
  PP   = kode prodi      (mis. 37 = S1 Informatika, unik per fakultas)
  NNN  = nomor urut      (mis. 023)
"""

import re

from django.conf import settings
from django.utils import timezone

from flex.models import Fakultas, Prodi


NIM_PATTERN = re.compile(r'^\d{11}$')


def parse_nim(nim):
    """Pecah NIM menjadi bagian-bagiannya, atau None jika formatnya salah."""
    nim = str(nim or '').strip()
    if not NIM_PATTERN.match(nim):
        return None
    return {
        'angkatan': int(nim[0:4]),
        'kode_fakultas': nim[4:6],
        'kode_prodi': nim[6:8],
        'nomor': nim[8:11],
    }


def angkatan_range():
    """Rentang angkatan yang boleh didaftarkan (sama dengan filter)."""
    return settings.FLEX_ANGKATAN_AWAL, timezone.localdate().year


class NimResolver:
    """Mencocokkan NIM dengan fakultas dan prodi di database.

    Data kode NIM dimuat sekali, jadi aman dipakai untuk ribuan baris impor.
    """

    def __init__(self):
        self.fakultas_by_kode = {
            fakultas.kode_nim: fakultas
            for fakultas in Fakultas.objects.exclude(kode_nim__isnull=True)
            .exclude(kode_nim='')
        }
        self.prodi_by_kode = {
            (prodi.kode_fakultas_id, prodi.kode_nim): prodi
            for prodi in Prodi.objects.select_related('kode_fakultas')
            .exclude(kode_nim__isnull=True)
            .exclude(kode_nim='')
        }
        self.angkatan_awal, self.angkatan_akhir = angkatan_range()

    def resolve(self, nim):
        """Kembalikan (info, alasan). Tepat salah satunya None.

        info berisi prodi (objek Prodi) dan angkatan untuk mahasiswa baru.
        """
        parts = parse_nim(nim)
        if parts is None:
            return None, 'NIM harus 11 digit angka'

        angkatan = parts['angkatan']
        if not (self.angkatan_awal <= angkatan <= self.angkatan_akhir):
            return None, (
                f'Angkatan {angkatan} pada NIM di luar periode Program FLEX '
                f'({self.angkatan_awal}–{self.angkatan_akhir})'
            )

        fakultas = self.fakultas_by_kode.get(parts['kode_fakultas'])
        if fakultas is None:
            return None, (
                f"Kode fakultas {parts['kode_fakultas']} pada NIM "
                'belum terdaftar'
            )

        prodi = self.prodi_by_kode.get(
            (fakultas.kode_fakultas, parts['kode_prodi']),
        )
        if prodi is None:
            return None, (
                f"Kode prodi {parts['kode_prodi']} pada NIM belum terdaftar "
                f'di {fakultas.nama}'
            )

        return {'prodi': prodi, 'angkatan': angkatan}, None
