const API_BASE = '/api/v1'
const CSRF_COOKIE = 'csrftoken'

export type Admin = {
  id_admin: number
  username: string
  /** Label akun di sidebar; kosong pada backend versi lama. */
  peran?: string
  aktif: boolean
  gagal_masuk: number
  terkunci_hingga: string | null
}

export type LoginResponse = {
  authenticated: boolean
  admin: Admin
  csrfToken: string
}

export type MeResponse = LoginResponse

export type JenisTes = {
  kode_tes: string
  semester: number
  nama: string
  nilai_min: string
  nilai_maks: string
  jalur: Jalur
  /** True untuk tes kelulusan (Public Test, sekali tes). */
  is_kelulusan?: boolean
  /** Diinput per bagian: Listening + Reading (0-495), total dihitung sistem. */
  komponen?: boolean
  /** Batas lulus, hanya untuk tes kelulusan. */
  batas_lulus?: string | null
  /** Nilai minimal untuk angkatan tahun ini (Public Test = batas lulus). */
  minimal?: string | null
  /** Nilai minimal tiap aturan aktif, urut angkatan mulai; null = tanpa. */
  minimal_angkatan?: { mulai_angkatan: number; minimal: string | null }[]
}

/** Nilai minimal per rentang angkatan, mis. "2025–2026"; null = tanpa minimal. */
export type BatasAngkatan = {
  angkatan: string
  minimal: string | null
}

/** Jalur Program FLEX: Non-FSIP (TOEIC) atau FSIP (TOAFL); kode tetap NON_FAI/FAI. */
export type Jalur = 'NON_FAI' | 'FAI'

export const JALUR_LABEL: Record<Jalur, string> = {
  NON_FAI: 'Non-FSIP (TOEIC)',
  FAI: 'FSIP (TOAFL)',
}

export const TUJUAN_JALUR: Record<Jalur, string> = {
  NON_FAI: 'KELULUSAN_FLEX',
  FAI: 'KELULUSAN_FLEX_FAI',
}

/** Peserta non-mahasiswa yang aturannya diatur di halaman Aturan. */
export type PesertaAturan = 'DOSEN' | 'TENDIK'

export const TUJUAN_PESERTA: Record<PesertaAturan, string> = {
  DOSEN: 'TOEFL_DOSEN',
  TENDIK: 'OFFICE_TENDIK',
}

/** Jenis peserta Program FLEX yang punya data skor sendiri. */
export type Peserta = 'MAHASISWA' | 'DOSEN' | 'TENDIK'

export type KomponenToefl = 'listening' | 'structure' | 'reading'

/** Aturan dan skala TOEFL ITP dosen. */
export type DosenReferensi = {
  /** Dari aturan aktif; versi null = masih nilai default. */
  nama: string
  versi: number | null
  batas_lulus: number
  target_persen: number
  target_tahun: number
  komponen: {
    kode: KomponenToefl
    nama: string
    nilai_min: number
    nilai_maks: number
  }[]
  skor_final: {
    nilai_min: number
    nilai_maks: number
  }
  tahun_min: number
  tahun_maks: number
}

export type SkorToefl = {
  id_skor: number
  nidn: string
  tahun: number
  listening: number
  structure: number
  reading: number
  skor_final: number
  tercapai: boolean
  sumber: string
  id_batch: number | null
}

/** Filter kode_prodi untuk dosen yang belum punya prodi (sama dengan backend). */
export const DOSEN_TANPA_PRODI = 'TANPA_PRODI'

/** TERCAPAI = nilai tertinggi ≥ batas, PENDAMPINGAN = sudah tes tapi < batas. */
export type DosenStatus = 'TERCAPAI' | 'PENDAMPINGAN' | 'BELUM_TES'

export type DosenItem = {
  nidn: string
  nama: string
  fakultas: {
    kode: string
    nama: string
  }
  /** Null untuk dosen yang belum dilengkapi prodinya. */
  prodi: { kode: string; nama: string } | null
  skor: SkorToefl[]
  terbaik: SkorToefl | null
  status: DosenStatus
}

export type DosenListResponse = {
  count: number
  page: number
  page_size: number
  results: DosenItem[]
}

export type DosenStats = {
  jumlah_dosen: number
  n_tes: number
  tercapai: number
  persen_tercapai: string | null
  pendampingan: number
  belum_tes: number
  rata_rata: Record<KomponenToefl | 'skor_final', string | null>
}

export type DosenYear = {
  tahun: number
  n_tes: number
  rata_rata: string | null
  tercapai: number
  persen_tercapai: string | null
  target_tercapai: boolean
}

export type DosenDashboardData = {
  filter: {
    tingkat: 'universitas' | 'fakultas' | 'prodi'
    kode: string | null
    nama: string
    /** Fakultas induk, hanya di tingkat prodi. */
    fakultas: { kode: string; nama: string } | null
  }
  aturan: {
    batas_lulus: number
    target_persen: number
    target_tahun: number
  }
  /** Skala TOEFL ITP dari backend. */
  skala?: {
    komponen: { kode: KomponenToefl; nama: string; nilai_min: number; nilai_maks: number }[]
    skor_final: { nilai_min: number; nilai_maks: number }
  }
  ringkasan: DosenStats & { target_tercapai: boolean }
  tahunan: DosenYear[]
  proyeksi: {
    tahun_terakhir: number
    laju_per_tahun: string | null
    butuh_per_tahun: string | null
    sisa_tahun: number
    sesuai_jalur: boolean
  } | null
  kelompok: (DosenStats & { kode: string; nama: string })[]
  dosen: DosenItem[]
}

