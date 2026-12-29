from collections import defaultdict
from decimal import Decimal

from django.conf import settings
from django.db.models import Avg, Count, Q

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
from flex.services.capaian_service import (
    JUMLAH_KANDIDAT,
    CapaianContext,
)
from flex.services.dosen_service import referensi_dosen
from flex.services.errors import APIError
from flex.services.komponen_skor import pakai_komponen
from flex.services.nim_service import angkatan_range
from flex.services.percobaan_service import aturan_kelulusan
from flex.services.rekomendasi_service import (
    AturanJalur,
    active_rule_parameter,
    evaluate_student,
    minimal_tes,
    parse_jalur,
)
from flex.services.periode_service import (
    info_tanggal,
    semester_mulai,
    serialize_status_s5,
)
from flex.services.tendik_service import referensi_tendik
from flex.services.utils import format_decimal, semester_label


def _jenis_tes_queryset(jalur=None):
    queryset = JenisTes.objects.order_by('jalur', 'semester')
    if jalur is not None:
        queryset = queryset.filter(jalur=jalur)
    return queryset


def _jalur_info(jalur):
    return {'kode': jalur, 'label': Jalur(jalur).label}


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
        'jalur': fakultas.jalur,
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
            # Komponen tes berskala TOEIC (null untuk tes lain/data lama).
            'listening': skor.listening if skor else None,
            'reading': skor.reading if skor else None,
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
        'jalur': mahasiswa.kode_prodi.kode_fakultas.jalur,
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

    jalur = mahasiswa.kode_prodi.kode_fakultas.jalur
    jenis_tes_list = list(_jenis_tes_queryset(jalur))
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
                'listening': skor.listening,
                'reading': skor.reading,
                'id_skor': skor.id_skor,
                'dipakai': skor.dipakai,
                'tanggal_tes': (
                    skor.tanggal_tes.isoformat() if skor.tanggal_tes else None
                ),
                'semester_tes': info_tanggal(
                    mahasiswa.angkatan,
                    skor.tanggal_tes,
                )[0],
            }
            for skor in percobaan_map.get(row['semester'], [])
        ]

    kode_tes_kelulusan, batas_lulus = aturan_kelulusan(
        jalur,
        mahasiswa.angkatan,
    )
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

    # Peningkatan dari tes paling awal yang skalanya sama dengan tes
    # kelulusan. Non-FAI: Mapping S1 berskala TOEIC, jadi S1 -> S5; FAI
    # (Mapping Arab 0-100): S4 -> S5.
    jenis_akhir = next(
        (jenis for jenis in jenis_tes_list if jenis.kode_tes == kode_tes_kelulusan),
        None,
    )
    jenis_awal = next(
        (
            jenis
            for jenis in jenis_tes_list
            if jenis_akhir is not None
            and jenis.semester < jenis_akhir.semester
            and jenis.nilai_min == jenis_akhir.nilai_min
            and jenis.nilai_maks == jenis_akhir.nilai_maks
        ),
        None,
    )
    peningkatan_info = None
    if jenis_awal is not None and jenis_akhir is not None:
        skor_awal = skor_map.get(jenis_awal.semester)
        skor_akhir = skor_map.get(jenis_akhir.semester)
        peningkatan_info = {
            'dari_label': semester_label(jenis_awal.semester),
            'dari_nama': jenis_awal.nama,
            'ke_label': semester_label(jenis_akhir.semester),
            'ke_nama': jenis_akhir.nama,
            'nilai': (
                format_decimal(skor_akhir.nilai - skor_awal.nilai)
                if skor_awal is not None and skor_akhir is not None
                else None
            ),
        }

    rule, parameter_aktif = active_rule_parameter(jalur, mahasiswa.angkatan)
    evaluation = evaluate_student(
        mahasiswa,
        parameter=parameter_aktif,
        rule=rule,
        score_map=skor_map,
    )
    # Nilai minimal tiap kegiatan dan apakah sudah tercapai (untuk tabel
    # rincian di profil dan alasan status rekomendasi).
    for row in rows:
        minimal = minimal_tes(row['kode_tes'], parameter_aktif)
        row['minimal'] = format_decimal(minimal) if minimal is not None else None
        row['capai'] = (
            None
            if row['nilai'] is None
            else minimal is None or Decimal(row['nilai']) >= minimal
        )

    return {
        'mahasiswa': _student(mahasiswa),
        'jalur': _jalur_info(jalur),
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
        'peningkatan': peningkatan_info,
        'kategori': evaluation['kategori'],
        'status_rekomendasi': evaluation['status'],
        'rincian_rekomendasi': evaluation['rincian'],
        'kelulusan': {
            'kode_tes': kode_tes_kelulusan,
            'batas_lulus': format_decimal(batas_lulus),
        },
        'status_s5': serialize_status_s5(
            mahasiswa.angkatan,
            nilai_kelulusan,
        ),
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
        'peningkatan': profile['peningkatan'],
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


def _per_semester(students_queryset, selected_jenis=None, jalur=Jalur.NON_FAI):
    results = []
    for jenis_tes in _jenis_tes_queryset(jalur):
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


def _group_stats(
    kode,
    nama,
    students_queryset,
    selected_jenis=None,
    jalur=Jalur.NON_FAI,
):
    stats = _aggregate_scores(students_queryset, selected_jenis)
    return {
        'kode': kode,
        'nama': nama,
        'jumlah_mahasiswa': students_queryset.count(),
        'jumlah_skor': stats['n'],
        'n': stats['n'],
        'rata_rata': stats['rata_rata'],
        'per_semester': _per_semester(
            students_queryset,
            selected_jenis,
            jalur,
        ),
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


def _groups_for_scope(
    tingkat,
    scope_object,
    students_queryset,
    jalur=Jalur.NON_FAI,
):
    groups = []
    if tingkat == 'universitas':
        for fakultas in Fakultas.objects.filter(jalur=jalur).order_by(
            'kode_fakultas',
        ):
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


def _category_distribution(capaian_stats):
    """Level Public Test (tertinggi dulu) + yang belum Public Test.

    Dihitung langsung dari skor (sama dengan kartu capaian), bukan dari
    hasil rekomendasi tersimpan yang bisa usang.
    """
    return [
        *reversed(capaian_stats['kategori']),
        {
            'kategori': 'Belum Public Test',
            'jumlah': capaian_stats['jumlah_mahasiswa'] - capaian_stats['n_tes'],
        },
    ]


def _filter_jalur(queryset, jalur):
    """Non-FSIP (TOEIC) atau FSIP (TOAFL), berdasarkan fakultas."""
    return queryset.filter(kode_prodi__kode_fakultas__jalur=jalur)


def _nims(queryset):
    return list(queryset.values_list('nim', flat=True))


def _kelulusan_semua_angkatan(tahunan):
    """Kelulusan Public Test seluruh angkatan dalam lingkup yang sama.

    Kartu target (mis. 90% lulus >= 440) tidak ikut filter angkatan: angkatan
    terbaru belum sampai semester Public Test, jadi kartunya akan kosong.
    Dijumlahkan dari ``tahunan`` (sudah dihitung, tanpa baca ulang skor);
    hasilnya sama dengan capaian lingkup tanpa filter angkatan. Bila target
    berbeda per angkatan, dibandingkan dengan target gabungan sesuai jumlah
    pesertanya.
    """
    n_tes = sum(tahun['n_tes'] for tahun in tahunan)
    lulus = sum(tahun['lulus'] for tahun in tahunan)
    persen = Decimal(lulus) * 100 / Decimal(n_tes) if n_tes else None
    target_total = sum(
        Decimal(str(tahun['target_persen'])) * tahun['n_tes']
        for tahun in tahunan
    )
    return {
        'angkatan': [tahun['angkatan'] for tahun in tahunan],
        'jumlah_mahasiswa': sum(tahun['jumlah_mahasiswa'] for tahun in tahunan),
        'n_tes': n_tes,
        'lulus': lulus,
        'persen_lulus': format_decimal(persen) if persen is not None else None,
        'tercapai': n_tes > 0 and Decimal(lulus) * 100 >= target_total,
        'belum_tes': sum(tahun['status_s5']['belum_tes'] for tahun in tahunan),
        'direkomendasikan': sum(
            tahun['direkomendasikan'] for tahun in tahunan
        ),
    }


def get_dashboard(filters):
    tingkat = (filters.get('tingkat') or 'universitas').lower()
    kode = (filters.get('kode') or '').strip() or None
    angkatan = _parse_angkatan(filters.get('angkatan'))
    selected_jenis = _parse_jenis_tes(filters.get('kode_tes'))
    jalur = parse_jalur(filters.get('jalur'))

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
        jalur,
    )

    capaian = CapaianContext(all_years_queryset, jalur)
    scope_nims = _nims(students_queryset)
    capaian_lingkup = capaian.stats(scope_nims, angkatan)
    tahunan = capaian.tahunan(_nims(all_years_queryset))

    return {
        'filter': {
            'tingkat': tingkat,
            'kode': kode,
            'angkatan': angkatan,
            'kode_tes': selected_jenis.kode_tes if selected_jenis else None,
            'jalur': jalur,
        },
        'jalur': _jalur_info(jalur),
        'kelulusan': {
            'kode_tes': capaian.kode_tes,
            'nama_tes': (
                capaian.jenis_kelulusan.nama
                if capaian.jenis_kelulusan is not None
                else capaian.kode_tes
            ),
            **capaian.kelulusan_info(),
            'peningkatan': capaian.peningkatan_info(),
        },
        'capaian': capaian_lingkup,
        # Kartu target kelulusan: semua angkatan, tetap ikut fakultas/prodi.
        'kelulusan_semua_angkatan': _kelulusan_semua_angkatan(tahunan),
        'tahunan': tahunan,
        'ringkasan': {
            'jumlah_mahasiswa': students_queryset.count(),
            'jumlah_skor': summary_stats['n'],
            'n': summary_stats['n'],
            'rata_rata': summary_stats['rata_rata'],
            'per_semester': _per_semester(
                students_queryset,
                selected_jenis,
                jalur,
            ),
            'kategori': _category_distribution(capaian_lingkup),
        },
        'kelompok': [
            {
                **_group_stats(
                    kode_group,
                    nama,
                    group_queryset,
                    selected_jenis,
                    jalur,
                ),
                'capaian': capaian.stats(_nims(group_queryset), angkatan),
            }
            for kode_group, nama, group_queryset in groups
        ],
    }


def _jenis_tes_label(jenis_tes):
    return {
        'kode_tes': jenis_tes.kode_tes,
        'semester': jenis_tes.semester,
        'label': semester_label(jenis_tes.semester),
        'nama': jenis_tes.nama,
        'nilai_min': format_decimal(jenis_tes.nilai_min),
        'nilai_maks': format_decimal(jenis_tes.nilai_maks),
    }


# kode_tes khusus untuk peringkat gabungan seluruh kegiatan (S1-Public Test).
KODE_SEMUA = 'SEMUA'
METODE_SEMUA = (
    'Rata-rata persentase skala tiap tes (nilai dibanding rentang skalanya), '
    'hanya mahasiswa yang nilainya lengkap S1 sampai Public Test. '
    'Metode sementara, belum dikonfirmasi.'
)


def _persen_skala(nilai, jenis_tes):
    rentang = jenis_tes.nilai_maks - jenis_tes.nilai_min
    if rentang <= 0:
        return Decimal('0')
    return (nilai - jenis_tes.nilai_min) * 100 / rentang


def peringkat_seluruh_kegiatan(students_queryset, jenis_list):
    """Peringkat gabungan semua kegiatan untuk mahasiswa bernilai lengkap.

    Skala tes berbeda (0-100 dan 10-990), jadi tiap nilai diubah ke persen
    dari rentang skalanya lalu dirata-rata. Seri: nilai tes terakhir
    (Public Test) lebih tinggi lebih dulu, lalu NIM.
    Kembalikan list dict: mahasiswa, nilai {kode_tes: Decimal}, persen.
    """
    jenis_by_kode = {jenis.kode_tes: jenis for jenis in jenis_list}
    if not jenis_by_kode:
        return []
    nilai_by_nim = defaultdict(dict)
    for nim, kode_tes, nilai in Skor.objects.filter(
        nim_id__in=students_queryset.values('nim'),
        kode_tes_id__in=jenis_by_kode,
        dipakai=True,
    ).values_list('nim_id', 'kode_tes_id', 'nilai'):
        nilai_by_nim[nim][kode_tes] = nilai

    lengkap = {
        nim: nilai
        for nim, nilai in nilai_by_nim.items()
        if len(nilai) == len(jenis_by_kode)
    }
    mahasiswa_map = {
        mahasiswa.nim: mahasiswa
        for mahasiswa in Mahasiswa.objects.filter(
            nim__in=lengkap,
        ).select_related('kode_prodi__kode_fakultas')
    }
    kode_terakhir = jenis_list[-1].kode_tes
    hasil = []
    for nim, nilai in lengkap.items():
        persen = sum(
            _persen_skala(nilai[kode], jenis_by_kode[kode])
            for kode in jenis_by_kode
        ) / len(jenis_by_kode)
        hasil.append(
            {
                'mahasiswa': mahasiswa_map[nim],
                'nilai': nilai,
                'persen': persen,
            },
        )
    hasil.sort(
        key=lambda item: (
            -item['persen'],
            -item['nilai'][kode_terakhir],
            item['mahasiswa'].nim,
        ),
    )
    return hasil


def _terbaik_seluruh(students_queryset, jenis_list, jumlah):
    """(dipilih, total, hasil) untuk opsi Semua kegiatan."""
    peringkat = peringkat_seluruh_kegiatan(students_queryset, jenis_list)
    hasil = [
        {
            'peringkat': nomor,
            **_serialize_mahasiswa(item['mahasiswa']),
            'nilai': format_decimal(item['persen']),
            'percobaan': 1,
            'rincian': [
                {
                    'label': semester_label(jenis.semester),
                    'nama': jenis.nama,
                    'nilai': format_decimal(item['nilai'][jenis.kode_tes]),
                }
                for jenis in jenis_list
            ],
        }
        for nomor, item in enumerate(peringkat[:jumlah], start=1)
    ]
    awal = semester_label(jenis_list[0].semester) if jenis_list else ''
    akhir = semester_label(jenis_list[-1].semester) if jenis_list else ''
    dipilih = {
        'kode_tes': KODE_SEMUA,
        'semester': 0,
        'label': 'Semua',
        'nama': f'Semua kegiatan ({awal}–{akhir})',
        'nilai_min': '0.00',
        'nilai_maks': '100.00',
        'n': len(peringkat),
        'metode': METODE_SEMUA,
    }
    return dipilih, len(peringkat), hasil


def get_mahasiswa_prodi(filters):
    """Semua mahasiswa satu prodi, urut rata-rata capaian tertinggi.

    Skala tes berbeda (0-100 dan 10-990), jadi tiap nilai dibagi nilai
    minimal kegiatannya menurut aturan angkatan mahasiswa itu (100% = tepat
    minimal), lalu dirata-rata dari kegiatan yang sudah ada nilainya.
    Kegiatan tanpa minimal tampil di rincian tetapi tidak ikut dihitung.
    Mahasiswa tanpa rata-rata ada di akhir, tanpa peringkat.
    """
    kode = (filters.get('kode') or '').strip() or None
    angkatan = _parse_angkatan(filters.get('angkatan'))
    students_queryset, prodi = _scope_queryset('prodi', kode, angkatan)
    jalur = prodi.kode_fakultas.jalur
    jenis_list = list(_jenis_tes_queryset(jalur))
    aturan = AturanJalur(jalur)

    nilai_by_nim = defaultdict(dict)
    for nim, kode_tes, nilai in Skor.objects.filter(
        nim_id__in=students_queryset.values('nim'),
        kode_tes__in=jenis_list,
        dipakai=True,
    ).values_list('nim_id', 'kode_tes_id', 'nilai'):
        nilai_by_nim[nim][kode_tes] = nilai

    minimal_by_angkatan = {}
    hasil = []
    for mahasiswa in students_queryset.only('nim', 'nama', 'angkatan'):
        if mahasiswa.angkatan not in minimal_by_angkatan:
            parameter = aturan.untuk(mahasiswa.angkatan)[1]
            minimal_by_angkatan[mahasiswa.angkatan] = {
                jenis.kode_tes: minimal_tes(jenis.kode_tes, parameter)
                for jenis in jenis_list
            }
        minimal = minimal_by_angkatan[mahasiswa.angkatan]
        nilai = nilai_by_nim.get(mahasiswa.nim, {})
        persen = [
            nilai[kode_tes] * 100 / batas
            for kode_tes, batas in minimal.items()
            if kode_tes in nilai and batas
        ]
        hasil.append(
            {
                'nim': mahasiswa.nim,
                'nama': mahasiswa.nama,
                'angkatan': mahasiswa.angkatan,
                'rata_persen': sum(persen) / len(persen) if persen else None,
                'rincian': [
                    {
                        'label': semester_label(jenis.semester),
                        'nama': jenis.nama,
                        'nilai': format_decimal(nilai[jenis.kode_tes]),
                    }
                    for jenis in jenis_list
                    if jenis.kode_tes in nilai
                ],
            },
        )

    hasil.sort(
        key=lambda item: (
            item['rata_persen'] is None,
            -(item['rata_persen'] or 0),
            item['nama'],
            item['nim'],
        ),
    )
    for nomor, item in enumerate(hasil, start=1):
        ada = item['rata_persen'] is not None
        item['peringkat'] = nomor if ada else None
        item['rata_persen'] = (
            format_decimal(item['rata_persen']) if ada else None
        )
    return {
        'filter': {'kode': kode, 'angkatan': angkatan, 'jalur': jalur},
        'total': len(hasil),
        'hasil': hasil,
    }


def get_terbaik_kegiatan(filters):
    """Peringkat mahasiswa untuk satu kegiatan (tes satu semester).

    Tidak menunggu Public Test dan tidak mensyaratkan RECOMMENDED: cukup
    nilai tes itu (nilai yang dipakai, yaitu tertinggi bila tes diulang).
    Jumlah yang ditampilkan mengikuti tingkat: 20 universitas, 10
    fakultas, 5 prodi. Tanpa kode_tes, dipilih tes semester terakhir yang
    sudah punya nilai di lingkup ini.
    """
    tingkat = (filters.get('tingkat') or 'universitas').lower()
    if tingkat not in JUMLAH_KANDIDAT:
        raise APIError(
            'Tingkat harus universitas, fakultas, atau prodi.',
            400,
        )
    kode = (filters.get('kode') or '').strip() or None
    angkatan = _parse_angkatan(filters.get('angkatan'))
    jalur = parse_jalur(filters.get('jalur'))

    students_queryset, _ = _scope_queryset(tingkat, kode, angkatan)
    students_queryset = _filter_jalur(students_queryset, jalur)
    jenis_list = list(_jenis_tes_queryset(jalur))
    skor_scope = Skor.objects.filter(
        nim_id__in=students_queryset.values('nim'),
        dipakai=True,
    )
    jumlah_per_tes = dict(
        skor_scope.filter(kode_tes__in=jenis_list)
        .values('kode_tes')
        .annotate(n=Count('id_skor'))
        .values_list('kode_tes', 'n'),
    )

    filter_kode = str(filters.get('kode_tes') or '').strip().upper()
    jumlah = JUMLAH_KANDIDAT[tingkat]
    if filter_kode == KODE_SEMUA:
        dipilih_semua, total, hasil = _terbaik_seluruh(
            students_queryset,
            jenis_list,
            jumlah,
        )
        return {
            'filter': {
                'tingkat': tingkat,
                'kode': kode,
                'angkatan': angkatan,
                'jalur': jalur,
            },
            'jenis_tes': [
                {
                    **_jenis_tes_label(jenis),
                    'n': jumlah_per_tes.get(jenis.kode_tes, 0),
                }
                for jenis in jenis_list
            ],
            'dipilih': dipilih_semua,
            'jumlah_maks': jumlah,
            'total': total,
            'hasil': hasil,
        }

    dipilih = _parse_jenis_tes(filters.get('kode_tes'))
    if dipilih is not None and dipilih.jalur != jalur:
        raise APIError('Jenis tes tidak sesuai dengan jalur.', 400)
    if dipilih is None:
        sudah_ada = [
            jenis for jenis in jenis_list if jumlah_per_tes.get(jenis.kode_tes)
        ]
        if sudah_ada:
            dipilih = sudah_ada[-1]
        elif jenis_list:
            dipilih = jenis_list[0]

    hasil = []
    total = 0
    if dipilih is not None:
        skor_tes = skor_scope.filter(kode_tes=dipilih)
        total = skor_tes.count()
        teratas = skor_tes.select_related(
            'nim__kode_prodi__kode_fakultas',
        ).order_by('-nilai', 'nim_id')[:jumlah]
        for peringkat, skor in enumerate(teratas, start=1):
            mahasiswa = _serialize_mahasiswa(skor.nim)
            hasil.append(
                {
                    'peringkat': peringkat,
                    **mahasiswa,
                    'nilai': format_decimal(skor.nilai),
                    'percobaan': skor.percobaan,
                },
            )

    return {
        'filter': {
            'tingkat': tingkat,
            'kode': kode,
            'angkatan': angkatan,
            'jalur': jalur,
        },
        'jenis_tes': [
            {
                **_jenis_tes_label(jenis),
                'n': jumlah_per_tes.get(jenis.kode_tes, 0),
            }
            for jenis in jenis_list
        ],
        'dipilih': (
            {
                **_jenis_tes_label(dipilih),
                'n': jumlah_per_tes.get(dipilih.kode_tes, 0),
            }
            if dipilih is not None
            else None
        ),
        'jumlah_maks': jumlah,
        'total': total,
        'hasil': hasil,
    }


def get_comparison(filters):
    dimensi = (filters.get('dimensi') or filters.get('tingkat')
               or 'fakultas').lower()
    angkatan = _parse_angkatan(filters.get('angkatan'))
    selected_jenis = _parse_jenis_tes(filters.get('kode_tes'))
    jalur = parse_jalur(filters.get('jalur'))

    queryset = _filter_jalur(Mahasiswa.objects.all(), jalur)
    if angkatan is not None:
        queryset = queryset.filter(angkatan=angkatan)

    if dimensi == 'fakultas':
        groups = [
            (
                fakultas.kode_fakultas,
                fakultas.nama,
                queryset.filter(kode_prodi__kode_fakultas=fakultas),
            )
            for fakultas in Fakultas.objects.filter(jalur=jalur).order_by(
                'kode_fakultas',
            )
        ]
    elif dimensi == 'prodi':
        fakultas_code = (filters.get('kode_fakultas') or '').strip()
        prodi_queryset = Prodi.objects.filter(
            kode_fakultas__jalur=jalur,
        ).order_by('kode_prodi')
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
            _group_stats(
                kode_group,
                nama,
                group_queryset,
                selected_jenis,
                jalur,
            )
            for kode_group, nama, group_queryset in groups
        ],
    }


