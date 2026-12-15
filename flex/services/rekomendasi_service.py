from collections import defaultdict
from decimal import Decimal

from django.conf import settings
from django.db import transaction
from django.db.models import Count
from django.utils import timezone

from flex.models import (
    Admin,
    AturanRekomendasi,
    Fakultas,
    HasilRekomendasi,
    JenisTes,
    Jalur,
    LogAudit,
    Mahasiswa,
    Prodi,
    Skor,
)
from flex.services.aturan_peserta import (
    TUJUAN_PESERTA,
    validasi_parameter_peserta,
)
from flex.services.audit_logger import log_action
from flex.services.errors import APIError
from flex.services.utils import format_decimal, to_decimal


# Level capaian Public Test per jalur, dari terendah ke tertinggi
# (dikonfirmasi user 2026-12-14).
# TOEIC (Non-FAI): <440, 440-604, 605-784, 785-904, 905-990.
LEVEL_TOEIC = (
    'Elementary',
    'Intermediate',
    'Upper Intermediate',
    'Advanced',
    'Expert',
)
KATEGORI_TOEIC = {
    'Elementary': {'min': 0, 'maks': 439},
    'Intermediate': {'min': 440, 'maks': 604},
    'Upper Intermediate': {'min': 605, 'maks': 784},
    'Advanced': {'min': 785, 'maks': 904},
    'Expert': {'min': 905, 'maks': 990},
}

# TOAFL (FAI): <400, 400-449, 450-499, 500-599, 600-677.
LEVEL_TOAFL = (
    "Dha'if (Dasar)",
    'Maqbul (Diterima)',
    'Jayyid (Baik)',
    'Jayyid Jiddan (Baik Sekali)',
    'Mumtaz (Istimewa)',
)
KATEGORI_TOAFL = {
    "Dha'if (Dasar)": {'min': 0, 'maks': 399},
    'Maqbul (Diterima)': {'min': 400, 'maks': 449},
    'Jayyid (Baik)': {'min': 450, 'maks': 499},
    'Jayyid Jiddan (Baik Sekali)': {'min': 500, 'maks': 599},
    'Mumtaz (Istimewa)': {'min': 600, 'maks': 677},
}

# Nilai minimal tiap kegiatan S1-S4 (dikonfirmasi user 2026-12-14).
# Public Test memakai nilai_min_kelulusan. Mapping sempat 500, dinaikkan
# ke 550; MKU dan Conversation 85 (nilai AB); TOEIC Pembelajaran = Mapping.
MIN_KEGIATAN_NON_FAI = {
    'MAPPING': 550,
    'MKU': 85,
    'CONVERSATION': 85,
    'TOEIC_PEMBELAJARAN': 550,
}
# FAI: Mapping Arab (skala TOAFL 310-677) 400; MKU dan Conversation Arab
# (0-100) 85. TOAFL Pembelajaran (310-677)
# belum ditentukan: tanpa minimal (cukup ada nilainya) sampai diisi di Aturan.
MIN_KEGIATAN_FAI = {
    'MAPPING_ARAB': 400,  # skala TOAFL 310-677 (Lulus 400 di laporan FSIP)
    'MKU_ARAB': 85,
    'CONVERSATION_ARAB': 85,
    'TOAFL_PEMBELAJARAN': None,
}

DEFAULT_PARAMETER = {
    'kode_tes_kelulusan': 'TOEIC_INTERNASIONAL',
    'nilai_min_kelulusan': 440,
    'nilai_min_kegiatan': MIN_KEGIATAN_NON_FAI,
    'target_persen': getattr(settings, 'FLEX_TARGET_KELULUSAN_PERSEN', 90),
    'semester_wajib': [1, 2, 3, 4, 5],
    'kategori': KATEGORI_TOEIC,
}

# Default jalur FAI (TOAFL 310-677). Batas lulus 400 = awal level Maqbul.
DEFAULT_PARAMETER_FAI = {
    'nama': 'Standar Kelulusan Program FLEX FSIP',
    'kode_tes_kelulusan': 'TOAFL_PUBLIC',
    'nilai_min_kelulusan': 400,
    'nilai_min_kegiatan': MIN_KEGIATAN_FAI,
    'target_persen': getattr(settings, 'FLEX_TARGET_KELULUSAN_PERSEN', 90),
    'semester_wajib': [1, 2, 3, 4, 5],
    'kategori': KATEGORI_TOAFL,
}

