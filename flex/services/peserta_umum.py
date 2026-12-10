"""Helper bersama untuk data peserta non-mahasiswa (dosen dan tendik):
validasi angka/tahun, pembacaan Excel impor, dan token pratinjau impor.
"""

import re
import time
from datetime import datetime
from decimal import Decimal
from pathlib import Path

from django.conf import settings
from django.utils import timezone
from openpyxl import load_workbook

from flex.services.errors import APIError
from flex.services.utils import format_decimal


TAHUN_MIN = 2000


def tahun_ini():
    return timezone.localdate().year


def bilangan_bulat(value):
    """Ubah nilai sel/JSON menjadi int, atau None bila bukan bilangan bulat."""
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, float):
        return int(value) if value.is_integer() else None
    text = str(value).strip()
    if re.fullmatch(r'-?\d+', text):
        return int(text)
    if re.fullmatch(r'-?\d+\.0+', text):
        return int(text.split('.')[0])
    return None


def normalisasi_nomor(value):
    """Nomor identitas (NIDN/NIP): buang spasi, titik, dan tanda hubung."""
    if value is None:
        return ''
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    return re.sub(r'[\s.-]+', '', str(value))


def cek_tahun(value):
    """Kembalikan (tahun, alasan_ditolak)."""
    if value is None or str(value).strip() == '':
        return None, 'Tahun wajib diisi'
    tahun = bilangan_bulat(value)
    if tahun is None:
        return None, 'Tahun harus berupa angka'
    tahun_maks = tahun_ini()
    if not TAHUN_MIN <= tahun <= tahun_maks:
        return None, f'Tahun harus antara {TAHUN_MIN} dan {tahun_maks}'
    return tahun, None


def rata(values):
    values = [value for value in values if value is not None]
    if not values:
        return None
    return format_decimal(
        sum(Decimal(str(value)) for value in values) / len(values),
    )


def persen(part, total):
    if not total:
        return None
    return format_decimal(Decimal(part) * 100 / total)


# ---------------------------------------------------------------------------
# Excel
# ---------------------------------------------------------------------------


def _header_columns(header_cells, kolom, wajib, pesan_header):
    headers = [
        re.sub(r'\s+', ' ', str(cell.value).strip().lower())
        if cell.value is not None
        else ''
        for cell in header_cells
    ]
    columns = {}
    for key, aliases in kolom.items():
        for alias in aliases:
            if alias in headers:
                columns[key] = headers.index(alias)
                break
    if any(key not in columns for key in wajib):
        raise APIError(pesan_header, 400)
    return columns


def read_rows(file_path, kolom, wajib, pesan_header, pesan_kosong):
    """Baca baris data impor. kolom: kunci -> alias header (huruf kecil).

    Kembalikan list (nomor_baris, dict kunci -> nilai sel). Baris kosong
    dilewati. Kunci yang tidak ada di header bernilai None.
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
        worksheet = workbook.active
        if worksheet is None:
            raise APIError('Berkas Excel tidak memiliki lembar kerja.', 400)
        try:
            header_cells = next(worksheet.iter_rows(min_row=1, max_row=1))
        except StopIteration as error:
            raise APIError('Berkas Excel tidak memiliki header.', 400) from error
        columns = _header_columns(header_cells, kolom, wajib, pesan_header)
        width = max(columns.values()) + 1

        raw_rows = []
        for row_number, row in enumerate(
            worksheet.iter_rows(min_row=2, values_only=True),
            start=2,
        ):
            values = list(row) + [None] * width
            item = {key: None for key in kolom}
            item.update({key: values[index] for key, index in columns.items()})
            if all(
                value is None or str(value).strip() == ''
                for value in item.values()
            ):
                continue
            raw_rows.append((row_number, item))
            if len(raw_rows) > settings.FLEX_IMPORT_MAX_ROWS:
                raise APIError(
                    (
                        'Jumlah baris melebihi batas maksimal '
                        f'{settings.FLEX_IMPORT_MAX_ROWS} baris.'
                    ),
                    400,
                )
    finally:
        workbook.close()

    if not raw_rows:
        raise APIError(pesan_kosong, 400)
    return raw_rows


# ---------------------------------------------------------------------------
# Token pratinjau (berkas dan metadata sama dengan impor skor mahasiswa)
# ---------------------------------------------------------------------------


def simpan_pratinjau(uploaded_file, admin, peserta, validate):
    """Simpan unggahan, validasi dengan validate(file_path), buat token.

    Kembalikan (info, parsed); info berisi token, nama_berkas, dan
    kedaluwarsa_pada untuk respons API.
    """
    from flex.services import impor_service

    if uploaded_file is None:
        raise APIError('Berkas Excel wajib diunggah.', 400)
    filename = Path(uploaded_file.name or '').name
    if Path(filename).suffix.lower() != '.xlsx':
        raise APIError('Berkas harus berformat .xlsx.', 400)
    if (
        uploaded_file.size is None
        or uploaded_file.size > settings.FLEX_IMPORT_MAX_BYTES
    ):
        raise APIError('Ukuran berkas maksimal 5 MB.', 400)

    token = impor_service._token()
    file_path, metadata_path = impor_service._paths_for_token(token)
    created_at = time.time()
    try:
        impor_service._save_upload(uploaded_file, file_path)
        parsed = validate(file_path)
        impor_service._write_metadata(
            metadata_path,
            {
                'token': token,
                'peserta': peserta,
                'kode_tes': None,
                'nama_berkas': filename[:255],
                'created_at': created_at,
                'admin_id': admin.pk,
            },
        )
    except Exception:
        for path in (file_path, metadata_path):
            try:
                path.unlink()
            except FileNotFoundError:
                pass
        raise

    info = {
        'token': token,
        'nama_berkas': filename,
        'kedaluwarsa_pada': datetime.fromtimestamp(
            created_at + settings.FLEX_IMPORT_TOKEN_TTL,
            tz=timezone.get_current_timezone(),
        ).isoformat(),
    }
    return info, parsed


def muat_pratinjau(token, admin, peserta, label):
    """Kembalikan (file_path, metadata) pratinjau milik admin ini."""
    from flex.services import impor_service

    file_path, _, metadata = impor_service._load_preview(token, admin)
    if metadata.get('peserta') != peserta:
        raise APIError(f'Pratinjau ini bukan impor {label}.', 400)
    return file_path, metadata


def hapus_pratinjau(token):
    from flex.services import impor_service

    impor_service._delete_preview_files(token)