export type DosenImportRow = {
  baris: number
  nidn: string
  nama: string
  kode_fakultas: string
  kode_prodi: string
  tahun: number | null
  listening: number | null
  structure: number | null
  reading: number | null
  skor_final: number | null
  tercapai: boolean
  valid: boolean
  status: 'VALID' | 'DITOLAK'
  alasan: string | null
  keterangan: string | null
  dosen_baru: boolean
}

export type DosenImportPreview = {
  token: string
  nama_berkas: string
  kedaluwarsa_pada: string
  ringkasan: {
    total: number
    valid: number
    ditolak: number
    dosen_baru: number
    prodi_dilengkapi: number
  }
  baris: DosenImportRow[]
}

export type ToeflScoreInput = {
  nidn: string
  nama?: string
  kode_fakultas?: string
  /** Dosen baru, atau dosen lama yang belum punya prodi. */
  kode_prodi?: string
  tahun: number | string
  listening: number | string
  structure: number | string
  reading: number | string
}

/** Aturan pelatihan Office Communication tendik. */
export type TendikReferensi = {
  /** Dari aturan aktif; versi null = masih nilai default. */
  nama: string
  versi: number | null
  batas_lulus: number
  target_persen: number
  nama_pelatihan: string
  nilai_min: string
  nilai_maks: string
  tahun_min: number
  tahun_maks: number
  unit_kerja: {
    id_unit: number
    nama: string
    jumlah_tendik: number
  }[]
}

export type SkorOffice = {
  id_skor: number
  nip: string
  tahun: number
  nilai: string
  lulus: boolean
  sumber: string
  id_batch: number | null
}

/** LULUS = nilai tertinggi ≥ batas, REMEDIAL = sudah ikut tapi < batas. */
export type TendikStatus = 'LULUS' | 'REMEDIAL' | 'BELUM_IKUT'

export type TendikItem = {
  nip: string
  nama: string
  unit: {
    id_unit: number
    nama: string
  }
  skor: SkorOffice[]
  terbaik: SkorOffice | null
  status: TendikStatus
}

export type TendikListResponse = {
  count: number
  page: number
  page_size: number
  results: TendikItem[]
}

export type TendikStats = {
  jumlah_tendik: number
  peserta: number
  persen_partisipasi: string | null
  lulus: number
  persen_lulus: string | null
  target_tercapai: boolean
  remedial: number
  belum_ikut: number
  rata_rata: string | null
}

export type TendikDashboardData = {
  filter: {
    tingkat: 'universitas' | 'unit'
    id_unit: number | null
    nama: string
  }
  aturan: {
    batas_lulus: number
    target_persen: number
    nama_pelatihan: string
  }
  ringkasan: TendikStats
  tahunan: {
    tahun: number
    n_tes: number
    rata_rata: string | null
    peserta: number
    lulus: number
    persen_lulus: string | null
    target_tercapai: boolean
  }[]
  peningkatan: {
    dari_tahun: number
    ke_tahun: number
    nilai: string
  } | null
  kelompok: (TendikStats & { id_unit: number; nama: string })[]
  tendik: TendikItem[]
}

export type TendikImportRow = {
  baris: number
  nip: string
  nama: string
  unit: string
  tahun: number | null
  nilai: string | null
  lulus: boolean
  valid: boolean
  status: 'VALID' | 'DITOLAK'
  alasan: string | null
  keterangan: string | null
  tendik_baru: boolean
}

export type TendikImportPreview = {
  token: string
  nama_berkas: string
  kedaluwarsa_pada: string
  ringkasan: {
    total: number
    valid: number
    ditolak: number
    tendik_baru: number
    unit_baru: number
  }
  baris: TendikImportRow[]
}

export type OfficeScoreInput = {
  nip: string
  nama?: string
  unit?: string
  tahun: number | string
  nilai: number | string
}

/** Aturan waktu Public Test: boleh mulai semester 5, tanpa batas akhir. */
export type PeriodeS5 = {
  semester_mulai: number
  bulan_mulai_ganjil: number
  bulan_mulai_genap: number
}

export type ReferenceData = {
  jalur: {
    kode: Jalur
    label: string
  }[]
  fakultas: {
    kode_fakultas: string
    nama: string
    jalur: Jalur
  }[]
  prodi: {
    kode_prodi: string
    nama: string
    kode_fakultas: string
  }[]
  // Gabungan kedua jalur. Untuk filter pakai angkatan_jalur[jalur].
  angkatan: number[]
  // Angkatan yang sudah punya nilai Mapping S1, urut naik, per jalur.
  angkatan_jalur: Record<Jalur, number[]>
  // Pilihan filter Dashboard: angkatan FLEX pertama s.d. tahun ini, termasuk
  // yang belum ada nilainya. Opsional: backend lama belum mengirimnya.
  angkatan_pilihan?: number[]
  jenis_tes: JenisTes[]
  kelulusan: Record<
    Jalur,
    {
      kode_tes: string
      batas_lulus: string
    }
  >
  periode_s5?: PeriodeS5
  dosen: DosenReferensi
  tendik: TendikReferensi
  status_rekomendasi: {
    nilai: string
    label: string
  }[]
  aksi_audit: {
    nilai: string
    label: string
  }[]
}

export type SemesterStats = {
  semester: number
  label: string
  kode_tes: string
  nama: string
  nilai_min: string
  nilai_maks: string
  n: number
  jumlah_responden: number
  rata_rata: string | null
  dipilih: boolean
}

export type GroupStats = {
  kode: string
  nama: string
  jumlah_mahasiswa: number
  jumlah_skor: number
  n: number
  rata_rata: string | null
  per_semester: SemesterStats[]
}

/** Status Public Test: hanya belum tes atau sudah tes (sekali tes). */
export type StatusS5 = 'BELUM_TES' | 'SUDAH_TES'

