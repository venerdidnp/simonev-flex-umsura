from collections import Counter
from decimal import Decimal

from django.conf import settings
from django.db.models import Avg, Count, Q
from django.utils import timezone

from flex.models import (
    Fakultas,
    HasilRekomendasi,
    JenisTes,
    LogAudit,
    Mahasiswa,
    Prodi,
    Skor,
)
from flex.services.capaian_service import (
    JUMLAH_KANDIDAT,
    CapaianContext,
    target_persen,
)
from flex.services.errors import APIError
from flex.services.percobaan_service import (
    MAKS_PERCOBAAN,
    aturan_kelulusan,
    status_tes_ulang,
)
from flex.services.rekomendasi_service import (
    evaluate_student,
    get_active_rule,
)
from flex.services.utils import format_decimal, semester_label


def _jenis_tes_queryset():
    return JenisTes.objects.order_by('semester')


def _serialize_mahasiswa(mahasiswa):
    prodi = mahasiswa.kode_prodi
    fakultas = prodi.kode_fakultas
    return {
        'nim': mahasiswa.nim,
        'nama': mahasiswa.nama,
        'angkatan': mahasiswa.angkatan,
        'prodi': {
            'kode_prodi': prodi.kode_prodi,
            'nama': prodi.nama,
        },
        'fakultas': {
            'kode_fakultas': fakultas.kode_fakultas,
            'nama': fakultas.nama,
        },
    }


def _serialize_skor_map(skor_map, jenis_tes_list):
    rows = []
    by_code = {}
    for jenis_tes in jenis_tes_list:
        skor = skor_map.get(jenis_tes.semester)
        row = {
            'semester': jenis_tes.semester,
            'label': semester_label(jenis_tes.semester),
            'kode_tes': jenis_tes.kode_tes,
            'nama': jenis_tes.nama,
            'nilai': format_decimal(skor.nilai) if skor else None,
            'id_skor': skor.id_skor if skor else None,
            'tersedia': skor is not None,
        }
        rows.append(row)
        by_code[jenis_tes.kode_tes] = row
    return rows, by_code


def search_students(keyword):
    keyword = (keyword or '').strip()
    if not keyword:
        return []

    queryset = (
        Mahasiswa.objects.select_related(
            'kode_prodi',
            'kode_prodi__kode_fakultas',
        )
        .filter(
            Q(nim__istartswith=keyword)
            | Q(nama__icontains=keyword),
        )
        .order_by('nim')[:20]
    )
    return [_serialize_mahasiswa(mahasiswa) for mahasiswa in queryset]


def _student(mahasiswa):
    return {
        'nim': mahasiswa.nim,
        'nama': mahasiswa.nama,
        'angkatan': mahasiswa.angkatan,
        'prodi': {
            'kode_prodi': mahasiswa.kode_prodi.kode_prodi,
            'nama': mahasiswa.kode_prodi.nama,
        },
        'fakultas': {
            'kode_fakultas': mahasiswa.kode_prodi.kode_fakultas.kode_fakultas,
            'nama': mahasiswa.kode_prodi.kode_fakultas.nama,
        },
    }


def _class_average(mahasiswa):
    aggregate = Skor.objects.filter(
        dipakai=True,
        nim__kode_prodi_id=mahasiswa.kode_prodi_id,
        nim__angkatan=mahasiswa.angkatan,
        kode_tes__semester__in=[2, 3],
    ).aggregate(
        total=Count('id_skor'),
        avg=Avg('nilai'),
    )
    return {
        'n': aggregate['total'] or 0,
        'rata_rata': (
            format_decimal(aggregate['avg'])
            if aggregate['avg'] is not None
            else None
        ),
    }


