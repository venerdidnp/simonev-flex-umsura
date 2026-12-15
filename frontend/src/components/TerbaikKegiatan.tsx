import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import chevronDownIcon from '../assets/icons/chevron-down.svg'
import printIcon from '../assets/icons/print.svg'
import styles from '../pages/DashboardPage.module.css'
import {
  KODE_SEMUA_KEGIATAN,
  api,
  getErrorMessage,
  profilMahasiswaUrl,
} from '../services/api'
import type { Jalur, TerbaikKegiatanData } from '../services/api'

type TerbaikKegiatanProps = {
  tingkat: 'universitas' | 'fakultas' | 'prodi'
  kode: string | null
  scopeLabel: string
  angkatan: string
  jalur: Jalur
  isExporting: boolean
  /** Ekspor PDF N terbaik (sama dengan daftar di panel: 20/10/5). */
  onExport: (kodeTes: string, teratas: number) => void
}

type Loaded = {
  key: string
  data: TerbaikKegiatanData | null
  error: string
}

function formatNilai(value: string) {
  const number = Number(value)
  return Number.isFinite(number)
    ? number.toLocaleString('id-ID', { maximumFractionDigits: 2 })
    : value
}

/** 'S1 • Mapping', tetapi 'TOEIC Public Test' (label sudah ada di nama). */
function judulTes(label: string, nama: string, pemisah = ' '): string {
  return nama.toLowerCase().includes(label.toLowerCase())
    ? nama
    : `${label}${pemisah}${nama}`
}

/**
 * Peringkat per kegiatan (tes satu semester): muncul begitu nilai tes itu
 * diimpor, tanpa menunggu Public Test atau status RECOMMENDED.
 */
