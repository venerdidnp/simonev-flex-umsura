"""Impor gabungan: satu file Excel berisi beberapa kolom nilai
(S1-S4 dan Public Test).

Kolom tes dikenali dari judulnya (S1..S4, "Semester 1", "Public Test",
nama atau kode tes; "S5" tetap diterima untuk Public Test), lalu dipetakan
ke jenis tes sesuai jalur mahasiswa (Non-FSIP / FSIP). File boleh berisi
semua kolom atau hanya satu. Tidak ada tes ulang (kolom "Tes 2" ditolak).

Laporan Pusat Bahasa (Skor Listening, Skor Reading, Total) juga bisa
langsung diunggah: admin memilih kegiatan untuk kolom "Total", dan Total 0
dianggap tidak hadir. Untuk tes berskala TOEIC Non-FSIP (S1, S4, Public
Test) kolom Listening dan Reading ikut disimpan dan nilainya dihitung
sistem (Listening + Reading); Total di file yang berbeda ditandai. Nilai
lama yang totalnya sama otomatis dilengkapi komponennya. Hanya sheet yang
aktif (terbuka saat file disimpan) yang dibaca, satu sheet per unggahan.

Setiap sel dibandingkan dengan data di sistem:
  BARU     belum ada di sistem          -> disimpan
  SAMA     sama dengan di sistem        -> dilewati
  BERUBAH  berbeda dengan di sistem     -> diterapkan hanya jika disetujui
  DITOLAK  data tidak valid             -> tidak disimpan
  KOSONG   sel kosong                   -> dilewati (nilai lama tetap)
"""

import re
import time
from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal
from io import BytesIO
from pathlib import Path

from django.conf import settings
from django.db import IntegrityError, transaction
from django.utils import timezone
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

from flex.models import (
    BatchImpor,
    Jalur,
    JenisTes,
    LogAudit,
    Mahasiswa,
    PerubahanSkorImpor,
    Peserta,
    Skor,
)
from flex.services import komponen_skor
from flex.services.audit_logger import log_action
from flex.services.errors import APIError
from flex.services.komponen_skor import (
    baca_komponen,
    label_komponen,
    pakai_komponen,
    total_komponen,
)
from flex.services.impor_service import (
    _delete_preview_files,
    _load_preview,
    _new_student,
    _normalize_name,
    _normalize_nim,
    _parse_nilai,
    _paths_for_token,
    _save_upload,
    _token,
    _write_metadata,
    serialize_batch,
)
from flex.services.nim_service import (
    NIM_PATTERN,
    PESAN_FORMAT_NIM,
    NimResolver,
)
from flex.services.periode_service import (
    HEADER_TANGGAL,
    info_tanggal,
    parse_tanggal,
)
from flex.services.percobaan_service import (
    PESAN_SEKALI,
    aturan_kelulusan,
    refresh_dipakai,
)
from flex.services.utils import (
    LABEL_PUBLIC_TEST,
    SEMESTER_PUBLIC_TEST,
    format_decimal,
    semester_label,
)


MODE = 'gabungan'

BARU = 'BARU'
SAMA = 'SAMA'
BERUBAH = 'BERUBAH'
DITOLAK = 'DITOLAK'
KOSONG = 'KOSONG'

# Isi sel yang dianggap kosong (belum ada nilai).
TEKS_KOSONG = {'', '-', '--', '–', '—'}
HEADER_NIM = {'nim', 'no nim', 'nomor induk mahasiswa'}
HEADER_NAMA = {'nama', 'nama mahasiswa'}
# Prodi di file hanya ditampilkan untuk membantu mengecek NIM salah ketik;
# prodi mahasiswa tetap ditentukan dari NIM.
HEADER_PRODI = {'prodi', 'program studi', 'nama prodi'}
# Batas koreksi NIM yang boleh dikirim dari pratinjau.
MAKS_KOREKSI = 5000
# Kolom nilai akhir di laporan Pusat Bahasa; dipetakan ke kegiatan yang
# dipilih admin.
# ("Nilai Total" / "Nilai Akhir" jadi "total" / "akhir" setelah awalan "nilai" dibuang.)
# "Nilai" juga diterima (format template lama per jenis tes).
HEADER_TOTAL = {'total', 'total skor', 'skor total', 'akhir', 'nilai'}
# Komponen tes berskala TOEIC (setelah awalan "nilai" dibuang).
HEADER_LISTENING = {'listening', 'skor listening', 'listening score', 'score listening'}
HEADER_READING = {'reading', 'skor reading', 'reading score', 'score reading'}
# Kata di nama file/sheet yang menandai kegiatan, untuk peringatan bila
# kegiatan yang dipilih berbeda (mis. file Conversation dipilih S2 MKU).
KATA_KEGIATAN = {
    1: ('mapping',),
    2: ('mku',),
    3: ('conversation', 'percakapan'),
    4: ('pembelajaran',),
    5: ('public test', 'publik test', 'public tes', 'publictest'),
}
TES_2 = re.compile(r'\s+(?:tes\s*(?:ke\s*)?2|ulang|remedial|percobaan\s*2)$')
TES_1 = re.compile(r'\s+(?:tes\s*(?:ke\s*)?1|percobaan\s*1)$')
# Batas jumlah kunci perubahan yang boleh dikirim saat konfirmasi.
MAKS_TERAPKAN = 50000
# Detail perubahan yang ditulis di satu entri log audit.
MAKS_DETAIL_LOG = 300
DUA_DESIMAL = Decimal('0.01')


class _Konflik(Exception):
    """Skor di database berubah antara pratinjau dan konfirmasi."""


def _norm_header(value):
    text = str(value if value is not None else '').strip().lower()
    text = re.sub(r'[\s_\-–—()\[\].:/]+', ' ', text)
    return text.strip()


def _angka(value):
    """Decimal tanpa nol di belakang: 100.00 -> 100, 2.50 -> 2.5."""
    return f'{Decimal(value).normalize():f}'


def _label_kolom(semester, percobaan):
    return semester_label(semester) + (' Tes 2' if percobaan > 1 else '')


def kunci(nim, kode_tes, percobaan):
    return f'{nim}|{kode_tes}|{percobaan}'