def get_profile(nim):
    mahasiswa = (
        Mahasiswa.objects.select_related(
            'kode_prodi',
            'kode_prodi__kode_fakultas',
        )
        .filter(pk=nim)
        .first()
    )
    if mahasiswa is None:
        raise APIError('Mahasiswa tidak ditemukan.', 404)

    jenis_tes_list = list(_jenis_tes_queryset())
    skor_map = {}
    # Semua percobaan per semester, untuk riwayat tes ulang.
    percobaan_map = {}
    skor_rows = Skor.objects.filter(nim=mahasiswa).select_related(
        'kode_tes',
    ).order_by('kode_tes__semester', 'percobaan')
    for skor in skor_rows:
        semester = skor.kode_tes.semester
        percobaan_map.setdefault(semester, []).append(skor)
        if skor.dipakai:
            skor_map[semester] = skor

    rows, by_code = _serialize_skor_map(skor_map, jenis_tes_list)
    for row in rows:
        row['percobaan'] = [
            {
                'percobaan': skor.percobaan,
                'nilai': format_decimal(skor.nilai),
                'id_skor': skor.id_skor,
                'dipakai': skor.dipakai,
            }
            for skor in percobaan_map.get(row['semester'], [])
        ]

    kode_tes_kelulusan, batas_lulus = aturan_kelulusan()
    nilai_kelulusan = {
        skor.percobaan: skor.nilai
        for semester_rows in percobaan_map.values()
        for skor in semester_rows
        if skor.kode_tes_id == kode_tes_kelulusan
    }
    semester_values = {
        semester: format_decimal(skor_map[semester].nilai)
        if semester in skor_map
        else None
        for semester in range(1, 6)
    }

    s2 = skor_map.get(2)
    s3 = skor_map.get(3)
    s2_s3_values = [
        skor.nilai
        for skor in (s2, s3)
        if skor is not None
    ]
    rata_rata_s2_s3 = (
        format_decimal(sum(s2_s3_values) / Decimal(len(s2_s3_values)))
        if s2_s3_values
        else None
    )

    s1 = skor_map.get(1)
    s5 = skor_map.get(5)
    peningkatan = (
        format_decimal(s5.nilai - s1.nilai)
        if s1 is not None and s5 is not None
        else None
    )

    rule = get_active_rule('KELULUSAN_FLEX')
    evaluation = evaluate_student(
        mahasiswa,
        rule=rule,
        score_map=skor_map,
    )

    return {
        'mahasiswa': _student(mahasiswa),
        'skor': by_code,
        'semester': rows,
        'nilai_semester': {
            semester_label(semester): nilai
            for semester, nilai in semester_values.items()
        },
        's1': semester_values.get(1),
        's2': semester_values.get(2),
        's3': semester_values.get(3),
        's4': semester_values.get(4),
        's5': semester_values.get(5),
        'rata_rata_s2_s3': rata_rata_s2_s3,
        'rata_rata_kelas_s2_s3': _class_average(mahasiswa),
        'peningkatan_s5_s1': peningkatan,
        'kategori': evaluation['kategori'],
        'status_rekomendasi': evaluation['status'],
        'rincian_rekomendasi': evaluation['rincian'],
        'tes_ulang': {
            'kode_tes': kode_tes_kelulusan,
            'batas_lulus': format_decimal(batas_lulus),
            'status': status_tes_ulang(nilai_kelulusan, batas_lulus),
        },
        'titik_tren': [
            {
                'semester': row['semester'],
                'label': row['label'],
                'kode_tes': row['kode_tes'],
                'nilai': row['nilai'],
            }
            for row in rows
        ],
    }


def get_trend(nim):
    profile = get_profile(nim)
    return {
        'mahasiswa': profile['mahasiswa'],
        'titik_tren': profile['titik_tren'],
        'rata_rata_s2_s3': profile['rata_rata_s2_s3'],
        'peningkatan_s5_s1': profile['peningkatan_s5_s1'],
        'kategori': profile['kategori'],
        'status_rekomendasi': profile['status_rekomendasi'],
    }


def _aggregate_scores(students_queryset, jenis_tes=None):
    skor_queryset = Skor.objects.filter(
        nim_id__in=students_queryset.values('nim'),
        dipakai=True,
    )
    if jenis_tes is not None:
        skor_queryset = skor_queryset.filter(kode_tes=jenis_tes)

    aggregate = skor_queryset.aggregate(
        total=Count('id_skor'),
        avg=Avg('nilai'),
    )
    return {
        'jumlah_responden': aggregate['total'] or 0,
        'n': aggregate['total'] or 0,
        'rata_rata': (
            format_decimal(aggregate['avg'])
            if aggregate['avg'] is not None
            else None
        ),
    }