function TerbaikKegiatan({
  tingkat,
  kode,
  scopeLabel,
  angkatan,
  jalur,
  isExporting,
  onExport,
}: TerbaikKegiatanProps) {
  // '' berarti otomatis: tes semester terakhir yang sudah punya nilai.
  const [kodeTes, setKodeTes] = useState('')
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const requestKey = [tingkat, kode, angkatan, jalur, kodeTes].join('|')

  useEffect(() => {
    let active = true
    api
      .getTerbaikKegiatan({
        tingkat,
        kode: kode ?? undefined,
        angkatan: angkatan || undefined,
        jalur,
        kode_tes: kodeTes || undefined,
      })
      .then((data) => {
        if (active) setLoaded({ key: requestKey, data, error: '' })
      })
      .catch((loadError: unknown) => {
        if (active) {
          setLoaded({
            key: requestKey,
            data: null,
            error: getErrorMessage(loadError),
          })
        }
      })
    return () => {
      active = false
    }
  }, [angkatan, jalur, kode, kodeTes, requestKey, tingkat])

  const isLoading = loaded?.key !== requestKey
  const data = loaded?.data ?? null
  const dipilih = data?.dipilih ?? null
  const semua = dipilih?.kode_tes === KODE_SEMUA_KEGIATAN
  const judulDipilih = dipilih
    ? semua
      ? dipilih.nama
      : judulTes(dipilih.label, dipilih.nama)
    : ''
  const selected = kodeTes || dipilih?.kode_tes || ''
  const shown = data ? Math.min(data.total, data.jumlah_maks) : 0
  const jenisTes = data?.jenis_tes ?? []
  const rentangSemua =
    jenisTes.length > 0
      ? `${jenisTes[0].label}–${jenisTes[jenisTes.length - 1].label}`
      : ''

  return (
    <section className={`${styles.card} ${styles.cands}`}>
      <div className={styles.row}>
        <div>
          <h2 className={styles.h2}>Terbaik per Kegiatan</h2>
          <p className={styles.muted}>
            {isLoading && !data
              ? 'Memuat peringkat...'
              : semua
                ? `Menampilkan ${shown} dari ${data?.total ?? 0} mahasiswa dengan nilai lengkap ${rentangSemua} di ${scopeLabel}. Diurutkan dari rata-rata persentase skala tiap tes (metode sementara).`
                : dipilih
                  ? `Menampilkan ${shown} dari ${data?.total ?? 0} mahasiswa yang sudah mengikuti ${judulDipilih} di ${scopeLabel}, diurutkan dari nilai tertinggi. Tidak menunggu Public Test.`
                  : 'Belum ada jenis tes untuk jalur ini.'}
          </p>
        </div>
        <span className={`${styles.chip} ${styles.chipOk}`}>
          {data?.jumlah_maks ?? '—'} Terbaik • {dipilih?.label ?? '—'}
        </span>
      </div>

      <div className={styles.kegiatanBar}>
        <div className={styles.selw}>
          <select
            aria-label="Pilih kegiatan"
            value={selected}
            onChange={(event) => setKodeTes(event.target.value)}
            disabled={!data}
          >
            {jenisTes.map((jenis) => (
              <option key={jenis.kode_tes} value={jenis.kode_tes}>
                {judulTes(jenis.label, jenis.nama, ' • ')} ({jenis.n} nilai)
              </option>
            ))}
            {jenisTes.length > 0 && (
              <option value={KODE_SEMUA_KEGIATAN}>
                Semua kegiatan ({rentangSemua})
              </option>
            )}
          </select>
          <img
            className={styles.sel}
            src={chevronDownIcon}
            alt=""
            aria-hidden="true"
          />
        </div>
        <button
          type="button"
          className={styles.pillbtn}
          onClick={() => selected && data && onExport(selected, data.jumlah_maks)}
          disabled={!selected || !data || isExporting}
        >
          <img src={printIcon} alt="" aria-hidden="true" />
          {isExporting
            ? 'Menyiapkan...'
            : `Ekspor PDF ${data?.jumlah_maks ?? ''} Terbaik ${semua ? 'Semua' : dipilih?.label ?? ''}`}
        </button>
      </div>

      {loaded?.error && loaded.key === requestKey ? (
        <p className={styles.state} role="alert">
          {loaded.error}
        </p>
      ) : (
        <div
          className={`${styles.candList} ${isLoading ? styles.dim : ''}`}
          tabIndex={0}
          aria-label="Daftar peringkat per kegiatan"
          aria-busy={isLoading}
        >
          {data && data.hasil.length === 0 ? (
            <p className={styles.state}>
              {semua
                ? `Belum ada mahasiswa dengan nilai lengkap ${rentangSemua} pada lingkup ini.`
                : `Belum ada nilai ${judulDipilih} pada lingkup ini.`}
            </p>
          ) : (
            data?.hasil.map((item) => (
              <Link
                key={item.nim}
                to={profilMahasiswaUrl(item.nim)}
                className={`${styles.cand} ${styles.candLink}`}
                title="Lihat profil mahasiswa"
              >
                <div className={styles.candL}>
                  <span
                    className={`${styles.rank} ${
                      item.peringkat <= 3 ? styles.rankTop : ''
                    }`}
                  >
                    #{item.peringkat}
                  </span>
                  <div className={styles.candInfo}>
                    <b>
                      {item.nama}{' '}
                      <span className={styles.cap}>• {item.nim}</span>
                    </b>
                    <span className={styles.cap}>
                      {item.prodi.nama} • Angkatan {item.angkatan}
                    </span>
                    {semua && item.rincian && (
                      <span className={styles.cap}>
                        {item.rincian
                          .map((tes) => `${tes.label} ${formatNilai(tes.nilai)}`)
                          .join(' • ')}
                      </span>
                    )}
                  </div>
                </div>
                <div className={styles.candR}>
                  <span
                    className={styles.dpill}
                    title={semua ? dipilih?.metode : undefined}
                  >
                    {semua
                      ? `Rata-rata skala: ${formatNilai(item.nilai)}%`
                      : `${dipilih?.label}: ${formatNilai(item.nilai)}`}
                  </span>
                  {item.percobaan > 1 && (
                    <span className={styles.recBadge}>
                      Tes ke-{item.percobaan}
                    </span>
                  )}
                </div>
              </Link>
            ))
          )}
        </div>
      )}
    </section>
  )
}

export default TerbaikKegiatan