def _referensi():
    """Jenis tes per (jalur, semester), alias judul kolom, aturan lulus."""
    jenis_by = {}
    alias = {}
    for jenis in JenisTes.objects.all():
        jenis_by[(jenis.jalur, jenis.semester)] = jenis
        alias[_norm_header(jenis.nama)] = jenis.semester
        alias[_norm_header(jenis.kode_tes)] = jenis.semester
    # "Public Test" (dan nama lama "TOEIC Internasional") = tes kelulusan.
    for judul in (LABEL_PUBLIC_TEST, 'TOEIC Internasional'):
        alias[_norm_header(judul)] = SEMESTER_PUBLIC_TEST
    lulus = {}
    for jalur in Jalur.values:
        kode_tes, batas = aturan_kelulusan(jalur)
        lulus[jalur] = (kode_tes, batas)
    semester_lulus = {
        jenis.semester
        for jenis in jenis_by.values()
        if lulus.get(jenis.jalur, (None,))[0] == jenis.kode_tes
    }
    return jenis_by, alias, lulus, semester_lulus


class _SheetDilewati(Exception):
    """Sheet bukan daftar skor (dilewati, tidak menggagalkan impor)."""


def _kolom_tes(
    header_cells,
    alias,
    semester_valid,
    semester_lulus,
    kegiatan_total=None,
):
    """Kenali kolom NIM, Nama, dan kolom nilai dari baris judul.

    Kolom "Total" dibaca sebagai nilai kegiatan_total (laporan Pusat Bahasa:
    Skor Listening, Skor Reading, Total). Kolom Listening dan Reading dibaca
    sebagai komponen (dipakai untuk tes berskala TOEIC Non-FSIP); tanpa
    kolom Total, keduanya cukup. Kolom nilai lain (S1, Mapping, dst.)
    diabaikan.
    """
    nim_col = None
    nama_col = None
    tanggal_col = None
    prodi_col = None
    kolom = []
    diabaikan = []
    dipakai = {}
    ada_total = False
    komponen = {'listening': None, 'reading': None}
    judul_komponen = {}
    for index, cell in enumerate(header_cells):
        judul = str(cell.value).strip() if cell.value is not None else ''
        h = _norm_header(judul)
        if not h:
            continue
        if h in HEADER_NIM and nim_col is None:
            nim_col = index
            continue
        if h in HEADER_NAMA and nama_col is None:
            nama_col = index
            continue
        if h in HEADER_TANGGAL and tanggal_col is None:
            tanggal_col = index
            continue
        if h in HEADER_PRODI and prodi_col is None:
            prodi_col = index
            continue

        percobaan = 1
        cocok = TES_2.search(h)
        if cocok:
            percobaan = 2
            h = h[:cocok.start()].strip()
        else:
            cocok = TES_1.search(h)
            if cocok:
                h = h[:cocok.start()].strip()
        if h.startswith('nilai '):
            h = h[len('nilai '):]

        bagian = (
            'listening' if h in HEADER_LISTENING
            else 'reading' if h in HEADER_READING
            else None
        )
        if bagian is not None and percobaan == 1:
            if komponen[bagian] is None:
                komponen[bagian] = index
                judul_komponen[bagian] = judul
            else:
                diabaikan.append(judul)
            continue

        total = h in HEADER_TOTAL
        if total:
            ada_total = True
            if kegiatan_total is None or 'total' in {k.get('jenis') for k in kolom}:
                diabaikan.append(judul)
                continue
            semester = kegiatan_total
        else:
            # Hanya kolom Total yang dipakai; kolom lain diabaikan.
            diabaikan.append(judul)
            continue
        if semester is None or semester not in semester_valid:
            diabaikan.append(judul)
            continue
        if percobaan > 1:
            raise APIError(
                (
                    f'Kolom "{judul}": {PESAN_SEKALI} Hapus kolom ini '
                    'lalu unggah ulang.'
                ),
                400,
            )
        key = (semester, percobaan)
        if key in dipakai:
            raise APIError(
                (
                    f'Kolom {_label_kolom(*key)} muncul dua kali: '
                    f'"{dipakai[key]}" dan "{judul}".'
                ),
                400,
            )
        dipakai[key] = judul
        kolom.append(
            {
                'index': index,
                'judul': judul,
                'semester': semester,
                'percobaan': percobaan,
                'kolom': _label_kolom(semester, percobaan),
                # Kolom Total: nilai 0 = tidak hadir (komponen kosong).
                'jenis': 'total' if total else 'tes',
            },
        )

    lengkap = all(index is not None for index in komponen.values())
    if not lengkap:
        # Satu komponen saja tidak bisa dihitung: abaikan.
        for bagian, index in komponen.items():
            if index is not None:
                diabaikan.append(judul_komponen[bagian])
        komponen = {'listening': None, 'reading': None}

    if nim_col is None:
        raise _SheetDilewati('tidak ada kolom NIM di baris pertama')
    if not ada_total and lengkap and kegiatan_total in semester_valid:
        # Hanya Listening + Reading: Total dihitung dari komponen.
        ada_total = True
        kolom.append(
            {
                'index': None,
                'judul': (
                    f"{judul_komponen['listening']} + "
                    f"{judul_komponen['reading']}"
                ),
                'semester': kegiatan_total,
                'percobaan': 1,
                'kolom': _label_kolom(kegiatan_total, 1),
                'jenis': 'total',
            },
        )
    if not ada_total:
        raise _SheetDilewati('tidak ada kolom Total di baris pertama')
    kolom.sort(key=lambda item: (item['semester'], item['percobaan']))
    return (
        nim_col,
        nama_col,
        tanggal_col,
        kolom,
        diabaikan,
        ada_total,
        prodi_col,
        komponen,
    )


def _baca_nilai(value):
    """Kembalikan (Decimal, None), (None, None) untuk kosong, atau alasan."""
    if value is None:
        return None, None
    if isinstance(value, str) and value.strip() in TEKS_KOSONG:
        return None, None
    if isinstance(value, str):
        value = value.strip().replace(',', '.')
    nilai = _parse_nilai(value)
    if nilai is None or not nilai.is_finite():
        return None, 'Nilai harus berupa angka'
    return nilai.quantize(DUA_DESIMAL, rounding=ROUND_HALF_UP), None


def _teks_prodi(value):
    text = ' '.join(str(value).split()) if value is not None else ''
    return text[:100] or None


def kunci_baris(sheet, baris):
    """Kunci baris di file untuk koreksi NIM (sheet + nomor baris)."""
    return f'{sheet}|{baris}'


def _terapkan_koreksi(raw_rows, koreksi):
    """Ganti NIM salah ketik dengan NIM yang dibetulkan admin."""
    if not koreksi:
        return
    for raw in raw_rows:
        nim_baru = koreksi.get(kunci_baris(raw['sheet'], raw['baris']))
        if nim_baru is None or nim_baru == raw['nim']:
            continue
        raw['nim_file'] = raw['nim']
        raw['nim'] = nim_baru