TUJUAN_JALUR = {
    Jalur.NON_FAI: AturanRekomendasi.Tujuan.KELULUSAN_FLEX,
    Jalur.FAI: AturanRekomendasi.Tujuan.KELULUSAN_FLEX_FAI,
}
DEFAULT_PARAMETER_JALUR = {
    Jalur.NON_FAI: DEFAULT_PARAMETER,
    Jalur.FAI: DEFAULT_PARAMETER_FAI,
}
LEVEL_JALUR = {
    Jalur.NON_FAI: LEVEL_TOEIC,
    Jalur.FAI: LEVEL_TOAFL,
}


def level_jalur(jalur):
    """Nama level (terendah ke tertinggi) untuk jalur."""
    return LEVEL_JALUR[parse_jalur(jalur)]


def parse_jalur(value, default=Jalur.NON_FAI):
    """Terima 'NON_FAI'/'non_fai'/'FAI'/'fai'."""
    if value in (None, ''):
        return default
    jalur = str(value).strip().upper()
    if jalur not in Jalur.values:
        raise APIError('Jalur harus NON_FAI atau FAI.', 400)
    return jalur


def tujuan_for_jalur(jalur):
    return TUJUAN_JALUR[parse_jalur(jalur)]


def jalur_for_tujuan(tujuan):
    for jalur, item in TUJUAN_JALUR.items():
        if item == tujuan:
            return jalur
    return Jalur.NON_FAI


def default_parameter(jalur):
    return DEFAULT_PARAMETER_JALUR[parse_jalur(jalur)]


def jalur_mahasiswa(mahasiswa):
    return mahasiswa.kode_prodi.kode_fakultas.jalur


def active_rule_parameter(jalur=Jalur.NON_FAI):
    """(aturan aktif atau None, parameter) untuk jalur."""
    rule = get_active_rule(tujuan_for_jalur(jalur))
    parameter = rule.parameter if rule is not None else default_parameter(jalur)
    return rule, parameter


def ensure_active_rule(jalur, admin):
    """Aturan aktif jalur; dibuat dari default bila belum ada."""
    rule = get_active_rule(tujuan_for_jalur(jalur))
    if rule is None:
        save_rule(tujuan_for_jalur(jalur), dict(default_parameter(jalur)), admin)
        rule = get_active_rule(tujuan_for_jalur(jalur))
    return rule


def serialize_rule(rule):
    return {
        'versi': rule.versi,
        'tujuan': rule.tujuan,
        'parameter': rule.parameter,
        'berlaku_sejak': rule.berlaku_sejak.isoformat(),
        'dibuat_oleh': {
            'id_admin': rule.dibuat_oleh_id,
            'username': rule.dibuat_oleh.username,
        },
        'aktif': rule.aktif,
    }


def get_active_rule(tujuan='KELULUSAN_FLEX'):
    return (
        AturanRekomendasi.objects.select_related('dibuat_oleh')
        .filter(tujuan=tujuan, aktif=True)
        .order_by('-berlaku_sejak', '-versi')
        .first()
    )


def list_rules(tujuan=None):
    queryset = AturanRekomendasi.objects.select_related(
        'dibuat_oleh',
    ).order_by('-versi')
    if tujuan:
        queryset = queryset.filter(tujuan=tujuan)
    return [serialize_rule(rule) for rule in queryset]


