"""Office Communication tendik: nilai akhir, input manual, impor, statistik.

Nilai akhir 0-100, lulus bila >= batas (default 75). Satu nilai per tendik
per tahun; remedial dicatat sebagai nilai tahun berikutnya dan kelulusan
memakai nilai tertinggi. Persentase kelulusan dihitung dari peserta
(tendik yang sudah punya nilai), bukan dari seluruh tendik.
"""

import re
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from io import BytesIO

from django.db import IntegrityError, transaction
from django.db.models import Count, Q
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill

from flex.models import (
    BatchImpor,
    LogAudit,
    Peserta,
    Skor,
    SkorOfficeComm,
    Tendik,
    UnitKerja,
)
from flex.services.aturan_peserta import TUJUAN_TENDIK, parameter_aktif
from flex.services.audit_logger import log_action
from flex.services.errors import APIError
from flex.services.peserta_umum import (
    TAHUN_MIN,
    cek_tahun,
    hapus_pratinjau,
    muat_pratinjau,
    normalisasi_nomor,
    persen,
    rata,
    read_rows,
    simpan_pratinjau,
    tahun_ini,
)
from flex.services.utils import format_decimal


NILAI_MIN = Decimal('0')
NILAI_MAKS = Decimal('100')
NIP_PATTERN = re.compile(r'^\d{5,20}$')
NAMA_PELATIHAN = 'Office Communication'

KOLOM_IMPOR = {
    'nip': ('nip', 'nip pegawai'),
    'nama': ('nama', 'nama tendik', 'nama pegawai'),
    'unit': ('unit kerja', 'unit', 'unit_kerja'),
    'tahun': ('tahun', 'tahun pelatihan'),
    'nilai': ('nilai', 'nilai akhir'),
}


# ---------------------------------------------------------------------------
# Aturan dan validasi
# ---------------------------------------------------------------------------


def aturan_tendik():
    """Batas lulus & target dari aturan aktif (halaman Aturan)."""
    return parameter_aktif(TUJUAN_TENDIK)


def referensi_tendik():
    return {
        **aturan_tendik(),
        'nama_pelatihan': NAMA_PELATIHAN,
        'nilai_min': format_decimal(NILAI_MIN),
        'nilai_maks': format_decimal(NILAI_MAKS),
        'tahun_min': TAHUN_MIN,
        'tahun_maks': tahun_ini(),
        'unit_kerja': [
            {
                'id_unit': unit.id_unit,
                'nama': unit.nama,
                'jumlah_tendik': unit.jumlah_tendik,
            }
            for unit in UnitKerja.objects.annotate(
                jumlah_tendik=Count('tendik'),
            ).order_by('nama')
        ],
    }


def kunci_unit(nama):
    return re.sub(r'\s+', ' ', str(nama or '').strip()).lower()


def _rapikan_nama(nama):
    return re.sub(r'\s+', ' ', str(nama or '').strip())


def _alasan_nip(nip):
    if not nip:
        return 'NIP wajib diisi'
    if not NIP_PATTERN.match(nip):
        return 'NIP harus 5-20 digit angka'
    return None


def _cek_nilai(value):
    """Kembalikan (Decimal 2 desimal, alasan_ditolak)."""
    if value is None or str(value).strip() == '' or isinstance(value, bool):
        return None, 'Nilai wajib diisi'
    try:
        nilai = Decimal(str(value).strip().replace(',', '.'))
    except (InvalidOperation, ValueError):
        return None, 'Nilai harus berupa angka'
    if not nilai.is_finite():
        return None, 'Nilai harus berupa angka'
    nilai = nilai.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
    if not NILAI_MIN <= nilai <= NILAI_MAKS:
        return None, 'Nilai harus antara 0 dan 100'
    return nilai, None


def _terbaik(scores):
    if not scores:
        return None
    return max(scores, key=lambda item: (item['nilai'], item['tahun']))


def _status(terbaik, batas):
    if terbaik is None:
        return 'BELUM_IKUT'
    return 'LULUS' if terbaik['nilai'] >= batas else 'REMEDIAL'


# ---------------------------------------------------------------------------
# Serialisasi dan pencarian
# ---------------------------------------------------------------------------

_SCORE_FIELDS = ('id_skor', 'nip_id', 'tahun', 'nilai', 'sumber', 'id_batch_id')


