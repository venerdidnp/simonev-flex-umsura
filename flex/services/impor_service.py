import json
import os
import re
import secrets
import time
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from io import BytesIO
from pathlib import Path

from django.conf import settings
from django.db import IntegrityError, transaction
from django.utils import timezone
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font, PatternFill

from flex.models import (
    BatchImpor,
    Jalur,
    JenisTes,
    LogAudit,
    Mahasiswa,
    PerubahanSkorImpor,
    Peserta,
    Skor,
    SkorOfficeComm,
    SkorToefl,
)
from flex.services.audit_logger import log_action
from flex.services.errors import APIError
from flex.services.komponen_skor import (
    label_komponen,
    pakai_komponen,
    parse_komponen,
    total_komponen,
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
    alasan_ditolak,
    aturan_kelulusan,
    nilai_per_percobaan,
    parse_percobaan,
    pastikan_boleh_diulang,
    refresh_dipakai,
)
from flex.services.utils import format_decimal, to_decimal


TOKEN_PATTERN = re.compile(r'^[A-Za-z0-9_-]{16,200}$')


def _jenis_tes(kode_tes):
    kode_tes = str(kode_tes or '').strip().upper()
    jenis_tes = JenisTes.objects.filter(pk=kode_tes).first() if kode_tes else None
    if jenis_tes is None:
        raise APIError('Jenis tes tidak valid.', 400)
    return jenis_tes


def _temp_dir():
    directory = Path(settings.FLEX_IMPORT_TEMP_DIR)
    directory.mkdir(parents=True, exist_ok=True)
    try:
        os.chmod(directory, 0o700)
    except OSError:
        pass
    return directory


def _paths_for_token(token):
    if not TOKEN_PATTERN.match(token or ''):
        raise APIError('Token pratinjau tidak valid.', 404)
    directory = _temp_dir()
    return directory / f'{token}.xlsx', directory / f'{token}.json'


def _write_metadata(path, metadata):
    path.write_text(
        json.dumps(metadata, ensure_ascii=False),
        encoding='utf-8',
    )
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass


def _read_metadata(path):
    try:
        return json.loads(path.read_text(encoding='utf-8'))
    except (OSError, json.JSONDecodeError) as error:
        raise APIError('Metadata pratinjau tidak valid.', 404) from error


def _delete_preview_files(token):
    file_path, metadata_path = _paths_for_token(token)
    for path in (file_path, metadata_path):
        try:
            path.unlink()
        except FileNotFoundError:
            pass


def generate_template(kode_tes):
    jenis_tes = _jenis_tes(kode_tes)
    workbook = Workbook()
    worksheet = workbook.active
    worksheet.title = 'Template Impor'

    headers = ['NIM', 'Nama', 'Nilai']
    header_fill = PatternFill('solid', fgColor='E2F0D9')
    header_font = Font(bold=True)
    for column, header in enumerate(headers, start=1):
        cell = worksheet.cell(row=1, column=column, value=header)
        cell.font = header_font
        cell.fill = header_fill
        cell.alignment = Alignment(horizontal='center')

    worksheet.column_dimensions['A'].width = 18
    worksheet.column_dimensions['B'].width = 32
    worksheet.column_dimensions['C'].width = 16
    worksheet['A2'].number_format = '@'
    worksheet.freeze_panes = 'A2'

    info = workbook.create_sheet('Informasi')
    info['A1'] = 'Jenis Tes'
    info['B1'] = jenis_tes.nama
    info['A2'] = 'Kode Tes'
    info['B2'] = jenis_tes.kode_tes
    info['A3'] = 'Semester'
    info['B3'] = jenis_tes.semester
    info['A4'] = 'Rentang Nilai'
    info['B4'] = (
        f'{format_decimal(jenis_tes.nilai_min)} - '
        f'{format_decimal(jenis_tes.nilai_maks)}'
    )
    info['A6'] = 'Format NIM'
    info['B6'] = (
        '11 digit: angkatan (4) + kode fakultas (2) + kode prodi (2) '
        '+ nomor urut (3), mis. 20251337023. FKG 12 digit (kode '
        'fakultas 3 digit), mis. 202511090020'
    )
    info['A7'] = 'Mahasiswa baru'
    info['B7'] = (
        'NIM yang belum terdaftar didaftarkan otomatis saat impor '
        'dikonfirmasi. Kolom Nama wajib diisi.'
    )
    if _is_kelulusan(jenis_tes):
        info['A8'] = 'Tanggal tes'
        info['B8'] = (
            'Isi Tanggal Tes di form unggah (opsional, berlaku untuk semua '
            'baris). Jika tanggalnya berbeda per mahasiswa, tambahkan kolom '
            '"Tanggal Tes" (DD/MM/YYYY). Public Test boleh diambil mulai '
            'semester 5 tanpa batas akhir, cukup satu kali (tidak ada tes '
            'ulang); semester tes dihitung otomatis dari angkatan.'
        )
    info.column_dimensions['A'].width = 16
    info.column_dimensions['B'].width = 90

    output = BytesIO()
    workbook.save(output)
    filename = f'template_impor_{jenis_tes.kode_tes.lower()}.xlsx'
    return output.getvalue(), filename


