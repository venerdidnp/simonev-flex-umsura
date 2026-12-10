"""TOEFL dosen: skor komponen, input manual, impor Excel, dan statistik.

Skor TOEFL ITP terdiri dari tiga komponen (Listening, Structure/Grammar,
Reading). Skor final = (L + S + R) x 10 / 3, dibulatkan, rentang 310-677.

Capaian dosen memakai nilai tertinggi: dosen dihitung mencapai batas
(default 450) sejak tahun pertama ia meraihnya, walaupun tes berikutnya
lebih rendah.
"""

import re
from decimal import ROUND_HALF_UP, Decimal
from io import BytesIO

from django.conf import settings
from django.db import IntegrityError, transaction
from django.db.models import Q
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill

from flex.models import (
    BatchImpor,
    Dosen,
    Fakultas,
    LogAudit,
    Peserta,
    Skor,
    SkorToefl,
)
from flex.services.audit_logger import log_action
from flex.services.errors import APIError
from flex.services.peserta_umum import (
    TAHUN_MIN,
    bilangan_bulat as _bilangan_bulat,
    cek_tahun as _cek_tahun,
    hapus_pratinjau,
    muat_pratinjau,
    normalisasi_nomor as _normalisasi_nidn,
    persen as _persen,
    rata as _rata,
    read_rows,
    simpan_pratinjau,
    tahun_ini as _tahun_ini,
)
from flex.services.utils import format_decimal


# (kode, nama, nilai minimal, nilai maksimal) sesuai skala TOEFL ITP.
KOMPONEN = (
    ('listening', 'Listening', 31, 68),
    ('structure', 'Structure / Grammar', 31, 68),
    ('reading', 'Reading', 31, 67),
)
SKOR_FINAL_MIN = 310
SKOR_FINAL_MAKS = 677
NIDN_PATTERN = re.compile(r'^\d{8,20}$')

# Nama kolom template impor dan alias yang juga diterima.
KOLOM_IMPOR = {
    'nidn': ('nidn/nip', 'nidn', 'nip', 'nidn / nip'),
    'nama': ('nama', 'nama dosen'),
    'fakultas': ('kode fakultas', 'fakultas', 'kode_fakultas'),
    'tahun': ('tahun', 'tahun tes'),
    'listening': ('listening',),
    'structure': (
        'structure',
        'structure/grammar',
        'structure / grammar',
        'grammar',
    ),
    'reading': ('reading',),
}


# ---------------------------------------------------------------------------
# Aturan dan perhitungan
# ---------------------------------------------------------------------------


def aturan_dosen():
    return {
        'batas_lulus': int(settings.FLEX_DOSEN_BATAS_LULUS),
        'target_persen': int(settings.FLEX_DOSEN_TARGET_PERSEN),
        'target_tahun': int(settings.FLEX_DOSEN_TARGET_TAHUN),
    }


def referensi_dosen():
    return {
        **aturan_dosen(),
        'komponen': [
            {'kode': kode, 'nama': nama, 'nilai_min': minimum, 'nilai_maks': maksimum}
            for kode, nama, minimum, maksimum in KOMPONEN
        ],
        'skor_final': {'nilai_min': SKOR_FINAL_MIN, 'nilai_maks': SKOR_FINAL_MAKS},
        'tahun_min': TAHUN_MIN,
        'tahun_maks': _tahun_ini(),
    }


def hitung_skor_final(listening, structure, reading):
    total = Decimal(listening + structure + reading) * 10 / 3
    return int(total.quantize(Decimal('1'), rounding=ROUND_HALF_UP))


def _alasan_nidn(nidn):
    if not nidn:
        return 'NIDN/NIP wajib diisi'
    if not NIDN_PATTERN.match(nidn):
        return 'NIDN/NIP harus 8-20 digit angka'
    return None