SEMESTER_MAPPING = 1


def angkatan_bermapping(jalur):
    """Angkatan (urut naik) yang sudah punya minimal satu nilai Mapping S1.

    Angkatan terakhir di daftar ini menjadi default filter Dashboard, jadi
    angkatan baru, misalnya 2027, baru menjadi default setelah nilai
    Mapping-nya diimpor. Pilihan filternya sendiri: lihat angkatan_pilihan().
    """
    return list(
        Skor.objects.filter(
            dipakai=True,
            kode_tes__semester=SEMESTER_MAPPING,
            kode_tes__jalur=jalur,
            nim__kode_prodi__kode_fakultas__jalur=jalur,
            nim__angkatan__gte=settings.FLEX_ANGKATAN_AWAL,
        )
        .values_list('nim__angkatan', flat=True)
        .distinct()
        .order_by('nim__angkatan'),
    )


def angkatan_pilihan(angkatan_jalur):
    """Pilihan filter angkatan Dashboard (urut naik), juga yang masih kosong.

    Dari angkatan FLEX pertama sampai tahun ini, jadi 2027 muncul sendiri
    saat tahun berganti walaupun nilainya belum diinput. Rentangnya sama
    dengan NIM yang boleh diimpor (nim_service.angkatan_range). Angkatan
    yang sudah punya nilai selalu ikut.
    """
    awal, akhir = angkatan_range()
    return sorted(
        set(range(awal, akhir + 1)).union(*angkatan_jalur.values()),
    )