def _normalize_nim(value):
    if value is None:
        return ''
    if isinstance(value, bool):
        return str(value)
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    return str(value).strip()


def _normalize_name(value):
    if value is None:
        return ''
    return str(value).strip()


def _parse_nilai(value):
    if value is None or str(value).strip() == '':
        return None
    if isinstance(value, bool):
        return None
    try:
        return Decimal(str(value).strip())
    except (InvalidOperation, TypeError, ValueError):
        return None


def _new_student(resolver, nim, nama):
    """Cek apakah NIM yang belum terdaftar bisa didaftarkan otomatis.

    Kembalikan (info prodi & angkatan, None) atau (None, alasan ditolak).
    """
    info, alasan = resolver.resolve(nim)
    if alasan is not None:
        return None, f'NIM belum terdaftar: {alasan}'
    if not nama:
        return None, 'Nama wajib diisi untuk mahasiswa baru'
    if len(nama) > 100:
        return None, 'Nama mahasiswa maksimal 100 karakter'
    return info, None


def _alasan_jalur(jenis_tes, mahasiswa=None, mahasiswa_baru=None):
    """Tolak tes yang bukan untuk jalur mahasiswa (mis. TOAFL untuk FT)."""
    if mahasiswa is not None:
        jalur = mahasiswa.kode_prodi.kode_fakultas.jalur
    elif mahasiswa_baru is not None:
        jalur = mahasiswa_baru['prodi'].kode_fakultas.jalur
    else:
        return None
    if jalur == jenis_tes.jalur:
        return None
    return (
        f'{jenis_tes.nama} khusus jalur {Jalur(jenis_tes.jalur).label}, '
        f'mahasiswa ini jalur {Jalur(jalur).label}'
    )


def _keterangan(valid, mahasiswa_baru, percobaan, existing):
    """Catatan untuk baris valid di pratinjau impor."""
    if not valid:
        return None
    if mahasiswa_baru is not None:
        return (
            'Mahasiswa baru: '
            f"{mahasiswa_baru['prodi'].nama}, "
            f"angkatan {mahasiswa_baru['angkatan']}"
        )
    if percobaan > 1 and 1 in existing:
        return f'Tes ke-2 (tes ke-1: {format_decimal(existing[1])})'
    return None


def _is_kelulusan(jenis_tes):
    kode_tes, _ = aturan_kelulusan(jenis_tes.jalur)
    return jenis_tes.kode_tes == kode_tes


