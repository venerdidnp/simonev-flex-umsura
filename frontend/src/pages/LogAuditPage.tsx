import { useEffect, useState } from 'react'

import chevronDownIcon from '../assets/icons/chevron-down.svg'
import AppLayout from '../components/AppLayout'
import { usePdfPreview } from '../components/usePdfPreview'
import RecommendationIcon from '../components/RecommendationIcons'
import ScoreIcon from '../components/ScoreIcons'
import {
  api,
  getErrorMessage,
} from '../services/api'
import type {
  AuditResponse,
  ReferenceData,
} from '../services/api'
import styles from './LogAuditPage.module.css'

const fallbackLabels: Record<string, string> = {
  MASUK: 'Masuk',
  GAGAL_MASUK: 'Gagal Masuk',
  IMPOR: 'Impor',
  BATAL_BATCH: 'Batal Batch',
  UBAH_SKOR: 'Ubah Skor',
  UBAH_ATURAN: 'Ubah Aturan',
  EKSPOR_PDF: 'Ekspor PDF',
}

const fallbackOptions = Object.entries(fallbackLabels).map(
  ([nilai, label]) => ({ nilai, label }),
)

const categoryTagClass: Record<string, string> = {
  EKSPOR_PDF: styles.tag,
  IMPOR: `${styles.tag} ${styles.im}`,
  BATAL_BATCH: `${styles.tag} ${styles.im}`,
  UBAH_SKOR: `${styles.tag} ${styles.mn}`,
  UBAH_ATURAN: `${styles.tag} ${styles.ar}`,
}

function formatDateTime(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}

function dateValue(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function daysAgo(days: number): string {
  const date = new Date()
  date.setDate(date.getDate() - days)
  return dateValue(date)
}

function LogAuditPage() {
  const [references, setReferences] = useState<ReferenceData | null>(null)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [dari, setDari] = useState(() => daysAgo(7))
  const [sampai, setSampai] = useState(() => dateValue(new Date()))
  const [page, setPage] = useState(1)
  const [response, setResponse] = useState<AuditResponse | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isExporting, setIsExporting] = useState(false)
  const { openPreview, previewModal } = usePdfPreview()
  const [error, setError] = useState('')

  useEffect(() => {
    api
      .getReferences()
      .then(setReferences)
      .catch(() => setReferences(null))
  }, [])

  useEffect(() => {
    let active = true
    const timer = window.setTimeout(() => {
      setIsLoading(true)
      setError('')

      api
        .getAudit({
          q: query.trim() || undefined,
          aksi: category || undefined,
          dari: dari || undefined,
          sampai: sampai || undefined,
          page,
          page_size: 10,
        })
        .then((auditResponse) => {
          if (active) {
            setResponse(auditResponse)
          }
        })
        .catch((loadError: unknown) => {
          if (active) {
            setError(getErrorMessage(loadError))
            setResponse(null)
          }
        })
        .finally(() => {
          if (active) {
            setIsLoading(false)
          }
        })
    }, query.trim() ? 250 : 0)

    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [category, dari, page, query, sampai])

  const handleExport = async () => {
    setIsExporting(true)
    setError('')

    try {
      await openPreview('audit', {
        q: query.trim() || undefined,
        aksi: category || undefined,
        dari: dari || undefined,
        sampai: sampai || undefined,
      })
    } catch (exportError: unknown) {
      setError(getErrorMessage(exportError))
    } finally {
      setIsExporting(false)
    }
  }

  const actionOptions =
    references?.aksi_audit && references.aksi_audit.length > 0
      ? references.aksi_audit
      : fallbackOptions
  const actionLabels = new Map(
    actionOptions.map((option) => [option.nilai, option.label]),
  )
  const total = response?.count ?? 0
  const totalPages = response?.total_pages ?? 0
  const pageSize = response?.page_size ?? 10
  const firstRow = total === 0 ? 0 : (page - 1) * pageSize + 1
  const lastRow = total === 0 ? 0 : Math.min(page * pageSize, total)
  const summary =
    total === 0
      ? 'Tidak ada aktivitas yang cocok.'
      : `Menampilkan ${firstRow}–${lastRow} dari ${total} aktivitas`

  const pageNumbers: number[] = []
  const startPage = Math.max(1, Math.min(page - 2, totalPages - 4))
  for (
    let number = startPage;
    number <= Math.min(totalPages, startPage + 4);
    number += 1
  ) {
    pageNumbers.push(number)
  }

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
              onChange={(event) => {
                setQuery(event.target.value)
                setPage(1)
              }}
              placeholder="Cari NIM (00000000001), nama berkas, atau aksi..."
            />
          </div>

          <div className={styles.fl}>
            <label htmlFor="audit-category">Kategori Aktivitas</label>
            <div className={styles.selw}>
              <select
                id="audit-category"
                value={category}
                onChange={(event) => {
                  setCategory(event.target.value)
                  setPage(1)
                }}
              >
                <option value="">Semua Aktivitas</option>
                {actionOptions.map((option) => (
                  <option key={option.nilai} value={option.nilai}>
                    {option.label}
                  </option>
                ))}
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
            <label htmlFor="audit-from">Dari Tanggal</label>
            <input
              id="audit-from"
              type="date"
              value={dari}
              max={sampai || undefined}
              onChange={(event) => {
                setDari(event.target.value)
                setPage(1)
              }}
            />
          </div>

          <div className={`${styles.fl} ${styles.period}`}>
            <label htmlFor="audit-to">Sampai Tanggal</label>
            <input
              id="audit-to"
              type="date"
              value={sampai}
              min={dari || undefined}
              onChange={(event) => {
                setSampai(event.target.value)
                setPage(1)
              }}
            />
          </div>

          <button
            type="button"
            className={styles.exp}
            onClick={() => void handleExport()}
            disabled={isExporting}
          >
            <RecommendationIcon name="print" />
            {isExporting ? 'Menyiapkan...' : 'Ekspor PDF'}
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
          <span className={styles.tot}>{total} Aktivitas Tercatat</span>
        </div>

        {error && (
          <p className={styles.state} role="alert">
            {error}
          </p>
        )}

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
              {isLoading && !response ? (
                <tr className={styles.empty}>
                  <td colSpan={5}>Memuat aktivitas...</td>
                </tr>
              ) : !response || response.results.length === 0 ? (
                <tr className={styles.empty}>
                  <td colSpan={5}>Tidak ada aktivitas yang cocok.</td>
                </tr>
              ) : (
                response.results.map((log) => (
                  <tr key={log.id_log}>
                    <td className={styles.t}>{formatDateTime(log.waktu)}</td>
                    <td className={styles.u}>
                      {log.admin?.username ?? 'Sistem'}
                    </td>
                    <td>
                      <span
                        className={
                          categoryTagClass[log.aksi] ?? styles.tag
                        }
                      >
                        {actionLabels.get(log.aksi) ?? log.aksi}
                      </span>
                    </td>
                    <td className={styles.a}>
                      {actionLabels.get(log.aksi) ?? log.aksi}
                    </td>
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
              disabled={page <= 1 || isLoading}
              onClick={() => setPage((current) => Math.max(1, current - 1))}
            >
              Sebelumnya
            </button>
            {pageNumbers.map((number) => (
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
            ))}
            <button
              type="button"
              className={styles.pb}
              disabled={
                isLoading || totalPages === 0 || page >= totalPages
              }
              onClick={() =>
                setPage((current) => Math.min(totalPages, current + 1))
              }
            >
              Berikutnya
            </button>
          </div>
        </div>
      </section>
      {previewModal}
    </AppLayout>
  )
}

export default LogAuditPage