def _cek_komponen(values):
    """values: dict kode -> nilai mentah. Kembalikan (dict int, alasan)."""
    hasil = {}
    for kode, nama, minimum, maksimum in KOMPONEN:
        raw = values.get(kode)
        if raw is None or str(raw).strip() == '':
            return None, f'Skor {nama} wajib diisi'
        nilai = _bilangan_bulat(raw)
        if nilai is None:
            return None, f'Skor {nama} harus bilangan bulat'
        if not minimum <= nilai <= maksimum:
            return None, f'Skor {nama} harus antara {minimum} dan {maksimum}'
        hasil[kode] = nilai
    return hasil, None


def _terbaik(scores):
    """Skor dengan skor final tertinggi (tahun terbaru bila sama)."""
    if not scores:
        return None
    return max(scores, key=lambda item: (item['skor_final'], item['tahun']))


def _status(terbaik, batas):
    if terbaik is None:
        return 'BELUM_TES'
    return 'TERCAPAI' if terbaik['skor_final'] >= batas else 'PENDAMPINGAN'


# ---------------------------------------------------------------------------
# Serialisasi dan pencarian
# ---------------------------------------------------------------------------

_SCORE_FIELDS = (
    'id_skor',
    'nidn_id',
    'tahun',
    'listening',
    'structure',
    'reading',
    'skor_final',
    'sumber',
    'id_batch_id',
)


def _score_dict(skor):
    return {field: getattr(skor, field) for field in _SCORE_FIELDS}


def _serialize_score(item, batas):
    return {
        'id_skor': item['id_skor'],
        'nidn': item['nidn_id'],
        'tahun': item['tahun'],
        'listening': item['listening'],
        'structure': item['structure'],
        'reading': item['reading'],
        'skor_final': item['skor_final'],
        'tercapai': item['skor_final'] >= batas,
        'sumber': item['sumber'],
        'id_batch': item['id_batch_id'],
    }


def _serialize_dosen(dosen, scores, batas):
    scores = sorted(scores, key=lambda item: item['tahun'])
    terbaik = _terbaik(scores)
    return {
        'nidn': dosen.nidn,
        'nama': dosen.nama,
        'fakultas': {
            'kode': dosen.kode_fakultas_id,
            'nama': dosen.kode_fakultas.nama,
        },
        'skor': [_serialize_score(item, batas) for item in scores],
        'terbaik': _serialize_score(terbaik, batas) if terbaik else None,
        'status': _status(terbaik, batas),
    }


def _scores_by_dosen(nidn_list):
    grouped = {}
    for item in SkorToefl.objects.filter(nidn_id__in=nidn_list).values(
        *_SCORE_FIELDS,
    ):
        grouped.setdefault(item['nidn_id'], []).append(item)
    return grouped


def _fakultas_or_404(kode_fakultas):
    fakultas = Fakultas.objects.filter(pk=kode_fakultas).first()
    if fakultas is None:
        raise APIError('Fakultas tidak ditemukan.', 404)
    return fakultas


def list_dosen(params):
    batas = aturan_dosen()['batas_lulus']
    queryset = Dosen.objects.select_related('kode_fakultas').order_by('nama')

    q = str(params.get('q') or '').strip()
    if q:
        queryset = queryset.filter(Q(nama__icontains=q) | Q(nidn__startswith=q))
    kode_fakultas = str(params.get('kode_fakultas') or '').strip()
    if kode_fakultas:
        queryset = queryset.filter(kode_fakultas_id=kode_fakultas)

    try:
        page = max(1, int(params.get('page') or 1))
        page_size = min(100, max(1, int(params.get('page_size') or 25)))
    except (TypeError, ValueError) as error:
        raise APIError('Parameter halaman tidak valid.', 400) from error

    count = queryset.count()
    dosen_page = list(queryset[(page - 1) * page_size:page * page_size])
    scores = _scores_by_dosen([dosen.nidn for dosen in dosen_page])
    return {
        'count': count,
        'page': page,
        'page_size': page_size,
        'results': [
            _serialize_dosen(dosen, scores.get(dosen.nidn, []), batas)
            for dosen in dosen_page
        ],
    }