def _teks_sel(value):
    if value is None:
        return None
    text = str(value).strip()
    return text[:20] if text else None


def _baca_baris(
    worksheet,
    sheet,
    nim_col,
    nama_col,
    tanggal_col,
    kolom,
    urutan,
    prodi_col=None,
    komponen=None,
):
    """Baris data satu sheet; sel disejajarkan dengan urutan kolom gabungan."""
    raw_rows = []
    komponen = komponen or {'listening': None, 'reading': None}
    max_col = max(
        [nim_col, nama_col or 0, tanggal_col or 0, prodi_col or 0]
        + [k['index'] for k in kolom if k['index'] is not None]
        + [index for index in komponen.values() if index is not None],
    )
    per_kunci = {(k['semester'], k['percobaan']): k for k in kolom}
    for row_number, row in enumerate(
        worksheet.iter_rows(min_row=2, values_only=True),
        start=2,
    ):
        values = list(row)
        while len(values) <= max_col:
            values.append(None)
        # Baris judul yang diulang per blok prodi (NIM, NAMA, ...) dilewati.
        if _norm_header(values[nim_col]) in HEADER_NIM:
            continue
        raw_nim = _normalize_nim(values[nim_col])
        raw_nama = _normalize_name(values[nama_col]) if nama_col is not None else ''
        sel = []
        total = []
        for key in urutan:
            k = per_kunci.get(key)
            sel.append(
                values[k['index']] if k and k['index'] is not None else None,
            )
            total.append(bool(k and k['jenis'] == 'total'))
        tanggal = values[tanggal_col] if tanggal_col is not None else None
        nilai_komponen = {
            bagian: values[index] if index is not None else None
            for bagian, index in komponen.items()
        }
        if raw_nim == '' and raw_nama == '' and all(
            v is None or str(v).strip() == ''
            for v in sel + list(nilai_komponen.values())
        ):
            continue
        raw_rows.append(
            {
                'baris': row_number,
                'sheet': sheet,
                'nim': raw_nim,
                'nama': raw_nama,
                'sel': sel,
                'total': total,
                'listening': nilai_komponen['listening'],
                'reading': nilai_komponen['reading'],
                'tanggal': tanggal,
                'prodi_file': (
                    _teks_prodi(values[prodi_col]) if prodi_col is not None else None
                ),
            },
        )
    return raw_rows


def _baca_file(workbook, kegiatan_total, alias, semester_valid, semester_lulus):
    """Baca sheet yang aktif saja (sheet yang terbuka saat file disimpan).

    File laporan berisi banyak sheet (jadwal, rekap, grafik, per fakultas);
    admin membuka sheet yang mau diimpor, menyimpan, lalu mengunggah.
    """
    dibaca = []
    sheet_info = []
    ada_total = False
    aktif = workbook.active
    for worksheet in [aktif] if aktif is not None else []:
        try:
            header_cells = next(worksheet.iter_rows(min_row=1, max_row=1))
        except StopIteration:
            sheet_info.append(
                {
                    'nama': worksheet.title,
                    'dibaca': False,
                    'baris': 0,
                    'alasan': 'sheet kosong',
                },
            )
            continue
        try:
            hasil = _kolom_tes(
                header_cells,
                alias,
                semester_valid,
                semester_lulus,
                kegiatan_total,
            )
        except _SheetDilewati as alasan:
            sheet_info.append(
                {
                    'nama': worksheet.title,
                    'dibaca': False,
                    'baris': 0,
                    'alasan': str(alasan),
                },
            )
            continue
        except APIError as error:
            raise APIError(
                f'Sheet "{worksheet.title}": {error.detail}',
                400,
            ) from error
        ada_total = ada_total or hasil[5]
        dibaca.append((worksheet, hasil))

    if not dibaca:
        nama_aktif = aktif.title if aktif is not None else '-'
        alasan = sheet_info[0]['alasan'] if sheet_info else 'sheet kosong'
        raise APIError(
            (
                f'Sheet aktif "{nama_aktif}" bukan daftar skor ({alasan}). '
                'Buka sheet yang mau diimpor di Excel, simpan, lalu unggah '
                'ulang. Baris pertama sheet harus berisi judul kolom NIM, '
                'Nama, dan Total.'
            ),
            400,
        )

    # Kolom nilai sheet ini, urut S1..Public Test.
    gabungan = {}
    diabaikan = []
    ada_tanggal = False
    for _, (_, _, tanggal_col, kolom, abaikan, _, _, _) in dibaca:
        ada_tanggal = ada_tanggal or tanggal_col is not None
        for judul in abaikan:
            if judul not in diabaikan:
                diabaikan.append(judul)
        for k in kolom:
            key = (k['semester'], k['percobaan'])
            item = gabungan.setdefault(key, {**k, 'judul_list': []})
            if k['judul'] not in item['judul_list']:
                item['judul_list'].append(k['judul'])
    urutan = sorted(gabungan)
    kolom_gabungan = [
        {**gabungan[key], 'judul': ' / '.join(gabungan[key]['judul_list'])}
        for key in urutan
    ]

    raw_rows = []
    ada_komponen = False
    for worksheet, hasil in dibaca:
        nim_col, nama_col, tanggal_col, kolom, _, _, prodi_col, komponen = hasil
        ada_komponen = ada_komponen or komponen['listening'] is not None
        rows = _baca_baris(
            worksheet,
            worksheet.title,
            nim_col,
            nama_col,
            tanggal_col,
            kolom,
            urutan,
            prodi_col,
            komponen,
        )
        sheet_info.append(
            {
                'nama': worksheet.title,
                'dibaca': True,
                'baris': len(rows),
                'alasan': None,
            },
        )
        raw_rows.extend(rows)
        if len(raw_rows) > settings.FLEX_IMPORT_MAX_ROWS:
            raise APIError(
                (
                    'Jumlah baris melebihi batas maksimal '
                    f'{settings.FLEX_IMPORT_MAX_ROWS} baris.'
                ),
                400,
            )
    if not raw_rows:
        raise APIError('File tidak berisi data mahasiswa.', 400)
    urut_sheet = {ws.title: i for i, ws in enumerate(workbook.worksheets)}
    sheet_info.sort(key=lambda item: urut_sheet.get(item['nama'], 0))
    return (
        kolom_gabungan,
        diabaikan,
        ada_tanggal,
        raw_rows,
        sheet_info,
        ada_komponen,
    )


