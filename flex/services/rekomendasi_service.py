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
    LogAudit,
    Mahasiswa,
    Prodi,
    Skor,
)
from flex.services.audit_logger import log_action
from flex.services.errors import APIError
from flex.services.utils import format_decimal, to_decimal


DEFAULT_PARAMETER = {
    'kode_tes_kelulusan': 'TOEIC_INTERNASIONAL',
    'nilai_min_kelulusan': 440,
    'semester_wajib': [1, 2, 3, 4, 5],
    'kategori': {
        'Sangat Bagus': {'min': 500, 'maks': 990},
        'Bagus': {'min': 440, 'maks': 499},
        'Cukup': {'min': 0, 'maks': 439},
    },
}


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

    with transaction.atomic():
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


def _category_for(nilai, parameter):
    categories = parameter.get('kategori')
    if isinstance(categories, dict) and categories:
        candidates = []
        for name, config in categories.items():
            if not isinstance(config, dict):
                continue
            minimum = config.get('min')
            if minimum is None:
                continue
            try:
                candidates.append((Decimal(str(minimum)), name))
            except Exception:
                continue
        for minimum, name in sorted(candidates, reverse=True):
            if nilai >= minimum:
                return name

    sangat_bagus = Decimal(
        str(parameter.get('batas_sangat_bagus', 500)),
    )
    bagus = Decimal(str(parameter.get('batas_bagus', 440)))
    if nilai >= sangat_bagus:
        return 'Sangat Bagus'
    if nilai >= bagus:
        return 'Bagus'
    return 'Cukup'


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
        rule = get_active_rule('KELULUSAN_FLEX')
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


def _student_queryset(prodi=None, angkatan=None):
    queryset = Mahasiswa.objects.select_related(
        'kode_prodi',
        'kode_prodi__kode_fakultas',
    ).order_by('nim')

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
    tujuan = filters.get('tujuan') or 'KELULUSAN_FLEX'
    valid_tujuan = {choice[0] for choice in AturanRekomendasi.Tujuan.choices}
    if tujuan not in valid_tujuan:
        raise APIError('Tujuan rekomendasi tidak valid.', 400)

    parameter_simulation = filters.get('parameter')
    if parameter_simulation is not None and not isinstance(
        parameter_simulation,
        dict,
    ):
        raise APIError('Parameter simulasi harus berupa objek JSON.', 400)

    rule = get_active_rule(tujuan)
    if rule is None and tujuan != 'KELULUSAN_FLEX':
        rule = get_active_rule('KELULUSAN_FLEX')
    if rule is None:
        raise APIError('Aturan rekomendasi aktif belum tersedia.', 400)

    parameter = parameter_simulation or rule.parameter
    students = list(
        _student_queryset(
            prodi=filters.get('prodi'),
            angkatan=filters.get('angkatan'),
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

    # Riwayat percobaan tes kelulusan, untuk status tes ulang.
    # (Impor lokal: percobaan_service bergantung pada modul ini.)
    from flex.services.percobaan_service import status_tes_ulang

    kode_tes_kelulusan = parameter.get(
        'kode_tes_kelulusan',
        'TOEIC_INTERNASIONAL',
    )
    batas_lulus = _final_threshold(parameter)
    percobaan_by_nim = defaultdict(dict)
    if student_ids:
        for nim, percobaan, nilai in Skor.objects.filter(
            nim_id__in=student_ids,
            kode_tes_id=kode_tes_kelulusan,
        ).values_list('nim_id', 'percobaan', 'nilai'):
            percobaan_by_nim[nim][percobaan] = nilai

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
        percobaan_mhs = percobaan_by_nim.get(student.nim, {})
        rincian['tes_ulang'] = {
            'percobaan': {
                str(percobaan): format_decimal(nilai)
                for percobaan, nilai in sorted(percobaan_mhs.items())
            },
            'status': status_tes_ulang(percobaan_mhs, batas_lulus),
        }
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
        },
        'ringkasan': summary,
        'hasil': hasil_data,
    }