def _validate_workbook(file_path, jenis_tes, percobaan=1, tanggal_tes=None):
    """Validasi file impor satu jenis tes.

    tanggal_tes: tanggal Public Test dari form; kolom "Tanggal Tes"
    di file (jika ada) mengalahkannya per baris. Diabaikan untuk tes lain.
    """
    kelulusan = _is_kelulusan(jenis_tes)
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
            header_cells = next(
                worksheet.iter_rows(min_row=1, max_row=1),
            )
        except StopIteration as error:
            raise APIError('Berkas Excel tidak memiliki header.', 400) from error
        headers = [
            str(cell.value).strip().lower() if cell.value is not None else ''
            for cell in header_cells
        ]
        # Kolom nilai boleh berjudul "Nilai" atau "Total" (laporan Pusat Bahasa).
        judul_nilai = next(
            (judul for judul in ('nilai', 'total') if judul in headers),
            None,
        )
        if not {'nim', 'nama'}.issubset(set(headers)) or judul_nilai is None:
            raise APIError(
                'Template tidak valid: kolom NIM, Nama, dan Nilai/Total wajib ada.',
                400,
            )

        nim_column = headers.index('nim')
        nama_column = headers.index('nama')
        nilai_column = headers.index(judul_nilai)
        tanggal_column = None
        if kelulusan:
            tanggal_column = next(
                (
                    index
                    for index, header in enumerate(headers)
                    if ' '.join(header.replace('_', ' ').split())
                    in HEADER_TANGGAL
                ),
                None,
            )
        max_column = max(
            nim_column,
            nama_column,
            nilai_column,
            tanggal_column or 0,
        )

        raw_rows = []
        for row_number, row in enumerate(
            worksheet.iter_rows(min_row=2, values_only=True),
            start=2,
        ):
            values = list(row)
            while len(values) <= max_column:
                values.append(None)
            raw_nim = _normalize_nim(values[nim_column])
            raw_nama = _normalize_name(values[nama_column])
            raw_nilai = values[nilai_column]
            raw_tanggal = (
                values[tanggal_column] if tanggal_column is not None else None
            )
            if raw_nim == '' and raw_nama == '' and (
                raw_nilai is None or str(raw_nilai).strip() == ''
            ):
                continue
            raw_rows.append(
                (row_number, raw_nim, raw_nama, raw_nilai, raw_tanggal),
            )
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

        nim_counts = {}
        for _, raw_nim, _, _, _ in raw_rows:
            if raw_nim:
                nim_counts[raw_nim] = nim_counts.get(raw_nim, 0) + 1

        valid_nims = {
            raw_nim
            for _, raw_nim, _, _, _ in raw_rows
            if NIM_PATTERN.match(raw_nim)
        }
        mahasiswa_map = {
            mahasiswa.nim: mahasiswa
            for mahasiswa in Mahasiswa.objects.filter(
                nim__in=valid_nims,
            ).select_related('kode_prodi__kode_fakultas')
        }
        resolver = NimResolver()
        # {nim: {percobaan: nilai}} untuk jenis tes ini.
        existing_scores = nilai_per_percobaan(valid_nims, jenis_tes)
        _, batas_lulus = aturan_kelulusan(jenis_tes.jalur)

        rows = []
        valid_rows = []
        rejected_count = 0
        new_student_count = 0
        tanpa_tanggal = 0
        peringatan_count = 0
        for row_number, raw_nim, raw_nama, raw_nilai, raw_tanggal in raw_rows:
            alasan = None
            nilai = _parse_nilai(raw_nilai)
            tanggal = tanggal_tes if kelulusan else None
            alasan_tanggal = None
            if (
                kelulusan
                and raw_tanggal not in (None, '')
                and str(raw_tanggal).strip()
            ):
                try:
                    tanggal = parse_tanggal(raw_tanggal)
                except APIError as error:
                    tanggal = None
                    alasan_tanggal = str(error).rstrip('.')
            # Diisi jika NIM belum terdaftar dan akan didaftarkan otomatis.
            mahasiswa_baru = None

            if not raw_nim:
                alasan = 'NIM kosong'
            elif not NIM_PATTERN.match(raw_nim):
                alasan = PESAN_FORMAT_NIM
            elif raw_nim not in mahasiswa_map:
                mahasiswa_baru, alasan = _new_student(
                    resolver,
                    raw_nim,
                    raw_nama,
                )

            if alasan is None:
                alasan = _alasan_jalur(
                    jenis_tes,
                    mahasiswa_map.get(raw_nim),
                    mahasiswa_baru,
                )

            if alasan is not None:
                mahasiswa_baru = None
            elif nilai is None or not (
                jenis_tes.nilai_min <= nilai <= jenis_tes.nilai_maks
            ):
                alasan = 'Skor di luar rentang'
            elif nim_counts.get(raw_nim, 0) > 1:
                alasan = (
                    'Skor ganda untuk NIM dan jenis tes yang sama'
                )
            else:
                alasan = alasan_ditolak(
                    percobaan,
                    existing_scores.get(raw_nim, {}),
                    batas_lulus,
                )
            if alasan is None and alasan_tanggal is not None:
                alasan = alasan_tanggal

            display_name = raw_nama
            mahasiswa = mahasiswa_map.get(raw_nim)
            if mahasiswa is not None and not display_name:
                display_name = mahasiswa.nama

            valid = alasan is None
            if not valid:
                rejected_count += 1
            baru = valid and mahasiswa_baru is not None
            if baru:
                new_student_count += 1

            semester_tes = peringatan = None
            if valid and kelulusan:
                if tanggal is None:
                    tanpa_tanggal += 1
                else:
                    angkatan = (
                        mahasiswa.angkatan
                        if mahasiswa is not None
                        else mahasiswa_baru['angkatan']
                    )
                    semester_tes, peringatan = info_tanggal(angkatan, tanggal)
                    if peringatan:
                        peringatan_count += 1
            keterangan = _keterangan(
                valid,
                mahasiswa_baru if baru else None,
                percobaan,
                existing_scores.get(raw_nim, {}),
            )
            if semester_tes is not None:
                keterangan = ' • '.join(
                    item
                    for item in (
                        keterangan,
                        peringatan or f'Tes di semester {semester_tes}',
                    )
                    if item
                )

            row_payload = {
                'baris': row_number,
                'nim': raw_nim,
                'nama': display_name,
                'nilai': (
                    format_decimal(nilai)
                    if nilai is not None
                    else None
                ),
                'valid': valid,
                'status': 'VALID' if valid else 'DITOLAK',
                'alasan': alasan,
                'mahasiswa_baru': baru,
                'keterangan': keterangan,
                'tanggal_tes': (
                    tanggal.isoformat() if valid and tanggal else None
                ),
                'semester_tes': semester_tes,
                'peringatan': peringatan,
            }
            rows.append(row_payload)

            if valid:
                valid_rows.append(
                    {
                        'nim': raw_nim,
                        'nama': display_name,
                        'nilai': nilai,
                        'tanggal_tes': tanggal,
                        'mahasiswa_baru': (
                            {
                                'kode_prodi': (
                                    mahasiswa_baru['prodi'].kode_prodi
                                ),
                                'angkatan': mahasiswa_baru['angkatan'],
                            }
                            if baru
                            else None
                        ),
                    },
                )

        return {
            'total': len(rows),
            'valid': len(valid_rows),
            'ditolak': rejected_count,
            'mahasiswa_baru': new_student_count,
            's5_tanpa_tanggal': tanpa_tanggal,
            'peringatan': peringatan_count,
            'kelulusan': kelulusan,
            'rows': rows,
            'valid_rows': valid_rows,
        }
    finally:
        workbook.close()