def _serialize_score(item, batas):
    return {
        'id_skor': item['id_skor'],
        'nip': item['nip_id'],
        'tahun': item['tahun'],
        'nilai': format_decimal(item['nilai']),
        'lulus': item['nilai'] >= batas,
        'sumber': item['sumber'],
        'id_batch': item['id_batch_id'],
    }


def _serialize_tendik(tendik, scores, batas):
    scores = sorted(scores, key=lambda item: item['tahun'])
    terbaik = _terbaik(scores)
    return {
        'nip': tendik.nip,
        'nama': tendik.nama,
        'unit': {'id_unit': tendik.id_unit_id, 'nama': tendik.id_unit.nama},
        'skor': [_serialize_score(item, batas) for item in scores],
        'terbaik': _serialize_score(terbaik, batas) if terbaik else None,
        'status': _status(terbaik, batas),
    }


def _scores_by_tendik(nip_list):
    grouped = {}
    for item in SkorOfficeComm.objects.filter(nip_id__in=nip_list).values(
        *_SCORE_FIELDS,
    ):
        grouped.setdefault(item['nip_id'], []).append(item)
    return grouped


def _unit_id(value):
    if value in (None, ''):
        return None
    try:
        return int(value)
    except (TypeError, ValueError) as error:
        raise APIError('Unit kerja tidak valid.', 400) from error


def list_tendik(params):
    batas = aturan_tendik()['batas_lulus']
    queryset = Tendik.objects.select_related('id_unit').order_by('nama')

    q = str(params.get('q') or '').strip()
    if q:
        queryset = queryset.filter(Q(nama__icontains=q) | Q(nip__startswith=q))
    id_unit = _unit_id(params.get('unit'))
    if id_unit is not None:
        queryset = queryset.filter(id_unit_id=id_unit)

    try:
        page = max(1, int(params.get('page') or 1))
        page_size = min(100, max(1, int(params.get('page_size') or 25)))
    except (TypeError, ValueError) as error:
        raise APIError('Parameter halaman tidak valid.', 400) from error

    count = queryset.count()
    tendik_page = list(queryset[(page - 1) * page_size:page * page_size])
    scores = _scores_by_tendik([tendik.nip for tendik in tendik_page])
    return {
        'count': count,
        'page': page,
        'page_size': page_size,
        'results': [
            _serialize_tendik(tendik, scores.get(tendik.nip, []), batas)
            for tendik in tendik_page
        ],
    }


def get_tendik(nip):
    tendik = (
        Tendik.objects.select_related('id_unit')
        .filter(pk=normalisasi_nomor(nip))
        .first()
    )
    if tendik is None:
        raise APIError('Tendik tidak ditemukan.', 404)
    scores = _scores_by_tendik([tendik.nip]).get(tendik.nip, [])
    return _serialize_tendik(tendik, scores, aturan_tendik()['batas_lulus'])


# ---------------------------------------------------------------------------
# Input manual
# ---------------------------------------------------------------------------


def _unit_untuk(nama):
    """Ambil atau buat unit kerja berdasarkan nama (tanpa beda kapitalisasi)."""
    nama = _rapikan_nama(nama)
    unit, created = UnitKerja.objects.get_or_create(
        kunci=kunci_unit(nama),
        defaults={'nama': nama},
    )
    return unit, created


def create_office_score(admin, data):
    nip = normalisasi_nomor(data.get('nip'))
    alasan = _alasan_nip(nip)
    if alasan:
        raise APIError(f'{alasan}.', 400)
    tahun, alasan = cek_tahun(data.get('tahun'))
    if alasan:
        raise APIError(f'{alasan}.', 400)
    nilai, alasan = _cek_nilai(data.get('nilai'))
    if alasan:
        raise APIError(f'{alasan}.', 400)

    existing = SkorOfficeComm.objects.filter(nip_id=nip, tahun=tahun).first()
    if existing is not None:
        raise APIError(
            f'Nilai {NAMA_PELATIHAN} {nip} tahun {tahun} sudah ada.',
            409,
            extra={'id_skor': existing.id_skor},
        )

    tendik = Tendik.objects.filter(pk=nip).first()
    tendik_baru = tendik is None
    if tendik_baru:
        nama = _rapikan_nama(data.get('nama'))
        nama_unit = _rapikan_nama(data.get('unit'))
        if not nama or not nama_unit:
            raise APIError(
                'Tendik belum terdaftar: nama dan unit kerja wajib diisi.',
                400,
            )
        if len(nama) > 100 or len(nama_unit) > 100:
            raise APIError('Nama dan unit kerja maksimal 100 karakter.', 400)

    unit_baru = False
    try:
        with transaction.atomic():
            if tendik_baru:
                unit, unit_baru = _unit_untuk(nama_unit)
                tendik = Tendik.objects.create(nip=nip, nama=nama, id_unit=unit)
            skor = SkorOfficeComm.objects.create(
                nip=tendik,
                tahun=tahun,
                nilai=nilai,
                sumber=Skor.Sumber.MANUAL,
            )
            catatan = ''
            if tendik_baru:
                catatan = ' (tendik baru didaftarkan'
                catatan += ', unit kerja baru)' if unit_baru else ')'
            log_action(
                admin,
                LogAudit.Aksi.UBAH_SKOR,
                (
                    f'Menambah nilai {NAMA_PELATIHAN} tendik {nip} tahun '
                    f'{tahun} = {format_decimal(nilai)}{catatan}.'
                ),
            )
    except IntegrityError as error:
        raise APIError(
            'Data tendik atau nilai ini baru saja disimpan. Muat ulang data.',
            409,
        ) from error

    return {
        **get_tendik(nip),
        'id_skor': skor.id_skor,
        'tendik_baru': tendik_baru,
        'unit_baru': unit_baru,
    }