def _prodi_nim(resolver, nim, mahasiswa, info_baru):
    """Nama prodi menurut NIM (terdaftar, atau dari kode prodi di NIM)."""
    if mahasiswa is not None:
        return mahasiswa.kode_prodi.nama
    if info_baru is not None:
        return info_baru['prodi'].nama
    if not NIM_PATTERN.match(nim or ''):
        return None
    info, _ = resolver.resolve(nim)
    return info['prodi'].nama if info else None


def _skor_sistem(nims):
    """{(nim, kode_tes, percobaan): (id_skor, nilai, tanggal_tes, (L, R))}."""
    result = {}
    rows = Skor.objects.filter(nim_id__in=nims).values_list(
        'id_skor',
        'nim_id',
        'kode_tes_id',
        'percobaan',
        'nilai',
        'tanggal_tes',
        'listening',
        'reading',
    )
    for id_skor, nim, kode_tes, percobaan, nilai, tanggal, lis, rea in rows:
        result[(nim, kode_tes, percobaan)] = (id_skor, nilai, tanggal, (lis, rea))
    return result


def _validasi(
    file_path,
    terapkan=None,
    tanggal_tes=None,
    kegiatan_total=None,
    koreksi=None,
):
    """Baca dan bandingkan isi file dengan data di sistem.

    terapkan: kumpulan kunci sel BERUBAH yang disetujui admin, atau None
    (pratinjau: anggap semua perubahan akan diterapkan).
    tanggal_tes: tanggal Public Test untuk nilai Public Test baru; kolom
    "Tanggal Tes" di file (jika ada) mengalahkannya per baris.
    kegiatan_total: semester untuk kolom "Total" (laporan Pusat Bahasa).
    koreksi: {kunci_baris: NIM benar} untuk NIM yang salah ketik di file.
    """
    try:
        workbook = load_workbook(
            file_path,
            read_only=True,
            data_only=True,
            keep_links=False,
        )
    except Exception as error:
        raise APIError('Berkas Excel tidak valid.', 400) from error

    try:
        jenis_by, alias, lulus, semester_lulus = _referensi()
        semester_valid = {semester for _, semester in jenis_by}
        if kegiatan_total not in semester_valid:
            raise APIError(
                'Pilih kegiatan untuk kolom Total lalu unggah ulang.',
                400,
            )
        (
            kolom,
            diabaikan,
            ada_tanggal,
            raw_rows,
            sheet_info,
            ada_komponen,
        ) = _baca_file(
            workbook,
            kegiatan_total,
            alias,
            semester_valid,
            semester_lulus,
        )
    finally:
        workbook.close()

    _terapkan_koreksi(raw_rows, koreksi)

    nim_counts = {}
    for raw in raw_rows:
        raw_nim = raw['nim']
        if raw_nim:
            nim_counts[raw_nim] = nim_counts.get(raw_nim, 0) + 1
    valid_nims = {
        raw['nim'] for raw in raw_rows if NIM_PATTERN.match(raw['nim'])
    }
    mahasiswa_map = {
        mahasiswa.nim: mahasiswa
        for mahasiswa in Mahasiswa.objects.filter(
            nim__in=valid_nims,
        ).select_related('kode_prodi__kode_fakultas')
    }
    sistem = _skor_sistem(valid_nims)
    resolver = NimResolver()

    ringkasan = {
        'total': len(raw_rows),
        'nim_dikoreksi': sum(1 for raw in raw_rows if raw.get('nim_file')),
        'baris_ditolak': 0,
        'mahasiswa_baru': 0,
        BARU: 0,
        SAMA: 0,
        BERUBAH: 0,
        DITOLAK: 0,
        's5_tanpa_tanggal': 0,
        'peringatan': 0,
        'tidak_hadir': 0,
        # Total di file berbeda dengan Listening + Reading (dipakai hitungan).
        'total_beda': 0,
        # Nilai lama (total sama) yang dilengkapi Listening/Reading.
        'lengkapi': 0,
    }
    rows = []
    simpan = []
    ubah = []
    lengkapi = []
    mahasiswa_baru = {}

    for raw in raw_rows:
        row_number, raw_nim, raw_nama = raw['baris'], raw['nim'], raw['nama']
        sel_mentah, tanggal_mentah = raw['sel'], raw['tanggal']
        alasan = None
        info_baru = None
        mahasiswa = mahasiswa_map.get(raw_nim)
        if not raw_nim:
            alasan = 'NIM kosong'
        elif not NIM_PATTERN.match(raw_nim):
            alasan = PESAN_FORMAT_NIM
        elif nim_counts.get(raw_nim, 0) > 1:
            alasan = 'NIM muncul lebih dari sekali di file'
        elif mahasiswa is None:
            # NIM baru didaftarkan walau belum ada nilai (cukup NIM + Nama).
            info_baru, alasan = _new_student(resolver, raw_nim, raw_nama)

        nama = raw_nama or (mahasiswa.nama if mahasiswa else '')
        row_payload = {
            'baris': row_number,
            'sheet': raw['sheet'],
            'kunci_baris': kunci_baris(raw['sheet'], row_number),
            'nim': raw_nim,
            # NIM asli di file bila sudah dibetulkan admin.
            'nim_file': raw.get('nim_file'),
            'prodi_file': raw.get('prodi_file'),
            'prodi_nim': _prodi_nim(resolver, raw_nim, mahasiswa, info_baru),
            'nama': nama,
            'valid': alasan is None,
            'alasan': alasan,
            'mahasiswa_baru': False,
            'keterangan': None,
            'sel': [],
        }
        if alasan is not None:
            ringkasan['baris_ditolak'] += 1
            row_payload['sel'] = [
                {
                    'kolom': k['kolom'],
                    'kode_tes': None,
                    'percobaan': k['percobaan'],
                    'nilai': _teks_sel(v),
                    'nilai_lama': None,
                    'status': KOSONG if _teks_sel(v) is None else DITOLAK,
                    'alasan': None,
                    'kunci': None,
                    'tanggal_tes': None,
                    'semester_tes': None,
                    'peringatan': None,
                }
                for k, v in zip(kolom, sel_mentah)
            ]
            rows.append(row_payload)
            continue

        if mahasiswa is not None:
            jalur = mahasiswa.kode_prodi.kode_fakultas.jalur
            angkatan = mahasiswa.angkatan
        else:
            jalur = info_baru['prodi'].kode_fakultas.jalur
            angkatan = info_baru['angkatan']

        # Tanggal Public Test untuk baris ini: kolom di file, atau dari form.
        tanggal_baris = tanggal_tes
        alasan_tanggal = None
        if tanggal_mentah not in (None, '') and str(tanggal_mentah).strip():
            try:
                tanggal_baris = parse_tanggal(tanggal_mentah)
            except APIError as error:
                tanggal_baris = None
                alasan_tanggal = str(error).rstrip('.')

        ada_simpan = False

        for k, value, dari_total in zip(kolom, sel_mentah, raw['total']):
            semester, percobaan = k['semester'], k['percobaan']
            jenis = jenis_by.get((jalur, semester)) if jalur else None
            cell = {
                'kolom': k['kolom'],
                'kode_tes': jenis.kode_tes if jenis else None,
                'percobaan': percobaan,
                'nilai': None,
                'nilai_lama': None,
                'status': KOSONG,
                'alasan': None,
                'kunci': None,
                'tanggal_tes': None,
                'semester_tes': None,
                'peringatan': None,
                # Komponen tes berskala TOEIC (null bila tidak ada).
                'listening': None,
                'reading': None,
                'listening_lama': None,
                'reading_lama': None,
                # Total di file bila berbeda dengan Listening + Reading.
                'total_file': None,
                'catatan_total': None,
                # Nilai lama (total sama) dilengkapi Listening/Reading.
                'lengkapi': False,
            }
            row_payload['sel'].append(cell)
            nilai, alasan_nilai = _baca_nilai(value)
            komponen = None
            if dari_total and pakai_komponen(jenis):
                listening, reading, alasan_komponen = baca_komponen(
                    raw['listening'],
                    raw['reading'],
                )
                if alasan_komponen is not None:
                    if alasan_nilai is None:
                        alasan_nilai = alasan_komponen
                    if nilai is None and alasan_nilai == alasan_komponen:
                        # Tampilkan isi sel komponen yang bermasalah.
                        value = f"L {raw['listening'] or '-'} / R {raw['reading'] or '-'}"
                elif listening is not None:
                    komponen = (listening, reading)
                    cell['listening'], cell['reading'] = komponen
                    hitung = total_komponen(listening, reading)
                    if not komponen_skor.kosong(value) and (
                        alasan_nilai is not None or nilai != hitung
                    ):
                        cell['total_file'] = _teks_sel(value)
                        cell['catatan_total'] = (
                            f'Total di file {cell["total_file"]} \u2260 '
                            f'Listening + Reading {listening + reading}; '
                            f'dipakai {listening + reading}'
                        )
                        ringkasan['total_beda'] += 1
                    # Nilai selalu dihitung dari komponen.
                    nilai, alasan_nilai = hitung, None
            # Laporan Pusat Bahasa: Total 0 (komponen kosong) = tidak hadir.
            if dari_total and nilai is not None and nilai == 0:
                komponen = None
                cell['listening'] = cell['reading'] = None
                if cell['catatan_total']:
                    ringkasan['total_beda'] -= 1
                cell['catatan_total'] = cell['total_file'] = None
                nilai = None
                cell['alasan'] = 'Tidak hadir (Total 0)'
                ringkasan['tidak_hadir'] += 1
            lama = (
                sistem.get((raw_nim, jenis.kode_tes, percobaan))
                if jenis
                else None
            )
            kode_lulus, _ = lulus.get(jalur, (None, None))
            s5 = jenis is not None and jenis.kode_tes == kode_lulus
            if lama is not None:
                cell['nilai_lama'] = format_decimal(lama[1])
                cell['listening_lama'], cell['reading_lama'] = lama[3]
                if s5 and lama[2] is not None:
                    cell['tanggal_tes'] = lama[2].isoformat()
                    cell['semester_tes'], _ = info_tanggal(angkatan, lama[2])
            if nilai is None and alasan_nilai is None:
                continue

            cell['nilai'] = (
                format_decimal(nilai) if nilai is not None else _teks_sel(value)
            )
            if jenis is None:
                cell['status'] = DITOLAK
                cell['alasan'] = (
                    f'Tidak ada tes {semester_label(semester)} untuk jalur '
                    'mahasiswa ini'
                )
                continue
            cell['kunci'] = kunci(raw_nim, jenis.kode_tes, percobaan)
            if alasan_nilai is None and not (
                jenis.nilai_min <= nilai <= jenis.nilai_maks
            ):
                alasan_nilai = (
                    f'Di luar rentang {_angka(jenis.nilai_min)}'
                    f'\u2013{_angka(jenis.nilai_maks)}'
                )

            if alasan_nilai is None and s5 and lama is None and alasan_tanggal:
                alasan_nilai = alasan_tanggal

            if alasan_nilai is not None:
                cell['status'] = DITOLAK
                cell['alasan'] = alasan_nilai
                ringkasan[DITOLAK] += 1
                continue

            if lama is None:
                cell['status'] = BARU
                tanggal_sel = tanggal_baris if s5 else None
                if s5:
                    if tanggal_sel is None:
                        ringkasan['s5_tanpa_tanggal'] += 1
                    else:
                        cell['tanggal_tes'] = tanggal_sel.isoformat()
                        semester_tes, peringatan = info_tanggal(
                            angkatan,
                            tanggal_sel,
                        )
                        cell['semester_tes'] = semester_tes
                        cell['peringatan'] = peringatan
                        if peringatan:
                            ringkasan['peringatan'] += 1
                simpan.append(
                    {
                        'nim': raw_nim,
                        'jenis': jenis,
                        'percobaan': percobaan,
                        'nilai': nilai,
                        'komponen': komponen or (None, None),
                        'tanggal_tes': tanggal_sel,
                    },
                )
                ada_simpan = True
            else:
                komponen_lama = lama[3]
                perubahan = {
                    'id_skor': lama[0],
                    'nim': raw_nim,
                    'kode_tes': jenis.kode_tes,
                    'percobaan': percobaan,
                    'lama': lama[1],
                    'baru': nilai,
                    'komponen_lama': komponen_lama,
                    # Total berubah tanpa komponen di file: komponen lama
                    # tidak cocok lagi, jadi dikosongkan.
                    'komponen_baru': komponen or (None, None),
                }
                if lama[1] == nilai and (
                    komponen is None or komponen == komponen_lama
                ):
                    cell['status'] = SAMA
                elif lama[1] == nilai and komponen_lama == (None, None):
                    # Total sama, data lama belum punya komponen: dilengkapi
                    # otomatis (tidak perlu dicentang).
                    cell['status'] = SAMA
                    cell['lengkapi'] = True
                    ringkasan['lengkapi'] += 1
                    lengkapi.append(perubahan)
                else:
                    cell['status'] = BERUBAH
                    if terapkan is not None and cell['kunci'] in terapkan:
                        ubah.append(perubahan)
            ringkasan[cell['status']] += 1

        if info_baru is not None:
            row_payload['mahasiswa_baru'] = True
            row_payload['keterangan'] = (
                f"Mahasiswa baru: {info_baru['prodi'].nama}, "
                f"angkatan {info_baru['angkatan']}"
                + ('' if ada_simpan else ' (belum ada nilai)')
            )
            ringkasan['mahasiswa_baru'] += 1
            mahasiswa_baru[raw_nim] = {
                'nama': raw_nama,
                'kode_prodi': info_baru['prodi'].kode_prodi,
                'angkatan': info_baru['angkatan'],
            }
        elif all(cell['status'] == KOSONG for cell in row_payload['sel']):
            row_payload['keterangan'] = (
                'Tidak hadir (Total 0)'
                if any(cell['alasan'] for cell in row_payload['sel'])
                else 'Sudah terdaftar, tidak ada nilai di file'
            )
        rows.append(row_payload)

    return {
        'kolom': [
            {
                'kolom': k['kolom'],
                'judul': k['judul'],
                'semester': k['semester'],
                'percobaan': k['percobaan'],
            }
            for k in kolom
        ],
        'kolom_diabaikan': diabaikan,
        'ringkasan': {
            'total': ringkasan['total'],
            'baris_ditolak': ringkasan['baris_ditolak'],
            'mahasiswa_baru': ringkasan['mahasiswa_baru'],
            'baru': ringkasan[BARU],
            'sama': ringkasan[SAMA],
            'berubah': ringkasan[BERUBAH],
            'ditolak': ringkasan[DITOLAK],
            's5_tanpa_tanggal': ringkasan['s5_tanpa_tanggal'],
            'peringatan': ringkasan['peringatan'],
            'tidak_hadir': ringkasan['tidak_hadir'],
            'nim_dikoreksi': ringkasan['nim_dikoreksi'],
            'total_beda': ringkasan['total_beda'],
            'lengkapi': ringkasan['lengkapi'],
        },
        'ada_kolom_tanggal': ada_tanggal,
        'ada_komponen': ada_komponen,
        'koreksi': [
            {'nim_file': raw['nim_file'], 'nim': raw['nim']}
            for raw in raw_rows
            if raw.get('nim_file')
        ],
        'sheet': sheet_info,
        'rows': rows,
        'simpan': simpan,
        'ubah': ubah,
        'lengkapi': lengkapi,
        'mahasiswa_baru': mahasiswa_baru,
    }


