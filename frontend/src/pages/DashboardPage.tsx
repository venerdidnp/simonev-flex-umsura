import { Fragment, useEffect, useState } from 'react'

import chevronDownIcon from '../assets/icons/chevron-down.svg'
import chevronRightIcon from '../assets/icons/chevron-right.svg'
import dashboardIcon from '../assets/icons/dashboard.svg'
import printIcon from '../assets/icons/print.svg'
import AppLayout from '../components/AppLayout'
import { api, getErrorMessage } from '../services/api'
import type {
  CapaianStats,
  DashboardData,
  DashboardGroup,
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

const CATEGORY_SHORT: Record<string, string> = {
  Cukup: 'Cukup',
  Bagus: 'Bagus',
  'Sangat Bagus': 'SB',
}

function semesterOf(
  semesterStats: SemesterStats[] | undefined,
  semester: number,
): SemesterStats | undefined {
  return semesterStats?.find((item) => item.semester === semester)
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
  return parsed.toLocaleString('id-ID', { maximumFractionDigits: 1 })
}

function formatPercent(value: string | number | null | undefined): string {
  const parsed = typeof value === 'number' ? value : numberValue(value)
  if (parsed === null) return '—'
  return `${parsed.toLocaleString('id-ID', { maximumFractionDigits: 1 })}%`
}

function formatGain(value: string | null | undefined, unit = ' poin'): string {
  const parsed = numberValue(value)
  if (parsed === null) return '—'
  const sign = parsed >= 0 ? '+' : ''
  return `${sign}${formatScore(value)}${unit}`
}

function scaleText(stats: SemesterStats | undefined): string {
  if (!stats) return '—'
  return `Skala ${formatScore(stats.nilai_min)}–${formatScore(stats.nilai_maks)}`
}

function initialsFor(kode: string, name: string): string {
  if (/^[A-Z]{2,4}$/.test(kode)) return kode
  const initials = name
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((part) => part[0])
    .join('')
    .slice(0, 3)
    .toUpperCase()
  return initials || '—'
}

function categorySummary(capaian: CapaianStats): string {
  if (capaian.n_tes === 0) return 'Belum ada nilai S5'
  return capaian.kategori
    .map((item) => `${item.jumlah} ${CATEGORY_SHORT[item.kategori] ?? item.kategori}`)
    .join(' • ')
}

/** Kelompok dengan rata-rata S5 tertinggi lebih dulu; tanpa data di akhir. */
function byS5Average(first: DashboardGroup, second: DashboardGroup): number {
  const a = numberValue(first.capaian.rata_rata)
  const b = numberValue(second.capaian.rata_rata)
  if (a === null && b === null) return first.nama.localeCompare(second.nama)
  if (a === null) return 1
  if (b === null) return -1
  return b - a
}

type TrendPanel = {
  key: string
  min: number
  max: number
  points: SemesterStats[]
}

/** Kelompokkan semester berurutan yang skalanya sama (satu sumbu per panel). */
function trendPanels(stats: SemesterStats[]): TrendPanel[] {
  const panels: TrendPanel[] = []
  for (const item of stats) {
    const min = Number(item.nilai_min)
    const max = Number(item.nilai_maks)
    const last = panels[panels.length - 1]
    if (last && last.min === min && last.max === max) {
      last.points.push(item)
    } else {
      panels.push({ key: `${item.semester}`, min, max, points: [item] })
    }
  }
  return panels
}

const CHART = { width: 320, height: 170, left: 40, right: 18, top: 22, bottom: 34 }

function TrendChart({ panel }: { panel: TrendPanel }) {
  const [hovered, setHovered] = useState<number | null>(null)
  const plotWidth = CHART.width - CHART.left - CHART.right
  const plotHeight = CHART.height - CHART.top - CHART.bottom
  const range = panel.max - panel.min || 1
  const count = panel.points.length
  const xFor = (index: number) =>
    CHART.left + (count === 1 ? plotWidth / 2 : (plotWidth * index) / (count - 1))
  const yFor = (value: number) =>
    CHART.top + plotHeight - ((value - panel.min) / range) * plotHeight
  const ticks = [panel.min, panel.min + range / 2, panel.max]

  const plotted = panel.points
    .map((point, index) => ({
      point,
      index,
      value: numberValue(point.rata_rata),
    }))
    .filter(
      (item): item is { point: SemesterStats; index: number; value: number } =>
        item.value !== null,
    )
  const path = plotted
    .map(
      (item, order) =>
        `${order === 0 ? 'M' : 'L'}${xFor(item.index).toFixed(1)},${yFor(item.value).toFixed(1)}`,
    )
    .join(' ')
  const active = hovered === null ? null : panel.points[hovered]

  return (
    <figure className={styles.trendPanel}>
      <figcaption className={styles.cap}>
        {panel.points.map((point) => point.label).join(', ')} • Skala{' '}
        {formatScore(String(panel.min))}–{formatScore(String(panel.max))}
      </figcaption>
      <div className={styles.trendPlot}>
        <svg
          viewBox={`0 0 ${CHART.width} ${CHART.height}`}
          role="img"
          aria-label={`Rata-rata skor ${panel.points
            .map((point) => `${point.label} ${formatScore(point.rata_rata)}`)
            .join(', ')}`}
        >
          {ticks.map((tick) => (
            <g key={tick}>
              <line
                x1={CHART.left}
                x2={CHART.width - CHART.right}
                y1={yFor(tick)}
                y2={yFor(tick)}
                className={styles.grid}
              />
              <text
                x={CHART.left - 8}
                y={yFor(tick)}
                className={styles.axis}
                textAnchor="end"
                dominantBaseline="middle"
              >
                {formatScore(String(tick))}
              </text>
            </g>
          ))}
          {plotted.length > 1 && <path d={path} className={styles.line} />}
          {panel.points.map((point, index) => {
            const value = numberValue(point.rata_rata)
            const x = xFor(index)
            return (
              <g key={point.semester}>
                <text
                  x={x}
                  y={CHART.height - 12}
                  className={styles.axis}
                  textAnchor="middle"
                >
                  {point.label} {point.nama}
                </text>
                {value !== null && (
                  <>
                    <circle
                      cx={x}
                      cy={yFor(value)}
                      r={hovered === index ? 6 : 4.5}
                      className={styles.dot}
                    />
                    <text
                      x={x}
                      y={yFor(value) - 11}
                      className={styles.val}
                      textAnchor="middle"
                    >
                      {formatScore(point.rata_rata)}
                    </text>
                  </>
                )}
                <rect
                  x={x - plotWidth / Math.max(count, 2) / 2}
                  y={CHART.top}
                  width={plotWidth / Math.max(count, 2)}
                  height={plotHeight}
                  className={styles.hit}
                  onMouseEnter={() => setHovered(index)}
                  onMouseLeave={() => setHovered(null)}
                />
              </g>
            )
          })}
        </svg>
        {active && hovered !== null && (
          <div
            className={styles.tip}
            style={{ left: `${(xFor(hovered) / CHART.width) * 100}%` }}
            role="status"
          >
            <b>
              {active.label} • {active.nama}
            </b>
            <span>Rata-rata {formatScore(active.rata_rata)}</span>
            <span>n = {active.n} mahasiswa</span>
          </div>
        )}
      </div>
    </figure>
  )
}

function DashboardPage() {
  const [trail, setTrail] = useState<Scope[]>([initialScope])
  const [angkatan, setAngkatan] = useState('')
  const [references, setReferences] = useState<ReferenceData | null>(null)
  const [data, setData] = useState<DashboardData | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')
  const [exportError, setExportError] = useState('')
  const [isExporting, setIsExporting] = useState(false)

  const current = trail[trail.length - 1]

  useEffect(() => {
    let active = true
    api
      .getReferences()
      .then((response) => {
        if (active) setReferences(response)
      })
      .catch((loadError: unknown) => {
        if (active) setError(getErrorMessage(loadError))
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
        jalur: 'non_fai',
      })
      .then((response) => {
        if (active) setData(response)
      })
      .catch((loadError: unknown) => {
        if (active) {
          setError(getErrorMessage(loadError))
          setData(null)
        }
      })
      .finally(() => {
        if (active) setIsLoading(false)
      })

    return () => {
      active = false
    }
  }, [angkatan, current.kode, current.level])

  const beginLoading = () => {
    setIsLoading(true)
    setError('')
  }

  const handleCrumb = (index: number) => {
    if (index === trail.length - 1) return
    beginLoading()
    setTrail((currentTrail) => currentTrail.slice(0, index + 1))
  }

  const handleGroupClick = (group: DashboardGroup) => {
    if (current.level === 'prodi') return
    const nextLevel: ScopeLevel =
      current.level === 'universitas' ? 'fakultas' : 'prodi'
    beginLoading()
    setTrail((currentTrail) => [
      ...currentTrail,
      { level: nextLevel, kode: group.kode, nama: group.nama },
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
  const capaian = data?.capaian
  const kelulusan = data?.kelulusan
  const peningkatan = kelulusan?.peningkatan ?? null
  const batas = formatScore(kelulusan?.batas_lulus)
  const target = kelulusan?.target_persen ?? 90
  const namaTes = kelulusan?.nama_tes ?? 'Tes Kelulusan'
  const mappingStats = semesterOf(summary?.per_semester, 1)
  const finalStats = semesterOf(
    summary?.per_semester,
    peningkatan?.ke_semester ?? 5,
  )
  const totalStudents = capaian?.jumlah_mahasiswa ?? 0
  const groups = data?.kelompok ?? []
  const rankedGroups = [...groups].sort(byS5Average)
  const groupUnit =
    current.level === 'universitas'
      ? 'Fakultas'
      : current.level === 'fakultas'
        ? 'Prodi'
        : 'Angkatan'
  const groupsWithStudents = groups.filter(
    (group) => group.jumlah_mahasiswa > 0,
  ).length
  const yearsWithStudents = (data?.tahunan ?? []).filter(
    (year) => year.jumlah_mahasiswa > 0,
  )
  const yearsWithScores = (data?.tahunan ?? []).filter(
    (year) => year.n_tes > 0,
  )
  const latestYear = yearsWithScores[yearsWithScores.length - 1]
  const previousYear = yearsWithScores[yearsWithScores.length - 2]
  const yearDelta =
    latestYear && previousYear
      ? (numberValue(latestYear.persen_lulus) ?? 0) -
        (numberValue(previousYear.persen_lulus) ?? 0)
      : null
  const candidates = data?.kandidat_teratas
  const scopeLabel =
    current.level === 'universitas' ? 'Kampus' : current.nama
  const gainLabel = peningkatan
    ? `${peningkatan.ke_label} − ${peningkatan.dari_label}`
    : 'S5'
  const panels = trendPanels(summary?.per_semester ?? [])

  return (
    <AppLayout
      activeNav="dashboard"
      label="Dashboard Analitik"
      labelIcon={dashboardIcon}
      actions={
        <>
          <div className={styles.seg} role="group" aria-label="Jenis peserta">
            <button type="button" className={styles.on} aria-pressed="true">
              Mahasiswa
            </button>
            <button
              type="button"
              disabled
              aria-pressed="false"
              title="Segera hadir (tahap berikutnya)"
            >
              Dosen
            </button>
            <button
              type="button"
              disabled
              aria-pressed="false"
              title="Segera hadir (tahap berikutnya)"
            >
              Tendik
            </button>
          </div>
          <div className={styles.seg} role="group" aria-label="Jalur fakultas">
            <button type="button" className={styles.on} aria-pressed="true">
              Non-FAI (TOEIC)
            </button>
            <button
              type="button"
              disabled
              aria-pressed="false"
              title="Segera hadir (tahap berikutnya)"
            >
              FAI (TOAFL)
            </button>
          </div>
          <div className={styles.selw}>
            <select
              aria-label="Filter angkatan"
              value={angkatan}
              onChange={(event) => handleAngkatanChange(event.target.value)}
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
              Pusat Bahasa Universitas • Non-FAI: Mapping (S1) dan {namaTes}{' '}
              (S5)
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
            <div className={styles.ksub}>
              {angkatan
                ? `Angkatan ${angkatan}`
                : `${yearsWithStudents.length} Angkatan`}{' '}
              • {groupsWithStudents} {groupUnit}
            </div>
          </div>
          <div className={styles.kpi}>
            <div className={styles.cap}>Rata-rata Mapping (S1)</div>
            <div className={styles.kv}>
              <span className={styles.big}>
                {formatScore(mappingStats?.rata_rata)}
              </span>
              <span className={styles.pill}>n = {mappingStats?.n ?? 0}</span>
            </div>
            <div className={styles.ksub}>Pre-test • {scaleText(mappingStats)}</div>
          </div>
          <div className={styles.kpi}>
            <div className={styles.cap}>Rata-rata {namaTes} (S5)</div>
            <div className={styles.kv}>
              <span className={`${styles.big} ${styles.g}`}>
                {formatScore(capaian?.rata_rata)}
              </span>
              <span className={styles.pill}>n = {capaian?.n_tes ?? 0}</span>
            </div>
            <div className={styles.ksub}>
              {scaleText(finalStats)} • nilai tertinggi tes ke-1/ke-2
            </div>
          </div>
          <div className={styles.kpi}>
            <div className={styles.cap}>Rata-rata Peningkatan</div>
            <div className={styles.kv}>
              <span className={styles.gain}>
                {formatGain(capaian?.peningkatan.rata_rata)}
              </span>
              <span className={styles.pill}>
                n = {capaian?.peningkatan.n ?? 0}
              </span>
            </div>
            <div className={styles.ksub}>
              {peningkatan
                ? `${peningkatan.ke_nama} ${peningkatan.ke_label} − ${peningkatan.dari_nama} ${peningkatan.dari_label}`
                : 'Belum ada tes dengan skala yang sama'}
            </div>
          </div>
          <div className={styles.kpi}>
            <div className={styles.cap}>Capaian Target (≥ {batas})</div>
            <div className={styles.kv}>
              <span className={styles.big}>
                {formatPercent(capaian?.persen_lulus)}
              </span>
              <span
                className={`${styles.pill} ${
                  capaian?.tercapai ? styles.pillOk : ''
                }`}
              >
                Target {target}%
              </span>
            </div>
            <div className={styles.ksub}>
              {capaian && capaian.n_tes > 0
                ? `${capaian.lulus}/${capaian.n_tes} lulus • ${
                    capaian.tercapai ? 'Tercapai' : `Belum capai ${target}%`
                  }`
                : 'Belum ada nilai S5'}
            </div>
          </div>
        </div>

        <div>
          <div className={styles.secH}>
            <h2 className={styles.h2}>Ringkasan Capaian per {groupUnit}</h2>
            <span className={styles.cap}>
              {current.level === 'prodi'
                ? 'Rincian per angkatan'
                : `Klik baris untuk melihat detail ${
                    current.level === 'universitas' ? 'prodi' : 'angkatan'
                  }`}
            </span>
          </div>
          <div className={styles.rows}>
            {isLoading && groups.length === 0 ? (
              <p className={styles.state}>Memuat data capaian...</p>
            ) : groups.length === 0 ? (
              <p className={styles.state}>Belum ada data pada filter ini.</p>
            ) : (
              groups.map((group) => {
                const canDrill = current.level !== 'prodi'
                const content = (
                  <>
                    <div className={styles.ava}>
                      {initialsFor(group.kode, group.nama)}
                    </div>
                    <div className={styles.fname}>
                      <b>{group.nama}</b>
                      <span className={styles.cap}>
                        n = {group.jumlah_mahasiswa} mahasiswa
                      </span>
                    </div>
                    <div className={styles.bars}>
                      <span className={styles.b1}>
                        Mapping S1:{' '}
                        {formatScore(semesterOf(group.per_semester, 1)?.rata_rata)}
                      </span>
                      <span className={styles.b2}>
                        {namaTes} S5: {formatScore(group.capaian.rata_rata)}
                        <i title={gainLabel}>
                          • {formatGain(group.capaian.peningkatan.rata_rata)}
                        </i>
                      </span>
                    </div>
                    <div className={styles.fr}>
                      <span className={styles.cap}>
                        {categorySummary(group.capaian)}
                      </span>
                      <span className={styles.lnk}>
                        {current.level === 'universitas'
                          ? 'Lihat Prodi →'
                          : current.level === 'fakultas'
                            ? 'Lihat Angkatan →'
                            : `${formatPercent(group.capaian.persen_lulus)} lulus`}
                      </span>
                    </div>
                  </>
                )

                return canDrill ? (
                  <button
                    key={group.kode}
                    type="button"
                    className={styles.frow}
                    onClick={() => handleGroupClick(group)}
                  >
                    {content}
                  </button>
                ) : (
                  <div key={group.kode} className={styles.frow}>
                    {content}
                  </div>
                )
              })
            )}
          </div>
        </div>
      </section>

      <div className={styles.grid2}>
        <section className={`${styles.card} ${styles.col}`}>
          <div className={styles.row}>
            <h3 className={styles.h3}>Skor per {groupUnit}</h3>
            <span className={styles.chip}>
              {groups.length} {groupUnit}
            </span>
          </div>
          <div className={styles.list}>
            {isLoading && groups.length === 0 ? (
              <p className={styles.state}>Memuat data skor...</p>
            ) : rankedGroups.length === 0 ? (
              <p className={styles.state}>Belum ada data skor.</p>
            ) : (
              rankedGroups.slice(0, 3).map((group, index) => {
                const featured =
                  index === 0 && group.capaian.rata_rata !== null
                return (
                  <button
                    key={group.kode}
                    type="button"
                    className={`${styles.sc} ${
                      featured ? styles.featured : ''
                    }`}
                    onClick={() => handleGroupClick(group)}
                    disabled={current.level === 'prodi'}
                  >
                    <div className={styles.row}>
                      <b>{group.nama}</b>
                      <span
                        className={`${styles.npill} ${
                          featured ? '' : styles.w
                        }`}
                      >
                        • n = {group.jumlah_mahasiswa}
                      </span>
                    </div>
                    {featured && (
                      <span className={styles.muted}>
                        Rata-rata {namaTes} tertinggi
                      </span>
                    )}
                    <div className={styles.tags}>
                      <span className={featured ? styles.t1 : styles.t3}>
                        S1:{' '}
                        {formatScore(
                          semesterOf(group.per_semester, 1)?.rata_rata,
                        )}
                      </span>
                      <span className={featured ? styles.t2 : styles.t4}>
                        S5: {formatScore(group.capaian.rata_rata)} (
                        {formatGain(group.capaian.peningkatan.rata_rata, '')})
                      </span>
                    </div>
                  </button>
                )
              })
            )}
          </div>
        </section>

        <section className={`${styles.card} ${styles.col} ${styles.y}`}>
          <div className={styles.row}>
            <h2 className={styles.h2}>
              Perkembangan Tahunan &amp; Target {target}%
            </h2>
            <span
              className={`${styles.chip} ${
                latestYear?.tercapai ? styles.chipOk : ''
              }`}
            >
              {latestYear
                ? `Target: ${target}% • ${
                    latestYear.tercapai
                      ? `Tercapai (${latestYear.angkatan})`
                      : 'Belum Tercapai'
                  }`
                : `Target: ${target}%`}
            </span>
          </div>
          {isLoading && !data ? (
            <p className={styles.state}>Memuat perkembangan tahunan...</p>
          ) : !latestYear ? (
            <p className={styles.state}>
              Belum ada nilai {namaTes} (S5) pada lingkup ini.
            </p>
          ) : (
            <div className={styles.yg}>
              {previousYear ? (
                <div className={styles.yc}>
                  <div className={styles.yr}>{previousYear.angkatan}</div>
                  <div className={styles.ylab}>Kelulusan S5</div>
                  <div className={styles.yv}>
                    {formatPercent(previousYear.persen_lulus)}
                  </div>
                  <span className={styles.pill}>
                    {previousYear.lulus}/{previousYear.n_tes} mhs •{' '}
                    {previousYear.tercapai ? 'Tercapai' : 'Belum capai'}
                  </span>
                </div>
              ) : (
                <div className={styles.yc}>
                  <div className={styles.yr}>—</div>
                  <div className={styles.ylab}>Angkatan sebelumnya</div>
                  <div className={styles.yv}>—</div>
                  <span className={styles.pill}>Belum ada nilai S5</span>
                </div>
              )}
              <div className={styles.yc}>
                <div className={`${styles.yr} ${styles.hi}`}>
                  {latestYear.angkatan}
                </div>
                <div className={styles.ylab}>Kelulusan S5</div>
                <div className={`${styles.yv} ${styles.gr}`}>
                  {formatPercent(latestYear.persen_lulus)}
                </div>
                <span className={`${styles.dpill} ${styles.dk}`}>
                  {yearDelta !== null && previousYear
                    ? `${yearDelta >= 0 ? '+' : ''}${formatPercent(yearDelta)} dr ${previousYear.angkatan} • `
                    : `${latestYear.lulus}/${latestYear.n_tes} mhs • `}
                  {latestYear.tercapai ? 'Tercapai' : `Target ${target}%`}
                </span>
              </div>
              <div className={styles.yc}>
                <div className={styles.cap}>
                  Rata-rata S5 ({latestYear.angkatan})
                </div>
                <div className={styles.yv}>
                  {formatScore(latestYear.rata_rata)}
                </div>
                <span className={styles.pill}>Standar ≥ {batas}</span>
              </div>
              <div className={styles.yc}>
                <div className={styles.cap}>
                  Perlu Tes Ulang ({latestYear.angkatan})
                </div>
                <div className={styles.yv}>
                  {latestYear.perlu_tes_ulang} mhs
                </div>
                <span className={styles.dpill}>
                  Skor &lt; {batas} (Tes ke-2)
                </span>
                {latestYear.pendampingan > 0 && (
                  <span className={styles.cap}>
                    {latestYear.pendampingan} mhs pendampingan Pusba
                  </span>
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      <section className={`${styles.card} ${styles.trend}`}>
        <div className={styles.row}>
          <div>
            <h2 className={styles.h2}>
              Grafik Tren Rata-rata Skor (Semester 1–5)
            </h2>
            <p className={styles.muted}>
              Progresi rata-rata {current.nama} • satu grafik per skala nilai
            </p>
          </div>
          <span className={styles.chip}>{current.nama}</span>
        </div>
        {panels.length === 0 ? (
          <p className={styles.state}>Belum ada data skor.</p>
        ) : (
          <div className={styles.trendGrid}>
            {panels.map((panel) => (
              <TrendChart key={panel.key} panel={panel} />
            ))}
          </div>
        )}
        <table className={styles.srOnly}>
          <caption>Rata-rata skor per semester</caption>
          <thead>
            <tr>
              <th>Semester</th>
              <th>Tes</th>
              <th>Rata-rata</th>
              <th>n</th>
            </tr>
          </thead>
          <tbody>
            {(summary?.per_semester ?? []).map((item) => (
              <tr key={item.semester}>
                <td>{item.label}</td>
                <td>{item.nama}</td>
                <td>{formatScore(item.rata_rata)}</td>
                <td>{item.n}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className={`${styles.card} ${styles.cands}`}>
        <div className={styles.row}>
          <div>
            <h2 className={styles.h2}>Rekomendasi Kandidat Terbaik</h2>
            <p className={styles.muted}>
              {candidates
                ? `Menampilkan ${Math.min(
                    candidates.total,
                    candidates.jumlah_maks,
                  )} dari ${candidates.total} kandidat RECOMMENDED di ${scopeLabel}, diurutkan dari nilai S5 tertinggi`
                : 'Memuat kandidat...'}
            </p>
          </div>
          <span className={`${styles.chip} ${styles.chipOk}`}>
            {candidates?.jumlah_maks ?? '—'} Terbaik •{' '}
            {current.level === 'universitas' ? 'Kampus' : current.nama}
          </span>
        </div>
        <div
          className={styles.candList}
          tabIndex={0}
          aria-label="Daftar peringkat kandidat terbaik"
        >
          {candidates && candidates.hasil.length === 0 ? (
            <p className={styles.state}>
              Belum ada mahasiswa berstatus RECOMMENDED pada lingkup ini.
            </p>
          ) : (
            candidates?.hasil.map((candidate) => (
              <div key={candidate.nim} className={styles.cand}>
                <div className={styles.candL}>
                  <span
                    className={`${styles.rank} ${
                      candidate.peringkat <= 3 ? styles.rankTop : ''
                    }`}
                  >
                    #{candidate.peringkat}
                  </span>
                  <div className={styles.candInfo}>
                    <b>
                      {candidate.nama}{' '}
                      <span className={styles.cap}>• {candidate.nim}</span>
                    </b>
                    <span className={styles.cap}>
                      {candidate.prodi.nama} • {candidate.fakultas.nama}
                    </span>
                  </div>
                </div>
                <div className={styles.candR}>
                  <span className={styles.dpill}>
                    S5: {formatScore(candidate.nilai)}
                  </span>
                  <span className={styles.recBadge}>RECOMMENDED</span>
                </div>
              </div>
            ))
          )}
        </div>
      </section>
    </AppLayout>
  )
}

export default DashboardPage