def save_rule(tujuan, parameter, admin):
    valid_tujuan = {choice[0] for choice in AturanRekomendasi.Tujuan.choices}
    if tujuan not in valid_tujuan:
        raise APIError('Tujuan aturan tidak valid.', 400)
    if not isinstance(parameter, dict) or not parameter:
        raise APIError('Parameter aturan wajib berupa objek JSON.', 400)

    if tujuan in TUJUAN_PESERTA:
        parameter = validasi_parameter_peserta(tujuan, parameter)
    elif tujuan in TUJUAN_JALUR.values():
        jalur = jalur_for_tujuan(tujuan)
        parameter = {
            'kode_tes_kelulusan': default_parameter(jalur)['kode_tes_kelulusan'],
            **parameter,
        }
        jenis_kelulusan = JenisTes.objects.filter(
            pk=parameter['kode_tes_kelulusan'],
            jalur=jalur,
        ).first()
        if jenis_kelulusan is None:
            raise APIError(
                'Tes kelulusan pada aturan tidak sesuai dengan jalurnya.',
                400,
            )
        if 'kategori' in parameter:
            parameter['kategori'] = validasi_kategori(
                parameter['kategori'],
                int(jenis_kelulusan.nilai_maks),
                LEVEL_JALUR[jalur],
            )
        # Rentang level sudah resmi untuk kedua jalur.
        parameter.pop('kategori_sementara', None)
        if 'target_persen' in parameter:
            try:
                target = Decimal(str(parameter['target_persen']))
            except Exception as error:
                raise APIError('Target persen tidak valid.', 400) from error
            if not 0 < target <= 100:
                raise APIError('Target persen harus antara 1 dan 100.', 400)
            parameter['target_persen'] = (
                int(target) if target == target.to_integral() else float(target)
            )
        if 'nilai_min_kegiatan' in parameter:
            parameter['nilai_min_kegiatan'] = validasi_min_kegiatan(
                parameter['nilai_min_kegiatan'],
                jalur,
                parameter['kode_tes_kelulusan'],
            )

    with transaction.atomic():
        # Isi sama dengan aturan aktif: tidak perlu versi baru (mencegah
        # versi kembar karena klik ganda atau permintaan berulang).
        aktif = (
            AturanRekomendasi.objects.select_for_update()
            .filter(tujuan=tujuan, aktif=True)
            .order_by('-berlaku_sejak', '-versi')
            .first()
        )
        if aktif is not None and aktif.parameter == parameter:
            return serialize_rule(aktif)

        AturanRekomendasi.objects.filter(
            tujuan=tujuan,
            aktif=True,
        ).update(aktif=False)
        rule = AturanRekomendasi.objects.create(
            tujuan=tujuan,
            parameter=parameter,
            berlaku_sejak=timezone.now(),
            dibuat_oleh=admin,
            aktif=True,
        )
        log_action(
            admin,
            LogAudit.Aksi.UBAH_ATURAN,
            (
                f'Menyimpan aturan tujuan {tujuan} sebagai versi '
                f'{rule.versi}.'
            ),
        )
    return serialize_rule(rule)


def validasi_min_kegiatan(minimal, jalur, kode_tes_kelulusan):
    """{kode_tes: angka|None} untuk kegiatan S1-S4 jalur, dalam skala tesnya."""
    if not isinstance(minimal, dict):
        raise APIError('Nilai minimal kegiatan harus berupa objek.', 400)
    jenis_map = {
        jenis.kode_tes: jenis
        for jenis in JenisTes.objects.filter(jalur=jalur).exclude(
            pk=kode_tes_kelulusan,
        )
    }
    hasil = {}
    for kode_tes, nilai in minimal.items():
        jenis = jenis_map.get(kode_tes)
        if jenis is None:
            raise APIError(
                f'Kegiatan {kode_tes} tidak ada di jalur ini '
                '(nilai minimal Public Test diatur terpisah).',
                400,
            )
        if nilai in (None, ''):
            hasil[kode_tes] = None
            continue
        try:
            angka = Decimal(str(nilai))
        except Exception as error:
            raise APIError(f'Nilai minimal {jenis.nama} tidak valid.', 400) from error
        if not jenis.nilai_min <= angka <= jenis.nilai_maks:
            raise APIError(
                f'Nilai minimal {jenis.nama} harus antara '
                f'{format_decimal(jenis.nilai_min)} dan '
                f'{format_decimal(jenis.nilai_maks)}.',
                400,
            )
        hasil[kode_tes] = int(angka) if angka == angka.to_integral() else float(angka)
    return hasil


def _semester_values(parameter):
    semester_wajib = parameter.get('semester_wajib', [1, 2, 3, 4, 5])
    if not isinstance(semester_wajib, (list, tuple)):
        raise APIError('Parameter semester_wajib harus berupa daftar.', 400)
    try:
        return sorted({int(semester) for semester in semester_wajib})
    except (TypeError, ValueError) as error:
        raise APIError('Semester wajib harus berupa angka.', 400) from error