def get_references():
    kelulusan = {}
    parameter_jalur = {}
    aturan_jalur = {jalur: AturanJalur(jalur) for jalur in Jalur.values}
    for jalur in Jalur.values:
        kode_tes, batas = aturan_kelulusan(jalur)
        parameter_jalur[jalur] = aturan_jalur[jalur].untuk()[1]
        kelulusan[jalur] = {
            'kode_tes': kode_tes,
            'batas_lulus': format_decimal(batas),
        }
    angkatan_jalur = {
        jalur: angkatan_bermapping(jalur) for jalur in Jalur.values
    }
    return {
        'jalur': [
            {'kode': jalur, 'label': label}
            for jalur, label in Jalur.choices
        ],
        'fakultas': [
            {
                'kode_fakultas': fakultas.kode_fakultas,
                'nama': fakultas.nama,
                'jalur': fakultas.jalur,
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
        # Per jalur: angkatan yang sudah punya nilai Mapping S1 (lihat
        # angkatan_bermapping). 'angkatan' = gabungan kedua jalur.
        'angkatan_jalur': angkatan_jalur,
        'angkatan_pilihan': angkatan_pilihan(angkatan_jalur),
        'angkatan': sorted(
            {tahun for daftar in angkatan_jalur.values() for tahun in daftar},
        ),
        'jenis_tes': [
            {
                'kode_tes': jenis_tes.kode_tes,
                'semester': jenis_tes.semester,
                'nama': jenis_tes.nama,
                'nilai_min': format_decimal(jenis_tes.nilai_min),
                'nilai_maks': format_decimal(jenis_tes.nilai_maks),
                'jalur': jenis_tes.jalur,
                # Diinput per bagian: Listening + Reading (total dihitung).
                'komponen': pakai_komponen(jenis_tes),
                'is_kelulusan': (
                    jenis_tes.kode_tes
                    == kelulusan[jenis_tes.jalur]['kode_tes']
                ),
                'batas_lulus': (
                    kelulusan[jenis_tes.jalur]['batas_lulus']
                    if jenis_tes.kode_tes
                    == kelulusan[jenis_tes.jalur]['kode_tes']
                    else None
                ),
                # Nilai minimal untuk angkatan tahun ini (Public Test = batas
                # lulus); null = tanpa. Per angkatan: minimal_angkatan.
                'minimal': (
                    format_decimal(minimal)
                    if (
                        minimal := minimal_tes(
                            jenis_tes.kode_tes,
                            parameter_jalur[jenis_tes.jalur],
                        )
                    )
                    is not None
                    else None
                ),
                # Satu isi per aturan aktif, urut angkatan mulai.
                'minimal_angkatan': [
                    {
                        'mulai_angkatan': mulai,
                        'minimal': (
                            format_decimal(minimal)
                            if (
                                minimal := minimal_tes(
                                    jenis_tes.kode_tes,
                                    parameter,
                                )
                            )
                            is not None
                            else None
                        ),
                    }
                    for mulai, _, parameter in aturan_jalur[
                        jenis_tes.jalur
                    ].daftar
                ],
            }
            for jenis_tes in _jenis_tes_queryset()
        ],
        'kelulusan': kelulusan,
        # Untuk menghitung semester Public Test di form (sama dengan backend).
        'periode_s5': {
            'semester_mulai': semester_mulai(),
            'bulan_mulai_ganjil': getattr(
                settings, 'FLEX_BULAN_MULAI_GANJIL', 9,
            ),
            'bulan_mulai_genap': getattr(
                settings, 'FLEX_BULAN_MULAI_GENAP', 3,
            ),
        },
        'dosen': referensi_dosen(),
        'tendik': referensi_tendik(),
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