export type StatusS5Ringkasan = {
  semester_mulai: number
  /** Mahasiswa yang sudah semester 5 ke atas. */
  boleh_tes: number
  jumlah: { status: StatusS5; label: string; jumlah: number }[]
  belum_tes: number
  /** Belum tes padahal sudah semester 5 ke atas. */
  belum_tes_boleh: number
  sudah_tes: number
  /** Kapan Public Test diambil, dari tanggal tes yang tercatat. */
  waktu_tes: {
    lebih_awal: number
    tepat: number
    menunda: number
    tanpa_tanggal: number
    per_semester: { semester: number; jumlah: number }[]
  }
}

/** Statistik kelulusan Public Test untuk sekelompok mahasiswa. */
export type KegiatanCapaian = {
  semester: number
  label: string
  kode_tes: string
  nama: string
  /** Null = tanpa minimal, atau berbeda per angkatan (lihat minimal_angkatan). */
  minimal: string | null
  minimal_angkatan?: BatasAngkatan[]
  n: number
  capai: number
  persen_capai: string | null
  rata_rata?: string | null
}

export type CapaianStats = {
  jumlah_mahasiswa: number
  /** Mahasiswa yang sudah punya nilai Public Test. */
  n_tes: number
  lulus: number
  persen_lulus: string | null
  tercapai: boolean
  rata_rata: string | null
  /** Public Test ≥ batas DAN semua kegiatan wajib capai minimal (= Kandidat). */
  direkomendasikan?: number
  persen_direkomendasikan?: string | null
  /** Capaian nilai minimal per kegiatan (Mapping ≥ 440, dst.). */
  kegiatan?: KegiatanCapaian[]
  /** Status Public Test (syarat ijazah, mulai semester 5, sekali tes). */
  status_s5?: StatusS5Ringkasan
  kategori: {
    kategori: string
    jumlah: number
  }[]
  peningkatan: {
    n: number
    rata_rata: string | null
  }
}

export type DashboardGroup = GroupStats & {
  capaian: CapaianStats
}

export type DashboardData = {
  filter: {
    tingkat: string
    kode: string | null
    angkatan: number | null
    kode_tes: string | null
    jalur: Jalur
  }
  kelulusan: {
    kode_tes: string
    nama_tes: string
    /** Batas dan target angkatan terbaru; per angkatan di *_angkatan. */
    batas_lulus: string
    batas_angkatan?: BatasAngkatan[]
    target_persen: number
    target_angkatan?: { angkatan: string; target_persen: number }[]
    peningkatan: {
      dari_semester: number
      dari_label: string
      dari_nama: string
      ke_semester: number
      ke_label: string
      ke_nama: string
    } | null
  }
  jalur: {
    kode: Jalur
    label: string
  }
  capaian: CapaianStats
  // Kartu target kelulusan: semua angkatan dalam lingkup (abaikan filter angkatan).
  kelulusan_semua_angkatan: {
    angkatan: number[]
    jumlah_mahasiswa: number
    n_tes: number
    lulus: number
    persen_lulus: string | null
    tercapai: boolean
    belum_tes: number
    direkomendasikan: number
  }
  tahunan: (CapaianStats & {
    angkatan: number
    /** Batas dan target aturan yang berlaku untuk angkatan ini. */
    batas_lulus?: string
    target_persen?: number
  })[]
  ringkasan: {
    jumlah_mahasiswa: number
    jumlah_skor: number
    n: number
    rata_rata: string | null
    per_semester: SemesterStats[]
    kategori: {
      kategori: string
      jumlah: number
    }[]
  }
  kelompok: DashboardGroup[]
}

export type KegiatanTes = {
  kode_tes: string
  semester: number
  label: string
  nama: string
  nilai_min: string
  nilai_maks: string
  n: number
  /** Hanya untuk opsi Semua kegiatan: cara peringkat dihitung. */
  metode?: string
}

/** kode_tes khusus: peringkat gabungan S1 sampai Public Test. */
export const KODE_SEMUA_KEGIATAN = 'SEMUA'

export type TerbaikKegiatanItem = {
  peringkat: number
  nim: string
  nama: string
  angkatan: number
  prodi: { kode_prodi: string; nama: string }
  fakultas: { kode_fakultas: string; nama: string }
  /** Nilai tes; untuk Semua kegiatan: rata-rata persen skala (0-100). */
  nilai: string
  percobaan: number
  /** Hanya untuk Semua kegiatan: nilai tiap tes. */
  rincian?: { label: string; nama: string; nilai: string }[]
}

export type TerbaikKegiatanData = {
  jenis_tes: KegiatanTes[]
  dipilih: KegiatanTes | null
  jumlah_maks: number
  total: number
  hasil: TerbaikKegiatanItem[]
}

/** Mahasiswa satu prodi, urut rata-rata capaian tertinggi. */
export type MahasiswaProdiItem = {
  nim: string
  nama: string
  angkatan: number
  /** null bila belum ada nilai yang bisa dihitung. */
  peringkat: number | null
  /** Rata-rata nilai dibanding minimal kegiatannya; 100 = tepat minimal. */
  rata_persen: string | null
  rincian: { label: string; nama: string; nilai: string }[]
}

export type MahasiswaProdiData = {
  total: number
  hasil: MahasiswaProdiItem[]
}

export type ComparisonData = {
  dimensi: string
  filter: {
    angkatan: number | null
    kode_fakultas: string | null
    kode_tes: string | null
  }
  hasil: GroupStats[]
}

export type StudentSearchResponse = {
  query: string
  count: number
  results: StudentInfo[]
}

export type ChatReference = {
  nim: string
  nama: string
  label: string
}

export type ChatResponse = {
  answer: string
  intent: string
  references: ChatReference[]
  meta: {
    model: string
    fallback: boolean
  }
}

