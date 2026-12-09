import re
from html import escape
from pathlib import Path

from django.conf import settings
from django.utils import timezone

from flex.models import (
    Fakultas,
    HasilRekomendasi,
    LogAudit,
    Mahasiswa,
    Prodi,
)
from flex.services.audit_logger import audit_queryset, log_action
from flex.services.errors import APIError
from flex.services.skor_service import get_profile


def _now_label():
    return timezone.localtime().strftime('%d-%m-%Y %H:%M')


def _filter_label(filters):
    parts = []
    for key in (
        'prodi',
        'fakultas',
        'angkatan',
        'kode_tes',
        'tujuan',
        'nim',
        'q',
        'aksi',
        'dari',
        'sampai',
    ):
        value = filters.get(key)
        if value not in (None, ''):
            parts.append(f'{key}={value}')
    return '; '.join(parts) if parts else 'Semua data'


def _clean_filename_part(value):
    text = re.sub(r'[\\/:*?"<>|%\x00-\x1f]', '', str(value or ''))
    return re.sub(r'\s+', ' ', text).strip()


def _rekap_filename(filters):
    prodi_kode = str(filters.get('prodi') or '').strip()
    fakultas_kode = str(
        filters.get('kode_fakultas') or filters.get('fakultas') or '',
    ).strip()

    if prodi_kode:
        prodi = Prodi.objects.filter(pk=prodi_kode).first()
        nama = prodi.nama if prodi else prodi_kode
        cakupan = f'Prodi {nama}'
    elif fakultas_kode:
        fakultas = Fakultas.objects.filter(pk=fakultas_kode).first()
        nama = fakultas.nama if fakultas else fakultas_kode
        cakupan = (
            nama
            if nama.lower().startswith('fakultas')
            else f'Fakultas {nama}'
        )
    else:
        cakupan = 'Universitas'

    parts = ['Rekap', cakupan]
    angkatan = str(filters.get('angkatan') or '').strip()
    if angkatan:
        parts.append(f'Angkatan {angkatan}')

    today = timezone.localtime()
    parts.append(f'{today.day}-{today.month}-{today.year}')
    return _clean_filename_part(' '.join(parts)) + '.pdf'


def _filtered_students(filters):
    queryset = Mahasiswa.objects.select_related(
        'kode_prodi',
        'kode_prodi__kode_fakultas',
    ).order_by('nim')

    prodi = (filters.get('prodi') or '').strip()
    if prodi:
        if not Prodi.objects.filter(pk=prodi).exists():
            raise APIError('Prodi tidak ditemukan.', 404)
        queryset = queryset.filter(kode_prodi_id=prodi)

    fakultas = (filters.get('kode_fakultas') or filters.get('fakultas') or '').strip()
    if fakultas:
        queryset = queryset.filter(kode_prodi__kode_fakultas_id=fakultas)

    angkatan = filters.get('angkatan')
    if angkatan not in (None, ''):
        try:
            angkatan = int(angkatan)
        except (TypeError, ValueError) as error:
            raise APIError('Angkatan tidak valid.', 400) from error
        queryset = queryset.filter(angkatan=angkatan)

    return queryset


def _asset_uri(filename):
    for path in (
        settings.BASE_DIR / 'frontend' / 'public' / filename,
        settings.BASE_DIR / 'frontend' / 'dist' / filename,
    ):
        if path.is_file():
            return path.as_uri()
    return ''


def _first_existing_path(candidates):
    for candidate in candidates:
        path = Path(candidate)
        if path.is_file():
            return path
    return None


def _times_font_faces():
    regular = _first_existing_path(
        (
            '/mnt/c/Windows/Fonts/times.ttf',
            '/usr/share/fonts/truetype/msttcorefonts/Times_New_Roman.ttf',
            '/usr/share/fonts/truetype/msttcorefonts/Times.ttf',
        ),
    )
    if regular is None:
        return ''

    bold = _first_existing_path(
        (
            '/mnt/c/Windows/Fonts/timesbd.ttf',
            '/usr/share/fonts/truetype/msttcorefonts/Times_New_Roman_Bold.ttf',
            '/usr/share/fonts/truetype/msttcorefonts/Times_Bold.ttf',
        ),
    )
    faces = [
        '@font-face {'
        ' font-family: "Times New Roman"; font-style: normal; font-weight: 400;'
        f' src: url("{regular.as_uri()}") format("truetype");'
        ' }',
    ]
    if bold is not None:
        faces.append(
            '@font-face {'
            ' font-family: "Times New Roman"; font-style: normal; font-weight: 700;'
            f' src: url("{bold.as_uri()}") format("truetype");'
            ' }',
        )
    return '\n'.join(faces)