def _per_semester(students_queryset, selected_jenis=None):
    results = []
    for jenis_tes in _jenis_tes_queryset():
        stats = _aggregate_scores(students_queryset, jenis_tes)
        results.append(
            {
                'semester': jenis_tes.semester,
                'label': semester_label(jenis_tes.semester),
                'kode_tes': jenis_tes.kode_tes,
                'nama': jenis_tes.nama,
                'nilai_min': format_decimal(jenis_tes.nilai_min),
                'nilai_maks': format_decimal(jenis_tes.nilai_maks),
                'n': stats['n'],
                'jumlah_responden': stats['jumlah_responden'],
                'rata_rata': stats['rata_rata'],
                'dipilih': (
                    selected_jenis is not None
                    and jenis_tes.pk == selected_jenis.pk
                ),
            },
        )
    return results


def _group_stats(kode, nama, students_queryset, selected_jenis=None):
    stats = _aggregate_scores(students_queryset, selected_jenis)
    return {
        'kode': kode,
        'nama': nama,
        'jumlah_mahasiswa': students_queryset.count(),
        'jumlah_skor': stats['n'],
        'n': stats['n'],
        'rata_rata': stats['rata_rata'],
        'per_semester': _per_semester(students_queryset, selected_jenis),
    }


def _parse_angkatan(value):
    if value in (None, ''):
        return None
    try:
        return int(value)
    except (TypeError, ValueError) as error:
        raise APIError('Angkatan tidak valid.', 400) from error


def _parse_jenis_tes(value):
    if not value:
        return None
    jenis_tes = JenisTes.objects.filter(pk=value).first()
    if jenis_tes is None:
        raise APIError('Jenis tes tidak ditemukan.', 404)
    return jenis_tes


def _scope_queryset(tingkat, kode, angkatan):
    queryset = Mahasiswa.objects.all()
    if angkatan is not None:
        queryset = queryset.filter(angkatan=angkatan)

    if tingkat == 'universitas':
        return queryset, None
    if tingkat == 'fakultas':
        if not kode:
            raise APIError('Parameter kode fakultas wajib diisi.', 400)
        fakultas = Fakultas.objects.filter(pk=kode).first()
        if fakultas is None:
            raise APIError('Fakultas tidak ditemukan.', 404)
        return (
            queryset.filter(kode_prodi__kode_fakultas=fakultas),
            fakultas,
        )
    if tingkat == 'prodi':
        if not kode:
            raise APIError('Parameter kode prodi wajib diisi.', 400)
        prodi = Prodi.objects.select_related('kode_fakultas').filter(
            pk=kode,
        ).first()
        if prodi is None:
            raise APIError('Prodi tidak ditemukan.', 404)
        return queryset.filter(kode_prodi=prodi), prodi

    raise APIError(
        'Tingkat harus universitas, fakultas, atau prodi.',
        400,
    )


def _groups_for_scope(tingkat, scope_object, students_queryset):
    groups = []
    if tingkat == 'universitas':
        for fakultas in Fakultas.objects.order_by('kode_fakultas'):
            group_queryset = students_queryset.filter(
                kode_prodi__kode_fakultas=fakultas,
            )
            groups.append(
                (
                    fakultas.kode_fakultas,
                    fakultas.nama,
                    group_queryset,
                ),
            )
    elif tingkat == 'fakultas':
        for prodi in Prodi.objects.filter(
            kode_fakultas=scope_object,
        ).order_by('kode_prodi'):
            group_queryset = students_queryset.filter(kode_prodi=prodi)
            groups.append(
                (
                    prodi.kode_prodi,
                    prodi.nama,
                    group_queryset,
                ),
            )
    else:
        angkatan_values = (
            students_queryset.values_list('angkatan', flat=True)
            .distinct()
            .order_by('angkatan')
        )
        for angkatan in angkatan_values:
            group_queryset = students_queryset.filter(angkatan=angkatan)
            groups.append(
                (
                    str(angkatan),
                    f'Angkatan {angkatan}',
                    group_queryset,
                ),
            )
    return groups


