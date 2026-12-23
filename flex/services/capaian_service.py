"""Perhitungan capaian Program FLEX untuk Dashboard.

Semua angka dihitung dari satu kali baca tabel Skor per permintaan
(``CapaianContext``), lalu dipecah per kelompok (fakultas/prodi/angkatan)
di Python.

- Kelulusan: nilai Public Test (sekali tes, disimpan sebagai semester 5)
  dibandingkan batas lulus pada aturan aktif.
- Persen lulus dihitung dari mahasiswa yang sudah punya nilai Public Test.
- Kategori (Elementary sampai Expert) mengikuti rentang level aturan aktif,
  dari nilai Public Test.
- Peningkatan: rata-rata selisih per mahasiswa antara Public Test dan tes
  paling awal yang skalanya sama. Non-FAI: Mapping S1 berskala TOEIC
  10-990, jadi S1 -> Public Test. FAI: Mapping Arab masih 0-100, jadi
  S4 -> Public Test.
- Kandidat terbaik: mahasiswa berstatus RECOMMENDED, diurutkan dari nilai
  Public Test tertinggi (sementara, sampai metode peringkat disepakati).
"""

from collections import Counter, defaultdict
from decimal import Decimal

from flex.models import HasilRekomendasi, Jalur, JenisTes, Skor
from flex.services.periode_service import (
    BELUM_TES,
    STATUS_LABEL,
    SUDAH_TES,
    boleh_tes,
    hari_ini,
    info_tanggal,
    semester_mulai,
    status_s5,
)
from flex.services.rekomendasi_service import (
    kategori_level,
    _category_for,
    _final_threshold,
    active_rule_parameter,
    evaluate_score_map,
    minimal_tes,
    target_persen_aturan,
)
from flex.services.utils import format_decimal, semester_label



# Jumlah kandidat terbaik yang ditampilkan per tingkat.
JUMLAH_KANDIDAT = {'universitas': 20, 'fakultas': 10, 'prodi': 5}


def target_persen(parameter=None):
    """Target % lulus Public Test dari aturan aktif (default settings)."""
    return target_persen_aturan(parameter)


def _persen(bagian, total):
    if not total:
        return None
    return format_decimal(Decimal(bagian) * 100 / Decimal(total))