def _html_table(headers, rows):
    head = ''.join(f'<th>{escape(str(header))}</th>' for header in headers)
    body = []
    for row in rows:
        cells = ''.join(
            f'<td>{escape("" if value is None else str(value))}</td>'
            for value in row
        )
        body.append(f'<tr>{cells}</tr>')
    return (
        '<table><thead><tr>'
        + head
        + '</tr></thead><tbody>'
        + ''.join(body)
        + '</tbody></table>'
    )


def _student_rows(profiles):
    rows = []
    for profile in profiles:
        mahasiswa = profile['mahasiswa']
        values = [
            mahasiswa['nim'],
            mahasiswa['nama'],
            mahasiswa['prodi']['nama'],
            mahasiswa['angkatan'],
        ]
        values.extend(
            profile.get(f's{semester}')
            for semester in range(1, 6)
        )
        values.extend(
            [
                profile['status_rekomendasi'] or '',
                profile['kategori'] or '',
            ],
        )
        rows.append(values)
    return rows


def _profile_section(profile):
    mahasiswa = profile['mahasiswa']
    summary_rows = [
        ['NIM', mahasiswa['nim']],
        ['Nama', mahasiswa['nama']],
        ['Prodi', mahasiswa['prodi']['nama']],
        ['Fakultas', mahasiswa['fakultas']['nama']],
        ['Angkatan', mahasiswa['angkatan']],
        ['Rata-rata S2-S3', profile['rata_rata_s2_s3'] or '-'],
        ['Peningkatan S5-S1', profile['peningkatan_s5_s1'] or '-'],
        ['Kategori', profile['kategori'] or '-'],
        ['Status Rekomendasi', profile['status_rekomendasi'] or '-'],
    ]
    summary = _html_table(['Atribut', 'Nilai'], summary_rows)
    score_rows = [
        [
            row['label'],
            row['kode_tes'],
            row['nama'],
            row['nilai'] if row['nilai'] is not None else '-',
        ]
        for row in profile['semester']
    ]
    scores = _html_table(
        ['Semester', 'Kode Tes', 'Komponen', 'Nilai'],
        score_rows,
    )
    return summary + '<h3>Rincian Skor</h3>' + scores


def _latest_results(filters):
    queryset = HasilRekomendasi.objects.select_related(
        'nim',
        'nim__kode_prodi',
        'nim__kode_prodi__kode_fakultas',
    ).order_by('nim_id', '-dihitung_pada')

    prodi = (filters.get('prodi') or '').strip()
    if prodi:
        queryset = queryset.filter(nim__kode_prodi_id=prodi)
    fakultas = (filters.get('kode_fakultas') or filters.get('fakultas') or '').strip()
    if fakultas:
        queryset = queryset.filter(nim__kode_prodi__kode_fakultas_id=fakultas)
    angkatan = filters.get('angkatan')
    if angkatan not in (None, ''):
        try:
            angkatan = int(angkatan)
        except (TypeError, ValueError) as error:
            raise APIError('Angkatan tidak valid.', 400) from error
        queryset = queryset.filter(nim__angkatan=angkatan)

    latest = []
    seen = set()
    for result in queryset:
        if result.nim_id in seen:
            continue
        seen.add(result.nim_id)
        latest.append(result)
    return latest


def _build_data(jenis, filters):
    if jenis == 'profil':
        nim = str(filters.get('nim') or '').strip()
        if not nim:
            raise APIError('Parameter nim wajib diisi untuk profil.', 400)
        profile = get_profile(nim)
        return {
            'title': f'Profil Mahasiswa {nim}',
            'profile': profile,
            'rows': _student_rows([profile]),
        }

    if jenis == 'rekap':
        profiles = [
            get_profile(mahasiswa.nim)
            for mahasiswa in _filtered_students(filters)
        ]
        return {
            'title': 'Rekap Skor Mahasiswa',
            'profiles': profiles,
            'rows': _student_rows(profiles),
        }

    if jenis == 'kandidat':
        results = _latest_results(filters)
        rows = [
            [
                result.nim_id,
                result.nim.nama,
                result.nim.kode_prodi.nama,
                result.nim.angkatan,
                result.status,
                result.kategori or '',
                ', '.join(
                    f'S{semester}'
                    for semester in (result.rincian or {}).get(
                        'semester_kosong',
                        [],
                    )
                ),
            ]
            for result in results
        ]
        return {
            'title': 'Kandidat Rekomendasi FLEX',
            'results': results,
            'rows': rows,
        }

    if jenis == 'audit':
        logs = audit_queryset(filters)
        rows = [
            [
                log.waktu.strftime('%d-%m-%Y %H:%M'),
                log.id_admin.username if log.id_admin_id else 'Sistem',
                log.get_aksi_display(),
                log.detail,
            ]
            for log in logs
        ]
        return {
            'title': 'Log Audit Sistem',
            'rows': rows,
        }

    raise APIError('Jenis rekap PDF tidak valid.', 400)