def update_office_score(admin, id_skor, data):
    skor = SkorOfficeComm.objects.filter(pk=id_skor).first()
    if skor is None:
        raise APIError('Nilai tidak ditemukan.', 404)

    tahun = skor.tahun
    if data.get('tahun') not in (None, ''):
        tahun, alasan = cek_tahun(data.get('tahun'))
        if alasan:
            raise APIError(f'{alasan}.', 400)
    nilai, alasan = _cek_nilai(data.get('nilai'))
    if alasan:
        raise APIError(f'{alasan}.', 400)
    if (
        tahun != skor.tahun
        and SkorOfficeComm.objects.filter(nip_id=skor.nip_id, tahun=tahun).exists()
    ):
        raise APIError(
            f'Nilai {NAMA_PELATIHAN} {skor.nip_id} tahun {tahun} sudah ada.',
            409,
        )

    lama = f'{skor.tahun} = {format_decimal(skor.nilai)}'
    with transaction.atomic():
        skor.tahun = tahun
        skor.nilai = nilai
        skor.save(update_fields=['tahun', 'nilai'])
        log_action(
            admin,
            LogAudit.Aksi.UBAH_SKOR,
            (
                f'Mengubah nilai {NAMA_PELATIHAN} tendik {skor.nip_id} dari '
                f'{lama} menjadi {tahun} = {format_decimal(nilai)}.'
            ),
        )
    return {**get_tendik(skor.nip_id), 'id_skor': skor.id_skor}


# ---------------------------------------------------------------------------
# Impor Excel
# ---------------------------------------------------------------------------


def generate_template():
    workbook = Workbook()
    worksheet = workbook.active
    worksheet.title = 'Template Impor'
    headers = ['NIP', 'Nama', 'Unit Kerja', 'Tahun', 'Nilai']
    fill = PatternFill('solid', fgColor='E2F0D9')
    for column, header in enumerate(headers, start=1):
        cell = worksheet.cell(row=1, column=column, value=header)
        cell.font = Font(bold=True)
        cell.fill = fill
        cell.alignment = Alignment(horizontal='center')
    for letter, width in zip('ABCDE', (22, 32, 32, 10, 10)):
        worksheet.column_dimensions[letter].width = width
    worksheet['A2'].number_format = '@'
    worksheet.freeze_panes = 'A2'

    aturan = aturan_tendik()
    info = workbook.create_sheet('Informasi')
    rows = [
        ('Pelatihan', f'{NAMA_PELATIHAN} Tenaga Kependidikan'),
        ('NIP', 'NIP pegawai, angka 5-20 digit. Spasi boleh.'),
        (
            'Tendik baru',
            'NIP yang belum terdaftar didaftarkan otomatis saat impor '
            'dikonfirmasi. Kolom Nama dan Unit Kerja wajib diisi.',
        ),
        (
            'Unit Kerja',
            'Tulis nama unit, mis. "Biro Akademik". Unit yang belum ada '
            'dibuat otomatis; huruf besar/kecil dan spasi tidak dibedakan.',
        ),
        ('Tahun', 'Tahun pelatihan. Satu nilai per tendik per tahun; '
                  'remedial dicatat pada tahun berikutnya.'),
        ('Nilai', 'Nilai akhir 0-100 (maksimal 2 angka desimal).'),
        (
            'Standar',
            f"Lulus bila nilai >= {aturan['batas_lulus']}; target "
            f"{aturan['target_persen']}% peserta lulus.",
        ),
        ('', ''),
        ('Unit Kerja Terdaftar', ''),
    ]
    rows += [('', unit.nama) for unit in UnitKerja.objects.order_by('nama')]
    for index, (label, value) in enumerate(rows, start=1):
        info.cell(row=index, column=1, value=label)
        info.cell(row=index, column=2, value=value)
    info.column_dimensions['A'].width = 22
    info.column_dimensions['B'].width = 90

    output = BytesIO()
    workbook.save(output)
    return output.getvalue(), 'template_impor_office_communication.xlsx'