def _parse_kegiatan_total(value):
    """Semester kegiatan untuk kolom Total (1-5); wajib dipilih."""
    if value in (None, ''):
        raise APIError(
            'Pilih kegiatan dulu (nilai diambil dari kolom Total).',
            400,
        )
    try:
        return int(value)
    except (TypeError, ValueError) as error:
        raise APIError('Kegiatan untuk kolom Total tidak valid.', 400) from error


def _peringatan_kegiatan(kegiatan, nama_berkas, sheet_info):
    """Peringatan bila nama file/sheet menyebut kegiatan lain.

    Hanya peringatan (tidak memblokir): nama file sering tidak rapi.
    """
    if kegiatan is None:
        return None
    sumber = [('Nama file', nama_berkas or '')] + [
        ('Nama sheet', item['nama'])
        for item in sheet_info or []
        if item.get('dibaca')
    ]
    for asal, teks in sumber:
        h = ' '.join(re.sub(r'[^a-z0-9]+', ' ', teks.lower()).split())
        disebut = [
            semester
            for semester, kata in KATA_KEGIATAN.items()
            if any(re.search(rf'\b{re.escape(k)}\b', h) for k in kata)
        ]
        if disebut and kegiatan not in disebut:
            nama = ' / '.join(
                KATA_KEGIATAN[semester][0].title() for semester in disebut
            )
            return (
                f'{asal} "{teks}" menyebut {nama} '
                f'({", ".join(semester_label(s) for s in disebut)}), '
                f'tetapi kegiatan yang dipilih {semester_label(kegiatan)}. '
                'Pastikan kegiatannya benar sebelum menyimpan.'
            )
    return None