def _category_distribution(students_queryset):
    counts = Counter()
    seen_nims = set()
    hasil_queryset = (
        HasilRekomendasi.objects.filter(
            nim_id__in=students_queryset.values('nim'),
            tujuan='KELULUSAN_FLEX',
        )
        .order_by('nim_id', '-dihitung_pada')
        .values('nim_id', 'kategori')
    )
    for hasil in hasil_queryset:
        if hasil['nim_id'] in seen_nims:
            continue
        seen_nims.add(hasil['nim_id'])
        counts[hasil['kategori'] or 'Belum Lengkap'] += 1

    labels = ['Sangat Bagus', 'Bagus', 'Cukup', 'Belum Lengkap']
    return [
        {
            'kategori': label,
            'jumlah': counts.get(label, 0),
        }
        for label in labels
    ]


JALUR = ('non_fai', 'fai')


def _fakultas_fai():
    return tuple(getattr(settings, 'FLEX_FAKULTAS_FAI', ()))


def _filter_jalur(queryset, jalur):
    """Non-FAI (TOEIC) atau FAI (TOAFL), berdasarkan fakultas."""
    if jalur == 'fai':
        return queryset.filter(kode_prodi__kode_fakultas_id__in=_fakultas_fai())
    return queryset.exclude(kode_prodi__kode_fakultas_id__in=_fakultas_fai())


def _parse_jalur(value):
    jalur = (value or 'non_fai').strip().lower()
    if jalur not in JALUR:
        raise APIError('Jalur harus non_fai atau fai.', 400)
    return jalur


def _nims(queryset):
    return list(queryset.values_list('nim', flat=True))


def get_dashboard(filters):
    tingkat = (filters.get('tingkat') or 'universitas').lower()
    kode = (filters.get('kode') or '').strip() or None
    angkatan = _parse_angkatan(filters.get('angkatan'))
    selected_jenis = _parse_jenis_tes(filters.get('kode_tes'))
    jalur = _parse_jalur(filters.get('jalur'))

    if tingkat not in {'universitas', 'fakultas', 'prodi'}:
        raise APIError(
            'Tingkat harus universitas, fakultas, atau prodi.',
            400,
        )

    students_queryset, scope_object = _scope_queryset(
        tingkat,
        kode,
        angkatan,
    )
    students_queryset = _filter_jalur(students_queryset, jalur)
    # Lingkup yang sama tanpa filter angkatan, untuk perkembangan tahunan.
    all_years_queryset, _ = _scope_queryset(tingkat, kode, None)
    all_years_queryset = _filter_jalur(all_years_queryset, jalur)

    summary_stats = _aggregate_scores(students_queryset, selected_jenis)
    groups = _groups_for_scope(
        tingkat,
        scope_object,
        students_queryset,
    )
    if tingkat == 'universitas':
        fai = set(_fakultas_fai())
        groups = [
            group
            for group in groups
            if (group[0] in fai) == (jalur == 'fai')
        ]

    capaian = CapaianContext(all_years_queryset)
    scope_nims = _nims(students_queryset)

    return {
        'filter': {
            'tingkat': tingkat,
            'kode': kode,
            'angkatan': angkatan,
            'kode_tes': selected_jenis.kode_tes if selected_jenis else None,
            'jalur': jalur,
        },
        'kelulusan': {
            'kode_tes': capaian.kode_tes,
            'nama_tes': (
                capaian.jenis_kelulusan.nama
                if capaian.jenis_kelulusan is not None
                else capaian.kode_tes
            ),
            'batas_lulus': format_decimal(capaian.batas_lulus),
            'target_persen': target_persen(),
            'peningkatan': capaian.peningkatan_info(),
        },
        'capaian': capaian.stats(scope_nims),
        'tahunan': capaian.tahunan(_nims(all_years_queryset)),
        'kandidat_teratas': capaian.kandidat_teratas(
            scope_nims,
            JUMLAH_KANDIDAT[tingkat],
        ),
        'ringkasan': {
            'jumlah_mahasiswa': students_queryset.count(),
            'jumlah_skor': summary_stats['n'],
            'n': summary_stats['n'],
            'rata_rata': summary_stats['rata_rata'],
            'per_semester': _per_semester(
                students_queryset,
                selected_jenis,
            ),
            'kategori': _category_distribution(students_queryset),
        },
        'kelompok': [
            {
                **_group_stats(
                    kode_group,
                    nama,
                    group_queryset,
                    selected_jenis,
                ),
                'capaian': capaian.stats(_nims(group_queryset)),
            }
            for kode_group, nama, group_queryset in groups
        ],
    }