export type StudentInfo = {
  nim: string
  nama: string
  angkatan: number
  prodi: {
    kode_prodi: string
    nama: string
  }
  fakultas: {
    kode_fakultas: string
    nama: string
  }
  jalur?: Jalur
}

export type StudentScore = {
  semester: number
  label: string
  kode_tes: string
  nama: string
  nilai: string | null
  /** Komponen tes berskala TOEIC (null untuk tes lain atau data lama). */
  listening?: number | null
  reading?: number | null
  id_skor: number | null
  tersedia: boolean
  /** Nilai minimal aturan aktif (null = tanpa) dan apakah tercapai. */
  minimal?: string | null
  capai?: boolean | null
  /** Semua skor untuk semester ini (tes ke-2 hanya pada data lama). */
  percobaan?: {
    percobaan: number
    nilai: string
    listening?: number | null
    reading?: number | null
    id_skor: number
    dipakai: boolean
    tanggal_tes?: string | null
    /** Semester saat tes diambil (dihitung dari angkatan + tanggal). */
    semester_tes?: number | null
  }[]
}

export type TrendPoint = {
  semester: number
  label: string
  kode_tes: string
  nilai: string | null
}

/** Nilai satu kegiatan dibanding minimalnya (null = tanpa minimal). */
export type CekKegiatan = {
  semester: number
  kode_tes: string
  nilai: string
  minimal: string | null
  tercapai: boolean
}

export type RecommendationDetail = {
  semester_wajib: number[]
  /** Semester yang dinilai (dicentang); tidak ada di hasil lama. */
  kegiatan_dinilai?: number[]
  cek_kegiatan?: CekKegiatan[]
  semester_terisi: number[]
  semester_kosong: number[]
  nilai: Record<string, string>
  kode_tes_kelulusan: string
  ambang_kelulusan: string
  kategori: string | null
  nilai_akhir: string | null
  aturan_versi?: number
  simulasi?: boolean
}

export type ProfileData = {
  mahasiswa: StudentInfo
  jalur: {
    kode: Jalur
    label: string
  }
  skor: Record<string, StudentScore>
  semester: StudentScore[]
  nilai_semester: Record<string, string | null>
  s1: string | null
  s2: string | null
  s3: string | null
  s4: string | null
  s5: string | null
  rata_rata_s2_s3: string | null
  rata_rata_kelas_s2_s3: {
    n: number
    rata_rata: string | null
  }
  /** Peningkatan dari tes awal berskala sama dengan tes kelulusan. */
  peningkatan: Peningkatan | null
  kategori: string | null
  status_rekomendasi: string
  rincian_rekomendasi: RecommendationDetail
  kelulusan: {
    kode_tes: string
    batas_lulus: string
  }
  status_s5?: {
    status: StatusS5
    label: string
    semester_sekarang: number
    semester_mulai: number
    /** True jika sudah semester 5 ke atas. */
    boleh_tes: boolean
  }
  titik_tren: TrendPoint[]
}

export type Peningkatan = {
  dari_label: string
  dari_nama: string
  ke_label: string
  ke_nama: string
  nilai: string | null
}

export type TrendData = {
  mahasiswa: StudentInfo
  titik_tren: TrendPoint[]
  rata_rata_s2_s3: string | null
  peningkatan: Peningkatan | null
  kategori: string | null
  status_rekomendasi: string
}

export type AuditLog = {
  id_log: number
  aksi: string
  waktu: string
  detail: string
  admin: {
    id_admin: number
    username: string
  } | null
}

export type AuditResponse = {
  count: number
  page: number
  page_size: number
  total_pages: number
  results: AuditLog[]
}

export type ImportRow = {
  baris: number
  nim: string
  nama: string
  nilai: string | null
  valid: boolean
  status: string
  alasan: string | null
  /** NIM belum terdaftar; mahasiswa didaftarkan otomatis saat konfirmasi. */
  mahasiswa_baru: boolean
  keterangan: string | null
  tanggal_tes?: string | null
  semester_tes?: number | null
  /** Mis. tes sebelum semester 5 / melewati semester 14 (tidak memblokir). */
  peringatan?: string | null
}

export type ImportPreview = {
  token: string
  kode_tes: string
  jenis_tes: string
  percobaan: number
  nama_berkas: string
  kedaluwarsa_pada: string
  tanggal_tes?: string | null
  /** Jenis tes ini Public Test (tes kelulusan). */
  kelulusan?: boolean
  ringkasan: {
    total: number
    valid: number
    ditolak: number
    mahasiswa_baru: number
    s5_tanpa_tanggal?: number
    peringatan?: number
  }
  valid: number
  ditolak: number
  mahasiswa_baru: number
  baris: ImportRow[]
}

export type ImporSelStatus = 'BARU' | 'SAMA' | 'BERUBAH' | 'DITOLAK' | 'KOSONG'

/** Satu sel nilai (satu kolom S1-S4 atau Public Test) di pratinjau impor gabungan. */
export type ImporGabunganSel = {
  kolom: string
  kode_tes: string | null
  percobaan: number
  nilai: string | null
  nilai_lama: string | null
  status: ImporSelStatus
  alasan: string | null
  /** Dikirim saat konfirmasi untuk menyetujui sel BERUBAH. */
  kunci: string | null
  /** Hanya untuk Public Test. */
  tanggal_tes?: string | null
  semester_tes?: number | null
  peringatan?: string | null
  /** Komponen tes berskala TOEIC dari file dan di sistem (null = tidak ada). */
  listening?: number | null
  reading?: number | null
  listening_lama?: number | null
  reading_lama?: number | null
  /** Total di file bila berbeda dengan Listening + Reading (yang disimpan hitungan). */
  total_file?: string | null
  catatan_total?: string | null
  /** Total sama, nilai lama dilengkapi Listening/Reading otomatis. */
  lengkapi?: boolean
}

