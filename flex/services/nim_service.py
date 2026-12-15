"""Membaca struktur NIM UMSURA.

Format NIM: AAAA FF PP NNN (11 digit) atau AAAA FFF PP NNN (12 digit)
  AAAA = angkatan        (mis. 2024)
  FF   = kode fakultas   (mis. 13 = Fakultas Teknik). Umumnya 2 digit; FKG
         memakai 3 digit (110), sehingga NIM-nya 12 digit, mis.
         2025 110 90 020. Satu fakultas bisa punya lebih dari satu kode,
         mis. FIK: 16 untuk S1, 06 untuk D3/D4 (Prodi.kode_nim_fakultas).
  PP   = kode prodi      (mis. 37 = S1 Informatika). Selalu 2 digit tepat
         sebelum nomor urut. Unik bersama FF: FIK 06 60 = D3 Keperawatan,
         FIK 16 60 = S1 Keperawatan.
  NNN  = nomor urut      (mis. 023), selalu 3 digit terakhir.

Panjang NIM menentukan panjang FF, jadi kode 2 dan 3 digit tidak bisa
tertukar: NIM 11 digit hanya cocok dengan kode fakultas 2 digit.
"""

import logging
import re

from django.conf import settings
from django.utils import timezone

from flex.models import Fakultas, Prodi


logger = logging.getLogger(__name__)

NIM_PATTERN = re.compile(r'^\d{11,12}$')
PESAN_FORMAT_NIM = 'NIM harus 11 digit angka (12 digit untuk FKG)'


def parse_nim(nim):
    """Pecah NIM menjadi bagian-bagiannya, atau None jika formatnya salah."""
    nim = str(nim or '').strip()
    if not NIM_PATTERN.match(nim):
        return None
    return {
        'angkatan': int(nim[0:4]),
        'kode_fakultas': nim[4:-5],
        'kode_prodi': nim[-5:-3],
        'nomor': nim[-3:],
    }


def angkatan_range():
    """Rentang angkatan yang boleh didaftarkan (sama dengan filter)."""
    return settings.FLEX_ANGKATAN_AWAL, timezone.localdate().year


class NimResolver:
    """Mencocokkan NIM dengan fakultas dan prodi di database.

    Data kode NIM dimuat sekali, jadi aman dipakai untuk ribuan baris impor.
    """

    def __init__(self):
        # Kode FF -> fakultas (kode utama fakultas dan kode khusus prodi).
        self.fakultas_by_kode = {
            fakultas.kode_nim: fakultas
            for fakultas in Fakultas.objects.exclude(kode_nim__isnull=True)
            .exclude(kode_nim='')
        }
        # (FF, PP) -> prodi.
        self.prodi_by_kode = {}
        for prodi in (
            Prodi.objects.select_related('kode_fakultas')
            .exclude(kode_nim__isnull=True)
            .exclude(kode_nim='')
        ):
            kode_fakultas = prodi.kode_nim_fakultas_efektif
            if not kode_fakultas:
                continue
            self.fakultas_by_kode.setdefault(kode_fakultas, prodi.kode_fakultas)
            key = (kode_fakultas, prodi.kode_nim)
            if key in self.prodi_by_kode:
                # Data kode NIM bentrok: jangan menebak prodinya.
                logger.warning(
                    'Kode NIM %s%s dipakai dua prodi: %s dan %s',
                    *key,
                    self.prodi_by_kode[key],
                    prodi.kode_prodi,
                )
                self.prodi_by_kode[key] = None
                continue
            self.prodi_by_kode[key] = prodi
        self.angkatan_awal, self.angkatan_akhir = angkatan_range()

    def resolve(self, nim):
        """Kembalikan (info, alasan). Tepat salah satunya None.

        info berisi prodi (objek Prodi) dan angkatan untuk mahasiswa baru.
        """
        parts = parse_nim(nim)
        if parts is None:
            return None, PESAN_FORMAT_NIM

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

        key = (parts['kode_fakultas'], parts['kode_prodi'])
        if key in self.prodi_by_kode and self.prodi_by_kode[key] is None:
            return None, (
                f"Kode {parts['kode_fakultas']}{parts['kode_prodi']} pada NIM "
                'dipakai lebih dari satu prodi; hubungi admin sistem'
            )
        prodi = self.prodi_by_kode.get(key)
        if prodi is None:
            return None, (
                f"Kode prodi {parts['kode_prodi']} pada NIM belum terdaftar "
                f"di {fakultas.nama} (kode {parts['kode_fakultas']})"
            )

        return {'prodi': prodi, 'angkatan': angkatan}, None