def _payload(metadata, parsed):
    tanggal = metadata.get('tanggal_tes')
    return {
        'token': metadata['token'],
        'mode': MODE,
        'nama_berkas': metadata.get('nama_berkas', ''),
        'kedaluwarsa_pada': datetime.fromtimestamp(
            float(metadata['created_at']) + settings.FLEX_IMPORT_TOKEN_TTL,
            tz=timezone.get_current_timezone(),
        ).isoformat(),
        'kolom': parsed['kolom'],
        'kolom_diabaikan': parsed['kolom_diabaikan'],
        'tanggal_tes': tanggal,
        'ada_kolom_tanggal': parsed['ada_kolom_tanggal'],
        'ada_komponen': parsed['ada_komponen'],
        'sheet': parsed['sheet'],
        'kegiatan_total': metadata.get('kegiatan_total'),
        'peringatan_kegiatan': _peringatan_kegiatan(
            metadata.get('kegiatan_total'),
            metadata.get('nama_berkas', ''),
            parsed['sheet'],
        ),
        'koreksi_nim': metadata.get('koreksi_nim') or {},
        'ringkasan': parsed['ringkasan'],
        'baris': parsed['rows'],
    }


def _parse_koreksi(value):
    """{kunci_baris: NIM}; NIM kosong = batalkan koreksi baris itu."""
    if value in (None, ''):
        return {}
    if not isinstance(value, dict) or len(value) > MAKS_KOREKSI:
        raise APIError('Daftar koreksi NIM tidak valid.', 400)
    result = {}
    for kunci_item, nim in value.items():
        if not isinstance(kunci_item, str) or len(kunci_item) > 120:
            raise APIError('Daftar koreksi NIM tidak valid.', 400)
        if nim is None:
            nim = ''
        if not isinstance(nim, (str, int)):
            raise APIError('Daftar koreksi NIM tidak valid.', 400)
        nim = _normalize_nim(nim)
        if nim and not NIM_PATTERN.match(nim):
            raise APIError(f'NIM koreksi "{nim}": {PESAN_FORMAT_NIM}.', 400)
        result[kunci_item] = nim
    return result


