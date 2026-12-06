import { useState } from 'react'

import chevronDownIcon from '../assets/icons/chevron-down.svg'
import AppLayout from '../components/AppLayout'
import RecommendationIcon from '../components/RecommendationIcons'
import ScoreIcon from '../components/ScoreIcons'
import styles from './LogAuditPage.module.css'

type AuditCategory =
  | 'Ekspor PDF'
  | 'Impor Skor'
  | 'Input Manual'
  | 'Perubahan Aturan'

type AuditLog = {
  time: string
  user: string
  category: AuditCategory
  action: string
  detail: string
}

const logs: AuditLog[] = [
  {
    time: '03 Des 2026, 09:42',
    user: 'Admin Pusat Bahasa',
    category: 'Ekspor PDF',
    action: 'Mengunduh rekap kandidat rekomendasi',
    detail: 'Prodi Contoh • Angkatan 2024',
  },
  {
    time: '03 Des 2026, 09:15',
    user: 'Admin Pusat Bahasa',
    category: 'Impor Skor',
    action: 'Menyimpan 4 baris valid dari berkas Excel (.xlsx)',
    detail: 'skor_toeic_s5_2024.xlsx',
  },
  {
    time: '02 Des 2026, 16:20',
    user: 'Staf Internal',
    category: 'Input Manual',
    action: 'Memperbarui skor TOEIC Int. (S5) mahasiswa',
    detail: '00000000001 • Nama Contoh A (520)',
  },
  {
    time: '02 Des 2026, 14:05',
    user: 'Admin Pusat Bahasa',
    category: 'Perubahan Aturan',
    action: 'Mengaktifkan standar kelulusan TOEIC Int. (S5) ≥ 440',
    detail: 'Periode 2024/2025 • S1–S5',
  },
  {
    time: '01 Des 2026, 11:30',
    user: 'Staf Internal',
    category: 'Ekspor PDF',
    action: 'Mencetak rekap analitik tingkat fakultas',
    detail: 'Rekap Fakultas • Semua Prodi',
  },
  {
    time: '30 Nov 2026, 10:12',
    user: 'Admin Pusat Bahasa',
    category: 'Input Manual',
    action: 'Menambahkan skor TOEIC Belajar (S4) mahasiswa',
    detail: '00000000003 • Nama Contoh C (410)',
  },
]

const categoryTagClass: Record<AuditCategory, string> = {
  'Ekspor PDF': styles.tag,
  'Impor Skor': `${styles.tag} ${styles.im}`,
  'Input Manual': `${styles.tag} ${styles.mn}`,
  'Perubahan Aturan': `${styles.tag} ${styles.ar}`,
}

const totalActivities = 24
const totalPages = 2