def get_dosen(nidn):
    dosen = (
        Dosen.objects.select_related('kode_fakultas')
        .filter(pk=_normalisasi_nidn(nidn))
        .first()
    )
    if dosen is None:
        raise APIError('Dosen tidak ditemukan.', 404)
    scores = _scores_by_dosen([dosen.nidn]).get(dosen.nidn, [])
    return _serialize_dosen(dosen, scores, aturan_dosen()['batas_lulus'])


# ---------------------------------------------------------------------------
# Input manual
# ---------------------------------------------------------------------------


def _komponen_text(skor):
    return (
        f'L{skor.listening}/S{skor.structure}/R{skor.reading}'
        f' = {skor.skor_final}'
    )


def create_toefl_score(admin, data):
    nidn = _normalisasi_nidn(data.get('nidn'))
    alasan = _alasan_nidn(nidn)
    if alasan:
        raise APIError(f'{alasan}.', 400)
    tahun, alasan = _cek_tahun(data.get('tahun'))
    if alasan:
        raise APIError(f'{alasan}.', 400)
    komponen, alasan = _cek_komponen(data)
    if alasan:
        raise APIError(f'{alasan}.', 400)

    existing = SkorToefl.objects.filter(nidn_id=nidn, tahun=tahun).first()
    if existing is not None:
        raise APIError(
            f'Skor TOEFL {nidn} tahun {tahun} sudah ada.',
            409,
            extra={'id_skor': existing.id_skor},
        )

    dosen = Dosen.objects.filter(pk=nidn).first()
    dosen_baru = dosen is None
    if dosen_baru:
        nama = str(data.get('nama') or '').strip()
        kode_fakultas = str(data.get('kode_fakultas') or '').strip()
        if not nama or not kode_fakultas:
            raise APIError(
                'Dosen belum terdaftar: nama dan fakultas wajib diisi.',
                400,
            )
        if len(nama) > 100:
            raise APIError('Nama dosen maksimal 100 karakter.', 400)
        fakultas = Fakultas.objects.filter(pk=kode_fakultas).first()
        if fakultas is None:
            raise APIError('Fakultas tidak valid.', 400)

    try:
        with transaction.atomic():
            if dosen_baru:
                dosen = Dosen.objects.create(
                    nidn=nidn,
                    nama=nama,
                    kode_fakultas=fakultas,
                )
            skor = SkorToefl.objects.create(
                nidn=dosen,
                tahun=tahun,
                skor_final=hitung_skor_final(**komponen),
                sumber=Skor.Sumber.MANUAL,
                **komponen,
            )
            log_action(
                admin,
                LogAudit.Aksi.UBAH_SKOR,
                (
                    f'Menambah skor TOEFL dosen {nidn} tahun {tahun}: '
                    f'{_komponen_text(skor)}'
                    f'{" (dosen baru didaftarkan)" if dosen_baru else ""}.'
                ),
            )
    except IntegrityError as error:
        raise APIError(
            'Data dosen atau skor ini baru saja disimpan. Muat ulang data.',
            409,
        ) from error

    return {
        **get_dosen(nidn),
        'id_skor': skor.id_skor,
        'dosen_baru': dosen_baru,
    }


def update_toefl_score(admin, id_skor, data):
    skor = SkorToefl.objects.filter(pk=id_skor).first()
    if skor is None:
        raise APIError('Skor TOEFL tidak ditemukan.', 404)

    tahun = skor.tahun
    if data.get('tahun') not in (None, ''):
        tahun, alasan = _cek_tahun(data.get('tahun'))
        if alasan:
            raise APIError(f'{alasan}.', 400)
    komponen, alasan = _cek_komponen(data)
    if alasan:
        raise APIError(f'{alasan}.', 400)

    if (
        tahun != skor.tahun
        and SkorToefl.objects.filter(nidn_id=skor.nidn_id, tahun=tahun).exists()
    ):
        raise APIError(
            f'Skor TOEFL {skor.nidn_id} tahun {tahun} sudah ada.',
            409,
        )

    lama = f'{skor.tahun} {_komponen_text(skor)}'
    with transaction.atomic():
        skor.tahun = tahun
        for kode, nilai in komponen.items():
            setattr(skor, kode, nilai)
        skor.skor_final = hitung_skor_final(**komponen)
        skor.save()
        log_action(
            admin,
            LogAudit.Aksi.UBAH_SKOR,
            (
                f'Mengubah skor TOEFL dosen {skor.nidn_id} dari {lama} '
                f'menjadi {skor.tahun} {_komponen_text(skor)}.'
            ),
        )
    return {**get_dosen(skor.nidn_id), 'id_skor': skor.id_skor}