def koreksi_gabungan(token, admin, koreksi):
    """Betulkan NIM salah ketik di pratinjau, lalu validasi ulang."""
    file_path, metadata_path, metadata = _load_preview(token, admin)
    if metadata.get('mode') != MODE:
        raise APIError('Pratinjau ini bukan impor gabungan.', 400)
    gabungan = dict(metadata.get('koreksi_nim') or {})
    for kunci_item, nim in _parse_koreksi(koreksi).items():
        if nim:
            gabungan[kunci_item] = nim
        else:
            gabungan.pop(kunci_item, None)
    tanggal = metadata.get('tanggal_tes')
    parsed = _validasi(
        file_path,
        tanggal_tes=date.fromisoformat(tanggal) if tanggal else None,
        kegiatan_total=metadata.get('kegiatan_total'),
        koreksi=gabungan,
    )
    metadata['koreksi_nim'] = gabungan
    _write_metadata(metadata_path, metadata)
    return _payload(metadata, parsed)


def preview_gabungan(uploaded_file, admin, tanggal_tes=None, kegiatan_total=None):
    if uploaded_file is None:
        raise APIError('Berkas Excel wajib diunggah.', 400)
    filename = Path(uploaded_file.name or '').name
    if Path(filename).suffix.lower() != '.xlsx':
        raise APIError('Berkas harus berformat .xlsx.', 400)
    if uploaded_file.size is None or uploaded_file.size > settings.FLEX_IMPORT_MAX_BYTES:
        raise APIError('Ukuran berkas maksimal 5 MB.', 400)

    tanggal = parse_tanggal(tanggal_tes)
    kegiatan_total = _parse_kegiatan_total(kegiatan_total)
    token = _token()
    file_path, metadata_path = _paths_for_token(token)
    created_at = time.time()
    try:
        _save_upload(uploaded_file, file_path)
        parsed = _validasi(
            file_path,
            tanggal_tes=tanggal,
            kegiatan_total=kegiatan_total,
        )
        metadata = {
            'token': token,
            'mode': MODE,
            'tanggal_tes': tanggal.isoformat() if tanggal else None,
            'peserta': Peserta.MAHASISWA,
            'kegiatan_total': kegiatan_total,
            'koreksi_nim': {},
            'nama_berkas': filename[:255],
            'created_at': created_at,
            'admin_id': admin.pk,
        }
        _write_metadata(metadata_path, metadata)
    except Exception:
        for path in (file_path, metadata_path):
            try:
                path.unlink()
            except FileNotFoundError:
                pass
        raise

    return _payload(metadata, parsed)


def _parse_terapkan(value):
    if value in (None, ''):
        return set()
    if not isinstance(value, list) or len(value) > MAKS_TERAPKAN:
        raise APIError('Daftar perubahan yang diterapkan tidak valid.', 400)
    result = set()
    for item in value:
        if not isinstance(item, str) or len(item) > 60:
            raise APIError('Daftar perubahan yang diterapkan tidak valid.', 400)
        result.add(item)
    return result


def _detail_log(batch, parsed, ubah):
    ringkasan = parsed['ringkasan']
    detail = (
        f'Impor gabungan batch #{batch.id_batch} ({batch.nama_berkas}): '
        f'{len(parsed["simpan"])} nilai baru, {len(ubah)} nilai diubah, '
        f'{ringkasan["ditolak"]} sel dan {ringkasan["baris_ditolak"]} baris '
        f'ditolak, {len(parsed["mahasiswa_baru"])} mahasiswa baru '
        'didaftarkan.'
    )
    if parsed.get('lengkapi'):
        detail += (
            f' {len(parsed["lengkapi"])} nilai lama dilengkapi '
            'Listening/Reading.'
        )
    if ringkasan.get('total_beda'):
        detail += (
            f' {ringkasan["total_beda"]} Total di file berbeda dengan '
            'Listening + Reading (dipakai hasil hitungan).'
        )
    if parsed.get('koreksi'):
        detail += ' Koreksi NIM: ' + '; '.join(
            f"{item['nim_file']} → {item['nim']}"
            for item in parsed['koreksi'][:MAKS_DETAIL_LOG]
        ) + '.'
    if ubah:
        def _nilai_log(nilai, komponen):
            teks = label_komponen(*komponen)
            return format_decimal(nilai) + (f' ({teks})' if teks else '')

        items = [
            f'{item["nim"]} {item["kode_tes"]}'
            f'{" (tes ke-2)" if item["percobaan"] > 1 else ""} '
            f'{_nilai_log(item["lama"], item["komponen_lama"])} → '
            f'{_nilai_log(item["baru"], item["komponen_baru"])}'
            for item in ubah[:MAKS_DETAIL_LOG]
        ]
        detail += ' Perubahan: ' + '; '.join(items)
        if len(ubah) > MAKS_DETAIL_LOG:
            detail += f'; dan {len(ubah) - MAKS_DETAIL_LOG} lainnya'
        detail += '.'
    return detail


