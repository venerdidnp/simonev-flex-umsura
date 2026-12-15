/**
 * Saklar fitur.
 *
 * Dosen & Tendik disembunyikan sementara (fokus Mahasiswa dulu): data dosen
 * belum lengkap (belum ada NIDN/NIP dan prodi). Kode, aturan, dan data di
 * backend tetap utuh; ubah ke true untuk memunculkan lagi menu Dosen/Tendik,
 * pilihan peserta di Dashboard, dan aturan Dosen/Tendik.
 */
export const TAMPILKAN_DOSEN_TENDIK = false

/**
 * Impor "Per jenis tes" disembunyikan: cukup satu cara impor (laporan Pusat
 * Bahasa, kolom Total, satu file per kegiatan). Ubah ke true untuk
 * memunculkan lagi pilihan Mode Impor.
 */
export const TAMPILKAN_IMPOR_PER_TES = false

/**
 * Pilihan "Standar" simulasi (mis. Public Test >= 500) di halaman Kandidat
 * disembunyikan: standar resmi diatur di halaman Aturan Kelulusan.
 */
export const TAMPILKAN_SIMULASI_STANDAR = false
