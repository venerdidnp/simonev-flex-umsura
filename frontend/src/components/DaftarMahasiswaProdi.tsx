import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import styles from '../pages/DashboardPage.module.css'
import { api, getErrorMessage, profilMahasiswaUrl } from '../services/api'
import type { MahasiswaProdiData } from '../services/api'

type Loaded = { key: string; data: MahasiswaProdiData | null; error: string }

function formatAngka(value: string, digit: number): string {
  return Number(value).toLocaleString('id-ID', { maximumFractionDigits: digit })
}

/** Semua mahasiswa satu prodi, dari rata-rata tertinggi ke terendah. */
function DaftarMahasiswaProdi({
  kode,
  nama,
  angkatan,
}: {
  kode: string
  nama: string
  angkatan: string
}) {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const requestKey = `${kode}|${angkatan}`

  useEffect(() => {
    let active = true
    api
      .getMahasiswaProdi({ kode, angkatan: angkatan || undefined })
      .then((data) => {
        if (active) setLoaded({ key: requestKey, data, error: '' })
      })
      .catch((error: unknown) => {
        if (active) {
          setLoaded({ key: requestKey, data: null, error: getErrorMessage(error) })
        }
      })
    return () => {
      active = false
    }
  }, [angkatan, kode, requestKey])

  const current = loaded?.key === requestKey ? loaded : null
  const hasil = current?.data?.hasil ?? []
  // Selama tiap mahasiswa baru punya satu nilai, tampilkan nilai aslinya.
  const pakaiRata = hasil.some((item) => item.rincian.length > 1)

  return (
    <section className={`${styles.card} ${styles.cands}`}>
      <div className={styles.row}>
        <div>
          <h2 className={styles.h2}>Mahasiswa {nama}</h2>
          <p className={styles.muted}>
            {pakaiRata
              ? 'Urut rata-rata tertinggi • 100% = tepat nilai minimal'
              : 'Urut nilai tertinggi'}
          </p>
        </div>
        <span className={styles.chip}>
          {current?.data ? `${current.data.total} mahasiswa` : '—'}
        </span>
      </div>
      {!current ? (
        <p className={styles.state}>Memuat daftar mahasiswa...</p>
      ) : current.error ? (
        <p className={styles.state} role="alert">
          {current.error}
        </p>
      ) : hasil.length === 0 ? (
        <p className={styles.state}>Belum ada mahasiswa pada filter ini.</p>
      ) : (
        <div
          className={`${styles.candList} ${styles.candListTinggi}`}
          tabIndex={0}
          role="region"
          aria-label={`Daftar mahasiswa ${nama}`}
        >
          {hasil.map((item) => {
            const rincian = item.rincian
              .map((tes) => `${tes.label} ${formatAngka(tes.nilai, 2)}`)
              .join(' • ')
            return (
              <Link
                key={item.nim}
                to={profilMahasiswaUrl(item.nim)}
                className={`${styles.cand} ${styles.candLink}`}
                title="Lihat profil mahasiswa"
              >
                <div className={styles.candL}>
                  <span
                    className={`${styles.rank} ${
                      item.peringkat !== null && item.peringkat <= 3
                        ? styles.rankTop
                        : ''
                    }`}
                  >
                    {item.peringkat ?? '—'}
                  </span>
                  <div className={styles.candInfo}>
                    <b>{item.nama}</b>
                    <span className={styles.cap}>
                      {item.nim} • Angkatan {item.angkatan}
                    </span>
                  </div>
                </div>
                <div className={styles.candR}>
                  {pakaiRata && rincian && (
                    <span className={styles.cap}>{rincian}</span>
                  )}
                  <span className={styles.dpill}>
                    {!pakaiRata
                      ? rincian || '—'
                      : item.rata_persen === null
                        ? '—'
                        : `${formatAngka(item.rata_persen, 1)}%`}
                  </span>
                </div>
              </Link>
            )
          })}
        </div>
      )}
    </section>
  )
}

export default DaftarMahasiswaProdi