# ---------------------------------------------------------------------------
# Impor Excel
# ---------------------------------------------------------------------------


def generate_template():
    workbook = Workbook()
    worksheet = workbook.active
    worksheet.title = 'Template Impor'

    headers = [
        'NIDN/NIP',
        'Nama',
        'Kode Fakultas',
        'Tahun',
        'Listening',
        'Structure',
        'Reading',
    ]
    header_fill = PatternFill('solid', fgColor='E2F0D9')
    for column, header in enumerate(headers, start=1):
        cell = worksheet.cell(row=1, column=column, value=header)
        cell.font = Font(bold=True)
        cell.fill = header_fill
        cell.alignment = Alignment(horizontal='center')
    for letter, width in zip('ABCDEFG', (22, 32, 15, 10, 12, 12, 12)):
        worksheet.column_dimensions[letter].width = width
    worksheet['A2'].number_format = '@'
    worksheet.freeze_panes = 'A2'

    aturan = aturan_dosen()
    info = workbook.create_sheet('Informasi')
    rows = [
        ('Jenis Tes', 'TOEFL ITP Dosen'),
        ('NIDN/NIP', 'Angka 8-20 digit (NIDN atau NIP). Spasi boleh.'),
        (
            'Dosen baru',
            'NIDN/NIP yang belum terdaftar didaftarkan otomatis saat impor '
            'dikonfirmasi. Kolom Nama dan Kode Fakultas wajib diisi.',
        ),
        ('Tahun', 'Tahun tes. Satu skor per dosen per tahun.'),
    ]
    rows += [
        (nama, f'Bilangan bulat {minimum}-{maksimum}')
        for _, nama, minimum, maksimum in KOMPONEN
    ]
    rows += [
        (
            'Skor Final',
            'Dihitung otomatis: (Listening + Structure + Reading) x 10 / 3, '
            f'dibulatkan ({SKOR_FINAL_MIN}-{SKOR_FINAL_MAKS}).',
        ),
        (
            'Standar',
            f"Skor final >= {aturan['batas_lulus']}; target "
            f"{aturan['target_persen']}% dosen pada {aturan['target_tahun']}.",
        ),
        ('', ''),
        ('Kode Fakultas', 'Nama Fakultas'),
    ]
    rows += [
        (fakultas.kode_fakultas, fakultas.nama)
        for fakultas in Fakultas.objects.order_by('kode_fakultas')
    ]
    for index, (label, value) in enumerate(rows, start=1):
        info.cell(row=index, column=1, value=label)
        info.cell(row=index, column=2, value=value)
    info.column_dimensions['A'].width = 18
    info.column_dimensions['B'].width = 90

    output = BytesIO()
    workbook.save(output)
    return output.getvalue(), 'template_impor_toefl_dosen.xlsx'