def _html_document(jenis, filters, data, printed_at):
    title = escape(data['title'])
    filter_text = escape(_filter_label(filters))
    printed = escape(printed_at)
    font_faces = _times_font_faces()
    logo_uri = _asset_uri('logo-umsura-pusba.png')
    logo = (
        f'<img class="logo" src="{escape(logo_uri, quote=True)}" '
        'alt="UMSURA Pusat Bahasa">'
        if logo_uri
        else ''
    )

    if jenis == 'profil':
        content = _profile_section(data['profile'])
    elif jenis == 'rekap':
        content = _html_table(
            [
                'NIM',
                'Nama',
                'Prodi',
                'Angkatan',
                'S1',
                'S2',
                'S3',
                'S4',
                'S5',
                'Status',
                'Kategori',
            ],
            data['rows'],
        )
    elif jenis == 'audit':
        content = _html_table(
            ['Waktu', 'Pengguna', 'Aktivitas', 'Detail'],
            data['rows'],
        )
    else:
        content = _html_table(
            [
                'NIM',
                'Nama',
                'Prodi',
                'Angkatan',
                'Status',
                'Kategori',
                'Semester Kosong',
            ],
            data['rows'],
        )

    return f'''
    <!doctype html>
    <html lang="id">
    <head>
      <meta charset="utf-8">
      <style>
        {font_faces}
        @page {{
          size: A4;
          margin: 22mm 15mm 20mm 15mm;
          @top-left {{ content: element(pdf-logo); }}
          @top-right {{ content: "Filter: {filter_text}"; font-family: "Times New Roman", "Liberation Serif", Times, serif; font-size: 7pt; color: #000; }}
          @bottom-left {{ content: "Dicetak: {printed}"; font-family: "Times New Roman", "Liberation Serif", Times, serif; font-size: 7pt; color: #000; }}
          @bottom-right {{ content: "Halaman " counter(page) " dari " counter(pages); font-family: "Times New Roman", "Liberation Serif", Times, serif; font-size: 7pt; color: #000; }}
        }}
        body {{ font-family: "Times New Roman", "Liberation Serif", Times, serif; color: #000; font-size: 8.5pt; }}
        .logo {{ position: running(pdf-logo); display: block; width: 58mm; height: auto; }}
        h1 {{ color: #000; font-size: 18pt; margin: 0 0 4mm; }}
        h3 {{ color: #000; font-size: 11pt; margin: 7mm 0 2mm; }}
        .meta {{ border-top: 1px solid #000; border-bottom: 1px solid #000; color: #000; padding: 2mm 0; margin-bottom: 4mm; }}
        table {{ width: 100%; border-collapse: collapse; margin: 3mm 0; }}
        th {{ background: #fff; color: #000; font-weight: 700; text-align: left; }}
        th, td {{ border: 1px solid #000; padding: 1.5mm 2mm; vertical-align: top; }}
        td:last-child {{ word-break: break-word; }}
      </style>
    </head>
    <body>
      {logo}
      <h1>{title}</h1>
      <div class="meta">Filter aktif: {filter_text} &nbsp;|&nbsp; Tanggal cetak: {printed}</div>
      {content}
    </body>
    </html>
    '''


def _fallback_lines(jenis, filters, data, printed_at):
    lines = [
        data['title'],
        f'Filter aktif: {_filter_label(filters)}',
        f'Tanggal cetak: {printed_at}',
        '',
    ]

    if jenis == 'profil':
        profile = data['profile']
        mahasiswa = profile['mahasiswa']
        lines.extend(
            [
                f"NIM: {mahasiswa['nim']}",
                f"Nama: {mahasiswa['nama']}",
                f"Prodi: {mahasiswa['prodi']['nama']}",
                f"Fakultas: {mahasiswa['fakultas']['nama']}",
                f"Angkatan: {mahasiswa['angkatan']}",
                f"Rata-rata S2-S3: {profile['rata_rata_s2_s3'] or '-'}",
                f"Peningkatan S5-S1: {profile['peningkatan_s5_s1'] or '-'}",
                f"Kategori: {profile['kategori'] or '-'}",
                f"Status: {profile['status_rekomendasi'] or '-'}",
                '',
                'Rincian Skor:',
            ],
        )
        for row in profile['semester']:
            lines.append(
                f"  {row['label']} {row['kode_tes']}: "
                f"{row['nilai'] if row['nilai'] is not None else '-'}",
            )
    elif jenis == 'rekap':
        lines.append(
            'NIM | Nama | Prodi | Angkatan | S1 | S2 | S3 | S4 | S5 | Status | Kategori',
        )
        for row in data['rows']:
            lines.append(' | '.join('' if value is None else str(value) for value in row))
    elif jenis == 'audit':
        lines.append('Waktu | Pengguna | Aktivitas | Detail')
        for row in data['rows']:
            lines.append(' | '.join('' if value is None else str(value) for value in row))
    else:
        lines.append('NIM | Nama | Prodi | Angkatan | Status | Kategori | Semester Kosong')
        for row in data['rows']:
            lines.append(' | '.join('' if value is None else str(value) for value in row))

    return lines


