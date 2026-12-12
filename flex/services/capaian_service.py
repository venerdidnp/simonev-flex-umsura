"""Perhitungan capaian Program FLEX untuk Dashboard.

Semua angka dihitung dari satu kali baca tabel Skor per permintaan
(``CapaianContext``), lalu dipecah per kelompok (fakultas/prodi/angkatan)
di Python.

- Kelulusan: nilai tes kelulusan (S5) yang dipakai (tertinggi dari tes ke-1
  dan tes ke-2) dibandingkan batas lulus pada aturan aktif.
- Persen lulus dihitung dari mahasiswa yang sudah punya nilai S5.
- Kategori (Cukup/Bagus/Sangat Bagus) mengikuti batas kategori aturan aktif,
  dari nilai S5.
- Peningkatan: rata-rata selisih per mahasiswa antara S5 dan tes paling awal
  yang skalanya sama dengan S5 (selama Mapping masih 0-100, berarti S4 -> S5;
  bila skala Mapping disamakan dengan TOEIC, otomatis menjadi S1 -> S5).
- Kandidat terbaik: mahasiswa berstatus RECOMMENDED, diurutkan dari nilai S5
  tertinggi (sementara, sampai metode peringkat disepakati).
"""

from collections import Counter, defaultdict
from decimal import Decimal

from django.conf import settings

from flex.models import HasilRekomendasi, Jalur, JenisTes, Skor
from flex.services.percobaan_service import status_tes_ulang
from flex.services.periode_service import (
    BELUM_TES,
    BELUM_WAKTUNYA,
    LULUS,
    MELEWATI_BATAS,
    PENDAMPINGAN,
    PERLU_TES_ULANG,
    STATUS_LABEL,
    hari_ini,
    info_tanggal,
    semester_maks,
    semester_mulai,
    status_s5,
)
from flex.services.rekomendasi_service import (
    _category_for,
    _final_threshold,
    active_rule_parameter,
    evaluate_score_map,
)
from flex.services.utils import format_decimal, semester_label


KATEGORI_LABELS = ('Cukup', 'Bagus', 'Sangat Bagus')

# Jumlah kandidat terbaik yang ditampilkan per tingkat.
JUMLAH_KANDIDAT = {'universitas': 20, 'fakultas': 10, 'prodi': 5}


def target_persen():
    return getattr(settings, 'FLEX_TARGET_KELULUSAN_PERSEN', 90)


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

        jenis_list = list(
            JenisTes.objects.filter(jalur=jalur).order_by('semester'),
        )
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
        perlu_tes_ulang = 0
        pendampingan = 0
        total_nilai = Decimal('0')
        kategori = Counter()
        selisih = []
        status_count = Counter()
        waktu = Counter()
        per_semester_tes = Counter()

        for nim in nims:
            student = self.students[nim]
            status_count[
                status_s5(
                    student.angkatan,
                    self.percobaan.get(nim, {}),
                    self.batas_lulus,
                    self.today,
                )
            ] += 1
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

            nilai_akhir = self._nilai(nim, self.jenis_kelulusan)
            if nilai_akhir is None:
                continue
            n_tes += 1
            total_nilai += nilai_akhir
            if nilai_akhir >= self.batas_lulus:
                lulus += 1
            status = status_tes_ulang(
                self.percobaan.get(nim, {}),
                self.batas_lulus,
            )
            if status == 'PERLU_TES_ULANG':
                perlu_tes_ulang += 1
            elif status == 'PENDAMPINGAN':
                pendampingan += 1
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
            'tercapai': persen is not None and persen >= target_persen(),
            'rata_rata': (
                format_decimal(total_nilai / Decimal(n_tes))
                if n_tes
                else None
            ),
            'perlu_tes_ulang': perlu_tes_ulang,
            'pendampingan': pendampingan,
            # Status tes kelulusan (S5, syarat ijazah) per mahasiswa,
            # berdasarkan semester sekarang (boleh tes semester 5-14).
            'status_s5': {
                'semester_mulai': semester_mulai(),
                'semester_maks': semester_maks(),
                'boleh_tes': len(nims) - status_count[BELUM_WAKTUNYA],
                'jumlah': [
                    {
                        'status': status,
                        'label': STATUS_LABEL[status],
                        'jumlah': status_count.get(status, 0),
                    }
                    for status in (
                        BELUM_WAKTUNYA,
                        BELUM_TES,
                        LULUS,
                        PERLU_TES_ULANG,
                        PENDAMPINGAN,
                        MELEWATI_BATAS,
                    )
                ],
                'belum_tes': status_count[BELUM_TES],
                'melewati_batas': status_count[MELEWATI_BATAS],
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
                for label in KATEGORI_LABELS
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

    def kandidat_teratas(self, nims, jumlah):
        """Mahasiswa RECOMMENDED dengan nilai S5 tertinggi."""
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
            )
            if evaluation['status'] != HasilRekomendasi.Status.RECOMMENDED:
                continue
            kandidat.append(
                (self._nilai(nim, self.jenis_kelulusan), student, evaluation),
            )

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
