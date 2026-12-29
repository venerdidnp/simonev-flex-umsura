import type { BatasAngkatan, JenisTes, Rule } from './api'

/**
 * Aturan kelulusan berlaku per angkatan: aturan dengan mulai_angkatan terbesar
 * yang tidak melebihi angkatan mahasiswa. Sama dengan AturanJalur di
 * flex/services/rekomendasi_service.py.
 */

/** "≥ 440", atau "≥ 440 (2025–2026), ≥ 500 (2027)" bila berbeda per angkatan. */
export function teksBatas(
  daftar: BatasAngkatan[] | undefined,
  tunggal: string | null | undefined,
  format: (nilai: string) => string,
): string {
  const teks = (nilai: string | null | undefined) =>
    nilai === null || nilai === undefined ? 'tanpa minimal' : `≥ ${format(nilai)}`
  if (!daftar || daftar.length <= 1) return teks(daftar?.[0]?.minimal ?? tunggal)
  return daftar
    .map((item) => `${teks(item.minimal)} (${item.angkatan})`)
    .join(', ')
}

/** Nilai minimal satu tes untuk angkatan pada NIM (4 digit pertama). */
export function minimalUntukNim(
  jenis: JenisTes | null | undefined,
  nim: string | null | undefined,
): string | null {
  const daftar = jenis?.minimal_angkatan
  const angkatan = Number((nim ?? '').trim().slice(0, 4))
  if (!daftar || daftar.length === 0 || !(angkatan >= 1000)) {
    return jenis?.minimal ?? null
  }
  const berlaku = daftar.filter((item) => item.mulai_angkatan <= angkatan)
  return (berlaku[berlaku.length - 1] ?? daftar[0]).minimal
}

/** Label angkatan tiap aturan aktif: "2025–2026", "2027", "2027 ke atas". */
export function labelMulai(mulai: number, semuaMulai: number[]): string {
  const berikut = semuaMulai
    .filter((item) => item > mulai)
    .sort((first, second) => first - second)[0]
  if (berikut === undefined) return `${mulai} ke atas`
  return berikut - 1 === mulai ? String(mulai) : `${mulai}–${berikut - 1}`
}

/** Aturan aktif, urut dari angkatan mulai paling awal. */
export function aturanAktif(versi: Rule[]): Rule[] {
  return versi
    .filter((item) => item.aktif && item.mulai_angkatan != null)
    .sort(
      (first, second) =>
        (first.mulai_angkatan ?? 0) - (second.mulai_angkatan ?? 0),
    )
}

/** Aturan aktif yang berlaku untuk satu angkatan. */
export function aturanUntuk(versi: Rule[], angkatan: number): Rule | null {
  const berlaku = aturanAktif(versi).filter(
    (item) => (item.mulai_angkatan ?? 0) <= angkatan,
  )
  return berlaku[berlaku.length - 1] ?? null
}