def _escape_pdf_text(value):
    return (
        str(value)
        .replace('\\', '\\\\')
        .replace('(', '\\(')
        .replace(')', '\\)')
        .encode('latin-1', 'replace')
        .decode('latin-1')
    )


def _minimal_pdf(title, lines):
    page_lines = []
    current = [title, '']
    for line in lines:
        if len(current) >= 48:
            page_lines.append(current)
            current = []
        current.append(line)
    if current:
        page_lines.append(current)

    page_count = len(page_lines)
    page_ids = [4 + index * 2 for index in range(page_count)]
    content_ids = [5 + index * 2 for index in range(page_count)]
    objects = [
        b'<< /Type /Catalog /Pages 2 0 R >>',
        (
            '<< /Type /Pages /Kids ['
            + ' '.join(f'{page_id} 0 R' for page_id in page_ids)
            + f'] /Count {page_count} >>'
        ).encode('latin-1'),
        b'<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman >>',
    ]

    for page_index, lines_on_page in enumerate(page_lines):
        page_id = page_ids[page_index]
        content_id = content_ids[page_index]
        objects.append(
            (
                f'<< /Type /Page /Parent 2 0 R '
                f'/MediaBox [0 0 595 842] '
                f'/Resources << /Font << /F1 3 0 R >> >> '
                f'/Contents {content_id} 0 R >>'
            ).encode('latin-1'),
        )
        text = '\n'.join(
            f'({_escape_pdf_text(line)}) Tj'
            for line in lines_on_page
        )
        stream = (
            'BT\n/F1 9 Tf\n40 800 Td\n12 TL\n'
            + text.replace('\n', '\nT*\n')
            + '\nET'
        ).encode('latin-1')
        objects.append(
            b'<< /Length ' + str(len(stream)).encode('ascii')
            + b' >>\nstream\n' + stream + b'\nendstream',
        )

    output = bytearray(b'%PDF-1.4\n%\xe2\xe3\xcf\xd3\n')
    offsets = [0]
    for index, obj in enumerate(objects, start=1):
        offsets.append(len(output))
        output.extend(f'{index} 0 obj\n'.encode('ascii'))
        output.extend(obj)
        output.extend(b'\nendobj\n')

    xref_offset = len(output)
    output.extend(f'xref\n0 {len(objects) + 1}\n'.encode('ascii'))
    output.extend(b'0000000000 65535 f \n')
    for offset in offsets[1:]:
        output.extend(f'{offset:010d} 00000 n \n'.encode('ascii'))
    output.extend(
        (
            f'trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\n'
            f'startxref\n{xref_offset}\n%%EOF\n'
        ).encode('ascii'),
    )
    return bytes(output)


def generate_pdf(jenis, filters, admin):
    data = _build_data(jenis, filters)
    printed_at = _now_label()
    html = _html_document(jenis, filters, data, printed_at)

    try:
        from weasyprint import HTML

        pdf_bytes = HTML(
            string=html,
            base_url=str(settings.BASE_DIR),
        ).write_pdf()
    except Exception:
        pdf_bytes = _minimal_pdf(
            data['title'],
            _fallback_lines(jenis, filters, data, printed_at),
        )

    if jenis == 'rekap':
        filename = _rekap_filename(filters)
    else:
        timestamp = timezone.localtime().strftime('%Y%m%d_%H%M%S')
        filename = f'rekap_{jenis}_{timestamp}.pdf'
    log_action(
        admin,
        LogAudit.Aksi.EKSPOR_PDF,
        (
            f'Ekspor PDF jenis {jenis} dengan filter '
            f'"{_filter_label(filters)}" ({filename}).'
        ),
    )
    return pdf_bytes, filename
