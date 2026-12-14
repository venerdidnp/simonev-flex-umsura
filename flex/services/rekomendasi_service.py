from collections import defaultdict
from decimal import Decimal

from django.db import transaction
from django.db.models import Count
from django.utils import timezone

from flex.models import (
    Admin,
    AturanRekomendasi,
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

DEFAULT_PARAMETER = {
    'kode_tes_kelulusan': 'TOEIC_INTERNASIONAL',
    'nilai_min_kelulusan': 440,
    'semester_wajib': [1, 2, 3, 4, 5],
    'kategori': KATEGORI_TOEIC,
}

# Default jalur FAI (TOAFL 310-677). Batas lulus 400 = awal level Maqbul.
DEFAULT_PARAMETER_FAI = {
    'nama': 'Standar Kelulusan Program FLEX FAI',
    'kode_tes_kelulusan': 'TOAFL_PUBLIC',
    'nilai_min_kelulusan': 400,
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


def evaluate_score_map(score_map, parameter, rule=None):
    parameter = parameter or DEFAULT_PARAMETER
    semester_wajib = _semester_values(parameter)
    kode_tes_kelulusan = parameter.get(
        'kode_tes_kelulusan',
        'TOEIC_INTERNASIONAL',
    )
    threshold = _final_threshold(parameter)

    scores_by_code = {
        skor.kode_tes_id: skor
        for skor in score_map.values()
    }
    missing_semesters = [
        semester
        for semester in semester_wajib
        if semester not in score_map
    ]

    final_score = scores_by_code.get(kode_tes_kelulusan)
    if final_score is None and kode_tes_kelulusan not in scores_by_code:
        if 5 not in missing_semesters:
            missing_semesters.append(5)

    rincian = {
        'semester_wajib': semester_wajib,
        'semester_terisi': sorted(score_map),
        'semester_kosong': missing_semesters,
        'nilai': {
            skor.kode_tes_id: format_decimal(skor.nilai)
            for skor in score_map.values()
        },
        'kode_tes_kelulusan': kode_tes_kelulusan,
        'ambang_kelulusan': format_decimal(threshold),
        'kategori': None,
        'nilai_akhir': (
            format_decimal(final_score.nilai)
            if final_score is not None
            else None
        ),
    }
    if rule is not None:
        rincian['aturan_versi'] = rule.versi

    if missing_semesters or final_score is None:
        rincian['semester_kosong'] = sorted(set(missing_semesters))
        return {
            'status': HasilRekomendasi.Status.DATA_BELUM_LENGKAP,
            'kategori': None,
            'rincian': rincian,
        }

    kategori = _category_for(final_score.nilai, parameter)
    rincian['kategori'] = kategori
    status = (
        HasilRekomendasi.Status.RECOMMENDED
        if final_score.nilai >= threshold
        else HasilRekomendasi.Status.NOT_RECOMMENDED
    )
    return {
        'status': status,
        'kategori': kategori,
        'rincian': rincian,
    }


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


def _student_queryset(prodi=None, angkatan=None, jalur=None):
    queryset = Mahasiswa.objects.select_related(
        'kode_prodi',
        'kode_prodi__kode_fakultas',
    ).order_by('nim')
    if jalur is not None:
        queryset = queryset.filter(kode_prodi__kode_fakultas__jalur=jalur)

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

    rule = ensure_active_rule(jalur, admin)

    parameter = parameter_simulation or rule.parameter
    students = list(
        _student_queryset(
            prodi=filters.get('prodi'),
            angkatan=filters.get('angkatan'),
            jalur=jalur,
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

    hasil_rows = []
    hasil_data = []
    for student in students:
        evaluation = evaluate_score_map(
            score_map_by_nim[student.nim],
            parameter,
            rule=rule,
        )
        rincian = evaluation['rincian']
        if parameter_simulation is not None:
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

    with transaction.atomic():
        HasilRekomendasi.objects.filter(
            nim_id__in=student_ids,
            tujuan=tujuan,
            versi=rule,
        ).delete()
        HasilRekomendasi.objects.bulk_create(hasil_rows)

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

    return {
        'aturan': serialize_rule(rule),
        'parameter': parameter,
        'filter': {
            'prodi': filters.get('prodi') or None,
            'angkatan': filters.get('angkatan') or None,
            'jalur': jalur,
        },
        'ringkasan': summary,
        'hasil': hasil_data,
    }
