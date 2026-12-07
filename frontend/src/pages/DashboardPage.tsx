import { Fragment, useEffect, useState } from 'react'

import chevronDownIcon from '../assets/icons/chevron-down.svg'
import chevronRightIcon from '../assets/icons/chevron-right.svg'
import dashboardIcon from '../assets/icons/dashboard.svg'
import printIcon from '../assets/icons/print.svg'
import AppLayout from '../components/AppLayout'
import ChatAssistant from '../components/ChatAssistant'
import {
  api,
  getErrorMessage,
} from '../services/api'
import type {
  ComparisonData,
  DashboardData,
  GroupStats,
  ReferenceData,
  SemesterStats,
} from '../services/api'
import styles from './DashboardPage.module.css'

type ScopeLevel = 'universitas' | 'fakultas' | 'prodi'

type Scope = {
  level: ScopeLevel
  kode: string | null
  nama: string
}

const initialScope: Scope = {
  level: 'universitas',
  kode: null,
  nama: 'Tingkat Universitas',
}

function semesterOf(
  semesterStats: SemesterStats[] | undefined,
  semester: number,
): SemesterStats | undefined {
  return semesterStats?.find((item) => item.semester === semester)
}

function scoreOf(
  semesterStats: SemesterStats[] | undefined,
  semester: number,
): string | null {
  return semesterOf(semesterStats, semester)?.rata_rata ?? null
}

