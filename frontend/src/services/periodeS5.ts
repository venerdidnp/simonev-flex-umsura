import type { PeriodeS5, StatusS5 } from './api'

/** Default sama dengan backend (config/settings.py), dipakai sebelum referensi termuat. */
export const PERIODE_S5_DEFAULT: PeriodeS5 = {
  semester_mulai: 5,
  semester_maks: 14,
  bulan_mulai_ganjil: 9,
  bulan_mulai_genap: 3,
}

/** Tanggal hari ini (zona lokal) dalam format YYYY-MM-DD. */
export function todayIso(): string {
  const now = new Date()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}

/**
 * Semester ke-berapa mahasiswa angkatan ini pada tanggal (YYYY-MM-DD).
 * Rumus sama dengan flex/services/periode_service.semester_pada.
 */
export function semesterPada(
  angkatan: number,
  tanggal: string,
  periode: PeriodeS5 = PERIODE_S5_DEFAULT,
): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(tanggal)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  let tahunAkademik = year - 1
  let urutan = 1
  if (month >= periode.bulan_mulai_ganjil) {
    tahunAkademik = year
  } else if (month >= periode.bulan_mulai_genap) {
    urutan = 2
  }
  return (tahunAkademik - angkatan) * 2 + urutan
}

/** Peringatan jika tes S5 diambil di luar semester 5-14 (tidak memblokir). */
export function peringatanSemester(
  semester: number,
  periode: PeriodeS5 = PERIODE_S5_DEFAULT,
): string | null {
  if (semester < 1) return 'Tanggal tes sebelum mahasiswa masuk'
  if (semester < periode.semester_mulai) {
    return `Tes di semester ${semester}, sebelum semester ${periode.semester_mulai}`
  }
  if (semester > periode.semester_maks) {
    return `Tes di semester ${semester}, melewati batas semester ${periode.semester_maks}`
  }
  return null
}

/** 2028-03-15 -> 15 Mar 2028 */
export function formatTanggal(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(`${value}T00:00:00`)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

export const STATUS_S5_TONE: Record<StatusS5, 'ok' | 'warn' | 'bad' | 'muted'> = {
  BELUM_WAKTUNYA: 'muted',
  BELUM_TES: 'warn',
  LULUS: 'ok',
  PERLU_TES_ULANG: 'warn',
  PENDAMPINGAN: 'bad',
  MELEWATI_BATAS: 'bad',
}