export type ImporGabunganRow = {
  baris: number
  /** Nama sheet asal (file laporan berisi beberapa sheet fakultas). */
  sheet?: string
  /** Kunci baris untuk koreksi NIM (sheet + nomor baris). */
  kunci_baris?: string
  /** NIM asli di file bila sudah dibetulkan admin. */
  nim_file?: string | null
  /** Prodi tertulis di file (hanya informasi). */
  prodi_file?: string | null
  /** Prodi menurut NIM (terdaftar atau dari kode prodi di NIM). */
  prodi_nim?: string | null
  nim: string
  nama: string
  valid: boolean
  alasan: string | null
  mahasiswa_baru: boolean
  keterangan: string | null
  sel: ImporGabunganSel[]
}

export type ImporGabunganPreview = {
  token: string
  mode: 'gabungan'
  nama_berkas: string
  kedaluwarsa_pada: string
  kolom: { kolom: string; judul: string; semester: number; percobaan: number }[]
  kolom_diabaikan: string[]
  tanggal_tes?: string | null
  ada_kolom_tanggal?: boolean
  /** File punya kolom Listening dan Reading. */
  ada_komponen?: boolean
  /** Sheet yang dibaca atau dilewati (bukan daftar skor). */
  sheet?: { nama: string; dibaca: boolean; baris: number; alasan: string | null }[]
  /** Semester yang dipakai untuk kolom "Total" (null = tidak dipilih). */
  kegiatan_total?: number | null
  /** Nama file/sheet menyebut kegiatan lain dari yang dipilih (peringatan). */
  peringatan_kegiatan?: string | null
  /** Koreksi NIM yang sudah diterapkan: kunci_baris -> NIM benar. */
  koreksi_nim?: Record<string, string>
  ringkasan: {
    total: number
    baris_ditolak: number
    mahasiswa_baru: number
    baru: number
    sama: number
    berubah: number
    ditolak: number
    /** Nilai Public Test baru yang belum punya tanggal tes. */
    s5_tanpa_tanggal?: number
    peringatan?: number
    /** Total 0 (komponen kosong) dianggap tidak hadir. */
    tidak_hadir?: number
    /** Baris yang NIM-nya dibetulkan admin. */
    nim_dikoreksi?: number
    /** Total di file berbeda dengan Listening + Reading (dipakai hitungan). */
    total_beda?: number
    /** Nilai lama (total sama) yang dilengkapi Listening/Reading. */
    lengkapi?: number
  }
  baris: ImporGabunganRow[]
}

export type ImportBatch = {
  id_batch: number
  peserta: Peserta
  /** Kosong untuk batch TOEFL dosen dan impor gabungan. */
  kode_tes: string | null
  /** GABUNGAN = satu file berisi beberapa kolom S1-S4 dan Public Test. */
  mode?: 'GABUNGAN' | 'PER_TES'
  jenis_tes: string
  nama_berkas: string
  waktu: string
  admin: {
    id_admin: number
    username: string
  }
  jumlah_valid: number
  jumlah_ditolak: number
  percobaan: number
  status: string
  jumlah_skor: number
  /** Nilai lama yang ditimpa (impor gabungan). */
  jumlah_diubah?: number
  /** Mahasiswa yang didaftarkan otomatis oleh batch ini. */
  jumlah_mahasiswa_baru?: number
}

export type BatchListResponse = {
  count: number
  results: ImportBatch[]
}

export type ManualScore = {
  id_skor: number
  nim: string
  nama: string
  kode_tes: string
  semester: number
  nilai: string
  listening?: number | null
  reading?: number | null
  percobaan: number
  dipakai: boolean
  id_batch: number | null
  sumber: string
  dibuat_pada: string
  tanggal_tes?: string | null
  semester_tes?: number | null
}

export type RuleCategory = {
  min: number
  maks: number
}

/**
 * Level capaian Public Test per jalur, dari terendah ke tertinggi.
 * Sama dengan LEVEL_JALUR di flex/services/rekomendasi_service.py.
 */
export const LEVEL_JALUR: Record<Jalur, readonly string[]> = {
  NON_FAI: ['Elementary', 'Intermediate', 'Upper Intermediate', 'Advanced', 'Expert'],
  FAI: [
    "Dha'if (Dasar)",
    'Maqbul (Diterima)',
    'Jayyid (Baik)',
    'Jayyid Jiddan (Baik Sekali)',
    'Mumtaz (Istimewa)',
  ],
}

export type RuleParameter = {
  kode_tes_kelulusan?: string
  nilai_min_kelulusan?: number
  /** Nilai minimal kegiatan S1-S4 per kode tes; null = tanpa minimal. */
  nilai_min_kegiatan?: Record<string, number | null>
  semester_wajib?: number[]
  kategori?: Record<string, RuleCategory>
  nama?: string
  /** Aturan dosen & tendik. */
  batas_lulus?: number
  target_persen?: number
  target_tahun?: number
  [key: string]: unknown
}

export type Rule = {
  versi: number
  tujuan: string
  parameter: RuleParameter
  /** Berlaku untuk angkatan ini ke atas; null untuk aturan dosen/tendik. */
  mulai_angkatan?: number | null
  berlaku_sejak: string
  dibuat_oleh: {
    id_admin: number
    username: string
  }
  aktif: boolean
}

export type RuleResponse = {
  /** Aturan untuk angkatan tahun ini; yang lain ada di versi (aktif). */
  aktif: Rule | null
  /** Pilihan "berlaku mulai angkatan"; yang terakhir = angkatan terbaru. */
  angkatan_pilihan?: number[]
  versi: Rule[]
  jalur?: Jalur | null
  /** Parameter bawaan bila jalur ini belum punya aturan aktif. */
  default?: RuleParameter
}