def _validate_workbook(file_path):
    raw_rows = read_rows(
        file_path,
        KOLOM_IMPOR,
        ('nidn', 'tahun', 'listening', 'structure', 'reading'),
        (
            'Template tidak valid: kolom NIDN/NIP, Tahun, Listening, '
            'Structure, dan Reading wajib ada.'
        ),
        'File tidak berisi data dosen.',
    )
    batas = aturan_dosen()['batas_lulus']

    nidn_list = {_normalisasi_nidn(item['nidn']) for _, item in raw_rows}
    dosen_map = {
        dosen.nidn: dosen
        for dosen in Dosen.objects.filter(nidn__in=nidn_list).select_related(
            'kode_fakultas',
        )
    }
    existing = set(
        SkorToefl.objects.filter(nidn_id__in=nidn_list).values_list(
            'nidn_id',
            'tahun',
        ),
    )
    fakultas_map = {
        fakultas.kode_fakultas.upper(): fakultas
        for fakultas in Fakultas.objects.all()
    }

    seen = set()
    dosen_baru = {}
    rows = []
    valid_rows = []
    for row_number, item in raw_rows:
        nidn = _normalisasi_nidn(item['nidn'])
        nama = str(item.get('nama') or '').strip()
        kode_fakultas = str(item.get('fakultas') or '').strip().upper()
        tahun = _bilangan_bulat(item['tahun'])
        komponen = {
            kode: _bilangan_bulat(item[kode]) for kode, *_ in KOMPONEN
        }
        skor_final = (
            hitung_skor_final(**komponen)
            if all(value is not None for value in komponen.values())
            else None
        )
        dosen = dosen_map.get(nidn)
        keterangan = None
        baru = False

        alasan = _alasan_nidn(nidn)
        if alasan is None:
            tahun, alasan = _cek_tahun(item['tahun'])
        if alasan is None:
            komponen_valid, alasan = _cek_komponen(item)
            if komponen_valid:
                komponen = komponen_valid
                skor_final = hitung_skor_final(**komponen)
            else:
                # Jangan tampilkan skor final dari komponen yang tidak valid.
                skor_final = None
        if alasan is None and (nidn, tahun) in seen:
            alasan = f'Duplikat NIDN/NIP dan tahun {tahun} di berkas'
        if alasan is None and (nidn, tahun) in existing:
            alasan = (
                f'Skor tahun {tahun} sudah ada (ubah lewat Input Manual)'
            )
        if alasan is None and dosen is None:
            if nidn in dosen_baru:
                baru = True
                keterangan = 'Dosen baru (sama dengan baris sebelumnya)'
            elif not nama:
                alasan = 'NIDN/NIP belum terdaftar: kolom Nama wajib diisi'
            elif len(nama) > 100:
                alasan = 'Nama maksimal 100 karakter'
            elif kode_fakultas not in fakultas_map:
                alasan = (
                    'NIDN/NIP belum terdaftar: Kode Fakultas wajib diisi '
                    'dengan kode yang valid'
                )
            else:
                baru = True
                dosen_baru[nidn] = {
                    'nama': nama,
                    'kode_fakultas': fakultas_map[kode_fakultas].kode_fakultas,
                }
                keterangan = (
                    'Dosen baru, didaftarkan ke '
                    f'{fakultas_map[kode_fakultas].nama}'
                )
        if alasan is None and dosen is not None:
            nama = dosen.nama
            if kode_fakultas and kode_fakultas != dosen.kode_fakultas_id.upper():
                keterangan = (
                    f'Kode fakultas di berkas ({kode_fakultas}) diabaikan; '
                    f'dosen terdaftar di {dosen.kode_fakultas_id}'
                )
            kode_fakultas = dosen.kode_fakultas_id

        valid = alasan is None
        if valid:
            seen.add((nidn, tahun))
            valid_rows.append(
                {
                    'nidn': nidn,
                    'tahun': tahun,
                    **komponen,
                    'skor_final': skor_final,
                },
            )
        rows.append(
            {
                'baris': row_number,
                'nidn': nidn,
                'nama': nama,
                'kode_fakultas': kode_fakultas,
                'tahun': tahun,
                **komponen,
                'skor_final': skor_final,
                'tercapai': skor_final is not None and skor_final >= batas,
                'valid': valid,
                'status': 'VALID' if valid else 'DITOLAK',
                'alasan': alasan,
                'keterangan': keterangan,
                'dosen_baru': baru,
            },
        )

    return {
        'total': len(rows),
        'valid': len(valid_rows),
        'ditolak': len(rows) - len(valid_rows),
        'dosen_baru': dosen_baru,
        'rows': rows,
        'valid_rows': valid_rows,
    }