def _validate_workbook(file_path):
    raw_rows = read_rows(
        file_path,
        KOLOM_IMPOR,
        ('nip', 'tahun', 'nilai'),
        'Template tidak valid: kolom NIP, Tahun, dan Nilai wajib ada.',
        'File tidak berisi data tendik.',
    )
    batas = aturan_tendik()['batas_lulus']

    nip_list = {normalisasi_nomor(item['nip']) for _, item in raw_rows}
    tendik_map = {
        tendik.nip: tendik
        for tendik in Tendik.objects.filter(nip__in=nip_list).select_related(
            'id_unit',
        )
    }
    existing = set(
        SkorOfficeComm.objects.filter(nip_id__in=nip_list).values_list(
            'nip_id',
            'tahun',
        ),
    )
    unit_map = {unit.kunci: unit for unit in UnitKerja.objects.all()}

    seen = set()
    tendik_baru = {}
    unit_baru = {}
    rows = []
    valid_rows = []
    for row_number, item in raw_rows:
        nip = normalisasi_nomor(item['nip'])
        nama = _rapikan_nama(item.get('nama'))
        nama_unit = _rapikan_nama(item.get('unit'))
        tahun = None
        nilai = None
        tendik = tendik_map.get(nip)
        keterangan = None
        baru = False

        alasan = _alasan_nip(nip)
        if alasan is None:
            tahun, alasan = cek_tahun(item['tahun'])
        if alasan is None:
            nilai, alasan = _cek_nilai(item['nilai'])
        if alasan is None and (nip, tahun) in seen:
            alasan = f'Duplikat NIP dan tahun {tahun} di berkas'
        if alasan is None and (nip, tahun) in existing:
            alasan = f'Nilai tahun {tahun} sudah ada (ubah lewat Input Manual)'
        if alasan is None and tendik is None:
            if nip in tendik_baru:
                baru = True
                nama = tendik_baru[nip]['nama']
                nama_unit = tendik_baru[nip]['unit']
                keterangan = 'Tendik baru (sama dengan baris sebelumnya)'
            elif not nama:
                alasan = 'NIP belum terdaftar: kolom Nama wajib diisi'
            elif not nama_unit:
                alasan = 'NIP belum terdaftar: kolom Unit Kerja wajib diisi'
            elif len(nama) > 100 or len(nama_unit) > 100:
                alasan = 'Nama dan Unit Kerja maksimal 100 karakter'
            else:
                baru = True
                kunci = kunci_unit(nama_unit)
                if kunci in unit_map:
                    nama_unit = unit_map[kunci].nama
                    keterangan = f'Tendik baru, unit {nama_unit}'
                else:
                    nama_unit = unit_baru.setdefault(kunci, nama_unit)
                    keterangan = f'Tendik baru, unit kerja baru "{nama_unit}"'
                tendik_baru[nip] = {'nama': nama, 'unit': nama_unit}
        if alasan is None and tendik is not None:
            nama = tendik.nama
            if nama_unit and kunci_unit(nama_unit) != tendik.id_unit.kunci:
                keterangan = (
                    f'Unit di berkas ({nama_unit}) diabaikan; tendik '
                    f'terdaftar di {tendik.id_unit.nama}'
                )
            nama_unit = tendik.id_unit.nama

        valid = alasan is None
        if valid:
            seen.add((nip, tahun))
            valid_rows.append({'nip': nip, 'tahun': tahun, 'nilai': nilai})
        rows.append(
            {
                'baris': row_number,
                'nip': nip,
                'nama': nama,
                'unit': nama_unit,
                'tahun': tahun,
                'nilai': format_decimal(nilai) if nilai is not None else None,
                'lulus': nilai is not None and nilai >= batas,
                'valid': valid,
                'status': 'VALID' if valid else 'DITOLAK',
                'alasan': alasan,
                'keterangan': keterangan,
                'tendik_baru': baru,
            },
        )

    return {
        'total': len(rows),
        'valid': len(valid_rows),
        'ditolak': len(rows) - len(valid_rows),
        'tendik_baru': tendik_baru,
        'unit_baru': unit_baru,
        'rows': rows,
        'valid_rows': valid_rows,
    }


