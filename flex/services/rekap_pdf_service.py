import ctypes
import gc
import io
import logging
import re
from decimal import Decimal
from html import escape
from pathlib import Path

from django.conf import settings
from django.utils import timezone

from flex.models import (
    Fakultas,
    HasilRekomendasi,
    Jalur,
    JenisTes,
    LogAudit,
    Mahasiswa,
    Prodi,
    Skor,
)
from flex.services import dosen_service, tendik_service
from flex.services.audit_logger import audit_queryset, log_action
from flex.services.errors import APIError
from flex.services.percobaan_service import aturan_kelulusan
from flex.services.periode_service import (
    STATUS_LABEL as STATUS_S5_LABEL,
    info_tanggal,
    semester_mulai,
    serialize_status_s5,
    status_s5,
)
from flex.services.rekomendasi_service import (
    active_rule_parameter,
    evaluate_student,
    kandidat_untuk_ekspor,
    minimal_tes,
    parse_jalur,
)
from flex.services.skor_service import (
    KODE_SEMUA,
    METODE_SEMUA,
    get_profile,
    peringkat_seluruh_kegiatan,
)
from flex.services.utils import (
    format_decimal,
    nama_dengan_label,
    semester_label,
)

logger = logging.getLogger(__name__)

# WeasyPrint menyimpan tata letak SEMUA halaman di memori sampai PDF selesai
# (terukur sekitar 3 MB per halaman; 6.000 mahasiswa = 309 halaman = 1,2 GB).
# Tabel yang lebih panjang dari ini dicetak per bagian lalu digabung, jadi
# RAM puncak mengikuti satu bagian (sekitar 25 halaman), bukan seluruh tabel.
BARIS_PER_BAGIAN = 500


def _now_label():
    return timezone.localtime().strftime('%d-%m-%Y %H:%M')