def _final_threshold(parameter):
    raw_value = parameter.get(
        'nilai_min_kelulusan',
        parameter.get('nilai_min', 440),
    )
    try:
        return Decimal(str(raw_value))
    except Exception as error:
        raise APIError('Ambang kelulusan tidak valid.', 400) from error


def _jalur_parameter(parameter):
    kode_tes = (parameter or {}).get('kode_tes_kelulusan')
    for jalur, default in DEFAULT_PARAMETER_JALUR.items():
        if default['kode_tes_kelulusan'] == kode_tes:
            return jalur
    return Jalur.NON_FAI


def kategori_level(parameter):
    """(nama level, rentang level) dari parameter aturan.

    Aturan lama (Sangat Bagus/Bagus/Cukup, atau level jalur lain) memakai
    rentang default jalurnya, sampai admin menyimpan aturan baru.
    """
    jalur = _jalur_parameter(parameter)
    levels = LEVEL_JALUR[jalur]
    kategori = (parameter or {}).get('kategori')
    if isinstance(kategori, dict) and set(kategori) == set(levels):
        return levels, kategori
    return levels, default_parameter(jalur)['kategori']


def _category_for(nilai, parameter):
    """Level tertinggi yang batas bawahnya <= nilai."""
    levels, kategori = kategori_level(parameter)
    hasil = levels[0]
    for level in levels:
        if nilai >= Decimal(str(kategori[level]['min'])):
            hasil = level
    return hasil


def validasi_kategori(kategori, nilai_maks, levels):
    """Pastikan semua level jalur ada dan batas bawahnya naik berurutan."""
    if not isinstance(kategori, dict) or set(kategori) != set(levels):
        raise APIError(
            f'Kategori harus berisi level: {", ".join(levels)}.',
            400,
        )
    sebelumnya = None
    hasil = {}
    for index, level in enumerate(levels):
        try:
            minimum = int(kategori[level]['min'])
        except (KeyError, TypeError, ValueError) as error:
            raise APIError(f'Batas {level} tidak valid.', 400) from error
        if index == 0:
            minimum = 0
        elif sebelumnya is not None and minimum <= sebelumnya:
            raise APIError(
                f'Batas {level} harus lebih tinggi dari '
                f'{levels[index - 1]}.',
                400,
            )
        if minimum > nilai_maks:
            raise APIError(
                f'Batas {level} melebihi nilai maksimal {nilai_maks}.',
                400,
            )
        hasil[level] = {'min': minimum}
        sebelumnya = minimum
    for index, level in enumerate(levels):
        if index + 1 < len(levels):
            hasil[level]['maks'] = hasil[levels[index + 1]]['min'] - 1
        else:
            hasil[level]['maks'] = nilai_maks
    return hasil


SEMUA_KEGIATAN = (1, 2, 3, 4, 5)


def target_persen_aturan(parameter):
    """Target % mahasiswa lulus Public Test; aturan lama pakai settings."""
    nilai = (parameter or {}).get('target_persen')
    if nilai in (None, ''):
        nilai = getattr(settings, 'FLEX_TARGET_KELULUSAN_PERSEN', 90)
    return Decimal(str(nilai))


def kegiatan_wajib(parameter):
    """Semester wajib aturan ditambah Public Test (selalu dinilai)."""
    return set(_semester_values(parameter or DEFAULT_PARAMETER)) | {5}


def minimal_tes(kode_tes, parameter):
    """Nilai minimal satu tes menurut aturan, atau None (tanpa minimal).

    Tes kelulusan (Public Test) memakai nilai_min_kelulusan. Aturan lama
    yang belum punya nilai_min_kegiatan memakai default jalurnya.
    """
    parameter = parameter or DEFAULT_PARAMETER
    if kode_tes == parameter.get('kode_tes_kelulusan', 'TOEIC_INTERNASIONAL'):
        return _final_threshold(parameter)
    minimal = parameter.get('nilai_min_kegiatan')
    if not isinstance(minimal, dict):
        minimal = default_parameter(_jalur_parameter(parameter))[
            'nilai_min_kegiatan'
        ]
    nilai = minimal.get(kode_tes)
    return Decimal(str(nilai)) if nilai not in (None, '') else None