def _ringkasan(parsed):
    return {
        'total': parsed['total'],
        'valid': parsed['valid'],
        'ditolak': parsed['ditolak'],
        'tendik_baru': len(parsed['tendik_baru']),
        'unit_baru': len(parsed['unit_baru']),
    }


def preview_import(uploaded_file, admin):
    info, parsed = simpan_pratinjau(
        uploaded_file,
        admin,
        Peserta.TENDIK,
        _validate_workbook,
    )
    return {
        **info,
        'ringkasan': _ringkasan(parsed),
        'baris': parsed['rows'],
    }


def confirm_import(token, admin):
    from flex.services.impor_service import serialize_batch

    file_path, metadata = muat_pratinjau(
        token,
        admin,
        Peserta.TENDIK,
        f'{NAMA_PELATIHAN} tendik',
    )
    parsed = _validate_workbook(file_path)
    if not parsed['valid_rows']:
        raise APIError(
            'Tidak ada baris valid yang dapat disimpan.',
            400,
            extra={'ringkasan': _ringkasan(parsed), 'baris': parsed['rows']},
        )

    try:
        with transaction.atomic():
            batch = BatchImpor.objects.create(
                peserta=Peserta.TENDIK,
                kode_tes=None,
                nama_berkas=metadata.get('nama_berkas', 'impor.xlsx')[:255],
                id_admin=admin,
                jumlah_valid=parsed['valid'],
                jumlah_ditolak=parsed['ditolak'],
                status=BatchImpor.Status.AKTIF,
            )
            units = {}
            for data in parsed['tendik_baru'].values():
                kunci = kunci_unit(data['unit'])
                if kunci not in units:
                    units[kunci], _ = _unit_untuk(data['unit'])
            Tendik.objects.bulk_create(
                [
                    Tendik(
                        nip=nip,
                        nama=data['nama'],
                        id_unit=units[kunci_unit(data['unit'])],
                    )
                    for nip, data in parsed['tendik_baru'].items()
                ],
                batch_size=500,
            )
            SkorOfficeComm.objects.bulk_create(
                [
                    SkorOfficeComm(
                        nip_id=row['nip'],
                        tahun=row['tahun'],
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
                    f'Impor batch #{batch.id_batch} ({batch.nama_berkas}) '
                    f'untuk {NAMA_PELATIHAN} Tendik: {parsed["valid"]} valid, '
                    f'{parsed["ditolak"]} ditolak, '
                    f'{len(parsed["tendik_baru"])} tendik baru, '
                    f'{len(parsed["unit_baru"])} unit kerja baru.'
                ),
            )
    except IntegrityError as error:
        raise APIError(
            'Sebagian nilai atau tendik sudah ada. Silakan perbarui pratinjau.',
            409,
        ) from error

    hapus_pratinjau(token)
    return {
        'batch': serialize_batch(batch),
        'ringkasan': _ringkasan(parsed),
    }


# ---------------------------------------------------------------------------
# Dashboard
# ---------------------------------------------------------------------------


def _stats(nip_list, scores, batas, target):
    terbaik = [
        best
        for best in (_terbaik(scores.get(nip, [])) for nip in nip_list)
        if best is not None
    ]
    jumlah = len(nip_list)
    peserta = len(terbaik)
    lulus = sum(1 for item in terbaik if item['nilai'] >= batas)
    persen_lulus = persen(lulus, peserta)
    return {
        'jumlah_tendik': jumlah,
        'peserta': peserta,
        'persen_partisipasi': persen(peserta, jumlah),
        'lulus': lulus,
        'persen_lulus': persen_lulus,
        'target_tercapai': (
            persen_lulus is not None and Decimal(persen_lulus) >= target
        ),
        'remedial': peserta - lulus,
        'belum_ikut': jumlah - peserta,
        'rata_rata': rata([item['nilai'] for item in terbaik]),
    }


def _tahunan(nip_list, scores, batas, target):
    semua = [item for nip in nip_list for item in scores.get(nip, [])]
    if not semua:
        return []
    hasil = []
    for tahun in range(
        min(item['tahun'] for item in semua),
        max(item['tahun'] for item in semua) + 1,
    ):
        tes = [item for item in semua if item['tahun'] == tahun]
        sampai = {}
        for item in semua:
            if item['tahun'] <= tahun:
                sampai[item['nip_id']] = max(
                    sampai.get(item['nip_id'], item['nilai']),
                    item['nilai'],
                )
        peserta = len(sampai)
        lulus = sum(1 for nilai in sampai.values() if nilai >= batas)
        persen_lulus = persen(lulus, peserta)
        hasil.append(
            {
                'tahun': tahun,
                'n_tes': len(tes),
                'rata_rata': rata([item['nilai'] for item in tes]),
                'peserta': peserta,
                'lulus': lulus,
                'persen_lulus': persen_lulus,
                'target_tercapai': (
                    persen_lulus is not None and Decimal(persen_lulus) >= target
                ),
            },
        )
    return hasil


def _peningkatan(tahunan):
    """Rata-rata nilai tahun terakhir dikurangi tahun sebelumnya."""
    ada = [item for item in tahunan if item['rata_rata'] is not None]
    if len(ada) < 2:
        return None
    sebelum, sesudah = ada[-2], ada[-1]
    return {
        'dari_tahun': sebelum['tahun'],
        'ke_tahun': sesudah['tahun'],
        'nilai': format_decimal(
            Decimal(sesudah['rata_rata']) - Decimal(sebelum['rata_rata']),
        ),
    }


def get_dashboard(id_unit=None):
    aturan = aturan_tendik()
    batas = aturan['batas_lulus']
    target = aturan['target_persen']
    id_unit = _unit_id(id_unit)
    unit = None
    if id_unit is not None:
        unit = UnitKerja.objects.filter(pk=id_unit).first()
        if unit is None:
            raise APIError('Unit kerja tidak ditemukan.', 404)

    tendik_qs = Tendik.objects.select_related('id_unit').order_by('nama')
    if unit is not None:
        tendik_qs = tendik_qs.filter(id_unit=unit)
    tendik_list = list(tendik_qs)
    nip_list = [tendik.nip for tendik in tendik_list]
    scores = _scores_by_tendik(nip_list)
    tahunan = _tahunan(nip_list, scores, batas, target)

    data = {
        'filter': {
            'tingkat': 'unit' if unit else 'universitas',
            'id_unit': unit.id_unit if unit else None,
            'nama': unit.nama if unit else 'Universitas',
        },
        'aturan': {**aturan, 'nama_pelatihan': NAMA_PELATIHAN},
        'ringkasan': _stats(nip_list, scores, batas, target),
        'tahunan': tahunan,
        'peningkatan': _peningkatan(tahunan),
        'kelompok': [],
        'tendik': [],
    }

    if unit is None:
        per_unit = {}
        for tendik in tendik_list:
            per_unit.setdefault(tendik.id_unit, []).append(tendik.nip)
        data['kelompok'] = [
            {
                'id_unit': item.id_unit,
                'nama': item.nama,
                **_stats(nips, scores, batas, target),
            }
            for item, nips in sorted(
                per_unit.items(),
                key=lambda pair: pair[0].nama,
            )
        ]
    else:
        daftar = [
            _serialize_tendik(tendik, scores.get(tendik.nip, []), batas)
            for tendik in tendik_list
        ]
        daftar.sort(
            key=lambda item: (
                item['terbaik'] is None,
                -Decimal((item['terbaik'] or {}).get('nilai') or 0),
                item['nama'],
            ),
        )
        data['tendik'] = daftar
    return data


def rekap_rows(id_unit=None):
    """Data untuk PDF rekap Office Communication tendik."""
    data = get_dashboard(id_unit)
    batas = data['aturan']['batas_lulus']
    tendik_qs = Tendik.objects.select_related('id_unit').order_by(
        'id_unit__nama',
        'nama',
    )
    if data['filter']['id_unit'] is not None:
        tendik_qs = tendik_qs.filter(id_unit_id=data['filter']['id_unit'])
    tendik_list = list(tendik_qs)
    scores = _scores_by_tendik([tendik.nip for tendik in tendik_list])
    return data, [
        _serialize_tendik(tendik, scores.get(tendik.nip, []), batas)
        for tendik in tendik_list
    ]