def _filter_label(filters):
    parts = []
    for key in (
        'prodi',
        'fakultas',
        'kode_fakultas',
        'unit',
        'angkatan',
        'jalur',
        'kode_tes',
        'kegiatan',
        'urut',
        'teratas',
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


NAMA_UNIVERSITAS = 'Universitas Muhammadiyah Surabaya'

STATUS_LABEL = {
    HasilRekomendasi.Status.RECOMMENDED: 'Direkomendasikan',
    HasilRekomendasi.Status.NOT_RECOMMENDED: 'Tidak Direkomendasikan',
    HasilRekomendasi.Status.DATA_BELUM_LENGKAP: 'Data Belum Lengkap',
}


def _status_label(value):
    return STATUS_LABEL.get(value, value or '-')


def _nama_fakultas(nama):
    return nama if nama.lower().startswith('fakultas') else f'Fakultas {nama}'


def _jalur_filter(filters):
    """Jalur dari filter (NON_FAI/FAI), atau None untuk semua jalur."""
    return parse_jalur(filters.get('jalur'), default=None)


def _scope(filters):
    """Cakupan rekap (universitas, fakultas, atau prodi) dari filter."""
    prodi_kode = str(filters.get('prodi') or '').strip()
    jalur = _jalur_filter(filters)
    fakultas_kode = str(
        filters.get('kode_fakultas') or filters.get('fakultas') or '',
    ).strip()
    angkatan = str(filters.get('angkatan') or '').strip()

    if prodi_kode:
        prodi = (
            Prodi.objects.select_related('kode_fakultas')
            .filter(pk=prodi_kode)
            .first()
        )
        nama_prodi = prodi.nama if prodi else prodi_kode
        nama = f'Prodi {nama_prodi}'
        rows = [
            ['Tingkat Rekap', 'Program Studi'],
            ['Program Studi', nama_prodi],
        ]
        if prodi:
            rows.append(
                ['Fakultas', _nama_fakultas(prodi.kode_fakultas.nama)],
            )
    elif fakultas_kode:
        fakultas = Fakultas.objects.filter(pk=fakultas_kode).first()
        nama = _nama_fakultas(fakultas.nama if fakultas else fakultas_kode)
        rows = [
            ['Tingkat Rekap', 'Fakultas'],
            ['Fakultas', nama],
        ]
    else:
        nama = 'Universitas'
        rows = [
            ['Tingkat Rekap', 'Universitas'],
            [
                'Cakupan',
                f'Seluruh fakultas dan program studi {NAMA_UNIVERSITAS}',
            ],
        ]

    judul = nama if nama != 'Universitas' else NAMA_UNIVERSITAS
    if jalur is not None:
        rows.append(['Jalur', Jalur(jalur).label])
        if nama == 'Universitas':
            label = 'FSIP' if jalur == Jalur.FAI else 'Non-FSIP'
            nama = f'Universitas {label}'
            judul = f'{judul} • {label}'
    rows.append(['Angkatan', angkatan or 'Semua angkatan'])
    if angkatan:
        judul = f'{judul} • Angkatan {angkatan}'
    return {
        'nama': nama,
        'angkatan': angkatan,
        'judul': judul,
        'rows': rows,
    }


def _readable_filters(filters):
    """Filter log audit/profil dalam bahasa yang mudah dibaca."""
    aksi_label = dict(LogAudit.Aksi.choices)
    parts = []
    if filters.get('nim'):
        parts.append(f"NIM {filters['nim']}")
    if filters.get('q'):
        parts.append(f"Kata kunci “{filters['q']}”")
    if filters.get('aksi'):
        parts.append(
            f"Aktivitas {aksi_label.get(filters['aksi'], filters['aksi'])}",
        )
    if filters.get('dari'):
        parts.append(f"Dari {filters['dari']}")
    if filters.get('sampai'):
        parts.append(f"Sampai {filters['sampai']}")
    return '; '.join(parts)


def _jenis_kegiatan(filters):
    """Jenis tes untuk rekap per kegiatan, atau None untuk rekap S1-S5."""
    kode_tes = str(filters.get('kode_tes') or '').strip()
    if not kode_tes:
        return None
    jenis_tes = JenisTes.objects.filter(pk=kode_tes).first()
    if jenis_tes is None:
        raise APIError('Jenis tes tidak ditemukan.', 404)
    jalur = _jalur_filter(filters)
    if jalur is not None and jenis_tes.jalur != jalur:
        raise APIError('Jenis tes tidak sesuai dengan jalur.', 400)
    return jenis_tes


def _rekap_filename(filters):
    scope = _scope(filters)
    parts = ['Rekap']
    if _semua_kegiatan(filters):
        parts.append('Peringkat Semua Kegiatan')
    else:
        jenis_tes = _jenis_kegiatan(filters)
        if jenis_tes is not None:
            parts.append(nama_dengan_label(jenis_tes))
    parts.append(scope['nama'])
    if scope['angkatan']:
        parts.append(f"Angkatan {scope['angkatan']}")

    today = timezone.localtime()
    parts.append(f'{today.day}-{today.month}-{today.year}')
    return _clean_filename_part(' '.join(parts)) + '.pdf'


NAMA_BULAN = (
    'Januari',
    'Februari',
    'Maret',
    'April',
    'Mei',
    'Juni',
    'Juli',
    'Agustus',
    'September',
    'Oktober',
    'November',
    'Desember',
)


def _tanggal_indonesia(value):
    return f'{value.day} {NAMA_BULAN[value.month - 1]} {value.year}'


def _signature_lines():
    return [
        f'{settings.FLEX_PDF_TTD_KOTA}, '
        f'{_tanggal_indonesia(timezone.localdate())}',
        *settings.FLEX_PDF_TTD_JABATAN,
        settings.FLEX_PDF_TTD_NAMA,
    ]


def _signature_html():
    tempat_tanggal, *jabatan, nama = _signature_lines()
    jabatan_html = ''.join(
        f'<div>{escape(baris)}</div>' for baris in jabatan
    )
    return f'''
      <div class="ttd">
        <div>{escape(tempat_tanggal)}</div>
        {jabatan_html}
        <div class="ttd-ruang"></div>
        <div class="ttd-nama">{escape(nama)}</div>
      </div>
    '''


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
    jalur = _jalur_filter(filters)
    if jalur is not None:
        queryset = queryset.filter(kode_prodi__kode_fakultas__jalur=jalur)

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


def _cell(value):
    if value is None or value == '':
        return '–'
    return str(value)


def _html_table(
    headers,
    rows,
    center=(),
    numbered=False,
    css_class='data',
    nomor_awal=1,
    id_baris=False,
):
    """Tabel data. `center` berisi indeks kolom (dari `headers`) yang rata tengah.
    `nomor_awal`: nomor baris pertama (bagian lanjutan dari tabel panjang).
    `id_baris`: tiap <tr> diberi id "baris-N" (dipakai saat cetak per bagian)."""
    center = set(center)
    head_cells = ['<th class="c no">No</th>'] if numbered else []
    head_cells.extend(
        f'<th class="{"c" if index in center else ""}">{escape(str(header))}</th>'
        for index, header in enumerate(headers)
    )
    body = []
    for number, row in enumerate(rows, start=nomor_awal):
        cells = [f'<td class="c no">{number}</td>'] if numbered else []
        cells.extend(
            f'<td class="{"c" if index in center else ""}">'
            f'{escape(_cell(value))}</td>'
            for index, value in enumerate(row)
        )
        atribut = f' id="baris-{number}"' if id_baris else ''
        body.append(f'<tr{atribut}>{"".join(cells)}</tr>')
    if not body:
        colspan = len(headers) + (1 if numbered else 0)
        body.append(
            f'<tr><td class="c kosong" colspan="{colspan}">'
            'Tidak ada data untuk filter ini.</td></tr>',
        )
    return (
        f'<table class="{css_class}"><thead><tr>'
        + ''.join(head_cells)
        + '</tr></thead><tbody>'
        + ''.join(body)
        + '</tbody></table>'
    )


def _info_table(rows):
    """Daftar keterangan dua kolom (label : nilai) tanpa garis tabel."""
    body = ''.join(
        f'<tr><td class="label">{escape(str(label))}</td>'
        f'<td class="sep">:</td><td>{escape(_cell(value))}</td></tr>'
        for label, value in rows
    )
    return f'<table class="info">{body}</table>'


def _semester_legend_items():
    """Satu keterangan per semester; tes FSIP diberi tanda (FSIP)."""
    per_semester = {}
    jenis_list = sorted(
        JenisTes.objects.all(),
        key=lambda jenis: (jenis.semester, jenis.jalur != Jalur.NON_FAI),
    )
    for jenis in jenis_list:
        nama = jenis.nama
        if jenis.jalur != Jalur.NON_FAI:
            nama = f'{nama} (FSIP)'
        per_semester.setdefault(jenis.semester, []).append(nama)
    return [
        (semester_label(semester), ' / '.join(names))
        for semester, names in sorted(per_semester.items())
    ]


def _semester_legend_text():
    items = '; '.join(
        f'{kode} = {nama}' for kode, nama in _semester_legend_items()
    )
    return f'S = Semester. {items}.' if items else 'S = Semester.'


def _semester_legend_html():
    # Dipisah spasi agar baris boleh turun di antara item (tiap item tetap utuh);
    # tanpa spasi, seluruh deretan menjadi satu kata dan terpotong di tepi kertas.
    items = ' '.join(
        f'<span class="item"><b>{escape(kode)}</b> = {escape(nama)}</span>'
        for kode, nama in _semester_legend_items()
    )
    return (
        '<div class="legend"><b>Keterangan:</b> '
        '<b>S</b> = Semester'
        + (f' &nbsp;|&nbsp; {items}' if items else '')
        + '</div>'
    )


def _tanggal_pendek(value):
    """'2028-03-15' atau date -> '15-03-2028'."""
    if not value:
        return None
    text = value.isoformat() if hasattr(value, 'isoformat') else str(value)
    tahun, bulan, hari = text[:10].split('-')
    return f'{hari}-{bulan}-{tahun}'


def _ringkasan_status_s5(statuses):
    """'Belum tes 10 • Sudah tes 25' untuk daftar kode status Public Test."""
    hitung = {}
    for status in statuses:
        hitung[status] = hitung.get(status, 0) + 1
    teks = ' \u2022 '.join(
        f'{label} {hitung[status]}'
        for status, label in STATUS_S5_LABEL.items()
        if hitung.get(status)
    )
    return teks or '\u2014'


def _info_status_s5(statuses):
    return [
        [
            f'Status Public Test (mulai semester {semester_mulai()})',
            _ringkasan_status_s5(statuses),
        ],
    ]


def _waktu_tes_s5(profile):
    """'semester 6 (15-03-2028)' atau None."""
    kode_tes = profile['kelulusan']['kode_tes']
    baris = next(
        (row for row in profile['semester'] if row['kode_tes'] == kode_tes),
        None,
    )
    if baris is None:
        return None
    bagian = []
    for item in baris.get('percobaan', []):
        if item.get('semester_tes') is None:
            continue
        teks = (
            f"semester {item['semester_tes']} "
            f"({_tanggal_pendek(item['tanggal_tes'])})"
        )
        if item['percobaan'] > 1:
            teks = f'tes ke-{item["percobaan"]}: {teks}'
        bagian.append(teks)
    return '; '.join(bagian) or None


def _ringkasan_rekap(students):
    """Kolom rekap S1-Public Test untuk banyak mahasiswa sekaligus.

    Isinya sama dengan bagian get_profile() yang dipakai tabel rekap (s1-s5,
    status rekomendasi, kategori, status Public Test), tetapi skor diambil
    dengan satu query dan aturan sekali per jalur. get_profile() butuh
    sekitar 7 query per mahasiswa: 2.000 mahasiswa makan lebih dari 2 menit
    di STB hanya untuk menyiapkan data.
    """
    skor_per_nim = {}
    for skor in (
        Skor.objects.filter(nim_id__in=students.values('nim'))
        .select_related('kode_tes')
        .order_by('nim_id', 'kode_tes__semester', 'percobaan')
    ):
        skor_per_nim.setdefault(skor.nim_id, []).append(skor)

    aturan = {}
    profiles = []
    for mahasiswa in students:
        jalur = mahasiswa.kode_prodi.kode_fakultas.jalur
        if jalur not in aturan:
            rule, parameter = active_rule_parameter(jalur)
            aturan[jalur] = (rule, parameter, aturan_kelulusan(jalur)[0])
        rule, parameter, kode_tes_kelulusan = aturan[jalur]

        skor_map = {}
        nilai_kelulusan = {}
        for skor in skor_per_nim.get(mahasiswa.nim, ()):
            if skor.dipakai:
                skor_map[skor.kode_tes.semester] = skor
            if skor.kode_tes_id == kode_tes_kelulusan:
                nilai_kelulusan[skor.percobaan] = skor.nilai
        evaluation = evaluate_student(
            mahasiswa,
            parameter=parameter,
            rule=rule,
            score_map=skor_map,
        )
        profile = {
            'mahasiswa': {
                'nim': mahasiswa.nim,
                'nama': mahasiswa.nama,
                'angkatan': mahasiswa.angkatan,
                'prodi': {'nama': mahasiswa.kode_prodi.nama},
            },
            'status_rekomendasi': evaluation['status'],
            'kategori': evaluation['kategori'],
            'status_s5': serialize_status_s5(
                mahasiswa.angkatan,
                nilai_kelulusan,
            ),
        }
        for semester in range(1, 6):
            skor = skor_map.get(semester)
            profile[f's{semester}'] = (
                format_decimal(skor.nilai) if skor is not None else None
            )
        profiles.append(profile)
    return profiles


def _student_rows(profiles, include_prodi=True):
    rows = []
    for profile in profiles:
        mahasiswa = profile['mahasiswa']
        values = [mahasiswa['nim'], mahasiswa['nama']]
        if include_prodi:
            values.append(mahasiswa['prodi']['nama'])
        values.append(mahasiswa['angkatan'])
        values.extend(
            profile.get(f's{semester}')
            for semester in range(1, 6)
        )
        values.extend(
            [
                _status_label(profile['status_rekomendasi']),
                profile['kategori'],
            ],
        )
        rows.append(values)
    return rows


def _profile_info(profile):
    mahasiswa = profile['mahasiswa']
    return [
        ['NIM', mahasiswa['nim']],
        ['Nama', mahasiswa['nama']],
        ['Program Studi', mahasiswa['prodi']['nama']],
        ['Fakultas', _nama_fakultas(mahasiswa['fakultas']['nama'])],
        ['Angkatan', mahasiswa['angkatan']],
        ['Rata-rata S2\u2013S3', profile['rata_rata_s2_s3']],
        [
            (
                f"Peningkatan {profile['peningkatan']['dari_label']}"
                f" ke {profile['peningkatan']['ke_label']}"
                if profile['peningkatan']
                else 'Peningkatan'
            ),
            (
                profile['peningkatan']['nilai']
                if profile['peningkatan']
                else None
            ),
        ],
        ['Kategori', profile['kategori']],
        ['Status Rekomendasi', _status_label(profile['status_rekomendasi'])],
    ] + _info_s5_profil(profile)


def _info_s5_profil(profile):
    status = profile.get('status_s5')
    if not status:
        return []
    rows = []
    if status['semester_sekarang'] > 0:
        rows.append(['Semester Saat Ini', status['semester_sekarang']])
    rows.append(
        [
            'Status Public Test',
            (
                f"{status['label']} (syarat ijazah, sekali tes, mulai "
                f"semester {status['semester_mulai']})"
            ),
        ],
    )
    waktu = _waktu_tes_s5(profile)
    if waktu:
        rows.append(['Public Test Diambil', waktu])
    return rows



def _table(headers, rows, center=(), numbered=True):
    return {
        'headers': headers,
        'rows': rows,
        'center': center,
        'numbered': numbered,
    }


def _rekap_kegiatan(filters, jenis_tes):
    """Rekap satu kegiatan (mis. Mapping S1) tanpa menunggu Public Test.

    Diurutkan dari nilai tertinggi; mahasiswa yang belum mengikuti tes
    tetap dicantumkan di bawah, urut NIM.
    """
    scope = _scope(filters)
    include_prodi = not str(filters.get('prodi') or '').strip()
    students = list(_filtered_students(filters))
    nilai = dict(
        Skor.objects.filter(
            nim_id__in=[mahasiswa.nim for mahasiswa in students],
            kode_tes=jenis_tes,
            dipakai=True,
        ).values_list('nim_id', 'nilai'),
    )
    sudah = sorted(
        (mahasiswa for mahasiswa in students if mahasiswa.nim in nilai),
        key=lambda mahasiswa: (-nilai[mahasiswa.nim], mahasiswa.nim),
    )
    belum = [mahasiswa for mahasiswa in students if mahasiswa.nim not in nilai]
    # Statistik tetap untuk seluruh lingkup; tabel bisa dibatasi N terbaik.
    sudah_semua = sudah
    teratas = _teratas(filters)
    if teratas is not None:
        sudah = sudah[:teratas]
        belum = []

    # Public Test: tampilkan semester saat tes diambil dan statusnya.
    kode_lulus, _ = aturan_kelulusan(jenis_tes.jalur)
    kelulusan = jenis_tes.kode_tes == kode_lulus
    # Nilai minimal kegiatan ini dari aturan aktif (None = tanpa minimal).
    minimal = minimal_tes(
        jenis_tes.kode_tes,
        active_rule_parameter(jenis_tes.jalur)[1],
    )
    tanggal = {}
    if kelulusan:
        for nim, tanggal_tes in Skor.objects.filter(
            nim_id__in=[mahasiswa.nim for mahasiswa in students],
            kode_tes=jenis_tes,
            dipakai=True,
        ).values_list('nim_id', 'tanggal_tes'):
            tanggal[nim] = tanggal_tes

    rows = []
    for peringkat, mahasiswa in enumerate(sudah + belum, start=1):
        values = [
            peringkat if mahasiswa.nim in nilai else '\u2014',
            mahasiswa.nim,
            mahasiswa.nama,
        ]
        if include_prodi:
            values.append(mahasiswa.kode_prodi.nama)
        values.append(mahasiswa.angkatan)
        values.append(
            format_decimal(nilai[mahasiswa.nim])
            if mahasiswa.nim in nilai
            else '\u2014',
        )
        if minimal is not None:
            values.append(
                ('Ya' if nilai[mahasiswa.nim] >= minimal else 'Belum')
                if mahasiswa.nim in nilai
                else '\u2014',
            )
        if kelulusan:
            semester_tes, _ = info_tanggal(
                mahasiswa.angkatan,
                tanggal.get(mahasiswa.nim),
            )
            values.append(semester_tes if semester_tes is not None else '\u2014')
        rows.append(values)

    headers = ['Peringkat', 'NIM', 'Nama']
    if include_prodi:
        headers.append('Prodi')
    headers.extend(['Angkatan', 'Nilai'])
    if minimal is not None:
        headers.append(f'Capai \u2265 {_angka(minimal)}')
    if kelulusan:
        headers.append('Smt Tes')
    judul_tes = nama_dengan_label(jenis_tes)
    kegiatan = (
        f'{judul_tes} (skala '
        f'{jenis_tes.nilai_min.normalize():f}\u2013'
        f'{jenis_tes.nilai_maks.normalize():f})'
    )
    daftar_nilai = [nilai[mahasiswa.nim] for mahasiswa in sudah_semua]
    info = scope['rows'] + [
        ['Kegiatan', kegiatan],
        ['Jumlah Mahasiswa', len(students)],
        ['Sudah Mengikuti Tes', len(sudah_semua)],
        ['Belum Mengikuti Tes', len(belum)],
    ]
    if minimal is not None:
        capai = sum(1 for nilai_mhs in nilai.values() if nilai_mhs >= minimal)
        info.append(
            [
                f'Capai Minimal (\u2265 {_angka(minimal)})',
                f'{capai} dari {len(sudah_semua)} yang sudah tes',
            ],
        )
    if daftar_nilai:
        info.extend(
            [
                [
                    'Rata-rata Nilai',
                    format_decimal(sum(daftar_nilai) / len(daftar_nilai)),
                ],
                ['Nilai Tertinggi', format_decimal(max(daftar_nilai))],
            ],
        )
    if teratas is not None:
        info.append(
            ['Ditampilkan', f'{len(sudah)} terbaik dari {len(sudah_semua)} yang sudah tes'],
        )
    if kelulusan:
        info.extend(
            _info_status_s5(
                status_s5(mahasiswa.nim in nilai)
                for mahasiswa in students
            ),
        )
    return {
        'title': (
            f'{teratas} Terbaik {judul_tes}'
            if teratas is not None
            else f'Rekap Skor {judul_tes}'
        ),
        'subtitle': scope['judul'],
        'header': f"{judul_tes} \u2022 {scope['judul']}",
        'info': info,
        'legend': False,
        'table': _table(
            headers,
            rows,
            center=(0, *range(headers.index('Angkatan'), len(headers))),
            numbered=False,
        ),
    }


def _semua_kegiatan(filters):
    return str(filters.get('kode_tes') or '').strip().upper() == KODE_SEMUA


def _rekap_seluruh(filters):
    """Peringkat gabungan S1 sampai Public Test (mahasiswa bernilai lengkap)."""
    jalur = _jalur_filter(filters)
    if jalur is None:
        raise APIError('Pilih jalur untuk rekap seluruh kegiatan.', 400)
    scope = _scope(filters)
    include_prodi = not str(filters.get('prodi') or '').strip()
    students = _filtered_students(filters)
    jenis_list = list(
        JenisTes.objects.filter(jalur=jalur).order_by('semester'),
    )
    peringkat_semua = peringkat_seluruh_kegiatan(students, jenis_list)
    teratas = _teratas(filters)
    peringkat = (
        peringkat_semua[:teratas] if teratas is not None else peringkat_semua
    )

    rows = []
    for nomor, item in enumerate(peringkat, start=1):
        mahasiswa = item['mahasiswa']
        values = [nomor, mahasiswa.nim, mahasiswa.nama]
        if include_prodi:
            values.append(mahasiswa.kode_prodi.nama)
        values.append(mahasiswa.angkatan)
        values.extend(
            format_decimal(item['nilai'][jenis.kode_tes])
            for jenis in jenis_list
        )
        values.append(f"{format_decimal(item['persen'])}%")
        rows.append(values)

    headers = ['Peringkat', 'NIM', 'Nama']
    if include_prodi:
        headers.append('Prodi')
    headers.append('Angkatan')
    headers.extend(semester_label(jenis.semester) for jenis in jenis_list)
    headers.append('Rata-rata Skala')
    jumlah = students.count()
    judul = 'Semua Kegiatan'
    if jenis_list:
        judul = (
            f'Semua Kegiatan ({semester_label(jenis_list[0].semester)}'
            f'–{semester_label(jenis_list[-1].semester)})'
        )
    info = scope['rows'] + [
        ['Jumlah Mahasiswa', jumlah],
        ['Nilai Lengkap (diperingkat)', len(peringkat_semua)],
        ['Belum Lengkap (tidak diperingkat)', jumlah - len(peringkat_semua)],
        *(
            [['Ditampilkan', f'{len(peringkat)} terbaik dari {len(peringkat_semua)}']]
            if teratas is not None
            else []
        ),
        ['Metode Peringkat', METODE_SEMUA],
    ]
    pertama = headers.index('Angkatan')
    return {
        'title': (
            f'{teratas} Terbaik {judul}' if teratas is not None else f'Peringkat {judul}'
        ),
        'subtitle': scope['judul'],
        'header': f"{judul} • {scope['judul']}",
        'info': info,
        'legend': True,
        'table': _table(
            headers,
            rows,
            center=(0, *range(pertama, len(headers))),
            numbered=False,
        ),
    }


def _build_data(jenis, filters):
    """Isi dokumen: judul, keterangan, dan tabel untuk setiap jenis PDF."""
    if jenis == 'profil':
        nim = str(filters.get('nim') or '').strip()
        if not nim:
            raise APIError('Parameter nim wajib diisi untuk profil.', 400)
        profile = get_profile(nim)
        mahasiswa = profile['mahasiswa']
        return {
            'title': 'Profil Skor Mahasiswa Program FLEX',
            'subtitle': f"{mahasiswa['nama']} \u2022 NIM {mahasiswa['nim']}",
            'header': f"Profil Mahasiswa {mahasiswa['nim']}",
            'info': _profile_info(profile),
            'legend': True,
            'table_title': 'Rincian Skor',
            'table': _table(
                ['Semester', 'Komponen Tes', 'Nilai'],
                [
                    [row['label'], row['nama'], row['nilai']]
                    for row in profile['semester']
                ],
                center=(0, 2),
                numbered=False,
            ),
        }

    if jenis == 'rekap':
        if _semua_kegiatan(filters):
            return _rekap_seluruh(filters)
        jenis_tes = _jenis_kegiatan(filters)
        if jenis_tes is not None:
            return _rekap_kegiatan(filters, jenis_tes)
        scope = _scope(filters)
        # Kolom Prodi tidak perlu kalau rekapnya untuk satu prodi.
        include_prodi = not str(filters.get('prodi') or '').strip()
        profiles = _ringkasan_rekap(_filtered_students(filters))
        headers = ['NIM', 'Nama']
        if include_prodi:
            headers.append('Prodi')
        headers.extend(
            ['Angkatan']
            + [semester_label(semester) for semester in range(1, 6)]
            + ['Status', 'Kategori'],
        )
        first_number = headers.index('Angkatan')
        return {
            'title': 'Rekap Skor Program FLEX',
            'subtitle': scope['judul'],
            'header': scope['judul'],
            'info': scope['rows']
            + [['Jumlah Mahasiswa', len(profiles)]]
            + _info_status_s5(
                profile['status_s5']['status']
                for profile in profiles
                if profile.get('status_s5')
            ),
            'legend': True,
            'table': _table(
                headers,
                _student_rows(profiles, include_prodi=include_prodi),
                center=range(first_number, first_number + 6),
            ),
        }

    if jenis == 'kandidat':
        return _kandidat_data(filters)

    if jenis == 'dosen':
        return _dosen_data(filters)

    if jenis == 'tendik':
        return _tendik_data(filters)

    if jenis == 'audit':
        logs = list(audit_queryset(filters))
        rows = [
            [
                timezone.localtime(log.waktu).strftime('%d-%m-%Y %H:%M'),
                log.id_admin.username if log.id_admin_id else 'Sistem',
                log.get_aksi_display(),
                log.detail,
            ]
            for log in logs
        ]
        filter_text = _readable_filters(filters) or 'Semua aktivitas'
        return {
            'title': 'Log Audit Sistem FLEX',
            'subtitle': filter_text,
            'header': 'Log Audit Sistem',
            'info': [
                ['Filter', filter_text],
                ['Jumlah Entri', len(rows)],
            ],
            'legend': False,
            'table': _table(
                ['Waktu', 'Pengguna', 'Aktivitas', 'Detail'],
                rows,
                center=(0,),
            ),
        }

    raise APIError('Jenis rekap PDF tidak valid.', 400)


def _angka(value):
    """'550.00' -> '550', '85.50' -> '85.5'."""
    return f'{Decimal(str(value)).normalize():f}'


def _urutkan_kandidat(hasil, urut):
    """Urutan sama dengan halaman Kandidat: urut = '5-desc' / '1-asc'.

    Yang belum punya nilai kegiatan itu selalu di bawah; '' = bawaan.
    """
    try:
        semester_text, arah = str(urut or '').split('-')
        kunci = f's{int(semester_text)}'
    except ValueError:
        return hasil
    if kunci not in {'s1', 's2', 's3', 's4', 's5'} or arah not in {'asc', 'desc'}:
        return hasil
    faktor = 1 if arah == 'asc' else -1
    ada = [item for item in hasil if item.get(kunci) not in (None, '')]
    kosong = [item for item in hasil if item.get(kunci) in (None, '')]
    ada.sort(
        key=lambda item: (
            faktor * Decimal(str(item[kunci])),
            item['nama'],
            item['nim'],
        ),
    )
    kosong.sort(key=lambda item: (item['nama'], item['nim']))
    return ada + kosong


def _teratas(filters):
    """Batas N terbaik (sama dengan panel Dashboard: 20/10/5), atau None."""
    value = filters.get('teratas')
    if value in (None, ''):
        return None
    try:
        jumlah = int(value)
    except (TypeError, ValueError) as error:
        raise APIError('Jumlah teratas tidak valid.', 400) from error
    if not 1 <= jumlah <= 1000:
        raise APIError('Jumlah teratas harus 1 sampai 1000.', 400)
    return jumlah


def _label_urut(urut):
    """'5-desc' -> 'Public Test: tertinggi ke terendah'; '' -> None."""
    try:
        semester_text, arah = str(urut or '').split('-')
        semester = int(semester_text)
    except ValueError:
        return None
    if semester not in range(1, 6) or arah not in {'asc', 'desc'}:
        return None
    teks = 'tertinggi ke terendah' if arah == 'desc' else 'terendah ke tertinggi'
    return f'{semester_label(semester)}: {teks}'


def _kandidat_data(filters):
    """Kandidat dengan kegiatan yang dicentang (sama dengan halaman)."""
    scope = _scope(filters)
    daftar_data = kandidat_untuk_ekspor(filters)
    dinilai = sorted(
        {semester for data in daftar_data for semester in data['kegiatan_dinilai']},
    )
    aturan_lengkap = all(data['aturan_lengkap'] for data in daftar_data)
    kunci = {1: 's1', 2: 's2', 3: 's3', 4: 's4', 5: 's5'}

    def keterangan(item):
        rincian = item['rincian']
        kosong = rincian.get('semester_kosong') or []
        if kosong:
            return 'Belum ada nilai: ' + ', '.join(semester_label(s) for s in kosong)
        kurang = [
            semester_label(cek['semester'])
            for cek in rincian.get('cek_kegiatan', [])
            if not cek['tercapai']
        ]
        if kurang:
            return 'Di bawah minimal: ' + ', '.join(kurang)
        return 'Semua kegiatan capai minimal'

    ditampilkan = _urutkan_kandidat(
        [item for data in daftar_data for item in data['hasil']],
        filters.get('urut'),
    )
    # Dashboard "Rekomendasi Kandidat Terbaik": hanya RECOMMENDED, N teratas.
    status = str(filters.get('status') or '').strip().upper()
    if status:
        ditampilkan = [item for item in ditampilkan if item['status'] == status]
    teratas = _teratas(filters)
    jumlah_sesuai = len(ditampilkan)
    if teratas is not None:
        ditampilkan = ditampilkan[:teratas]

    rows = [
        [
            item['nim'],
            item['nama'],
            item['prodi']['nama'],
            item['angkatan'],
            *[item[kunci[semester]] or '—' for semester in dinilai],
            _status_label(item['status']),
            item['kategori'] or '—',
            keterangan(item),
        ]
        for item in ditampilkan
    ]

    def syarat_jalur(data):
        minimal = {item['semester']: item for item in data['minimal']}
        return '; '.join(
            (
                f"{minimal[semester]['nama']} "
                if semester == 5
                else f"{semester_label(semester)} {minimal[semester]['nama']} "
            )
            + (
                f"≥ {_angka(minimal[semester]['minimal'])}"
                if minimal[semester]['minimal'] is not None
                else 'ada nilai'
            )
            for semester in data['kegiatan_dinilai']
            if semester in minimal
        )

    syarat = (
        syarat_jalur(daftar_data[0])
        if len(daftar_data) == 1
        else ' | '.join(
            f"{Jalur(data['filter']['jalur']).label}: {syarat_jalur(data)}"
            for data in daftar_data
        )
    )
    ringkasan = {
        kunci_ringkasan: sum(data['ringkasan'][kunci_ringkasan] for data in daftar_data)
        for kunci_ringkasan in (
            'total',
            'recommended',
            'not_recommended',
            'data_belum_lengkap',
        )
    }
    return {
        'title': (
            f'{teratas} Kandidat Rekomendasi Terbaik'
            if teratas is not None
            else 'Kandidat Rekomendasi Program FLEX'
        ),
        'subtitle': scope['judul'],
        'header': f"Kandidat Rekomendasi • {scope['judul']}",
        'info': scope['rows'] + [
            [
                'Kegiatan Dinilai',
                ', '.join(semester_label(s) for s in dinilai)
                + ('' if aturan_lengkap else ' (sebagian)'),
            ],
            ['Syarat', syarat],
            [
                'Hasil',
                f"{ringkasan['recommended']} direkomendasikan, "
                f"{ringkasan['not_recommended']} belum, "
                f"{ringkasan['data_belum_lengkap']} data belum lengkap "
                f"dari {ringkasan['total']} mahasiswa",
            ],
            *([['Urutan', _label_urut(filters.get('urut'))]] if _label_urut(filters.get('urut')) else []),
            *(
                [
                    [
                        'Ditampilkan',
                        f'{len(ditampilkan)} teratas dari {jumlah_sesuai}'
                        + (
                            ' kandidat direkomendasikan'
                            if status == HasilRekomendasi.Status.RECOMMENDED
                            else ' mahasiswa'
                        ),
                    ],
                ]
                if teratas is not None
                else []
            ),
        ],
        'legend': True,
        'table': _table(
            [
                'NIM',
                'Nama',
                'Prodi',
                'Angkatan',
                *[semester_label(semester) for semester in dinilai],
                'Status',
                'Kategori',
                'Keterangan',
            ],
            rows,
            center=range(3, 4 + len(dinilai)),
        ),
    }


def _dosen_data(filters):
    kode_fakultas = str(filters.get('kode_fakultas') or '').strip() or None
    kode_prodi = str(filters.get('kode_prodi') or '').strip() or None
    data, daftar = dosen_service.rekap_rows(kode_fakultas, kode_prodi)
    aturan = data['aturan']
    ringkasan = data['ringkasan']
    lingkup_filter = data['filter']
    if lingkup_filter['tingkat'] == 'prodi':
        lingkup = (
            f"{lingkup_filter['nama']} - "
            f"{_nama_fakultas(lingkup_filter['fakultas']['nama'])}"
        )
    elif lingkup_filter['tingkat'] == 'fakultas':
        lingkup = _nama_fakultas(lingkup_filter['nama'])
    else:
        lingkup = 'Universitas'
    per_prodi = lingkup_filter['tingkat'] == 'prodi'
    kode_fakultas = kode_fakultas or (
        lingkup_filter['fakultas'] or {}
    ).get('kode')
    status_label = {
        'TERCAPAI': f"Capai \u2265 {aturan['batas_lulus']}",
        'PENDAMPINGAN': 'Pendampingan',
        'BELUM_TES': 'Belum tes',
    }
    persen = ringkasan['persen_tercapai']
    rows = []
    for item in daftar:
        terbaik = item['terbaik'] or {}
        row = [item['nidn'], item['nama']]
        if not kode_fakultas:
            row.append(item['fakultas']['kode'])
        if not per_prodi:
            row.append((item['prodi'] or {}).get('nama', '—'))
        row += [
            terbaik.get('tahun', '\u2014'),
            terbaik.get('listening', '\u2014'),
            terbaik.get('structure', '\u2014'),
            terbaik.get('reading', '\u2014'),
            terbaik.get('skor_final', '\u2014'),
            status_label[item['status']],
        ]
        rows.append(row)
    headers = ['NIDN/NIP', 'Nama']
    if not kode_fakultas:
        headers.append('Fakultas')
    if not per_prodi:
        headers.append('Prodi')
    first_number = len(headers)
    headers += ['Tahun', 'L', 'S', 'R', 'Skor Final', 'Status']
    return {
        'title': 'Rekap TOEFL Dosen Program FLEX',
        'subtitle': lingkup,
        'header': f'Rekap TOEFL Dosen \u2022 {lingkup}',
        'info': [
            ['Lingkup', lingkup],
            ['Jumlah Dosen', ringkasan['jumlah_dosen']],
            [
                f"Capai \u2265 {aturan['batas_lulus']}",
                (
                    f"{ringkasan['tercapai']} dosen ({persen}%)"
                    if persen is not None
                    else '\u2014'
                ),
            ],
            [
                'Target',
                f"{aturan['target_persen']}% dosen pada {aturan['target_tahun']}",
            ],
            [
                'Keterangan',
                'Nilai tertinggi tiap dosen. L = Listening, S = Structure/'
                'Grammar, R = Reading; Skor Final = (L+S+R) \u00d7 10 / 3.',
            ],
        ],
        'legend': False,
        'table': _table(
            headers,
            rows,
            center=range(first_number, first_number + 5),
        ),
    }


def _tendik_data(filters):
    id_unit = filters.get('unit') or None
    data, daftar = tendik_service.rekap_rows(id_unit)
    aturan = data['aturan']
    ringkasan = data['ringkasan']
    per_unit = data['filter']['id_unit'] is not None
    lingkup = data['filter']['nama'] if per_unit else 'Universitas'
    status_label = {
        'LULUS': f"Lulus (\u2265 {aturan['batas_lulus']})",
        'REMEDIAL': 'Remedial',
        'BELUM_IKUT': 'Belum ikut',
    }
    rows = []
    for item in daftar:
        terbaik = item['terbaik'] or {}
        row = [item['nip'], item['nama']]
        if not per_unit:
            row.append(item['unit']['nama'])
        row += [
            terbaik.get('tahun', '\u2014'),
            terbaik.get('nilai') or '\u2014',
            status_label[item['status']],
        ]
        rows.append(row)
    headers = ['NIP', 'Nama']
    if not per_unit:
        headers.append('Unit Kerja')
    first_number = len(headers)
    headers += ['Tahun', 'Nilai', 'Status']
    persen_lulus = ringkasan['persen_lulus']
    return {
        'title': f"Rekap {aturan['nama_pelatihan']} Tendik Program FLEX",
        'subtitle': lingkup,
        'header': f"Rekap {aturan['nama_pelatihan']} Tendik \u2022 {lingkup}",
        'info': [
            ['Lingkup', lingkup],
            ['Jumlah Tendik', ringkasan['jumlah_tendik']],
            ['Peserta', ringkasan['peserta']],
            [
                f"Lulus (\u2265 {aturan['batas_lulus']})",
                (
                    f"{ringkasan['lulus']} dari {ringkasan['peserta']} "
                    f"peserta ({persen_lulus}%)"
                    if persen_lulus is not None
                    else '\u2014'
                ),
            ],
            ['Target', f"{aturan['target_persen']}% peserta lulus"],
            ['Keterangan', 'Nilai akhir tertinggi tiap tendik (skala 0\u2013100).'],
        ],
        'legend': False,
        'table': _table(
            headers,
            rows,
            center=range(first_number, first_number + 2),
        ),
    }


def _tanggal_cetak():
    now = timezone.localtime()
    return f'{_tanggal_indonesia(now)}, pukul {now:%H.%M} WIB'


def _css_string(value):
    """Teks aman untuk dipakai di dalam string CSS (content: "...")."""
    return ''.join(
        f'\\{ord(char):x} ' if char in '\\"<>\n\r' else char
        for char in str(value)
    )


PDF_CSS = """
  @page {
    size: A4;
    margin: 26mm 14mm 20mm 14mm;
    @top-left { content: element(pdf-logo); vertical-align: middle; }
    @top-right {
      content: "__HEADER_TEXT__";
      font-family: "Times New Roman", "Liberation Serif", Times, serif;
      font-size: 8pt; color: #555; vertical-align: middle;
    }
    @bottom-left {
      content: "__PRINTED_TEXT__";
      font-family: "Times New Roman", "Liberation Serif", Times, serif;
      font-size: 7.5pt; color: #555;
    }
    @bottom-right {
      __NOMOR_HALAMAN__
      font-family: "Times New Roman", "Liberation Serif", Times, serif;
      font-size: 7.5pt; color: #555;
    }
  }
  body {
    font-family: "Times New Roman", "Liberation Serif", Times, serif;
    color: #1a1a1a; font-size: 9pt; line-height: 1.3;
  }
  .logo { position: running(pdf-logo); display: block; width: 52mm; height: auto; }
  h1 { color: #1b5e20; font-size: 16pt; margin: 0; letter-spacing: 0.2pt; }
  .subjudul {
    font-size: 11.5pt; font-weight: 700; margin: 1mm 0 3.5mm;
    padding-bottom: 2.5mm; border-bottom: 1.2pt solid #1b5e20;
  }
  h3 { color: #1b5e20; font-size: 11pt; margin: 5mm 0 2mm; }

  table.info { border-collapse: collapse; margin: 0 0 3.5mm; font-size: 9.5pt; }
  table.info td { padding: 0.5mm 1.5mm 0.5mm 0; vertical-align: top; }
  table.info td.label { width: 40mm; color: #444; }
  table.info td.sep { width: 3mm; color: #444; }

  .legend {
    background: #e8f5e9; border-left: 2.5pt solid #2e7d32;
    padding: 1.8mm 3mm; margin: 0 0 4mm; font-size: 8.5pt;
  }
  .legend .item { white-space: nowrap; margin-right: 3mm; }

  /* Font tabel 10pt (target UI >= 10pt); padding dirapatkan agar tetap muat A4 potret. */
  table.data { width: 100%; border-collapse: collapse; font-size: 10pt; }
  table.data thead { display: table-header-group; }
  table.data th {
    background: #1b5e20; color: #fff; font-weight: 700; text-align: left;
    padding: 2mm 1mm; border: 0.5pt solid #1b5e20; vertical-align: middle;
  }
  table.data td {
    padding: 1.4mm 1mm; border-bottom: 0.5pt solid #cfdcd2;
    vertical-align: top;
  }
  table.data tbody tr:nth-child(even) td { background: #f3f8f4; }
  table.data tr { break-inside: avoid; }
  /* 3 baris terakhir tidak dipisah, agar ikut pindah bersama tanda tangan. */
  table.data tbody tr:nth-last-child(-n+2) { break-before: avoid; page-break-before: avoid; }
  table.data .c { text-align: center; }
  table.data .no { width: 7mm; }
  table.data td.no { color: #555; }
  table.data td.kosong { padding: 4mm; color: #555; font-style: italic; }
  table.data td:last-child { word-break: break-word; }

  .ttd {
    break-before: avoid; page-break-before: avoid;
    break-inside: avoid; page-break-inside: avoid;
    width: 75mm; margin: 12mm 0 0 auto; font-size: 11pt; line-height: 1.4;
  }
  .ttd-ruang { height: 24mm; }
  .ttd-nama { font-weight: 700; text-decoration: underline; }
"""


NOMOR_HALAMAN_CSS = 'content: "Halaman " counter(page) " dari " counter(pages);'


def _html_document(
    jenis,
    filters,
    data,
    printed_at,
    rows=None,
    nomor_awal=1,
    pembuka=True,
    penutup=True,
    nomor_halaman=True,
):
    """HTML satu dokumen PDF. Untuk tabel panjang yang dicetak per bagian:
    `rows`/`nomor_awal` = potongan baris, `pembuka` = judul & info (bagian
    pertama), `penutup` = tanda tangan (bagian terakhir), `nomor_halaman`
    False = nomor halaman ditempel belakangan (lihat _tempel_nomor_halaman)."""
    font_faces = _times_font_faces()
    logo_uri = _asset_uri('logo-umsura-pusba.png')
    logo = (
        f'<img class="logo" src="{escape(logo_uri, quote=True)}" '
        'alt="UMSURA Pusat Bahasa">'
        if logo_uri
        else ''
    )

    info = _info_table(data['info'] + [['Tanggal Cetak', _tanggal_cetak()]])
    legend = _semester_legend_html() if data['legend'] else ''
    table = data['table']
    table_title = (
        f"<h3>{escape(data['table_title'])}</h3>"
        if data.get('table_title')
        else ''
    )
    content = _html_table(
        table['headers'],
        table['rows'] if rows is None else rows,
        center=table['center'],
        numbered=table['numbered'],
        nomor_awal=nomor_awal,
        id_baris=not nomor_halaman,
    )
    css = PDF_CSS.replace(
        '__NOMOR_HALAMAN__',
        NOMOR_HALAMAN_CSS if nomor_halaman else 'content: none;',
    ).replace(
        '__HEADER_TEXT__',
        _css_string(data['header']),
    ).replace(
        '__PRINTED_TEXT__',
        _css_string(f'Dicetak: {printed_at} WIB'),
    )

    pembuka_html = (
        f"""<h1>{escape(data['title'])}</h1>
  <div class="subjudul">{escape(data['subtitle'])}</div>
  {info}
  {legend}
  {table_title}"""
        if pembuka
        else ''
    )

    return f"""<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8">
  <style>
    {font_faces}
    {css}
  </style>
</head>
<body>
  {logo}
  {pembuka_html}
  {content}
  {_signature_html() if penutup else ''}
</body>
</html>
"""


def _fallback_lines(jenis, filters, data, printed_at):
    lines = [data['subtitle'], '']
    lines.extend(
        f'{label}: {_cell(value)}'
        for label, value in data['info'] + [['Tanggal Cetak', _tanggal_cetak()]]
    )
    if data['legend']:
        lines.append(f'Keterangan: {_semester_legend_text()}')
    lines.append('')

    table = data['table']
    headers = list(table['headers'])
    if table['numbered']:
        headers.insert(0, 'No')
    lines.append(' | '.join(headers))
    for number, row in enumerate(table['rows'], start=1):
        values = [_cell(value) for value in row]
        if table['numbered']:
            values.insert(0, str(number))
        lines.append(' | '.join(values))

    tempat_tanggal, *jabatan, nama = _signature_lines()
    lines.extend(['', '', tempat_tanggal, *jabatan, '', '', '', nama])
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


JENIS_PDF = ('rekap', 'profil', 'kandidat', 'audit', 'dosen', 'tendik')


def catat_ekspor(admin, jenis, filters, filename):
    log_action(
        admin,
        LogAudit.Aksi.EKSPOR_PDF,
        (
            f'Ekspor PDF jenis {jenis} dengan filter '
            f'"{_filter_label(filters)}" ({filename}).'
        ),
    )


def _html_nomor_halaman(total):
    """Halaman kosong berisi "Halaman X dari Y" saja, dengan @page yang sama
    dengan dokumen, untuk ditempel ke PDF hasil gabungan bagian-bagian."""
    halaman = '<div class="hal"></div>' * total
    return f"""<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8">
  <style>
    {_times_font_faces()}
    @page {{
      size: A4;
      margin: 26mm 14mm 20mm 14mm;
      @bottom-right {{
        {NOMOR_HALAMAN_CSS}
        font-family: "Times New Roman", "Liberation Serif", Times, serif;
        font-size: 7.5pt; color: #555;
      }}
    }}
    .hal {{ break-after: page; }}
    .hal:last-child {{ break-after: auto; }}
  </style>
</head>
<body>{halaman}</body>
</html>
"""


def _tempel_nomor_halaman(writer, base_url):
    from pypdf import PdfReader
    from weasyprint import HTML

    total = len(writer.pages)
    stempel = PdfReader(
        io.BytesIO(
            HTML(string=_html_nomor_halaman(total), base_url=base_url).write_pdf(),
        ),
    )
    if len(stempel.pages) != total:
        logger.warning(
            'Nomor halaman PDF tidak ditempel: %s halaman stempel untuk %s halaman.',
            len(stempel.pages),
            total,
        )
        return
    for halaman, nomor in zip(writer.pages, stempel.pages):
        halaman.merge_page(nomor)
        # merge_page menulis ulang isi halaman tanpa kompresi.
        halaman.compress_content_streams()


def _render_pdf(jenis, filters, data, printed_at, kemajuan=None):
    """Render HTML ke PDF dengan WeasyPrint; tabel panjang per bagian.

    kemajuan(selesai, total): dipanggil setelah tiap bagian (jumlah baris).
    """
    from weasyprint import HTML

    base_url = str(settings.BASE_DIR)
    rows = data['table']['rows']
    if kemajuan is not None:
        kemajuan(0, len(rows))
    if len(rows) > BARIS_PER_BAGIAN:
        try:
            from pypdf import PdfReader, PdfWriter
        except ImportError:
            logger.warning(
                'pypdf belum terpasang: PDF %s (%s baris) dicetak utuh dan '
                'butuh RAM besar.',
                jenis,
                len(rows),
            )
        else:
            writer = PdfWriter()
            awal = 0
            while awal < len(rows):
                akhir = min(awal + BARIS_PER_BAGIAN, len(rows))
                terakhir = akhir == len(rows)
                html = _html_document(
                    jenis,
                    filters,
                    data,
                    printed_at,
                    rows=rows[awal:akhir],
                    nomor_awal=awal + 1,
                    pembuka=awal == 0,
                    penutup=terakhir,
                    nomor_halaman=False,
                )
                dokumen = HTML(string=html, base_url=base_url).render()
                halaman = dokumen.pages
                # Halaman terakhir bagian tengah biasanya belum penuh: buang,
                # lalu barisnya dicetak ulang di awal bagian berikutnya, agar
                # sambungan antarbagian tidak menyisakan halaman setengah kosong.
                lanjut_dari = None
                if not terakhir and len(halaman) > 1:
                    nomor = [
                        int(nama.split('-', 1)[1])
                        for nama in halaman[-1].anchors
                        if nama.startswith('baris-')
                    ]
                    if nomor and awal + 1 < min(nomor) <= akhir:
                        lanjut_dari = min(nomor) - 1
                        halaman = halaman[:-1]
                pdf_bagian = dokumen.copy(halaman).write_pdf()
                writer.append(PdfReader(io.BytesIO(pdf_bagian)))
                awal = akhir if lanjut_dari is None else lanjut_dari
                # Lepas tata letak bagian ini sebelum bagian berikutnya.
                del html, dokumen, halaman, pdf_bagian
                gc.collect()
                if kemajuan is not None:
                    kemajuan(awal, len(rows))
            _tempel_nomor_halaman(writer, base_url)
            # Font & logo tersimpan sekali, bukan sekali per bagian.
            writer.compress_identical_objects()
            output = io.BytesIO()
            writer.write(output)
            return output.getvalue()

    html = _html_document(jenis, filters, data, printed_at)
    return HTML(string=html, base_url=base_url).write_pdf()


def _kembalikan_memori():
    """Kembalikan RAM bekas PDF ke sistem. Tanpa ini, worker tetap memegang
    ratusan MB setelah PDF besar (terukur 704 MB -> 384 MB untuk 309 halaman)."""
    gc.collect()
    try:
        ctypes.CDLL('libc.so.6').malloc_trim(0)
    except (OSError, AttributeError):
        # Bukan glibc (mis. Windows/macOS): biarkan alokator bawaan.
        pass


def generate_pdf(jenis, filters, admin, catat=True, kemajuan=None):
    """Buat PDF. catat=False untuk pratinjau: log audit baru ditulis
    saat admin benar-benar mengunduh (lihat catat_ekspor).

    kemajuan(selesai, total): laporan jumlah baris yang sudah dicetak.
    """
    data = _build_data(jenis, filters)
    printed_at = _now_label()

    try:
        pdf_bytes = _render_pdf(
            jenis,
            filters,
            data,
            printed_at,
            kemajuan=kemajuan,
        )
    except Exception:
        # Dulu diam-diam: kini tercatat di log server (Railway/STB) agar
        # penyebabnya kelihatan, lalu tetap kirim PDF cadangan berisi teks.
        logger.exception(
            'WeasyPrint gagal membuat PDF %s (%s baris); memakai PDF cadangan.',
            jenis,
            len(data['table']['rows']),
        )
        pdf_bytes = _minimal_pdf(
            data['title'],
            _fallback_lines(jenis, filters, data, printed_at),
        )
    finally:
        _kembalikan_memori()

    if jenis == 'rekap':
        filename = _rekap_filename(filters)
    elif jenis == 'dosen':
        filename = (
            f"Rekap TOEFL Dosen {_clean_filename_part(data['subtitle'])} "
            f"{timezone.localtime():%d-%m-%Y}.pdf"
        )
    elif jenis == 'tendik':
        filename = (
            'Rekap Office Communication Tendik '
            f"{_clean_filename_part(data['subtitle'])} "
            f"{timezone.localtime():%d-%m-%Y}.pdf"
        )
    else:
        timestamp = timezone.localtime().strftime('%Y%m%d_%H%M%S')
        filename = f'rekap_{jenis}_{timestamp}.pdf'
    if catat:
        catat_ekspor(admin, jenis, filters, filename)
    return pdf_bytes, filename