def _ringkasan(parsed):
    return {
        'total': parsed['total'],
        'valid': parsed['valid'],
        'ditolak': parsed['ditolak'],
        'dosen_baru': len(parsed['dosen_baru']),
    }


def preview_import(uploaded_file, admin):
    info, parsed = simpan_pratinjau(
        uploaded_file,
        admin,
        Peserta.DOSEN,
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
        Peserta.DOSEN,
        'TOEFL dosen',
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
                peserta=Peserta.DOSEN,
                kode_tes=None,
                nama_berkas=metadata.get('nama_berkas', 'impor.xlsx')[:255],
                id_admin=admin,
                jumlah_valid=parsed['valid'],
                jumlah_ditolak=parsed['ditolak'],
                status=BatchImpor.Status.AKTIF,
            )
            Dosen.objects.bulk_create(
                [
                    Dosen(
                        nidn=nidn,
                        nama=data['nama'],
                        kode_fakultas_id=data['kode_fakultas'],
                    )
                    for nidn, data in parsed['dosen_baru'].items()
                ],
                batch_size=500,
            )
            SkorToefl.objects.bulk_create(
                [
                    SkorToefl(
                        nidn_id=row['nidn'],
                        tahun=row['tahun'],
                        listening=row['listening'],
                        structure=row['structure'],
                        reading=row['reading'],
                        skor_final=row['skor_final'],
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
                    f'untuk TOEFL Dosen: {parsed["valid"]} valid, '
                    f'{parsed["ditolak"]} ditolak, '
                    f'{len(parsed["dosen_baru"])} dosen baru didaftarkan.'
                ),
            )
    except IntegrityError as error:
        raise APIError(
            'Sebagian skor atau dosen sudah ada. Silakan perbarui pratinjau.',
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


def _stats(nidn_list, scores, batas):
    terbaik = [
        best
        for best in (_terbaik(scores.get(nidn, [])) for nidn in nidn_list)
        if best is not None
    ]
    jumlah = len(nidn_list)
    tercapai = sum(1 for item in terbaik if item['skor_final'] >= batas)
    return {
        'jumlah_dosen': jumlah,
        'n_tes': len(terbaik),
        'tercapai': tercapai,
        'persen_tercapai': _persen(tercapai, jumlah),
        'pendampingan': len(terbaik) - tercapai,
        'belum_tes': jumlah - len(terbaik),
        'rata_rata': {
            kode: _rata([item[kode] for item in terbaik])
            for kode in ('listening', 'structure', 'reading', 'skor_final')
        },
    }


def _tahunan(nidn_list, scores, batas, target_persen):
    semua = [item for nidn in nidn_list for item in scores.get(nidn, [])]
    if not semua:
        return []
    jumlah = len(nidn_list)
    tahun_awal = min(item['tahun'] for item in semua)
    tahun_akhir = max(item['tahun'] for item in semua)

    hasil = []
    for tahun in range(tahun_awal, tahun_akhir + 1):
        tes_tahun_ini = [item for item in semua if item['tahun'] == tahun]
        tercapai = sum(
            1
            for nidn in nidn_list
            if any(
                item['tahun'] <= tahun and item['skor_final'] >= batas
                for item in scores.get(nidn, [])
            )
        )
        persen = _persen(tercapai, jumlah)
        hasil.append(
            {
                'tahun': tahun,
                'n_tes': len(tes_tahun_ini),
                'rata_rata': _rata([item['skor_final'] for item in tes_tahun_ini]),
                'tercapai': tercapai,
                'persen_tercapai': persen,
                'target_tercapai': (
                    persen is not None and Decimal(persen) >= target_persen
                ),
            },
        )
    return hasil


def _proyeksi(tahunan, aturan):
    """Laju kenaikan % dosen tercapai per tahun vs laju yang dibutuhkan."""
    if not tahunan:
        return None
    terakhir = tahunan[-1]
    persen_akhir = Decimal(terakhir['persen_tercapai'] or 0)
    laju = None
    if len(tahunan) > 1:
        persen_awal = Decimal(tahunan[0]['persen_tercapai'] or 0)
        laju = (persen_akhir - persen_awal) / (len(tahunan) - 1)

    sisa_tahun = aturan['target_tahun'] - terakhir['tahun']
    kurang = Decimal(aturan['target_persen']) - persen_akhir
    if kurang <= 0:
        butuh = Decimal(0)
    elif sisa_tahun > 0:
        butuh = kurang / sisa_tahun
    else:
        butuh = None
    return {
        'tahun_terakhir': terakhir['tahun'],
        'laju_per_tahun': format_decimal(laju) if laju is not None else None,
        'butuh_per_tahun': format_decimal(butuh) if butuh is not None else None,
        'sisa_tahun': sisa_tahun,
        'sesuai_jalur': (
            kurang <= 0
            or (butuh is not None and laju is not None and laju >= butuh)
        ),
    }


def get_dashboard(kode_fakultas=None):
    aturan = aturan_dosen()
    batas = aturan['batas_lulus']
    kode_fakultas = str(kode_fakultas or '').strip() or None
    fakultas = _fakultas_or_404(kode_fakultas) if kode_fakultas else None

    dosen_qs = Dosen.objects.select_related('kode_fakultas').order_by('nama')
    if fakultas is not None:
        dosen_qs = dosen_qs.filter(kode_fakultas=fakultas)
    dosen_list = list(dosen_qs)
    nidn_list = [dosen.nidn for dosen in dosen_list]
    scores = _scores_by_dosen(nidn_list)

    tahunan = _tahunan(nidn_list, scores, batas, aturan['target_persen'])
    ringkasan = _stats(nidn_list, scores, batas)
    ringkasan['target_tercapai'] = (
        ringkasan['persen_tercapai'] is not None
        and Decimal(ringkasan['persen_tercapai']) >= aturan['target_persen']
    )

    data = {
        'filter': {
            'tingkat': 'fakultas' if fakultas else 'universitas',
            'kode': kode_fakultas,
            'nama': fakultas.nama if fakultas else 'Universitas',
        },
        'aturan': aturan,
        'ringkasan': ringkasan,
        'tahunan': tahunan,
        'proyeksi': _proyeksi(tahunan, aturan),
        'kelompok': [],
        'dosen': [],
    }

    if fakultas is None:
        per_fakultas = {}
        for dosen in dosen_list:
            per_fakultas.setdefault(dosen.kode_fakultas, []).append(dosen.nidn)
        data['kelompok'] = [
            {
                'kode': item.kode_fakultas,
                'nama': item.nama,
                **_stats(nidns, scores, batas),
            }
            for item, nidns in sorted(
                per_fakultas.items(),
                key=lambda pair: pair[0].kode_fakultas,
            )
        ]
    else:
        daftar = [
            _serialize_dosen(dosen, scores.get(dosen.nidn, []), batas)
            for dosen in dosen_list
        ]
        daftar.sort(
            key=lambda item: (
                item['terbaik'] is None,
                -(item['terbaik'] or {}).get('skor_final', 0),
                item['nama'],
            ),
        )
        data['dosen'] = daftar

    return data


def rekap_rows(kode_fakultas=None):
    """Data untuk PDF rekap TOEFL dosen."""
    data = get_dashboard(kode_fakultas)
    batas = data['aturan']['batas_lulus']
    dosen_qs = Dosen.objects.select_related('kode_fakultas').order_by(
        'kode_fakultas_id',
        'nama',
    )
    if kode_fakultas:
        dosen_qs = dosen_qs.filter(kode_fakultas_id=kode_fakultas)
    dosen_list = list(dosen_qs)
    scores = _scores_by_dosen([dosen.nidn for dosen in dosen_list])
    return data, [
        _serialize_dosen(dosen, scores.get(dosen.nidn, []), batas)
        for dosen in dosen_list
    ]