def _hapus_pratinjau_kedaluwarsa():
    """Hapus berkas pratinjau yang ditinggal (tidak dikonfirmasi/dibatalkan)
    setelah lewat masa berlaku, supaya data peserta tidak menumpuk di disk."""
    batas = time.time() - settings.FLEX_IMPORT_TOKEN_TTL
    for path in _temp_dir().glob('*'):
        if path.suffix not in ('.xlsx', '.json'):
            continue
        try:
            if path.stat().st_mtime < batas:
                path.unlink()
        except OSError:
            pass


def _token():
    _hapus_pratinjau_kedaluwarsa()
    for _ in range(5):
        candidate = secrets.token_urlsafe(32)
        file_path, metadata_path = _paths_for_token(candidate)
        if not file_path.exists() and not metadata_path.exists():
            return candidate
    raise APIError('Gagal membuat token pratinjau.', 500)


def _save_upload(uploaded_file, file_path):
    uploaded_file.seek(0)
    with open(file_path, 'wb') as destination:
        for chunk in uploaded_file.chunks():
            destination.write(chunk)
    try:
        os.chmod(file_path, 0o600)
    except OSError:
        pass


def preview_import(uploaded_file, kode_tes, admin, percobaan=1, tanggal_tes=None):
    if uploaded_file is None:
        raise APIError('Berkas Excel wajib diunggah.', 400)

    filename = Path(uploaded_file.name or '').name
    if Path(filename).suffix.lower() != '.xlsx':
        raise APIError('Berkas harus berformat .xlsx.', 400)

    if uploaded_file.size is None or uploaded_file.size > settings.FLEX_IMPORT_MAX_BYTES:
        raise APIError('Ukuran berkas maksimal 5 MB.', 400)

    jenis_tes = _jenis_tes(kode_tes)
    percobaan = parse_percobaan(percobaan)
    pastikan_boleh_diulang(jenis_tes, percobaan)
    tanggal = parse_tanggal(tanggal_tes) if _is_kelulusan(jenis_tes) else None
    token = _token()
    file_path, metadata_path = _paths_for_token(token)
    created_at = time.time()

    try:
        _save_upload(uploaded_file, file_path)
        parsed = _validate_workbook(file_path, jenis_tes, percobaan, tanggal)
        metadata = {
            'token': token,
            'kode_tes': jenis_tes.kode_tes,
            'percobaan': percobaan,
            'tanggal_tes': tanggal.isoformat() if tanggal else None,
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

    return {
        'token': token,
        'kode_tes': jenis_tes.kode_tes,
        'jenis_tes': jenis_tes.nama,
        'percobaan': percobaan,
        'nama_berkas': filename,
        'kedaluwarsa_pada': datetime.fromtimestamp(
            created_at + settings.FLEX_IMPORT_TOKEN_TTL,
            tz=timezone.get_current_timezone(),
        ).isoformat(),
        'tanggal_tes': tanggal.isoformat() if tanggal else None,
        'kelulusan': parsed['kelulusan'],
        'ringkasan': {
            'total': parsed['total'],
            'valid': parsed['valid'],
            'ditolak': parsed['ditolak'],
            'mahasiswa_baru': parsed['mahasiswa_baru'],
            's5_tanpa_tanggal': parsed['s5_tanpa_tanggal'],
            'peringatan': parsed['peringatan'],
        },
        'valid': parsed['valid'],
        'ditolak': parsed['ditolak'],
        'mahasiswa_baru': parsed['mahasiswa_baru'],
        'baris': parsed['rows'],
    }


def _load_preview(token, admin):
    file_path, metadata_path = _paths_for_token(token)
    if not file_path.exists() or not metadata_path.exists():
        raise APIError('Pratinjau impor tidak ditemukan.', 404)

    metadata = _read_metadata(metadata_path)
    if metadata.get('admin_id') != admin.pk:
        raise APIError('Pratinjau impor tidak ditemukan.', 404)

    created_at = metadata.get('created_at')
    try:
        expired = time.time() - float(created_at) > settings.FLEX_IMPORT_TOKEN_TTL
    except (TypeError, ValueError):
        expired = True

    if expired:
        _delete_preview_files(token)
        raise APIError('Pratinjau impor sudah kedaluwarsa.', 410)

    return file_path, metadata_path, metadata


def confirm_import(token, admin):
    file_path, metadata_path, metadata = _load_preview(token, admin)
    if metadata.get('peserta', Peserta.MAHASISWA) != Peserta.MAHASISWA:
        raise APIError('Pratinjau ini bukan impor skor mahasiswa.', 400)
    if metadata.get('mode') == 'gabungan':
        raise APIError('Pratinjau ini impor gabungan (S1-S4 + Public Test).', 400)
    jenis_tes = _jenis_tes(metadata.get('kode_tes'))
    percobaan = parse_percobaan(metadata.get('percobaan'))
    tanggal = metadata.get('tanggal_tes')
    parsed = _validate_workbook(
        file_path,
        jenis_tes,
        percobaan,
        date.fromisoformat(tanggal) if tanggal else None,
    )

    if not parsed['valid_rows']:
        raise APIError(
            'Tidak ada baris valid yang dapat disimpan.',
            400,
            extra={
                'ringkasan': {
                    'total': parsed['total'],
                    'valid': parsed['valid'],
                    'ditolak': parsed['ditolak'],
                },
                'baris': parsed['rows'],
            },
        )

    try:
        with transaction.atomic():
            batch = BatchImpor.objects.create(
                kode_tes=jenis_tes,
                nama_berkas=metadata.get('nama_berkas', 'impor.xlsx')[:255],
                id_admin=admin,
                jumlah_valid=parsed['valid'],
                jumlah_ditolak=parsed['ditolak'],
                percobaan=percobaan,
                status=BatchImpor.Status.AKTIF,
            )
            # Daftarkan dulu mahasiswa baru (NIM belum terdaftar).
            Mahasiswa.objects.bulk_create(
                [
                    Mahasiswa(
                        nim=row['nim'],
                        nama=row['nama'],
                        kode_prodi_id=row['mahasiswa_baru']['kode_prodi'],
                        angkatan=row['mahasiswa_baru']['angkatan'],
                        id_batch_daftar=batch,
                    )
                    for row in parsed['valid_rows']
                    if row['mahasiswa_baru'] is not None
                ],
                batch_size=500,
            )
            Skor.objects.bulk_create(
                [
                    Skor(
                        nim_id=row['nim'],
                        kode_tes=jenis_tes,
                        nilai=row['nilai'],
                        id_batch=batch,
                        sumber=Skor.Sumber.IMPOR,
                        percobaan=percobaan,
                        tanggal_tes=row['tanggal_tes'],
                        dipakai=False,
                    )
                    for row in parsed['valid_rows']
                ],
                batch_size=500,
            )
            refresh_dipakai(
                (row['nim'], jenis_tes.kode_tes)
                for row in parsed['valid_rows']
            )
            log_action(
                admin,
                LogAudit.Aksi.IMPOR,
                (
                    f'Impor batch #{batch.id_batch} '
                    f'({batch.nama_berkas}) untuk {jenis_tes.nama}'
                    f'{" (tes ke-2)" if percobaan > 1 else ""}: '
                    f'{parsed["valid"]} valid, {parsed["ditolak"]} ditolak, '
                    f'{parsed["mahasiswa_baru"]} mahasiswa baru didaftarkan.'
                ),
            )
    except IntegrityError as error:
        raise APIError(
            (
                'Sebagian skor atau mahasiswa sudah ada. '
                'Silakan perbarui pratinjau.'
            ),
            409,
        ) from error

    _delete_preview_files(token)
    return {
        'batch': serialize_batch(batch),
        'ringkasan': {
            'total': parsed['total'],
            'valid': parsed['valid'],
            'ditolak': parsed['ditolak'],
            'mahasiswa_baru': parsed['mahasiswa_baru'],
        },
    }


def cancel_preview(token, admin):
    _load_preview(token, admin)
    _delete_preview_files(token)
    return {'detail': 'Pratinjau impor dibatalkan.'}


BATCH_MODEL = {
    Peserta.MAHASISWA: Skor,
    Peserta.DOSEN: SkorToefl,
    Peserta.TENDIK: SkorOfficeComm,
}
BATCH_JENIS = {
    Peserta.DOSEN: 'TOEFL Dosen',
    Peserta.TENDIK: 'Office Communication Tendik',
}


def _batch_scores(batch):
    return BATCH_MODEL[batch.peserta].objects.filter(id_batch=batch)


def _is_gabungan(batch):
    return batch.peserta == Peserta.MAHASISWA and not batch.kode_tes_id


def serialize_batch(batch):
    gabungan = _is_gabungan(batch)
    if batch.kode_tes_id:
        jenis = batch.kode_tes.nama
    elif gabungan:
        jenis = 'Gabungan (S1\u2013S4 + Public Test)'
    else:
        jenis = BATCH_JENIS.get(batch.peserta, batch.peserta)
    return {
        'id_batch': batch.id_batch,
        'peserta': batch.peserta,
        'kode_tes': batch.kode_tes_id,
        'mode': 'GABUNGAN' if gabungan else 'PER_TES',
        'jenis_tes': jenis,
        'nama_berkas': batch.nama_berkas,
        'waktu': batch.waktu.isoformat(),
        'admin': {
            'id_admin': batch.id_admin_id,
            'username': batch.id_admin.username,
        },
        'jumlah_valid': batch.jumlah_valid,
        'jumlah_ditolak': batch.jumlah_ditolak,
        'percobaan': batch.percobaan,
        'status': batch.status,
        'jumlah_skor': _batch_scores(batch).count(),
        'jumlah_diubah': (
            batch.perubahan_skor.count() if gabungan else 0
        ),
        'jumlah_mahasiswa_baru': (
            batch.mahasiswa_didaftarkan.count()
            if batch.peserta == Peserta.MAHASISWA
            else 0
        ),
    }


def list_batches(peserta=None):
    peserta = str(peserta or Peserta.MAHASISWA).strip().upper()
    if peserta not in Peserta.values:
        raise APIError('Jenis peserta tidak valid.', 400)
    queryset = (
        BatchImpor.objects.select_related('kode_tes', 'id_admin')
        .filter(peserta=peserta)
        .order_by('-waktu')
    )
    return [serialize_batch(batch) for batch in queryset]


def cancel_batch(batch_id, admin):
    with transaction.atomic():
        batch = (
            BatchImpor.objects.select_for_update()
            .select_related('kode_tes')
            .filter(pk=batch_id)
            .first()
        )
        if batch is None:
            raise APIError('Batch impor tidak ditemukan.', 404)
        if batch.status != BatchImpor.Status.AKTIF:
            raise APIError('Batch impor sudah dibatalkan.', 400)

        batch_scores = _batch_scores(batch)
        restored_count = 0
        skipped_count = 0
        removed_students = 0
        if batch.peserta != Peserta.MAHASISWA:
            deleted_count, _ = batch_scores.delete()
        else:
            affected = list(
                batch_scores.values_list('nim_id', 'kode_tes_id'),
            )
            # Impor gabungan: kembalikan nilai lama yang ditimpa.
            restored, skipped_count = _restore_changes(batch)
            restored_count = len(restored)
            affected.extend(restored)
            deleted_count, _ = batch_scores.delete()
            # Jika tes ke-2 dibatalkan, tes ke-1 kembali dipakai.
            refresh_dipakai(affected)
            # Mahasiswa yang didaftarkan batch ini dan tidak punya skor lain
            # ikut dihapus; yang masih punya skor tetap dipertahankan.
            _, removed = Mahasiswa.objects.filter(
                id_batch_daftar=batch,
                skor__isnull=True,
            ).delete()
            removed_students = removed.get(Mahasiswa._meta.label, 0)
        batch.status = BatchImpor.Status.DIBATALKAN
        batch.save(update_fields=['status'])
        detail = (
            f'Membatalkan batch #{batch.id_batch} '
            f'({batch.nama_berkas}) dan menghapus '
            f'{deleted_count} skor.'
        )
        if restored_count or skipped_count:
            detail += f' {restored_count} nilai dikembalikan ke nilai lama.'
        if skipped_count:
            detail += (
                f' {skipped_count} nilai tidak dikembalikan karena sudah '
                'diubah lagi setelah impor.'
            )
        if removed_students:
            detail += (
                f' {removed_students} mahasiswa yang didaftarkan batch ini '
                'dihapus.'
            )
        log_action(admin, LogAudit.Aksi.BATAL_BATCH, detail)

    return {
        'batch': serialize_batch(batch),
        'skor_dihapus': deleted_count,
        'nilai_dikembalikan': restored_count,
        'perubahan_dilewati': skipped_count,
        'mahasiswa_dihapus': removed_students,
    }


def _restore_changes(batch):
    """Kembalikan nilai yang ditimpa impor gabungan.

    Nilai yang sudah diubah lagi setelah impor (manual atau impor lain)
    tidak disentuh. Kembalikan ([(nim, kode_tes)], jumlah_dilewati).
    """
    changes = list(
        PerubahanSkorImpor.objects.filter(
            id_batch=batch,
            dikembalikan=False,
        ),
    )
    if not changes:
        return [], 0
    scores = Skor.objects.select_for_update().in_bulk(
        [change.id_skor_id for change in changes if change.id_skor_id],
    )
    restored = []
    skipped = 0
    to_update = []
    for change in changes:
        skor = scores.get(change.id_skor_id)
        if (
            skor is None
            or skor.nilai != change.nilai_baru
            or (skor.listening, skor.reading)
            != (change.listening_baru, change.reading_baru)
        ):
            skipped += 1
            continue
        skor.nilai = change.nilai_lama
        skor.listening = change.listening_lama
        skor.reading = change.reading_lama
        to_update.append(skor)
        change.dikembalikan = True
        restored.append((skor.nim_id, skor.kode_tes_id))
    Skor.objects.bulk_update(
        to_update,
        ['nilai', 'listening', 'reading'],
        batch_size=500,
    )
    PerubahanSkorImpor.objects.bulk_update(
        [change for change in changes if change.dikembalikan],
        ['dikembalikan'],
        batch_size=500,
    )
    return restored, skipped


def _validate_manual_score(nim, kode_tes, data):
    """Cek NIM, jenis tes, dan rentang nilai.

    Tes berskala TOEIC Non-FSIP (S1, S4, Public Test) wajib diisi Listening
    dan Reading; nilainya dihitung = Listening + Reading (field nilai dari
    klien diabaikan). Kembalikan (mahasiswa, jenis_tes, nilai, L, R).
    """
    mahasiswa = Mahasiswa.objects.filter(pk=nim).select_related(
        'kode_prodi__kode_fakultas',
    ).first()
    if mahasiswa is None:
        raise APIError('NIM tidak terdaftar.', 400)

    jenis_tes = JenisTes.objects.filter(pk=kode_tes).first()
    if jenis_tes is None:
        raise APIError('Jenis tes tidak valid.', 400)

    alasan = _alasan_jalur(jenis_tes, mahasiswa)
    if alasan is not None:
        raise APIError(f'{alasan}.', 400)

    listening = reading = None
    if pakai_komponen(jenis_tes):
        listening = parse_komponen(data.get('listening'), 'Listening')
        reading = parse_komponen(data.get('reading'), 'Reading')
        if listening is None or reading is None:
            raise APIError(
                f'{jenis_tes.nama} diisi per bagian: skor Listening dan '
                'Reading wajib diisi (total dihitung otomatis).',
                400,
            )
        nilai = total_komponen(listening, reading)
    else:
        if data.get('nilai') in (None, ''):
            raise APIError('Nilai skor wajib diisi.', 400)
        nilai = to_decimal(data.get('nilai'))
    if not (jenis_tes.nilai_min <= nilai <= jenis_tes.nilai_maks):
        raise APIError('Skor di luar rentang.', 400)

    return mahasiswa, jenis_tes, nilai, listening, reading


def _label_nilai(nilai, listening, reading):
    """'640 (L 300 + R 340)' atau '640'."""
    komponen = label_komponen(listening, reading)
    return format_decimal(nilai) + (f' ({komponen})' if komponen else '')


def _label_percobaan(percobaan):
    return f' (tes ke-{percobaan})' if percobaan > 1 else ''


def _label_tanggal(tanggal, angkatan):
    if tanggal is None:
        return ''
    semester, _ = info_tanggal(angkatan, tanggal)
    return f', tanggal tes {tanggal.isoformat()} (semester {semester})'


def serialize_score(skor):
    return {
        'id_skor': skor.id_skor,
        'nim': skor.nim_id,
        'nama': skor.nim.nama,
        'kode_tes': skor.kode_tes_id,
        'semester': skor.kode_tes.semester,
        'nilai': format_decimal(skor.nilai),
        'listening': skor.listening,
        'reading': skor.reading,
        'percobaan': skor.percobaan,
        'dipakai': skor.dipakai,
        'id_batch': skor.id_batch_id,
        'sumber': skor.sumber,
        'dibuat_pada': skor.dibuat_pada.isoformat(),
        'tanggal_tes': (
            skor.tanggal_tes.isoformat() if skor.tanggal_tes else None
        ),
        'semester_tes': (
            info_tanggal(skor.nim.angkatan, skor.tanggal_tes)[0]
            if skor.tanggal_tes
            else None
        ),
    }


def create_manual_score(admin, data):
    nim = str(data.get('nim') or '').strip()
    kode_tes = str(data.get('kode_tes') or '').strip().upper()
    percobaan = parse_percobaan(data.get('percobaan'))

    mahasiswa, jenis_tes, nilai, listening, reading = _validate_manual_score(
        nim,
        kode_tes,
        data,
    )
    pastikan_boleh_diulang(jenis_tes, percobaan)
    tanggal = (
        parse_tanggal(data.get('tanggal_tes'))
        if _is_kelulusan(jenis_tes)
        else None
    )

    existing = nilai_per_percobaan([mahasiswa.nim], jenis_tes).get(
        mahasiswa.nim,
        {},
    )
    _, batas_lulus = aturan_kelulusan(jenis_tes.jalur)
    alasan = alasan_ditolak(percobaan, existing, batas_lulus)
    if alasan is not None:
        # 409 = skor percobaan ini sudah ada (frontend akan memperbaruinya).
        raise APIError(f'{alasan}.', 409 if percobaan in existing else 400)

    with transaction.atomic():
        skor = Skor.objects.create(
            nim=mahasiswa,
            kode_tes=jenis_tes,
            nilai=nilai,
            listening=listening,
            reading=reading,
            sumber=Skor.Sumber.MANUAL,
            percobaan=percobaan,
            tanggal_tes=tanggal,
            dipakai=False,
        )
        refresh_dipakai([(mahasiswa.nim, jenis_tes.kode_tes)])
        skor.refresh_from_db()
        log_action(
            admin,
            LogAudit.Aksi.UBAH_SKOR,
            (
                f'Menambah skor manual {mahasiswa.nim} '
                f'{jenis_tes.kode_tes}{_label_percobaan(percobaan)}'
                f'={_label_nilai(nilai, listening, reading)}'
                f'{_label_tanggal(tanggal, mahasiswa.angkatan)}.'
            ),
        )
    return serialize_score(skor)


def update_manual_score(admin, id_skor, data):
    skor = (
        Skor.objects.select_related('nim', 'kode_tes')
        .filter(pk=id_skor)
        .first()
    )
    if skor is None:
        raise APIError('Skor tidak ditemukan.', 404)

    _, _, nilai, listening, reading = _validate_manual_score(
        skor.nim_id,
        skor.kode_tes_id,
        data,
    )

    # Tanggal tes hanya untuk tes kelulusan, dan hanya jika dikirim.
    ubah_tanggal = 'tanggal_tes' in data and _is_kelulusan(skor.kode_tes)
    tanggal = parse_tanggal(data.get('tanggal_tes')) if ubah_tanggal else None

    old_value = _label_nilai(skor.nilai, skor.listening, skor.reading)
    with transaction.atomic():
        skor.nilai = nilai
        skor.listening = listening
        skor.reading = reading
        fields = ['nilai', 'listening', 'reading']
        if ubah_tanggal:
            skor.tanggal_tes = tanggal
            fields.append('tanggal_tes')
        skor.save(update_fields=fields)
        refresh_dipakai([(skor.nim_id, skor.kode_tes_id)])
        skor.refresh_from_db()
        log_action(
            admin,
            LogAudit.Aksi.UBAH_SKOR,
            (
                f'Mengubah skor {skor.nim_id} {skor.kode_tes_id}'
                f'{_label_percobaan(skor.percobaan)} '
                f'dari {old_value} menjadi {_label_nilai(nilai, listening, reading)}'
                f'{_label_tanggal(skor.tanggal_tes, skor.nim.angkatan)}.'
            ),
        )
    return serialize_score(skor)