function numberValue(value: string | null | undefined): number | null {
  if (value === null || value === undefined || value === '') {
    return null
  }
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function formatScore(value: string | null | undefined): string {
  const parsed = numberValue(value)
  if (parsed === null) return '—'
  return parsed.toLocaleString('id-ID', {
    maximumFractionDigits: 1,
  })
}

function formatGain(first: string | null, last: string | null): string {
  const start = numberValue(first)
  const end = numberValue(last)
  if (start === null || end === null) return '—'
  const difference = end - start
  const sign = difference >= 0 ? '+' : ''
  return `${sign}${formatScore(String(difference))} poin`
}

function initialsFor(name: string): string {
  const initials = name
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((part) => part[0])
    .join('')
    .slice(0, 3)
    .toUpperCase()
  return initials || '—'
}

function groupScore(group: GroupStats, semester: number): string | null {
  return scoreOf(group.per_semester, semester)
}

function groupGain(group: GroupStats): string {
  return formatGain(
    groupScore(group, 1),
    groupScore(group, 5),
  )
}

function DashboardPage() {
  const [trail, setTrail] = useState<Scope[]>([initialScope])
  const [angkatan, setAngkatan] = useState('')
  const [references, setReferences] = useState<ReferenceData | null>(null)
  const [categoryMin, setCategoryMin] = useState(500)
  const [data, setData] = useState<DashboardData | null>(null)
  const [comparison, setComparison] = useState<ComparisonData | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isCompareLoading, setIsCompareLoading] = useState(true)
  const [error, setError] = useState('')
  const [compareError, setCompareError] = useState('')
  const [exportError, setExportError] = useState('')
  const [isExporting, setIsExporting] = useState(false)

  const current = trail[trail.length - 1]

  useEffect(() => {
    let active = true

    Promise.all([api.getReferences(), api.getRules()])
      .then(([referenceResponse, ruleResponse]) => {
        if (!active) return

        setReferences(referenceResponse)
        const veryGood =
          ruleResponse.aktif?.parameter.kategori?.['Sangat Bagus']?.min
        if (typeof veryGood === 'number') {
          setCategoryMin(veryGood)
        }
      })
      .catch((loadError: unknown) => {
        if (active) {
          setError(getErrorMessage(loadError))
        }
      })

    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    let active = true

    api
      .getDashboard({
        tingkat: current.level,
        kode: current.kode ?? undefined,
        angkatan: angkatan || undefined,
      })
      .then((response) => {
        if (active) {
          setData(response)
        }
      })
      .catch((loadError: unknown) => {
        if (active) {
          setError(getErrorMessage(loadError))
          setData(null)
        }
      })
      .finally(() => {
        if (active) {
          setIsLoading(false)
        }
      })

    return () => {
      active = false
    }
  }, [angkatan, current.kode, current.level])

  useEffect(() => {
    let active = true

    api
      .getComparison({ dimensi: 'angkatan' })
      .then((response) => {
        if (active) {
          setComparison(response)
        }
      })
      .catch((loadError: unknown) => {
        if (active) {
          setCompareError(getErrorMessage(loadError))
          setComparison(null)
        }
      })
      .finally(() => {
        if (active) {
          setIsCompareLoading(false)
        }
      })

    return () => {
      active = false
    }
  }, [])

  const beginLoading = () => {
    setIsLoading(true)
    setError('')
  }

  const handleCrumb = (index: number) => {
    if (index === trail.length - 1) {
      return
    }

    beginLoading()
    setTrail((currentTrail) => currentTrail.slice(0, index + 1))
  }

  const handleGroupClick = (group: GroupStats) => {
    if (current.level === 'prodi') {
      return
    }

    const nextLevel: ScopeLevel =
      current.level === 'universitas' ? 'fakultas' : 'prodi'
    beginLoading()
    setTrail((currentTrail) => [
      ...currentTrail,
      {
        level: nextLevel,
        kode: group.kode,
        nama: group.nama,
      },
    ])
  }

  const handleAngkatanChange = (value: string) => {
    beginLoading()
    setAngkatan(value)
  }

  const handleExport = async () => {
    setIsExporting(true)
    setExportError('')

    const filters: Record<string, string | number> = {}
    if (current.level === 'fakultas' && current.kode) {
      filters.kode_fakultas = current.kode
    }
    if (current.level === 'prodi' && current.kode) {
      filters.prodi = current.kode
    }
    if (angkatan) {
      filters.angkatan = angkatan
    }

    try {
      await api.downloadPdf('rekap', filters)
    } catch (exportFailure: unknown) {
      setExportError(getErrorMessage(exportFailure))
    } finally {
      setIsExporting(false)
    }
  }

  const summary = data?.ringkasan
  const totalStudents = summary?.jumlah_mahasiswa ?? 0
  const categoryCount =
    summary?.kategori.find((item) => item.kategori === 'Sangat Bagus')
      ?.jumlah ?? 0
  const categoryPercentage =
    totalStudents > 0
      ? `${((categoryCount / totalStudents) * 100).toLocaleString('id-ID', {
          maximumFractionDigits: 1,
        })}%`
      : '—'
  const mappingAverage = scoreOf(summary?.per_semester, 1)
  const toeicAverage = scoreOf(summary?.per_semester, 5)
  const gain = formatGain(mappingAverage, toeicAverage)
  const groups = data?.kelompok ?? []
  const scopeSubtitle = `${references?.angkatan.length ?? '—'} Angkatan • ${
    references?.fakultas.length ?? '—'
  } Fakultas`
  const groupTitle =
    current.level === 'universitas'
      ? 'Ringkasan Capaian per Fakultas'
      : current.level === 'fakultas'
        ? `Ringkasan Capaian Prodi • ${current.nama}`
        : `Ringkasan Capaian Angkatan • ${current.nama}`
  const scoreTitle =
    current.level === 'universitas'
      ? 'Skor per Fakultas'
      : current.level === 'fakultas'
        ? 'Skor per Prodi'
        : 'Skor per Angkatan'
  const scoreChip =
    current.level === 'universitas'
      ? `${groups.length} Fakultas`
      : current.level === 'fakultas'
        ? `${groups.length} Prodi`
        : `${groups.length} Angkatan`
  const groupLink =
    current.level === 'universitas' || current.level === 'fakultas'
      ? 'Lihat Prodi'
      : 'Detail Angkatan'
  const comparisonGroups = [...(comparison?.hasil ?? [])].sort(
    (first, second) => Number(second.kode) - Number(first.kode),
  )
  const latestYear = comparisonGroups[0]
  const previousYear = comparisonGroups[1]
  const comparisonTitle =
    latestYear && previousYear
      ? `Angkatan ${latestYear.kode} vs ${previousYear.kode}`
      : 'Perbandingan Angkatan'

  return (
    <AppLayout
      activeNav="dashboard"
      label="Dashboard Analitik"
      labelIcon={dashboardIcon}
      actions={
        <>
          <div className={styles.selw}>
            <select
              aria-label="Filter angkatan"
              value={angkatan}
              onChange={(event) =>
                handleAngkatanChange(event.target.value)
              }
            >
              <option value="">Semua Angkatan</option>
              {references?.angkatan.map((year) => (
                <option key={year} value={year}>
                  Angkatan {year}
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
          <button
            type="button"
            className={styles.pillbtn}
            onClick={handleExport}
            disabled={isExporting}
          >
            <img src={printIcon} alt="" aria-hidden="true" />
            {isExporting ? 'Menyiapkan...' : 'Ekspor Rekap PDF'}
          </button>
        </>
      }
    >
      <section className={`${styles.card} ${styles.hero}`}>
        <div className={styles.hd}>
          <div>
            <h1 className={styles.h1}>
              Monitoring &amp; Evaluasi Program FLEX
            </h1>
            <p>
              Pusat Bahasa Universitas • Perbandingan Mapping (S1) dan TOEIC
              Asli (S5)
            </p>
          </div>
          <nav className={styles.crumbs} aria-label="Jalur drill-down">
            {trail.map((scope, index) => (
              <Fragment key={`${scope.level}-${scope.kode ?? 'all'}`}>
                {index > 0 && (
                  <img
                    className={styles.crumb}
                    src={chevronRightIcon}
                    alt=""
                    aria-hidden="true"
                  />
                )}
                <button
                  type="button"
                  className={`${styles.cb} ${
                    index === trail.length - 1 ? styles.on : ''
                  }`}
                  onClick={() => handleCrumb(index)}
                >
                  {scope.nama}
                </button>
              </Fragment>
            ))}
          </nav>
        </div>

        {error && (
          <p className={styles.state} role="alert">
            {error}
          </p>
        )}
        {exportError && (
          <p className={styles.state} role="alert">
            {exportError}
          </p>
        )}

        <div className={styles.kpis}>
          <div className={styles.kpi}>
            <div className={styles.cap}>Total Mahasiswa</div>
            <div className={styles.kv}>
              <span className={styles.big}>{totalStudents}</span>
              <span className={styles.pill}>n = {totalStudents}</span>
            </div>
            <div className={styles.ksub}>{scopeSubtitle}</div>
          </div>
          <div className={styles.kpi}>
            <div className={styles.cap}>Rata-rata Mapping (S1)</div>
            <div className={styles.kv}>
              <span className={styles.big}>{formatScore(mappingAverage)}</span>
              <span className={styles.pill}>
                n = {semesterOf(summary?.per_semester, 1)?.n ?? 0}
              </span>
            </div>
            <div className={styles.ksub}>Pre-test skala 10–990</div>
          </div>
          <div className={styles.kpi}>
            <div className={styles.cap}>Rata-rata TOEIC Asli (S5)</div>
            <div className={styles.kv}>
              <span className={`${styles.big} ${styles.g}`}>
                {formatScore(toeicAverage)}
              </span>
              <span className={styles.pill}>
                n = {semesterOf(summary?.per_semester, 5)?.n ?? 0}
              </span>
            </div>
            <div className={styles.ksub}>Skala 10–990</div>
          </div>
          <div className={styles.kpi}>
            <div className={styles.cap}>Rata-rata Peningkatan</div>
            <div className={styles.kv}>
              <span className={styles.gain}>{gain}</span>
              <span className={styles.pill}>
                n = {semesterOf(summary?.per_semester, 5)?.n ?? 0}
              </span>
            </div>
            <div className={styles.ksub}>TOEIC S5 − Mapping S1</div>
          </div>
          <div className={styles.kpi}>
            <div className={styles.cap}>Kategori Sangat Bagus</div>
            <div className={styles.kv}>
              <span className={styles.big}>{categoryPercentage}</span>
              <span className={styles.pill}>n = {totalStudents}</span>
            </div>
            <div className={styles.ksub}>
              {categoryCount} dari {totalStudents} mhs • ≥ {categoryMin}
            </div>
          </div>
        </div>

        <div>
          <div className={styles.secH}>
            <h2 className={styles.h2}>{groupTitle}</h2>
            <span className={styles.cap}>
              Klik baris untuk melihat rincian level berikutnya
            </span>
          </div>
          <div className={styles.rows}>
            {isLoading && groups.length === 0 ? (
              <p className={styles.state}>Memuat data capaian...</p>
            ) : groups.length === 0 ? (
              <p className={styles.state}>
                Belum ada data pada filter ini.
              </p>
            ) : (
              groups.map((group) => {
                const firstScore = groupScore(group, 1)
                const lastScore = groupScore(group, 5)
                const canDrill = current.level !== 'prodi'

                return (
                  <a
                    key={group.kode}
                    href="#"
                    className={styles.frow}
                    onClick={(event) => {
                      event.preventDefault()
                      handleGroupClick(group)
                    }}
                    aria-disabled={!canDrill}
                  >
                    <div className={styles.ava}>{initialsFor(group.nama)}</div>
                    <div className={styles.fname}>
                      <b>{group.nama}</b>
                      <span className={styles.cap}>
                        n = {group.jumlah_mahasiswa} mahasiswa
                      </span>
                    </div>
                    <div className={styles.bars}>
                      <span className={styles.b1}>
                        Mapping S1: {formatScore(firstScore)}
                      </span>
                      <span className={styles.b2}>
                        TOEIC S5: {formatScore(lastScore)}
                        <i>• {groupGain(group)}</i>
                      </span>
                    </div>
                    <div className={styles.fr}>
                      <span className={styles.cap}>
                        {group.jumlah_skor} skor tercatat
                      </span>
                      <span className={styles.lnk}>
                        {canDrill ? `${groupLink} →` : 'Level angkatan'}
                      </span>
                    </div>
                  </a>
                )
              })
            )}
          </div>
        </div>
      </section>

      <div className={styles.grid2}>
        <section className={`${styles.card} ${styles.col}`}>
          <div className={styles.row}>
            <h3 className={styles.h3}>{scoreTitle}</h3>
            <span className={styles.chip}>{scoreChip}</span>
          </div>
          <div className={styles.list}>
            {isLoading && groups.length === 0 ? (
              <p className={styles.state}>Memuat data skor...</p>
            ) : groups.length === 0 ? (
              <p className={styles.state}>Belum ada data skor.</p>
            ) : (
              groups.slice(0, 3).map((group, index) => (
                <div
                  key={group.kode}
                  className={`${styles.sc} ${
                    index === 0 ? styles.featured : ''
                  }`}
                >
                  <div className={styles.row}>
                    <b>{group.nama}</b>
                    <span
                      className={`${styles.npill} ${
                        index === 0 ? '' : styles.w
                      }`}
                    >
                      • n = {group.n}
                    </span>
                  </div>
                  {index === 0 && (
                    <span className={styles.muted}>
                      Capaian rata-rata tertinggi
                    </span>
                  )}
                  <div className={styles.tags}>
                    <span className={index === 0 ? styles.t1 : styles.t3}>
                      S1: {formatScore(groupScore(group, 1))}
                    </span>
                    <span className={index === 0 ? styles.t2 : styles.t4}>
                      S5: {formatScore(groupScore(group, 5))} (
                      {groupGain(group)})
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        <section className={`${styles.card} ${styles.col} ${styles.y}`}>
          <div className={styles.row}>
            <h2 className={styles.h2}>{comparisonTitle}</h2>
            <span className={styles.chip}>
              {latestYear && previousYear
                ? `n = ${latestYear.n} / angkatan`
                : 'Perbandingan tahun'}
            </span>
          </div>
          {compareError ? (
            <p className={styles.state} role="alert">
              {compareError}
            </p>
          ) : isCompareLoading ? (
            <p className={styles.state}>Memuat perbandingan...</p>
          ) : latestYear ? (
            <div className={styles.yg}>
              <div className={styles.yc}>
                <div className={`${styles.yr} ${styles.hi}`}>
                  {latestYear.kode}
                </div>
                <div className={styles.ylab}>Mapping (S1)</div>
                <div className={styles.yv}>
                  {formatScore(groupScore(latestYear, 1))}
                </div>
                <span className={styles.pill}>n = {latestYear.n} mhs</span>
              </div>
              <div className={styles.yc}>
                <div className={`${styles.yr} ${styles.hi}`}>
                  {latestYear.kode}
                </div>
                <div className={styles.ylab}>TOEIC Asli (S5)</div>
                <div className={`${styles.yv} ${styles.gr}`}>
                  {formatScore(groupScore(latestYear, 5))}
                </div>
                <span className={`${styles.dpill} ${styles.dk}`}>
                  {groupGain(latestYear)}
                </span>
              </div>
              {previousYear && (
                <>
                  <div className={styles.yc}>
                    <div className={styles.yr}>{previousYear.kode}</div>
                    <div className={styles.ylab}>Mapping (S1)</div>
                    <div className={styles.yv}>
                      {formatScore(groupScore(previousYear, 1))}
                    </div>
                    <span className={styles.pill}>
                      n = {previousYear.n} mhs
                    </span>
                  </div>
                  <div className={styles.yc}>
                    <div className={styles.yr}>{previousYear.kode}</div>
                    <div className={styles.ylab}>TOEIC Asli (S5)</div>
                    <div className={styles.yv}>
                      {formatScore(groupScore(previousYear, 5))}
                    </div>
                    <span className={styles.dpill}>
                      {groupGain(previousYear)}
                    </span>
                  </div>
                </>
              )}
            </div>
          ) : (
            <p className={styles.state}>Belum ada data angkatan.</p>
          )}
        </section>
      </div>
      <ChatAssistant />
    </AppLayout>
  )
}

export default DashboardPage