export type SaveRuleResponse = {
  detail: string
  aturan: Rule
}

export type CandidateResult = {
  nim: string
  nama: string
  angkatan: number
  prodi: {
    kode_prodi: string
    nama: string
  }
  s1: string | null
  s2: string | null
  s3: string | null
  s4: string | null
  s5: string | null
  status: string
  kategori: string | null
  rincian: RecommendationDetail
}

export type MinimalKegiatan = {
  semester: number
  kode_tes: string
  nama: string
  nilai_min: string
  nilai_maks: string
  minimal: string | null
  minimal_angkatan?: BatasAngkatan[]
}

export type CalculateResponse = {
  aturan: Rule | null
  parameter: RuleParameter
  filter: {
    prodi: string | null
    angkatan: string | null
  }
  kegiatan_dinilai: number[]
  /** Kegiatan wajib menurut aturan semua angkatan di lingkup ini. */
  kegiatan_wajib?: number[]
  /** False bila hanya sebagian kegiatan dicentang (hasil tidak disimpan). */
  aturan_lengkap: boolean
  minimal: MinimalKegiatan[]
  ringkasan: {
    total: number
    recommended: number
    not_recommended: number
    data_belum_lengkap: number
  }
  hasil: CandidateResult[]
}

export class ApiError extends Error {
  status: number
  payload: Record<string, unknown>

  constructor(
    message: string,
    status: number,
    payload: Record<string, unknown> = {},
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.payload = payload
  }
}

type RequestOptions = RequestInit & {
  redirectOnUnauthorized?: boolean
}

function readCookie(name: string): string | null {
  const prefix = `${name}=`
  const cookie = document.cookie
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix))

  return cookie ? decodeURIComponent(cookie.slice(prefix.length)) : null
}

function isMutation(method: string): boolean {
  return !['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase())
}

async function ensureCsrfToken(): Promise<string> {
  const existing = readCookie(CSRF_COOKIE)
  if (existing) {
    return existing
  }

  const response = await fetch(`${API_BASE}/auth/login`, {
    credentials: 'include',
    headers: { Accept: 'application/json' },
  })

  const tokenFromCookie = readCookie(CSRF_COOKIE)
  if (tokenFromCookie) {
    return tokenFromCookie
  }

  if (response.ok) {
    const data = (await response.json()) as { csrfToken?: string }
    if (data.csrfToken) {
      return data.csrfToken
    }
  }

  throw new ApiError('Sesi keamanan tidak tersedia. Muat ulang halaman.', 0)
}

async function parseError(response: Response): Promise<ApiError> {
  let payload: Record<string, unknown> = {}

  try {
    const data: unknown = await response.json()
    if (data && typeof data === 'object') {
      payload = data as Record<string, unknown>
    }
  } catch {
    payload = {}
  }

  const detail =
    typeof payload.detail === 'string'
      ? payload.detail
      : `Permintaan gagal (HTTP ${response.status}).`

  return new ApiError(detail, response.status, payload)
}

async function execute(
  path: string,
  options: RequestOptions = {},
): Promise<Response> {
  const method = (options.method ?? 'GET').toUpperCase()
  const headers = new Headers(options.headers)

  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json')
  }

  if (
    options.body &&
    !(options.body instanceof FormData) &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json')
  }

  if (isMutation(method)) {
    headers.set('X-CSRFToken', await ensureCsrfToken())
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    method,
    headers,
    credentials: 'include',
  })

  if (
    response.status === 401 &&
    options.redirectOnUnauthorized !== false &&
    !path.startsWith('/auth/login') &&
    window.location.pathname !== '/'
  ) {
    window.location.assign('/')
  }

  return response
}

async function request<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const response = await execute(path, options)
  if (!response.ok) {
    throw await parseError(response)
  }

  if (response.status === 204) {
    return undefined as T
  }

  return (await response.json()) as T
}

function withQuery(
  path: string,
  params: Record<string, string | number | null | undefined>,
): string {
  const search = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => {
    if (value !== null && value !== undefined && value !== '') {
      search.set(key, String(value))
    }
  })
  const query = search.toString()
  return query ? `${path}?${query}` : path
}