function LogAuditPage() {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [period, setPeriod] = useState('7 Hari Terakhir')
  const [page, setPage] = useState(1)

  const normalizedQuery = query.toLowerCase()
  const filteredLogs = logs.filter((log) => {
    const searchable =
      `${log.action} ${log.detail} ${log.user}`.toLowerCase()
    const matchesQuery =
      !normalizedQuery || searchable.includes(normalizedQuery)
    const matchesCategory = !category || log.category === category

    return matchesQuery && matchesCategory
  })

  const summary =
    filteredLogs.length === logs.length
      ? `Menampilkan 1–6 dari ${totalActivities} aktivitas`
      : `Menampilkan ${filteredLogs.length} aktivitas`

  return (
    <AppLayout
      activeNav="audit"
      label="Log Audit"
      labelIcon={<ScoreIcon name="history" />}
    >
      <section className={styles.card}>
        <div className={styles.fgrid}>
          <div className={`${styles.fl} ${styles.q}`}>
            <label htmlFor="audit-search">Cari Aktivitas atau NIM</label>
            <input
              id="audit-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Cari NIM (00000000001), nama berkas, atau aksi..."
            />
          </div>

          <div className={styles.fl}>
            <label htmlFor="audit-category">Kategori Aktivitas</label>
            <div className={styles.selw}>
              <select
                id="audit-category"
                value={category}
                onChange={(event) => setCategory(event.target.value)}
              >
                <option value="">Semua Aktivitas</option>
                <option value="Ekspor PDF">Ekspor PDF</option>
                <option value="Impor Skor">Impor Skor</option>
                <option value="Input Manual">Input Manual</option>
                <option value="Perubahan Aturan">Perubahan Aturan</option>
              </select>
              <img
                className={styles.sel}
                src={chevronDownIcon}
                alt=""
                aria-hidden="true"
              />
            </div>
          </div>

          <div className={`${styles.fl} ${styles.period}`}>
            <label htmlFor="audit-period">Periode</label>
            <div className={styles.selw}>
              <select
                id="audit-period"
                value={period}
                onChange={(event) => setPeriod(event.target.value)}
              >
                <option value="7 Hari Terakhir">7 Hari Terakhir</option>
                <option value="30 Hari Terakhir">30 Hari Terakhir</option>
                <option value="90 Hari Terakhir">90 Hari Terakhir</option>
              </select>
              <img
                className={styles.sel}
                src={chevronDownIcon}
                alt=""
                aria-hidden="true"
              />
            </div>
          </div>

          <button
            type="button"
            className={styles.exp}
            onClick={() => window.print()}
          >
            <RecommendationIcon name="print" />
            Ekspor PDF
          </button>
        </div>
      </section>

      <section className={`${styles.card} ${styles.logc}`}>
        <div className={styles.lh}>
          <div>
            <h2>Riwayat Aktivitas Staf Pusat Bahasa</h2>
            <p>
              Catatan otomatis seluruh perubahan data skor, aturan evaluasi,
              dan ekspor laporan PDF.
            </p>
          </div>
          <span className={styles.tot}>
            {totalActivities} Aktivitas Tercatat
          </span>
        </div>

        <div className={styles.tw}>
          <table className={styles.lt}>
            <thead>
              <tr>
                <th scope="col">Waktu</th>
                <th scope="col">Pengguna</th>
                <th scope="col">Kategori</th>
                <th scope="col">Aktivitas</th>
                <th scope="col">Target / Detail</th>
              </tr>
            </thead>
            <tbody>
              {filteredLogs.length === 0 ? (
                <tr className={styles.empty}>
                  <td colSpan={5}>Tidak ada aktivitas yang cocok.</td>
                </tr>
              ) : (
                filteredLogs.map((log) => (
                  <tr key={`${log.time}-${log.action}`}>
                    <td className={styles.t}>{log.time}</td>
                    <td className={styles.u}>{log.user}</td>
                    <td>
                      <span className={categoryTagClass[log.category]}>
                        {log.category}
                      </span>
                    </td>
                    <td className={styles.a}>{log.action}</td>
                    <td className={styles.d}>{log.detail}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className={styles.pg}>
          <span className={styles.cap}>{summary}</span>
          <div className={styles.pgb}>
            <button
              type="button"
              className={`${styles.pb} ${styles.nav2}`}
              disabled={page === 1}
              onClick={() => setPage(page - 1)}
            >
              Sebelumnya
            </button>
            {Array.from({ length: totalPages }, (_, index) => index + 1).map(
              (number) => (
                <button
                  key={number}
                  type="button"
                  className={`${styles.pb} ${
                    page === number ? styles.on : ''
                  }`}
                  aria-current={page === number ? 'page' : undefined}
                  onClick={() => setPage(number)}
                >
                  {number}
                </button>
              ),
            )}
            <button
              type="button"
              className={styles.pb}
              disabled={page === totalPages}
              onClick={() => setPage(page + 1)}
            >
              Berikutnya
            </button>
          </div>
        </div>
      </section>
    </AppLayout>
  )
}

export default LogAuditPage