class CapaianContext:
    """Skor seluruh mahasiswa dalam lingkup, dibaca sekali."""

    def __init__(self, students_queryset, jalur=Jalur.NON_FAI):
        self.rule, self.parameter = active_rule_parameter(jalur)
        self.kode_tes = self.parameter.get(
            'kode_tes_kelulusan',
            'TOEIC_INTERNASIONAL',
        )
        self.batas_lulus = _final_threshold(self.parameter)
        self.target_persen = target_persen_aturan(self.parameter)

        jenis_list = list(
            JenisTes.objects.filter(jalur=jalur).order_by('semester'),
        )
        self.jenis_list = jenis_list
        # Nilai minimal tiap kegiatan menurut aturan aktif.
        self.minimal = {
            jenis.kode_tes: minimal_tes(jenis.kode_tes, self.parameter)
            for jenis in jenis_list
        }
        self.jenis_kelulusan = next(
            (jenis for jenis in jenis_list if jenis.kode_tes == self.kode_tes),
            None,
        )
        # Tes paling awal yang skalanya sama dengan tes kelulusan.
        self.jenis_awal = None
        if self.jenis_kelulusan is not None:
            self.jenis_awal = next(
                (
                    jenis
                    for jenis in jenis_list
                    if jenis.semester < self.jenis_kelulusan.semester
                    and jenis.nilai_min == self.jenis_kelulusan.nilai_min
                    and jenis.nilai_maks == self.jenis_kelulusan.nilai_maks
                ),
                None,
            )

        students = list(
            students_queryset.select_related(
                'kode_prodi__kode_fakultas',
            ).order_by('nim'),
        )
        self.students = {student.nim: student for student in students}

        # {nim: {semester: Skor}} untuk skor yang dipakai.
        self.score_maps = defaultdict(dict)
        # {nim: {percobaan: nilai}} untuk tes kelulusan.
        self.percobaan = defaultdict(dict)
        # {nim: tanggal tes ke-1} untuk tes kelulusan (jika tercatat).
        self.tanggal_tes1 = {}
        self.today = hari_ini()
        skor_rows = Skor.objects.filter(
            nim_id__in=students_queryset.values('nim'),
        ).select_related('kode_tes')
        for skor in skor_rows:
            if skor.dipakai:
                self.score_maps[skor.nim_id][skor.kode_tes.semester] = skor
            if skor.kode_tes_id == self.kode_tes:
                self.percobaan[skor.nim_id][skor.percobaan] = skor.nilai
                if skor.percobaan == 1 and skor.tanggal_tes is not None:
                    self.tanggal_tes1[skor.nim_id] = skor.tanggal_tes

    def _nilai(self, nim, jenis):
        if jenis is None:
            return None
        skor = self.score_maps.get(nim, {}).get(jenis.semester)
        return skor.nilai if skor is not None else None

    def peningkatan_info(self):
        awal, akhir = self.jenis_awal, self.jenis_kelulusan
        if awal is None or akhir is None:
            return None
        return {
            'dari_semester': awal.semester,
            'dari_label': semester_label(awal.semester),
            'dari_nama': awal.nama,
            'ke_semester': akhir.semester,
            'ke_label': semester_label(akhir.semester),
            'ke_nama': akhir.nama,
        }

    def stats(self, nims):
        """Statistik kelulusan untuk sekumpulan NIM."""
        nims = [nim for nim in nims if nim in self.students]
        n_tes = 0
        lulus = 0
        jumlah_boleh_tes = 0
        belum_tes_boleh = 0
        total_nilai = Decimal('0')
        kategori = Counter()
        selisih = []
        status_count = Counter()
        waktu = Counter()
        per_semester_tes = Counter()
        kegiatan_n = Counter()
        kegiatan_capai = Counter()
        kegiatan_total = Counter()
        direkomendasikan = 0

        for nim in nims:
            student = self.students[nim]
            status = status_s5(self.percobaan.get(nim, {}))
            status_count[status] += 1
            if boleh_tes(student.angkatan, self.today):
                jumlah_boleh_tes += 1
                if status == BELUM_TES:
                    belum_tes_boleh += 1
            if self.percobaan.get(nim, {}).get(1) is not None:
                semester_tes, _ = info_tanggal(
                    student.angkatan,
                    self.tanggal_tes1.get(nim),
                )
                if semester_tes is None:
                    waktu['tanpa_tanggal'] += 1
                else:
                    per_semester_tes[semester_tes] += 1
                    if semester_tes < semester_mulai():
                        waktu['lebih_awal'] += 1
                    elif semester_tes == semester_mulai():
                        waktu['tepat'] += 1
                    else:
                        waktu['menunda'] += 1

            score_map = self.score_maps.get(nim, {})
            # Capaian minimal tiap kegiatan (Mapping >= 550, MKU >= 85, ...).
            for jenis in self.jenis_list:
                skor = score_map.get(jenis.semester)
                if skor is None:
                    continue
                kegiatan_n[jenis.kode_tes] += 1
                kegiatan_total[jenis.kode_tes] += skor.nilai
                minimal = self.minimal.get(jenis.kode_tes)
                if minimal is None or skor.nilai >= minimal:
                    kegiatan_capai[jenis.kode_tes] += 1
            # Sama dengan halaman Kandidat (aturan lengkap, semua minimal).
            if score_map:
                evaluasi = evaluate_score_map(score_map, self.parameter, rule=self.rule)
                if evaluasi['status'] == HasilRekomendasi.Status.RECOMMENDED:
                    direkomendasikan += 1

            nilai_akhir = self._nilai(nim, self.jenis_kelulusan)
            if nilai_akhir is None:
                continue
            n_tes += 1
            total_nilai += nilai_akhir
            if nilai_akhir >= self.batas_lulus:
                lulus += 1
            kategori[_category_for(nilai_akhir, self.parameter)] += 1

            nilai_awal = self._nilai(nim, self.jenis_awal)
            if nilai_awal is not None:
                selisih.append(nilai_akhir - nilai_awal)

        persen = (
            Decimal(lulus) * 100 / Decimal(n_tes)
            if n_tes
            else None
        )
        return {
            'jumlah_mahasiswa': len(nims),
            'n_tes': n_tes,
            'lulus': lulus,
            'persen_lulus': format_decimal(persen) if persen is not None else None,
            'tercapai': persen is not None and persen >= self.target_persen,
            # Direkomendasikan = Public Test >= batas DAN semua kegiatan wajib
            # capai minimal (sama dengan halaman Kandidat, semua dicentang).
            'direkomendasikan': direkomendasikan,
            'persen_direkomendasikan': _persen(direkomendasikan, len(nims)),
            'kegiatan': [
                {
                    'semester': jenis.semester,
                    'label': semester_label(jenis.semester),
                    'kode_tes': jenis.kode_tes,
                    'nama': jenis.nama,
                    'minimal': (
                        format_decimal(self.minimal[jenis.kode_tes])
                        if self.minimal.get(jenis.kode_tes) is not None
                        else None
                    ),
                    'n': kegiatan_n[jenis.kode_tes],
                    'capai': kegiatan_capai[jenis.kode_tes],
                    'persen_capai': _persen(
                        kegiatan_capai[jenis.kode_tes],
                        kegiatan_n[jenis.kode_tes],
                    ),
                    # Rata-rata kegiatan ini (Perkembangan Tahunan sebelum Public Test).
                    'rata_rata': (
                        format_decimal(
                            kegiatan_total[jenis.kode_tes]
                            / Decimal(kegiatan_n[jenis.kode_tes]),
                        )
                        if kegiatan_n[jenis.kode_tes]
                        else None
                    ),
                }
                for jenis in self.jenis_list
            ],
            'rata_rata': (
                format_decimal(total_nilai / Decimal(n_tes))
                if n_tes
                else None
            ),
            # Status Public Test (syarat ijazah, sekali tes) per mahasiswa.
            # boleh_tes = mahasiswa yang sudah semester 5 ke atas.
            'status_s5': {
                'semester_mulai': semester_mulai(),
                'boleh_tes': jumlah_boleh_tes,
                'jumlah': [
                    {
                        'status': status,
                        'label': STATUS_LABEL[status],
                        'jumlah': status_count.get(status, 0),
                    }
                    for status in (BELUM_TES, SUDAH_TES)
                ],
                'belum_tes': status_count[BELUM_TES],
                # Belum tes padahal sudah semester 5 ke atas.
                'belum_tes_boleh': belum_tes_boleh,
                'sudah_tes': status_count[SUDAH_TES],
                # Kapan tes ke-1 diambil (dari tanggal tes yang tercatat).
                'waktu_tes': {
                    'lebih_awal': waktu['lebih_awal'],
                    'tepat': waktu['tepat'],
                    'menunda': waktu['menunda'],
                    'tanpa_tanggal': waktu['tanpa_tanggal'],
                    'per_semester': [
                        {'semester': semester, 'jumlah': jumlah}
                        for semester, jumlah in sorted(
                            per_semester_tes.items(),
                        )
                    ],
                },
            },
            'kategori': [
                {'kategori': label, 'jumlah': kategori.get(label, 0)}
                for label in kategori_level(self.parameter)[0]
            ],
            'peningkatan': {
                'n': len(selisih),
                'rata_rata': (
                    format_decimal(sum(selisih) / Decimal(len(selisih)))
                    if selisih
                    else None
                ),
            },
        }

    def tahunan(self, nims):
        """Kelulusan per angkatan, urut dari angkatan paling awal."""
        per_angkatan = defaultdict(list)
        for nim in nims:
            student = self.students.get(nim)
            if student is not None:
                per_angkatan[student.angkatan].append(nim)
        return [
            {'angkatan': angkatan, **self.stats(per_angkatan[angkatan])}
            for angkatan in sorted(per_angkatan)
        ]

    def kandidat_teratas(self, nims, jumlah, semester=None):
        """Mahasiswa RECOMMENDED dengan nilai tertinggi.

        semester=None: aturan lengkap, urut nilai Public Test.
        semester=n: hanya kegiatan itu (wajib ada nilai dan capai minimal),
        urut nilai kegiatan itu; tidak menunggu Public Test.
        """
        kegiatan = None if semester is None else [semester]
        kandidat = []
        for nim in nims:
            student = self.students.get(nim)
            score_map = self.score_maps.get(nim)
            if student is None or not score_map:
                continue
            evaluation = evaluate_score_map(
                score_map,
                self.parameter,
                rule=self.rule,
                kegiatan=kegiatan,
            )
            if evaluation['status'] != HasilRekomendasi.Status.RECOMMENDED:
                continue
            nilai = (
                self._nilai(nim, self.jenis_kelulusan)
                if semester is None
                else score_map[semester].nilai
            )
            kandidat.append((nilai, student, evaluation))

        kandidat.sort(key=lambda item: (-item[0], item[1].nama, item[1].nim))
        hasil = []
        for peringkat, (nilai, student, evaluation) in enumerate(
            kandidat[:jumlah],
            start=1,
        ):
            prodi = student.kode_prodi
            hasil.append(
                {
                    'peringkat': peringkat,
                    'nim': student.nim,
                    'nama': student.nama,
                    'angkatan': student.angkatan,
                    'prodi': {
                        'kode_prodi': prodi.kode_prodi,
                        'nama': prodi.nama,
                    },
                    'fakultas': {
                        'kode_fakultas': prodi.kode_fakultas.kode_fakultas,
                        'nama': prodi.kode_fakultas.nama,
                    },
                    'nilai': format_decimal(nilai),
                    'kategori': evaluation['kategori'],
                    'status': evaluation['status'],
                },
            )
        return {'jumlah_maks': jumlah, 'total': len(kandidat), 'hasil': hasil}

    def kandidat_per_kegiatan(self, nims, jumlah):
        """Kandidat teratas untuk tiap kegiatan sebelum Public Test (S1-S4),
        agar Dashboard bisa berganti pilihan tanpa memuat ulang."""
        semester_kelulusan = (
            self.jenis_kelulusan.semester
            if self.jenis_kelulusan is not None
            else None
        )
        return [
            {
                'semester': jenis.semester,
                'label': semester_label(jenis.semester),
                'nama': jenis.nama,
                **self.kandidat_teratas(nims, jumlah, semester=jenis.semester),
            }
            for jenis in self.jenis_list
            if jenis.semester != semester_kelulusan
        ]
