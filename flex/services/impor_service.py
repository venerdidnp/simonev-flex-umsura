import json
import os
import re
import secrets
import time
from datetime import datetime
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
    JenisTes,
    LogAudit,
    Mahasiswa,
    Skor,
)
from flex.services.audit_logger import log_action
from flex.services.errors import APIError
from flex.services.nim_service import NIM_PATTERN, NimResolver
from flex.services.utils import format_decimal, to_decimal


TOKEN_PATTERN = re.compile(r'^[A-Za-z0-9_-]{16,200}$')
VALID_TEST_CODES = {
    'MAPPING',
    'MKU',
    'CONVERSATION',
    'TOEIC_PEMBELAJARAN',
    'TOEIC_INTERNASIONAL',
}


def _jenis_tes(kode_tes):
    kode_tes = str(kode_tes or '').strip().upper()
    if kode_tes not in VALID_TEST_CODES:
        raise APIError('Jenis tes tidak valid.', 400)
    jenis_tes = JenisTes.objects.filter(pk=kode_tes).first()
    if jenis_tes is None:
        raise APIError('Jenis tes tidak ditemukan.', 400)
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
        '+ nomor urut (3), mis. 20251337023'
    )
    info['A7'] = 'Mahasiswa baru'
    info['B7'] = (
        'NIM yang belum terdaftar didaftarkan otomatis saat impor '
        'dikonfirmasi. Kolom Nama wajib diisi.'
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


def _validate_workbook(file_path, jenis_tes):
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
        required = {'nim', 'nama', 'nilai'}
        if not required.issubset(set(headers)):
            raise APIError(
                'Template tidak valid: kolom NIM, Nama, dan Nilai wajib ada.',
                400,
            )

        nim_column = headers.index('nim')
        nama_column = headers.index('nama')
        nilai_column = headers.index('nilai')

        raw_rows = []
        for row_number, row in enumerate(
            worksheet.iter_rows(min_row=2, values_only=True),
            start=2,
        ):
            values = list(row)
            while len(values) <= max(nim_column, nama_column, nilai_column):
                values.append(None)
            raw_nim = _normalize_nim(values[nim_column])
            raw_nama = _normalize_name(values[nama_column])
            raw_nilai = values[nilai_column]
            if raw_nim == '' and raw_nama == '' and (
                raw_nilai is None or str(raw_nilai).strip() == ''
            ):
                continue
            raw_rows.append(
                (row_number, raw_nim, raw_nama, raw_nilai),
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
        for _, raw_nim, _, _ in raw_rows:
            if raw_nim:
                nim_counts[raw_nim] = nim_counts.get(raw_nim, 0) + 1

        valid_nims = {
            raw_nim
            for _, raw_nim, _, _ in raw_rows
            if NIM_PATTERN.match(raw_nim)
        }
        mahasiswa_map = {
            mahasiswa.nim: mahasiswa
            for mahasiswa in Mahasiswa.objects.filter(nim__in=valid_nims)
        }
        resolver = NimResolver()
        existing_scores = set(
            Skor.objects.filter(
                nim_id__in=valid_nims,
                kode_tes=jenis_tes,
            ).values_list('nim_id', flat=True),
        )

        rows = []
        valid_rows = []
        rejected_count = 0
        new_student_count = 0
        for row_number, raw_nim, raw_nama, raw_nilai in raw_rows:
            alasan = None
            nilai = _parse_nilai(raw_nilai)
            # Diisi jika NIM belum terdaftar dan akan didaftarkan otomatis.
            mahasiswa_baru = None

            if not raw_nim:
                alasan = 'NIM kosong'
            elif not NIM_PATTERN.match(raw_nim):
                alasan = 'NIM harus 11 digit angka'
            elif raw_nim not in mahasiswa_map:
                mahasiswa_baru, alasan = _new_student(
                    resolver,
                    raw_nim,
                    raw_nama,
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
            elif raw_nim in existing_scores:
                alasan = (
                    'Skor ganda untuk NIM dan jenis tes yang sama'
                )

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
                'keterangan': (
                    (
                        'Mahasiswa baru: '
                        f"{mahasiswa_baru['prodi'].nama}, "
                        f"angkatan {mahasiswa_baru['angkatan']}"
                    )
                    if baru
                    else None
                ),
            }
            rows.append(row_payload)

            if valid:
                valid_rows.append(
                    {
                        'nim': raw_nim,
                        'nama': display_name,
                        'nilai': nilai,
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
            'rows': rows,
            'valid_rows': valid_rows,
        }
    finally:
        workbook.close()


def _token():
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


def preview_import(uploaded_file, kode_tes, admin):
    if uploaded_file is None:
        raise APIError('Berkas Excel wajib diunggah.', 400)

    filename = Path(uploaded_file.name or '').name
    if Path(filename).suffix.lower() != '.xlsx':
        raise APIError('Berkas harus berformat .xlsx.', 400)

    if uploaded_file.size is None or uploaded_file.size > settings.FLEX_IMPORT_MAX_BYTES:
        raise APIError('Ukuran berkas maksimal 5 MB.', 400)

    jenis_tes = _jenis_tes(kode_tes)
    token = _token()
    file_path, metadata_path = _paths_for_token(token)
    created_at = time.time()

    try:
        _save_upload(uploaded_file, file_path)
        parsed = _validate_workbook(file_path, jenis_tes)
        metadata = {
            'token': token,
            'kode_tes': jenis_tes.kode_tes,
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
        'nama_berkas': filename,
        'kedaluwarsa_pada': datetime.fromtimestamp(
            created_at + settings.FLEX_IMPORT_TOKEN_TTL,
            tz=timezone.get_current_timezone(),
        ).isoformat(),
        'ringkasan': {
            'total': parsed['total'],
            'valid': parsed['valid'],
            'ditolak': parsed['ditolak'],
            'mahasiswa_baru': parsed['mahasiswa_baru'],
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
    jenis_tes = _jenis_tes(metadata.get('kode_tes'))
    parsed = _validate_workbook(file_path, jenis_tes)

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
                    )
                    for row in parsed['valid_rows']
                ],
                batch_size=500,
            )
            log_action(
                admin,
                LogAudit.Aksi.IMPOR,
                (
                    f'Impor batch #{batch.id_batch} '
                    f'({batch.nama_berkas}) untuk {jenis_tes.nama}: '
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


def serialize_batch(batch):
    return {
        'id_batch': batch.id_batch,
        'kode_tes': batch.kode_tes_id,
        'nama_berkas': batch.nama_berkas,
        'waktu': batch.waktu.isoformat(),
        'admin': {
            'id_admin': batch.id_admin_id,
            'username': batch.id_admin.username,
        },
        'jumlah_valid': batch.jumlah_valid,
        'jumlah_ditolak': batch.jumlah_ditolak,
        'status': batch.status,
        'jumlah_skor': Skor.objects.filter(id_batch=batch).count(),
    }


def list_batches():
    queryset = (
        BatchImpor.objects.select_related('kode_tes', 'id_admin')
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

        deleted_count, _ = Skor.objects.filter(id_batch=batch).delete()
        batch.status = BatchImpor.Status.DIBATALKAN
        batch.save(update_fields=['status'])
        log_action(
            admin,
            LogAudit.Aksi.BATAL_BATCH,
            (
                f'Membatalkan batch #{batch.id_batch} '
                f'({batch.nama_berkas}) dan menghapus '
                f'{deleted_count} skor.'
            ),
        )

    return {
        'batch': serialize_batch(batch),
        'skor_dihapus': deleted_count,
    }


def _validate_manual_score(nim, kode_tes, nilai, exclude_id=None):
    mahasiswa = Mahasiswa.objects.filter(pk=nim).first()
    if mahasiswa is None:
        raise APIError('NIM tidak terdaftar.', 400)

    jenis_tes = JenisTes.objects.filter(pk=kode_tes).first()
    if jenis_tes is None:
        raise APIError('Jenis tes tidak valid.', 400)

    nilai = to_decimal(nilai)
    if not (jenis_tes.nilai_min <= nilai <= jenis_tes.nilai_maks):
        raise APIError('Skor di luar rentang.', 400)

    duplicate = Skor.objects.filter(
        nim=mahasiswa,
        kode_tes=jenis_tes,
    )
    if exclude_id is not None:
        duplicate = duplicate.exclude(pk=exclude_id)
    if duplicate.exists():
        raise APIError(
            'Skor ganda untuk NIM dan jenis tes yang sama.',
            409,
        )

    return mahasiswa, jenis_tes, nilai


def serialize_score(skor):
    return {
        'id_skor': skor.id_skor,
        'nim': skor.nim_id,
        'nama': skor.nim.nama,
        'kode_tes': skor.kode_tes_id,
        'semester': skor.kode_tes.semester,
        'nilai': format_decimal(skor.nilai),
        'id_batch': skor.id_batch_id,
        'sumber': skor.sumber,
        'dibuat_pada': skor.dibuat_pada.isoformat(),
    }


def create_manual_score(admin, data):
    nim = str(data.get('nim') or '').strip()
    kode_tes = str(data.get('kode_tes') or '').strip().upper()
    nilai = data.get('nilai')

    mahasiswa, jenis_tes, nilai = _validate_manual_score(
        nim,
        kode_tes,
        nilai,
    )
    skor = Skor.objects.create(
        nim=mahasiswa,
        kode_tes=jenis_tes,
        nilai=nilai,
        sumber=Skor.Sumber.MANUAL,
    )
    log_action(
        admin,
        LogAudit.Aksi.UBAH_SKOR,
        (
            f'Menambah skor manual {mahasiswa.nim} '
            f'{jenis_tes.kode_tes}={format_decimal(nilai)}.'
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

    if 'nilai' not in data:
        raise APIError('Nilai skor wajib diisi.', 400)

    _, _, nilai = _validate_manual_score(
        skor.nim_id,
        skor.kode_tes_id,
        data.get('nilai'),
        exclude_id=skor.pk,
    )
    old_value = format_decimal(skor.nilai)
    skor.nilai = nilai
    skor.save(update_fields=['nilai'])
    log_action(
        admin,
        LogAudit.Aksi.UBAH_SKOR,
        (
            f'Mengubah skor {skor.nim_id} {skor.kode_tes_id} '
            f'dari {old_value} menjadi {format_decimal(nilai)}.'
        ),
    )
    return serialize_score(skor)
