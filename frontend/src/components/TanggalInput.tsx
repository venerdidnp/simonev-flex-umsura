import { useRef, useState } from 'react'
import type { Ref } from 'react'

import styles from './TanggalInput.module.css'

/** '2026-12-19' → '19/12/2026'; selain tanggal ISO → ''. */
function keTeks(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  return match ? `${match[3]}/${match[2]}/${match[1]}` : ''
}

/** '19/12/2026' → '2026-12-19'; tanggal tidak lengkap/tidak ada → null. */
function keIso(teks: string): string | null {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(teks)
  if (!match) return null
  const [, hari, bulan, tahun] = match
  const tanggal = new Date(Date.UTC(Number(tahun), Number(bulan) - 1, Number(hari)))
  if (
    tanggal.getUTCFullYear() !== Number(tahun) ||
    tanggal.getUTCMonth() !== Number(bulan) - 1 ||
    tanggal.getUTCDate() !== Number(hari)
  ) {
    return null
  }
  return `${tahun}-${bulan}-${hari}`
}

/** Sisipkan garis miring otomatis: '19122026' → '19/12/2026'. */
function rapikan(teks: string): string {
  const angka = teks.replace(/\D/g, '').slice(0, 8)
  if (angka.length <= 2) return angka
  if (angka.length <= 4) return `${angka.slice(0, 2)}/${angka.slice(2)}`
  return `${angka.slice(0, 2)}/${angka.slice(2, 4)}/${angka.slice(4)}`
}

/**
 * Isian tanggal berformat Indonesia (hh/bb/tttt), apa pun bahasa browsernya.
 * Nilai keluar-masuk tetap ISO ('yyyy-mm-dd' atau '') seperti input date biasa.
 * Tombol kalender membuka pemilih tanggal bawaan browser.
 */
function TanggalInput({
  id,
  value,
  onChange,
  min,
  max,
  inputRef,
  'aria-describedby': describedBy,
}: {
  id: string
  value: string
  onChange: (value: string) => void
  min?: string
  max?: string
  inputRef?: Ref<HTMLInputElement>
  'aria-describedby'?: string
}) {
  const [teks, setTeks] = useState(() => keTeks(value))
  const [nilaiTerakhir, setNilaiTerakhir] = useState(value)
  const pickerRef = useRef<HTMLInputElement>(null)

  // Nilai diubah dari luar (mis. form dikosongkan): samakan teksnya.
  if (value !== nilaiTerakhir) {
    setNilaiTerakhir(value)
    if (keIso(teks) !== value) setTeks(keTeks(value))
  }

  const iso = keIso(teks)
  const diLuarRentang =
    iso !== null && ((min && iso < min) || (max && iso > max))
  const tidakSah = (teks.length === 10 && iso === null) || Boolean(diLuarRentang)

  const ubahTeks = (masukan: string) => {
    const baru = rapikan(masukan)
    setTeks(baru)
    if (baru === '') {
      onChange('')
      return
    }
    const hasil = keIso(baru)
    if (hasil !== null) onChange(hasil)
  }

  const bukaKalender = () => {
    const picker = pickerRef.current
    if (!picker) return
    try {
      picker.showPicker()
    } catch {
      picker.focus()
      picker.click()
    }
  }

  return (
    <span className={styles.wrap}>
      <input
        ref={inputRef}
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="hh/bb/tttt"
        maxLength={10}
        value={teks}
        aria-describedby={describedBy}
        aria-invalid={tidakSah || undefined}
        title={
          tidakSah
            ? diLuarRentang
              ? 'Tanggal di luar rentang yang diizinkan'
              : 'Tanggal tidak ada di kalender'
            : 'Format hari/bulan/tahun, mis. 19/12/2026'
        }
        onChange={(event) => ubahTeks(event.target.value)}
        onBlur={() => {
          // Teks setengah jadi dikembalikan ke nilai terakhir yang sah.
          if (teks !== '' && keIso(teks) === null) setTeks(keTeks(value))
        }}
      />
      <button
        type="button"
        className={styles.kal}
        aria-label="Pilih dari kalender"
        title="Pilih dari kalender"
        onClick={bukaKalender}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3.5" y="5" width="17" height="15" rx="2.5" />
          <path d="M3.5 10h17M8 3v4M16 3v4" />
        </svg>
      </button>
      <input
        ref={pickerRef}
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        className={styles.picker}
        value={value}
        min={min}
        max={max}
        onChange={(event) => {
          setTeks(keTeks(event.target.value))
          onChange(event.target.value)
        }}
      />
    </span>
  )
}

export default TanggalInput