def parse_kegiatan(value):
    """Semester yang dinilai (1-5); None = aturan lengkap."""
    if value in (None, '', []):
        return None
    if isinstance(value, str):
        value = [item for item in value.split(',') if item.strip()]
    if not isinstance(value, (list, tuple)):
        raise APIError('Kegiatan harus berupa daftar semester.', 400)
    try:
        hasil = sorted({int(item) for item in value})
    except (TypeError, ValueError) as error:
        raise APIError('Kegiatan harus berupa angka semester.', 400) from error
    if not hasil or any(item not in SEMUA_KEGIATAN for item in hasil):
        raise APIError('Pilih kegiatan S1 sampai Public Test.', 400)
    return hasil


def evaluate_score_map(score_map, parameter, rule=None, kegiatan=None):
    """Status rekomendasi dari skor per semester.

    kegiatan: semester yang dinilai (mis. [1] untuk Mapping saja). Setiap
    kegiatan terpilih wajib ada nilainya dan mencapai nilai minimalnya.
    None = aturan lengkap: semester wajib aturan + Public Test.
    """
    parameter = parameter or DEFAULT_PARAMETER
    semester_wajib = _semester_values(parameter)
    kode_tes_kelulusan = parameter.get(
        'kode_tes_kelulusan',
        'TOEIC_INTERNASIONAL',
    )
    threshold = _final_threshold(parameter)
    if kegiatan is None:
        # Aturan resmi selalu menilai Public Test.
        dinilai = sorted(set(semester_wajib) | {5})
    else:
        dinilai = sorted(set(kegiatan))

    scores_by_code = {
        skor.kode_tes_id: skor
        for skor in score_map.values()
    }
    final_score = scores_by_code.get(kode_tes_kelulusan)
    missing_semesters = [
        semester for semester in dinilai if semester not in score_map
    ]

    cek_kegiatan = []
    for semester in dinilai:
        skor = score_map.get(semester)
        if skor is None:
            continue
        minimal = minimal_tes(skor.kode_tes_id, parameter)
        cek_kegiatan.append(
            {
                'semester': semester,
                'kode_tes': skor.kode_tes_id,
                'nilai': format_decimal(skor.nilai),
                'minimal': format_decimal(minimal) if minimal is not None else None,
                'tercapai': minimal is None or skor.nilai >= minimal,
            },
        )

    # Level capaian selalu dari Public Test, bila sudah ada.
    kategori = (
        _category_for(final_score.nilai, parameter)
        if final_score is not None
        else None
    )
    rincian = {
        'semester_wajib': semester_wajib,
        'kegiatan_dinilai': dinilai,
        'semester_terisi': sorted(score_map),
        'semester_kosong': missing_semesters,
        'cek_kegiatan': cek_kegiatan,
        'nilai': {
            skor.kode_tes_id: format_decimal(skor.nilai)
            for skor in score_map.values()
        },
        'kode_tes_kelulusan': kode_tes_kelulusan,
        'ambang_kelulusan': format_decimal(threshold),
        'kategori': kategori,
        'nilai_akhir': (
            format_decimal(final_score.nilai)
            if final_score is not None
            else None
        ),
    }
    if rule is not None:
        rincian['aturan_versi'] = rule.versi

    if missing_semesters:
        status = HasilRekomendasi.Status.DATA_BELUM_LENGKAP
    elif all(item['tercapai'] for item in cek_kegiatan):
        status = HasilRekomendasi.Status.RECOMMENDED
    else:
        status = HasilRekomendasi.Status.NOT_RECOMMENDED
    return {
        'status': status,
        'kategori': kategori,
        'rincian': rincian,
    }


def daftar_minimal(jalur, parameter):
    """Kegiatan S1-Public Test jalur beserta nilai minimalnya."""
    return [
        {
            'semester': jenis.semester,
            'kode_tes': jenis.kode_tes,
            'nama': jenis.nama,
            'nilai_min': format_decimal(jenis.nilai_min),
            'nilai_maks': format_decimal(jenis.nilai_maks),
            'minimal': (
                format_decimal(minimal)
                if (minimal := minimal_tes(jenis.kode_tes, parameter)) is not None
                else None
            ),
        }
        for jenis in JenisTes.objects.filter(jalur=jalur).order_by('semester')
    ]