function filenameFromResponse(response: Response, fallback: string): string {
  const disposition = response.headers.get('Content-Disposition') ?? ''
  const match = /filename\*?=(?:UTF-8''|")?([^";]+)/i.exec(disposition)
  return match ? decodeURIComponent(match[1].replace(/"/g, '')) : fallback
}

async function downloadFile(
  path: string,
  options: RequestOptions,
  fallbackName: string,
): Promise<string> {
  const response = await execute(path, options)
  if (!response.ok) {
    throw await parseError(response)
  }

  const blob = await response.blob()
  const filename = filenameFromResponse(response, fallbackName)
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
  return filename
}

async function fetchFile(
  path: string,
  options: RequestOptions,
  fallbackName: string,
): Promise<{ blob: Blob; filename: string }> {
  const response = await execute(path, options)
  if (!response.ok) {
    throw await parseError(response)
  }
  return {
    blob: await response.blob(),
    filename: filenameFromResponse(response, fallbackName),
  }
}

export type JenisPdf =
  | 'rekap'
  | 'profil'
  | 'kandidat'
  | 'audit'
  | 'dosen'
  | 'tendik'

function jsonBody(value: unknown): string {
  return JSON.stringify(value)
}

export const api = {
  login(username: string, password: string) {
    return request<LoginResponse>('/auth/login', {
      method: 'POST',
      body: jsonBody({ username, password }),
    })
  },

  me() {
    return request<MeResponse>('/auth/me', {
      redirectOnUnauthorized: false,
    })
  },

  logout() {
    return request<{ detail: string }>('/auth/logout', {
      method: 'POST',
    })
  },

  getReferences() {
    return request<ReferenceData>('/referensi')
  },

  getDashboard(params: {
    tingkat?: string
    kode?: string
    angkatan?: string | number
    kode_tes?: string
    jalur?: Jalur
  }) {
    return request<DashboardData>(withQuery('/dashboard', params))
  },

  getTerbaikKegiatan(params: {
    tingkat?: string
    kode?: string
    angkatan?: string | number
    kode_tes?: string
    jalur?: Jalur
  }) {
    return request<TerbaikKegiatanData>(
      withQuery('/dashboard/terbaik', params),
    )
  },

  getMahasiswaProdi(params: { kode: string; angkatan?: string | number }) {
    return request<MahasiswaProdiData>(
      withQuery('/dashboard/mahasiswa', params),
    )
  },

  getComparison(params: {
    dimensi?: string
    angkatan?: string | number
    kode_fakultas?: string
    kode_tes?: string
  }) {
    return request<ComparisonData>(withQuery('/perbandingan', params))
  },

  async searchStudents(query: string) {
    const response = await request<StudentSearchResponse>(
      withQuery('/mahasiswa', { q: query }),
    )
    return response.results
  },

  getStudent(nim: string) {
    return request<ProfileData>(`/mahasiswa/${encodeURIComponent(nim)}`)
  },

  getTrend(nim: string) {
    return request<TrendData>(
      `/mahasiswa/${encodeURIComponent(nim)}/tren`,
    )
  },

  sendChatMessage(
    message: string,
    history: {
      role: 'user' | 'assistant'
      content: string
    }[],
  ) {
    return request<ChatResponse>('/chat', {
      method: 'POST',
      body: jsonBody({ message, history }),
    })
  },

  getAudit(params: {
    q?: string
    aksi?: string
    dari?: string
    sampai?: string
    page?: number
    page_size?: number
  }) {
    return request<AuditResponse>(withQuery('/audit', params))
  },

  previewImport(
    file: File,
    kodeTes: string,
    percobaan = 1,
    tanggalTes = '',
  ) {
    const formData = new FormData()
    formData.append('file', file)
    formData.append('kode_tes', kodeTes)
    formData.append('percobaan', String(percobaan))
    if (tanggalTes) formData.append('tanggal_tes', tanggalTes)
    return request<ImportPreview>('/impor/pratinjau', {
      method: 'POST',
      body: formData,
    })
  },

  confirmImport(token: string) {
    return request<{
      batch: ImportBatch
      ringkasan: {
        total: number
        valid: number
        ditolak: number
        mahasiswa_baru: number
      }
    }>(`/impor/${encodeURIComponent(token)}/konfirmasi`, {
      method: 'POST',
    })
  },

  cancelPreview(token: string) {
    return request<{ detail: string }>(
      `/impor/${encodeURIComponent(token)}`,
      { method: 'DELETE' },
    )
  },

  getBatches(peserta: Peserta = 'MAHASISWA') {
    return request<BatchListResponse>(withQuery('/batch', { peserta }))
  },

  previewImportGabungan(file: File, tanggalTes = '', kegiatanTotal = '') {
    const formData = new FormData()
    formData.append('file', file)
    if (tanggalTes) formData.append('tanggal_tes', tanggalTes)
    if (kegiatanTotal) formData.append('kegiatan_total', kegiatanTotal)
    return request<ImporGabunganPreview>('/impor/gabungan/pratinjau', {
      method: 'POST',
      body: formData,
    })
  },

  /** Betulkan NIM salah ketik di pratinjau (NIM kosong = batalkan koreksi). */
  koreksiImportGabungan(token: string, koreksi: Record<string, string>) {
    return request<ImporGabunganPreview>(
      `/impor/gabungan/${encodeURIComponent(token)}/koreksi`,
      { method: 'POST', body: jsonBody({ koreksi }) },
    )
  },

  confirmImportGabungan(token: string, terapkan: string[]) {
    return request<{
      batch: ImportBatch
      ringkasan: {
        disimpan: number
        diubah: number
        dilengkapi?: number
        mahasiswa_baru: number
        ditolak: number
        baris_ditolak: number
      }
    }>(`/impor/gabungan/${encodeURIComponent(token)}/konfirmasi`, {
      method: 'POST',
      body: jsonBody({ terapkan }),
    })
  },

  downloadTemplateGabungan() {
    return downloadFile(
      '/impor/gabungan/template',
      {},
      'template_impor_gabungan_s1_s5.xlsx',
    )
  },

  cancelBatch(idBatch: number) {
    return request<{
      batch: ImportBatch
      skor_dihapus: number
      nilai_dikembalikan?: number
      perubahan_dilewati?: number
      mahasiswa_dihapus?: number
    }>(`/batch/${idBatch}/batal`, { method: 'POST' })
  },

  /** Tes ber-komponen: kirim listening + reading (nilai dihitung server). */
  createScore(data: {
    nim: string
    kode_tes: string
    nilai?: string | number
    listening?: string | number
    reading?: string | number
    percobaan?: number
    tanggal_tes?: string
  }) {
    return request<ManualScore>('/skor', {
      method: 'POST',
      body: jsonBody(data),
    })
  },

  updateScore(
    idSkor: number,
    data: {
      nilai?: string | number
      listening?: string | number
      reading?: string | number
      tanggal_tes?: string
    },
  ) {
    return request<ManualScore>(`/skor/${idSkor}`, {
      method: 'PUT',
      body: jsonBody(data),
    })
  },

  getRules(tujuan = 'KELULUSAN_FLEX') {
    return request<RuleResponse>(
      withQuery('/aturan', { tujuan }),
    )
  },

  /** mulaiAngkatan: hanya aturan mahasiswa; aturan angkatan lain tetap aktif. */
  saveRule(tujuan: string, parameter: RuleParameter, mulaiAngkatan?: number) {
    return request<SaveRuleResponse>(
      `/aturan/${encodeURIComponent(tujuan)}`,
      {
        method: 'PUT',
        body: jsonBody(
          mulaiAngkatan === undefined
            ? parameter
            : { parameter, mulai_angkatan: mulaiAngkatan },
        ),
      },
    )
  },

  calculate(params: {
    tujuan?: string
    jalur?: Jalur
    kode_fakultas?: string
    prodi?: string
    angkatan?: string | number
    /** Semester yang dinilai; kosong = aturan lengkap. */
    kegiatan?: number[]
    parameter?: RuleParameter
  }) {
    return request<CalculateResponse>('/rekomendasi/hitung', {
      method: 'POST',
      body: jsonBody(params),
    })
  },

  /** PDF untuk pratinjau: tidak dicatat di log audit sampai diunduh. */
  previewPdf(jenis: JenisPdf, filters: Record<string, unknown>) {
    return fetchFile(
      '/rekap/pdf',
      {
        method: 'POST',
        body: jsonBody({ jenis, filters, pratinjau: true }),
      },
      `rekap_${jenis}.pdf`,
    )
  },

  logPdfExport(
    jenis: JenisPdf,
    filters: Record<string, unknown>,
    filename: string,
  ) {
    return request<{ detail: string }>('/rekap/pdf/catat', {
      method: 'POST',
      body: jsonBody({ jenis, filters, filename }),
    })
  },

  getDosenList(params: {
    q?: string
    kode_fakultas?: string
    kode_prodi?: string
    page?: number
    page_size?: number
  }) {
    return request<DosenListResponse>(withQuery('/dosen', params))
  },

  getDosen(nidn: string) {
    return request<DosenItem>(`/dosen/${encodeURIComponent(nidn)}`)
  },

  getDosenDashboard(kodeFakultas?: string, kodeProdi?: string) {
    return request<DosenDashboardData>(
      withQuery('/dosen/dashboard', {
        kode_fakultas: kodeFakultas,
        kode_prodi: kodeProdi,
      }),
    )
  },

  createToeflScore(data: ToeflScoreInput) {
    return request<DosenItem & { id_skor: number; dosen_baru: boolean }>(
      '/dosen/skor',
      { method: 'POST', body: jsonBody(data) },
    )
  },

  updateToeflScore(idSkor: number, data: Omit<ToeflScoreInput, 'nidn'>) {
    return request<DosenItem & { id_skor: number }>(`/dosen/skor/${idSkor}`, {
      method: 'PUT',
      body: jsonBody(data),
    })
  },

  previewDosenImport(file: File) {
    const formData = new FormData()
    formData.append('file', file)
    return request<DosenImportPreview>('/dosen/impor/pratinjau', {
      method: 'POST',
      body: formData,
    })
  },

  confirmDosenImport(token: string) {
    return request<{
      batch: ImportBatch
      ringkasan: DosenImportPreview['ringkasan']
    }>(`/dosen/impor/${encodeURIComponent(token)}/konfirmasi`, {
      method: 'POST',
    })
  },

  downloadDosenTemplate() {
    return downloadFile(
      '/dosen/impor/template',
      {},
      'template_impor_toefl_dosen.xlsx',
    )
  },

  getTendikList(params: {
    q?: string
    unit?: number | string
    page?: number
    page_size?: number
  }) {
    return request<TendikListResponse>(withQuery('/tendik', params))
  },

  getTendik(nip: string) {
    return request<TendikItem>(`/tendik/${encodeURIComponent(nip)}`)
  },

  getTendikDashboard(idUnit?: number) {
    return request<TendikDashboardData>(
      withQuery('/tendik/dashboard', { unit: idUnit }),
    )
  },

  createOfficeScore(data: OfficeScoreInput) {
    return request<
      TendikItem & { id_skor: number; tendik_baru: boolean; unit_baru: boolean }
    >('/tendik/skor', { method: 'POST', body: jsonBody(data) })
  },

  updateOfficeScore(idSkor: number, data: Omit<OfficeScoreInput, 'nip'>) {
    return request<TendikItem & { id_skor: number }>(`/tendik/skor/${idSkor}`, {
      method: 'PUT',
      body: jsonBody(data),
    })
  },

  previewTendikImport(file: File) {
    const formData = new FormData()
    formData.append('file', file)
    return request<TendikImportPreview>('/tendik/impor/pratinjau', {
      method: 'POST',
      body: formData,
    })
  },

  confirmTendikImport(token: string) {
    return request<{
      batch: ImportBatch
      ringkasan: TendikImportPreview['ringkasan']
    }>(`/tendik/impor/${encodeURIComponent(token)}/konfirmasi`, {
      method: 'POST',
    })
  },

  downloadTendikTemplate() {
    return downloadFile(
      '/tendik/impor/template',
      {},
      'template_impor_office_communication.xlsx',
    )
  },

  downloadTemplate(kodeTes: string) {
    return downloadFile(
      withQuery('/impor/template', { kode_tes: kodeTes }),
      {},
      `template_impor_${kodeTes.toLowerCase()}.xlsx`,
    )
  },
}

/** Alamat halaman profil (Cari Mahasiswa) untuk satu NIM. */
export function profilMahasiswaUrl(nim: string): string {
  return `/cari-mahasiswa?nim=${encodeURIComponent(nim)}`
}

export function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    return error.message
  }
  if (error instanceof Error) {
    return error.message
  }
  return 'Terjadi kesalahan. Silakan coba lagi.'
}