def confirm_gabungan(token, admin, terapkan=None):
    file_path, _, metadata = _load_preview(token, admin)
    if metadata.get('mode') != MODE:
        raise APIError('Pratinjau ini bukan impor gabungan.', 400)
    tanggal = metadata.get('tanggal_tes')
    parsed = _validasi(
        file_path,
        _parse_terapkan(terapkan),
        date.fromisoformat(tanggal) if tanggal else None,
        metadata.get('kegiatan_total'),
        metadata.get('koreksi_nim') or None,
    )
    simpan = parsed['simpan']
    ubah = parsed['ubah']
    lengkapi = parsed['lengkapi']
    # Perubahan yang ditulis ke Skor (dan bisa dikembalikan saat batal).
    perubahan = ubah + lengkapi
    if not simpan and not perubahan and not parsed['mahasiswa_baru']:
        raise APIError(
            (
                'Tidak ada mahasiswa baru, nilai baru, atau perubahan yang '
                'disetujui untuk disimpan.'
            ),
            400,
        )

    ringkasan = parsed['ringkasan']
    try:
        with transaction.atomic():
            batch = BatchImpor.objects.create(
                peserta=Peserta.MAHASISWA,
                kode_tes=None,
                nama_berkas=metadata.get('nama_berkas', 'impor.xlsx')[:255],
                id_admin=admin,
                jumlah_valid=len(simpan) + len(perubahan),
                jumlah_ditolak=ringkasan['ditolak'] + ringkasan['baris_ditolak'],
                percobaan=1,
                status=BatchImpor.Status.AKTIF,
            )
            Mahasiswa.objects.bulk_create(
                [
                    Mahasiswa(
                        nim=nim,
                        nama=info['nama'],
                        kode_prodi_id=info['kode_prodi'],
                        angkatan=info['angkatan'],
                        id_batch_daftar=batch,
                    )
                    for nim, info in parsed['mahasiswa_baru'].items()
                ],
                batch_size=500,
            )
            Skor.objects.bulk_create(
                [
                    Skor(
                        nim_id=item['nim'],
                        kode_tes=item['jenis'],
                        nilai=item['nilai'],
                        listening=item['komponen'][0],
                        reading=item['komponen'][1],
                        id_batch=batch,
                        sumber=Skor.Sumber.IMPOR,
                        percobaan=item['percobaan'],
                        tanggal_tes=item['tanggal_tes'],
                        dipakai=False,
                    )
                    for item in simpan
                ],
                batch_size=500,
            )

            skor_map = Skor.objects.select_for_update().in_bulk(
                [item['id_skor'] for item in perubahan],
            )
            diubah = []
            for item in perubahan:
                skor = skor_map.get(item['id_skor'])
                if (
                    skor is None
                    or skor.nilai != item['lama']
                    or (skor.listening, skor.reading) != item['komponen_lama']
                ):
                    raise _Konflik
                skor.nilai = item['baru']
                skor.listening, skor.reading = item['komponen_baru']
                diubah.append(skor)
            Skor.objects.bulk_update(
                diubah,
                ['nilai', 'listening', 'reading'],
                batch_size=500,
            )
            PerubahanSkorImpor.objects.bulk_create(
                [
                    PerubahanSkorImpor(
                        id_batch=batch,
                        id_skor_id=item['id_skor'],
                        nim=item['nim'],
                        kode_tes=item['kode_tes'],
                        percobaan=item['percobaan'],
                        nilai_lama=item['lama'],
                        nilai_baru=item['baru'],
                        listening_lama=item['komponen_lama'][0],
                        reading_lama=item['komponen_lama'][1],
                        listening_baru=item['komponen_baru'][0],
                        reading_baru=item['komponen_baru'][1],
                    )
                    for item in perubahan
                ],
                batch_size=500,
            )

            refresh_dipakai(
                {(item['nim'], item['jenis'].kode_tes) for item in simpan}
                | {(item['nim'], item['kode_tes']) for item in ubah},
            )
            log_action(admin, LogAudit.Aksi.IMPOR, _detail_log(batch, parsed, ubah))
    except (IntegrityError, _Konflik) as error:
        raise APIError(
            (
                'Sebagian skor sudah berubah sejak pratinjau dibuat. '
                'Silakan unggah ulang file.'
            ),
            409,
        ) from error

    _delete_preview_files(token)
    return {
        'batch': serialize_batch(batch),
        'ringkasan': {
            'disimpan': len(simpan),
            'diubah': len(ubah),
            'dilengkapi': len(lengkapi),
            'mahasiswa_baru': len(parsed['mahasiswa_baru']),
            'ditolak': ringkasan['ditolak'],
            'baris_ditolak': ringkasan['baris_ditolak'],
        },
    }


def generate_template_gabungan():
    workbook = Workbook()
    worksheet = workbook.active
    worksheet.title = 'Template Impor'
    jenis_by, _, _, _ = _referensi()
    semesters = sorted({semester for _, semester in jenis_by})
    headers = ['NIM', 'Nama', 'Prodi', 'Skor Listening', 'Skor Reading', 'Total']
    fill = PatternFill('solid', fgColor='E2F0D9')
    for column, header in enumerate(headers, start=1):
        cell = worksheet.cell(row=1, column=column, value=header)
        cell.font = Font(bold=True)
        cell.fill = fill
        cell.alignment = Alignment(horizontal='center')
    worksheet.column_dimensions['A'].width = 18
    worksheet.column_dimensions['B'].width = 32
    worksheet.column_dimensions['C'].width = 28
    worksheet.column_dimensions['D'].width = 15
    worksheet.column_dimensions['E'].width = 15
    worksheet.column_dimensions['F'].width = 13
    worksheet['A2'].number_format = '@'
    worksheet.freeze_panes = 'C2'

    info = workbook.create_sheet('Informasi')
    info.append(['Kegiatan', 'Non-FSIP', 'FSIP'])
    for cell in info[1]:
        cell.font = Font(bold=True)
        cell.fill = fill
    for semester in semesters:
        baris = [semester_label(semester)]
        for jalur in (Jalur.NON_FAI, Jalur.FAI):
            jenis = jenis_by.get((jalur, semester))
            baris.append(
                f'{jenis.nama} ({_angka(jenis.nilai_min)}\u2013'
                f'{_angka(jenis.nilai_maks)})'
                if jenis
                else '-'
            )
        info.append(baris)
    info.append([])
    catatan = [
        'Satu file = satu kegiatan. Pilih kegiatannya di form unggah.',
        'Mapping (S1), TOEIC Pembelajaran (S4), dan Public Test Non-FSIP: '
        'isi Skor Listening dan Skor Reading (0\u2013495). Total dihitung '
        'sistem (Listening + Reading); jika Total di file berbeda, yang '
        'disimpan hasil hitungan dan barisnya ditandai di pratinjau.',
        'Kegiatan lain dan jalur FSIP: nilai diambil dari kolom Total '
        '(kolom Listening/Reading boleh dikosongkan).',
        'Total 0 dianggap tidak hadir; sel kosong dilewati dan tidak '
        'menghapus nilai lama.',
        'Hanya sheet yang terbuka saat file disimpan yang dibaca.',
        'Kegiatan diterjemahkan sesuai jalur mahasiswa (Non-FSIP / FSIP).',
        'Kolom Prodi opsional, untuk membantu memeriksa NIM yang salah.',
        'NIM 11 digit: angkatan (4) + kode fakultas (2) + kode prodi (2) + '
        'nomor urut (3); FKG 12 digit (kode fakultas 3 digit, mis. '
        '202511090020). NIM baru didaftarkan otomatis; kolom Nama wajib.',
        'Tanggal Public Test diisi di form unggah (opsional) dan berlaku '
        'untuk nilai Public Test baru di file. Jika tanggalnya berbeda per '
        'mahasiswa, tambahkan kolom "Tanggal Tes" (DD/MM/YYYY).',
        'Public Test boleh diambil mulai semester 5 tanpa batas akhir dan '
        'cukup satu kali (tidak ada tes ulang).',
    ]
    for text in catatan:
        info.append([text])
    info.column_dimensions['A'].width = 16
    info.column_dimensions['B'].width = 45
    info.column_dimensions['C'].width = 45

    output = BytesIO()
    workbook.save(output)
    return output.getvalue(), 'template_impor_gabungan.xlsx'