def get_score_map(mahasiswa):
    score_map = {}
    skor_rows = Skor.objects.filter(
        nim=mahasiswa,
        dipakai=True,
    ).select_related('kode_tes')
    for skor in skor_rows:
        score_map[skor.kode_tes.semester] = skor
    return score_map


def evaluate_student(mahasiswa, parameter=None, rule=None, score_map=None):
    if rule is None and parameter is None:
        rule, parameter = active_rule_parameter(jalur_mahasiswa(mahasiswa))
    if parameter is None:
        parameter = rule.parameter if rule is not None else DEFAULT_PARAMETER
    if score_map is None:
        score_map = get_score_map(mahasiswa)
    return evaluate_score_map(score_map, parameter, rule=rule)


def serialize_hasil(hasil):
    return {
        'id_hasil': hasil.id_hasil,
        'nim': hasil.nim_id,
        'nama': hasil.nim.nama,
        'tujuan': hasil.tujuan,
        'status': hasil.status,
        'kategori': hasil.kategori,
        'rincian': hasil.rincian,
        'versi': hasil.versi_id,
        'dihitung_pada': hasil.dihitung_pada.isoformat(),
    }


def _student_queryset(prodi=None, angkatan=None, jalur=None, kode_fakultas=None):
    queryset = Mahasiswa.objects.select_related(
        'kode_prodi',
        'kode_prodi__kode_fakultas',
    ).order_by('nim')
    if jalur is not None:
        queryset = queryset.filter(kode_prodi__kode_fakultas__jalur=jalur)

    if kode_fakultas:
        if not Fakultas.objects.filter(pk=kode_fakultas).exists():
            raise APIError('Fakultas tidak ditemukan.', 404)
        queryset = queryset.filter(kode_prodi__kode_fakultas_id=kode_fakultas)

    if prodi:
        if not Prodi.objects.filter(pk=prodi).exists():
            raise APIError('Prodi tidak ditemukan.', 404)
        queryset = queryset.filter(kode_prodi_id=prodi)

    if angkatan not in (None, ''):
        try:
            angkatan = int(angkatan)
        except (TypeError, ValueError) as error:
            raise APIError('Angkatan tidak valid.', 400) from error
        queryset = queryset.filter(angkatan=angkatan)

    return queryset


def calculate_recommendations(admin, filters):
    if filters.get('jalur'):
        jalur = parse_jalur(filters.get('jalur'))
        tujuan = tujuan_for_jalur(jalur)
    else:
        tujuan = filters.get('tujuan') or 'KELULUSAN_FLEX'
        jalur = jalur_for_tujuan(tujuan)
    if tujuan not in TUJUAN_JALUR.values():
        raise APIError('Tujuan rekomendasi tidak valid.', 400)

    parameter_simulation = filters.get('parameter')
    if parameter_simulation is not None and not isinstance(
        parameter_simulation,
        dict,
    ):
        raise APIError('Parameter simulasi harus berupa objek JSON.', 400)

    kegiatan = parse_kegiatan(filters.get('kegiatan'))
    rule = ensure_active_rule(jalur, admin)
    parameter = parameter_simulation or rule.parameter
    hasil = _hitung_kandidat(
        jalur,
        tujuan,
        rule,
        parameter,
        filters,
        kegiatan,
        simulasi=parameter_simulation is not None,
    )
    # Hasil resmi hanya disimpan untuk aturan lengkap; centang sebagian
    # kegiatan adalah tampilan sementara (tidak menimpa hasil tersimpan).
    if hasil['lengkap']:
        student_ids = [row.nim_id for row in hasil['rows']]
        with transaction.atomic():
            HasilRekomendasi.objects.filter(
                nim_id__in=student_ids,
                tujuan=tujuan,
                versi=rule,
            ).delete()
            HasilRekomendasi.objects.bulk_create(hasil['rows'])
    return hasil['data']