def get_comparison(filters):
    dimensi = (filters.get('dimensi') or filters.get('tingkat')
               or 'fakultas').lower()
    angkatan = _parse_angkatan(filters.get('angkatan'))
    selected_jenis = _parse_jenis_tes(filters.get('kode_tes'))

    queryset = Mahasiswa.objects.all()
    if angkatan is not None:
        queryset = queryset.filter(angkatan=angkatan)

    if dimensi == 'fakultas':
        groups = [
            (
                fakultas.kode_fakultas,
                fakultas.nama,
                queryset.filter(kode_prodi__kode_fakultas=fakultas),
            )
            for fakultas in Fakultas.objects.order_by('kode_fakultas')
        ]
    elif dimensi == 'prodi':
        fakultas_code = (filters.get('kode_fakultas') or '').strip()
        prodi_queryset = Prodi.objects.order_by('kode_prodi')
        if fakultas_code:
            prodi_queryset = prodi_queryset.filter(
                kode_fakultas_id=fakultas_code,
            )
        groups = [
            (
                prodi.kode_prodi,
                prodi.nama,
                queryset.filter(kode_prodi=prodi),
            )
            for prodi in prodi_queryset
        ]
    elif dimensi == 'angkatan':
        angkatan_values = (
            queryset.values_list('angkatan', flat=True)
            .distinct()
            .order_by('angkatan')
        )
        groups = [
            (
                str(angkatan_value),
                f'Angkatan {angkatan_value}',
                queryset.filter(angkatan=angkatan_value),
            )
            for angkatan_value in angkatan_values
        ]
    else:
        raise APIError(
            'Dimensi harus fakultas, prodi, atau angkatan.',
            400,
        )

    return {
        'dimensi': dimensi,
        'filter': {
            'angkatan': angkatan,
            'kode_fakultas': filters.get('kode_fakultas') or None,
            'kode_tes': selected_jenis.kode_tes if selected_jenis else None,
        },
        'hasil': [
            _group_stats(kode_group, nama, group_queryset, selected_jenis)
            for kode_group, nama, group_queryset in groups
        ],
    }


def _angkatan_options():
    tahun_awal = settings.FLEX_ANGKATAN_AWAL
    tahun_ini = timezone.localdate().year
    return list(range(tahun_awal, max(tahun_awal, tahun_ini) + 1))


def get_references():
    kode_tes_kelulusan, batas_lulus = aturan_kelulusan()
    return {
        'fakultas': [
            {
                'kode_fakultas': fakultas.kode_fakultas,
                'nama': fakultas.nama,
            }
            for fakultas in Fakultas.objects.order_by('kode_fakultas')
        ],
        'prodi': [
            {
                'kode_prodi': prodi.kode_prodi,
                'nama': prodi.nama,
                'kode_fakultas': prodi.kode_fakultas_id,
            }
            for prodi in Prodi.objects.order_by('kode_prodi')
        ],
        'angkatan': _angkatan_options(),
        'jenis_tes': [
            {
                'kode_tes': jenis_tes.kode_tes,
                'semester': jenis_tes.semester,
                'nama': jenis_tes.nama,
                'nilai_min': format_decimal(jenis_tes.nilai_min),
                'nilai_maks': format_decimal(jenis_tes.nilai_maks),
                'bisa_diulang': jenis_tes.kode_tes == kode_tes_kelulusan,
            }
            for jenis_tes in _jenis_tes_queryset()
        ],
        'tes_ulang': {
            'kode_tes': kode_tes_kelulusan,
            'batas_lulus': format_decimal(batas_lulus),
            'maks_percobaan': MAKS_PERCOBAAN,
        },
        'status_rekomendasi': [
            {
                'nilai': status,
                'label': label,
            }
            for status, label in HasilRekomendasi.Status.choices
        ],
        'aksi_audit': [
            {
                'nilai': aksi,
                'label': label,
            }
            for aksi, label in LogAudit.Aksi.choices
        ],
    }
