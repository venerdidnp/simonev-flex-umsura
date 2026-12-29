"""Perhitungan capaian Program FLEX untuk Dashboard.

Semua angka dihitung dari satu kali baca tabel Skor per permintaan
(``CapaianContext``), lalu dipecah per kelompok (fakultas/prodi/angkatan)
di Python.

- Kelulusan: nilai Public Test (sekali tes, disimpan sebagai semester 5)
  dibandingkan batas lulus pada aturan aktif untuk angkatan mahasiswa itu,
  jadi aturan angkatan baru tidak mengubah hasil angkatan sebelumnya.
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
    AturanJalur,
    kategori_level,
    _category_for,
    _final_threshold,
    evaluate_score_map,
    minimal_tes,
    serialize_minimal,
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
        self.aturan = AturanJalur(jalur)
        # Tes kelulusan dan nama level sama untuk semua angkatan satu jalur.
        self.parameter = self.aturan.untuk()[1]
        self.kode_tes = self.parameter.get(
            'kode_tes_kelulusan',
            'TOEIC_INTERNASIONAL',
        )

        jenis_list = list(
            JenisTes.objects.filter(jalur=jalur).order_by('semester'),
        )
        self.jenis_list = jenis_list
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
        # {angkatan: {rule, parameter, batas, target, minimal}}
        self._per_angkatan = {}
        self.daftar_angkatan = sorted(
            {student.angkatan for student in students},
        ) or [hari_ini().year]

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

    def aturan_angkatan(self, angkatan):
        """Aturan yang berlaku untuk angkatan, dihitung sekali."""
        if angkatan not in self._per_angkatan:
            rule, parameter = self.aturan.untuk(angkatan)
            self._per_angkatan[angkatan] = {
                'rule': rule,
                'parameter': parameter,
                'batas': _final_threshold(parameter),
                'target': target_persen_aturan(parameter),
                'minimal': {
                    jenis.kode_tes: minimal_tes(jenis.kode_tes, parameter)
                    for jenis in self.jenis_list
                },
            }
        return self._per_angkatan[angkatan]

    def kelulusan_info(self):
        """Batas lulus dan target untuk semua angkatan dalam lingkup.

        batas_lulus/target_persen = angkatan terbaru; rincian per angkatan
        ada di batas_angkatan/target_angkatan (satu isi bila semua sama).
        """
        terbaru = self.aturan_angkatan(self.daftar_angkatan[-1])
        return {
            'batas_lulus': format_decimal(terbaru['batas']),
            'batas_angkatan': [
                {
                    'angkatan': item['angkatan'],
                    'minimal': format_decimal(item['nilai']),
                }
                for item in self.aturan.rentang(
                    self.daftar_angkatan,
                    _final_threshold,
                )
            ],
            'target_persen': float(terbaru['target']),
            'target_angkatan': [
                {
                    'angkatan': item['angkatan'],
                    'target_persen': float(item['nilai']),
                }
                for item in self.aturan.rentang(
                    self.daftar_angkatan,
                    target_persen_aturan,
                )
            ],
        }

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

    def stats(self, nims, angkatan=None):
        """Statistik kelulusan untuk sekumpulan NIM.

        Tiap mahasiswa dinilai dengan aturan angkatannya. angkatan: dipakai
        untuk menampilkan nilai minimal bila belum ada mahasiswanya.
        """
        nims = [nim for nim in nims if nim in self.students]
        daftar_angkatan = {self.students[nim].angkatan for nim in nims} or (
            {angkatan} if angkatan else set(self.daftar_angkatan)
        )
        # Jumlah lulus yang dibutuhkan (dikali 100) agar target tercapai.
        target_total = Decimal('0')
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
            aturan = self.aturan_angkatan(student.angkatan)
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
            # Capaian minimal tiap kegiatan (Mapping >= 440, MKU >= 85, ...).
            for jenis in self.jenis_list:
                skor = score_map.get(jenis.semester)
                if skor is None:
                    continue
                kegiatan_n[jenis.kode_tes] += 1
                kegiatan_total[jenis.kode_tes] += skor.nilai
                minimal = aturan['minimal'][jenis.kode_tes]
                if minimal is None or skor.nilai >= minimal:
                    kegiatan_capai[jenis.kode_tes] += 1
            # Sama dengan halaman Kandidat (aturan lengkap, semua minimal).
            if score_map:
                evaluasi = evaluate_score_map(
                    score_map,
                    aturan['parameter'],
                    rule=aturan['rule'],
                )
                if evaluasi['status'] == HasilRekomendasi.Status.RECOMMENDED:
                    direkomendasikan += 1

            nilai_akhir = self._nilai(nim, self.jenis_kelulusan)
            if nilai_akhir is None:
                continue
            n_tes += 1
            total_nilai += nilai_akhir
            target_total += aturan['target']
            if nilai_akhir >= aturan['batas']:
                lulus += 1
            kategori[_category_for(nilai_akhir, aturan['parameter'])] += 1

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
            'tercapai': n_tes > 0 and Decimal(lulus) * 100 >= target_total,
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
                    **serialize_minimal(
                        self.aturan.rentang(
                            daftar_angkatan,
                            lambda parameter, kode=jenis.kode_tes: minimal_tes(
                                kode,
                                parameter,
                            ),
                        ),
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
            {
                'angkatan': angkatan,
                'batas_lulus': format_decimal(
                    self.aturan_angkatan(angkatan)['batas'],
                ),
                'target_persen': float(self.aturan_angkatan(angkatan)['target']),
                **self.stats(per_angkatan[angkatan]),
            }
            for angkatan in sorted(per_angkatan)
        ]