def kandidat_untuk_ekspor(filters):
    """Kandidat seperti di halaman Kandidat (dihitung langsung, tanpa
    menyimpan hasil). Tanpa filter jalur: satu data per jalur."""
    jalur_filter = parse_jalur(filters.get('jalur'), default=None)
    daftar_jalur = [jalur_filter] if jalur_filter else list(Jalur.values)
    kegiatan = parse_kegiatan(filters.get('kegiatan'))
    hasil = []
    for jalur in daftar_jalur:
        rule, parameter = active_rule_parameter(jalur)
        hasil.append(
            _hitung_kandidat(
                jalur,
                tujuan_for_jalur(jalur),
                rule,
                parameter,
                filters,
                kegiatan,
            )['data'],
        )
    return hasil


def _hitung_kandidat(
    jalur,
    tujuan,
    rule,
    parameter,
    filters,
    kegiatan,
    simulasi=False,
):
    students = list(
        _student_queryset(
            prodi=filters.get('prodi'),
            angkatan=filters.get('angkatan'),
            jalur=jalur,
            kode_fakultas=filters.get('kode_fakultas'),
        ),
    )
    student_ids = [student.nim for student in students]

    score_map_by_nim = defaultdict(dict)
    if student_ids:
        skor_rows = Skor.objects.filter(
            nim_id__in=student_ids,
            dipakai=True,
        ).select_related('kode_tes')
        for skor in skor_rows:
            score_map_by_nim[skor.nim_id][skor.kode_tes.semester] = skor

    # Lengkap = semua kegiatan wajib aturan (+ Public Test) ikut dinilai;
    # kegiatan tambahan yang dicentang tetap ikut dinilai.
    lengkap = kegiatan is None or set(kegiatan) >= kegiatan_wajib(parameter)

    hasil_rows = []
    hasil_data = []
    for student in students:
        evaluation = evaluate_score_map(
            score_map_by_nim[student.nim],
            parameter,
            rule=rule,
            kegiatan=kegiatan,
        )
        rincian = evaluation['rincian']
        if simulasi:
            rincian['simulasi'] = True
        hasil_rows.append(
            HasilRekomendasi(
                nim=student,
                tujuan=tujuan,
                status=evaluation['status'],
                kategori=evaluation['kategori'],
                rincian=rincian,
                versi=rule,
            ),
        )
        student_scores = score_map_by_nim[student.nim]
        hasil_data.append(
            {
                'nim': student.nim,
                'nama': student.nama,
                'angkatan': student.angkatan,
                'prodi': {
                    'kode_prodi': student.kode_prodi_id,
                    'nama': student.kode_prodi.nama,
                },
                's1': (
                    format_decimal(student_scores[1].nilai)
                    if 1 in student_scores
                    else None
                ),
                's2': (
                    format_decimal(student_scores[2].nilai)
                    if 2 in student_scores
                    else None
                ),
                's3': (
                    format_decimal(student_scores[3].nilai)
                    if 3 in student_scores
                    else None
                ),
                's4': (
                    format_decimal(student_scores[4].nilai)
                    if 4 in student_scores
                    else None
                ),
                's5': (
                    format_decimal(student_scores[5].nilai)
                    if 5 in student_scores
                    else None
                ),
                'status': evaluation['status'],
                'kategori': evaluation['kategori'],
                'rincian': rincian,
            },
        )

    summary = {
        'total': len(hasil_data),
        'recommended': sum(
            1
            for item in hasil_data
            if item['status'] == HasilRekomendasi.Status.RECOMMENDED
        ),
        'not_recommended': sum(
            1
            for item in hasil_data
            if item['status'] == HasilRekomendasi.Status.NOT_RECOMMENDED
        ),
        'data_belum_lengkap': sum(
            1
            for item in hasil_data
            if item['status'] == HasilRekomendasi.Status.DATA_BELUM_LENGKAP
        ),
    }

    dinilai = kegiatan or sorted(kegiatan_wajib(parameter))
    return {
        'lengkap': lengkap,
        'rows': hasil_rows,
        'data': {
            'aturan': serialize_rule(rule) if rule is not None else None,
            'parameter': parameter,
            'filter': {
                'prodi': filters.get('prodi') or None,
                'angkatan': filters.get('angkatan') or None,
                'jalur': jalur,
            },
            'kegiatan_dinilai': dinilai,
            'aturan_lengkap': lengkap,
            'minimal': daftar_minimal(jalur, parameter),
            'ringkasan': summary,
            'hasil': hasil_data,
        },
    }
