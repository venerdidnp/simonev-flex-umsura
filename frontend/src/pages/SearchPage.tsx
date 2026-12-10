import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'

import cariMahasiswaIcon from '../assets/icons/cari-mahasiswa.svg'
import downloadReportIcon from '../assets/icons/download-report.svg'
import recommendedIcon from '../assets/icons/recommended.svg'
import AppLayout from '../components/AppLayout'
import {
  api,
  getErrorMessage,
} from '../services/api'
import type {
  JenisTes,
  ProfileData,
  ReferenceData,
  StudentInfo,
  TrendData,
  TrendPoint,
} from '../services/api'
import styles from './SearchPage.module.css'

const chartPositions = [61, 142.6, 224, 305.5, 379]
const chartTop = 51.9
const chartBottom = 167
const chartHeight = chartBottom - chartTop

const statusLabels: Record<string, string> = {
  RECOMMENDED: 'Recommended',
  NOT_RECOMMENDED: 'Not Recommended',
  DATA_BELUM_LENGKAP: 'Data Belum Lengkap',
}

const testShortNames: Record<string, string> = {
  MAPPING: 'Map',
  MKU: 'MKU',
  CONVERSATION: 'Conv',
  TOEIC_PEMBELAJARAN: 'Sim',
  TOEIC_INTERNASIONAL: 'Asli',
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

function formatGain(value: string | null): string {
  const parsed = numberValue(value)
  if (parsed === null) return '—'
  const sign = parsed >= 0 ? '+' : ''
  return `${sign}${formatScore(String(parsed))} poin`
}

function initialsFor(name: string): string {
  const initials = name
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()
  return initials || '—'
}

function maxForSemester(
  jenisTes: JenisTes[] | undefined,
  semester: number,
): string {
  const found = jenisTes?.find((item) => item.semester === semester)
  return found?.nilai_maks ?? (semester === 2 || semester === 3 ? '100' : '990')
}

function chartY(point: TrendPoint): number {
  const value = numberValue(point.nilai) ?? 0
  const max = point.semester === 2 || point.semester === 3 ? 100 : 990
  return chartBottom - (Math.min(value, max) / max) * chartHeight
}

function buildSmoothPath(points: { x: number; y: number }[]): string {
  if (points.length === 0) return ''

  let path = `M${points[0].x},${points[0].y}`
  for (let index = 0; index < points.length - 1; index += 1) {
    const previous = points[index - 1] ?? points[index]
    const current = points[index]
    const next = points[index + 1]
    const afterNext = points[index + 2] ?? next
    const controlOneX = current.x + (next.x - previous.x) / 6
    const controlOneY = current.y + (next.y - previous.y) / 6
    const controlTwoX = next.x - (afterNext.x - current.x) / 6
    const controlTwoY = next.y - (afterNext.y - current.y) / 6
    path += ` C${controlOneX},${controlOneY} ${controlTwoX},${controlTwoY} ${next.x},${next.y}`
  }
  return path
}

function SearchPage() {
  const [references, setReferences] = useState<ReferenceData | null>(null)
  const [query, setQuery] = useState('00000000001')
  const [results, setResults] = useState<StudentInfo[]>([])
  const [profile, setProfile] = useState<ProfileData | null>(null)
  const [trend, setTrend] = useState<TrendData | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isExporting, setIsExporting] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    api
      .getReferences()
      .then(setReferences)
      .catch(() => setReferences(null))
  }, [])

  const loadStudent = async (nim: string) => {
    setIsLoading(true)
    setError('')

    try {
      const [profileResponse, trendResponse] = await Promise.all([
        api.getStudent(nim),
        api.getTrend(nim),
      ])
      setProfile(profileResponse)
      setTrend(trendResponse)
    } catch (loadError: unknown) {
      setProfile(null)
      setTrend(null)
      setError(getErrorMessage(loadError))
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    let active = true

    api
      .searchStudents('00000000001')
      .then((found) => {
        if (!active) return
        setResults(found)
        if (found[0]) {
          return loadStudent(found[0].nim)
        }
        setError('Data mahasiswa contoh tidak ditemukan.')
        setIsLoading(false)
      })
      .catch((loadError: unknown) => {
        if (active) {
          setError(getErrorMessage(loadError))
          setIsLoading(false)
        }
      })

    return () => {
      active = false
    }
    // Muat data contoh hanya sekali saat halaman dibuka.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleSearch = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const keyword = query.trim()

    if (!keyword) {
      setError('Masukkan NIM atau nama mahasiswa.')
      return
    }

    setIsLoading(true)
    setError('')

    try {
      const found = await api.searchStudents(keyword)
      setResults(found)

      if (found[0]) {
        await loadStudent(found[0].nim)
      } else {
        setProfile(null)
        setTrend(null)
        setIsLoading(false)
        setError('Mahasiswa tidak ditemukan.')
      }
    } catch (loadError: unknown) {
      setIsLoading(false)
      setError(getErrorMessage(loadError))
    }
  }

  const handleQuickSelect = (nim: string) => {
    setQuery(nim)
    void loadStudent(nim)
  }

  const handleExport = async () => {
    if (!profile) return

    setIsExporting(true)
    setError('')
    try {
      await api.downloadPdf('profil', { nim: profile.mahasiswa.nim })
    } catch (exportError: unknown) {
      setError(getErrorMessage(exportError))
    } finally {
      setIsExporting(false)
    }
  }

  const student = profile?.mahasiswa
  const points = (trend?.titik_tren ?? profile?.titik_tren ?? []).map(
    (point, index) => ({
      ...point,
      chartX: chartPositions[index] ?? chartPositions[chartPositions.length - 1],
      chartY: chartY(point),
      available: numberValue(point.nilai) !== null,
    }),
  )
  const availablePoints = points.filter((point) => point.available)
  const linePath = buildSmoothPath(
    availablePoints.map((point) => ({
      x: point.chartX,
      y: point.chartY,
    })),
  )
  const areaPath =
    availablePoints.length > 0
      ? `${linePath} L${
          availablePoints[availablePoints.length - 1].chartX
        },${chartBottom} L${availablePoints[0].chartX},${chartBottom} Z`
      : ''
  const classAverage = profile?.rata_rata_kelas_s2_s3.rata_rata ?? null

  return (
    <AppLayout
      activeNav="search"
      label="Cari Mahasiswa"
      labelIcon={cariMahasiswaIcon}
    >
      <section className={`${styles.card} ${styles.search}`}>
        <form className={styles.sbox} role="search" onSubmit={handleSearch}>
          <span className={styles.ms}>search</span>
          <input
            type="search"
            value={query}
            placeholder="Cari berdasarkan NIM atau nama mahasiswa"
            aria-label="Cari mahasiswa"
            onChange={(event) => setQuery(event.target.value)}
          />
        </form>
        <div className={styles.quick}>
          <span className={styles.cap}>Contoh cepat:</span>
          {results.length === 0 ? (
            <span className={styles.cap}>Belum ada hasil.</span>
          ) : (
            results.slice(0, 3).map((result) => (
              <button
                key={result.nim}
                type="button"
                className={`${styles.qc} ${
                  profile?.mahasiswa.nim === result.nim ? styles.on : ''
                }`}
                onClick={() => handleQuickSelect(result.nim)}
              >
                {result.nim} • {result.nama}
              </button>
            ))
          )}
        </div>
      </section>

      {error && (
        <section className={styles.card}>
          <p className={styles.state} role="alert">
            {error}
          </p>
        </section>
      )}

      {!profile || !student ? (
        <section className={styles.card}>
          <p className={styles.state}>
            {isLoading ? 'Memuat data mahasiswa...' : 'Pilih mahasiswa untuk melihat detail.'}
          </p>
        </section>
      ) : (
        <>
          <section className={`${styles.card} ${styles.prow}`}>
            <div className={styles.pav}>{initialsFor(student.nama)}</div>
            <div className={styles.pinfo}>
              <div className={styles.pname}>
                <h2>{student.nama}</h2>
                <span className={styles.cap}>NIM {student.nim}</span>
              </div>
              <div className={styles.tg}>
                <span>{student.prodi.nama}</span>
                <span>{student.fakultas.nama}</span>
                <span>Angkatan {student.angkatan}</span>
              </div>
            </div>
            <div className={styles.acts}>
              <span
                className={`${styles.rec} ${
                  profile.status_rekomendasi !== 'RECOMMENDED'
                    ? styles.nr
                    : ''
                }`}
              >
                <img src={recommendedIcon} alt="" aria-hidden="true" />
                {statusLabels[profile.status_rekomendasi] ??
                  profile.status_rekomendasi}
              </span>
              <span className={styles.sb}>
                {profile.kategori ?? 'Belum Lengkap'}
              </span>
              {profile.tes_ulang.status && (
                <span
                  className={`${styles.retest} ${
                    profile.tes_ulang.status === 'PENDAMPINGAN'
                      ? styles.retestPusba
                      : ''
                  }`}
                  title={`Batas lulus ${profile.tes_ulang.batas_lulus}`}
                >
                  {profile.tes_ulang.status === 'PENDAMPINGAN'
                    ? 'Pendampingan Pusba'
                    : 'Perlu Tes Ulang'}
                </span>
              )}
              <button
                type="button"
                className={styles.dl}
                onClick={handleExport}
                disabled={isExporting}
              >
                <img src={downloadReportIcon} alt="" aria-hidden="true" />
                {isExporting
                  ? 'Menyiapkan PDF...'
                  : 'Unduh Laporan Individu (PDF)'}
              </button>
            </div>
          </section>

          <div className={styles.stats}>
            <div className={styles.st}>
              <span className={styles.cap}>Mapping S1 (Pre-test)</span>
              <div className={styles.sv}>
                <span className={styles.big}>{formatScore(profile.s1)}</span>
                <span className={styles.cap}>skala 10–990</span>
              </div>
            </div>
            <div className={styles.st}>
              <span className={styles.cap}>TOEIC Asli S5</span>
              <div className={styles.sv}>
                <span className={`${styles.big} ${styles.g}`}>
                  {formatScore(profile.s5)}
                </span>
                <span className={styles.cap}>skala 10–990</span>
              </div>
            </div>
            <div className={`${styles.st} ${styles.gn}`}>
              <span className={styles.cap}>Peningkatan</span>
              <span className={styles.gp}>
                {formatGain(profile.peningkatan_s5_s1)}
              </span>
            </div>
            <div className={styles.st}>
              <span className={styles.cap}>Rata-rata Nilai Kelas S2–S3</span>
              <div className={styles.sv}>
                <span className={styles.big}>{formatScore(classAverage)}</span>
                <span className={styles.cap}>
                  {profile.rata_rata_kelas_s2_s3.n} sampel • skala 0–100
                </span>
              </div>
            </div>
          </div>

          <div className={styles.tgrid}>
            <section className={`${styles.card} ${styles.tcard}`}>
              <div className={styles.row}>
                <h3 className={styles.h3}>Rincian Skor 5 Semester</h3>
                <span className={styles.chip}>
                  {profile.semester.length} Evaluasi
                </span>
              </div>
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Semester</th>
                      <th>Komponen Evaluasi</th>
                      <th>Skor / Nilai</th>
                    </tr>
                  </thead>
                  <tbody>
                    {profile.semester.map((score) => (
                      <tr
                        key={score.semester}
                        className={
                          score.semester === 5 ? styles.last : undefined
                        }
                      >
                        <td>{score.label}</td>
                        <td>{score.nama}</td>
                        <td>
                          {formatScore(score.nilai)} /{' '}
                          {maxForSemester(
                            references?.jenis_tes,
                            score.semester,
                          )}
                          {(score.percobaan?.length ?? 0) > 1 && (
                            <span className={styles.attempts}>
                              {score.percobaan
                                ?.map(
                                  (item) =>
                                    `Tes ke-${item.percobaan}: ${formatScore(item.nilai)}${
                                      item.dipakai ? ' (dipakai)' : ''
                                    }`,
                                )
                                .join(' • ')}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className={`${styles.card} ${styles.tcard}`}>
              <div>
                <h3 className={styles.h3}>
                  Tren Perkembangan Skor (Semester 1–5)
                </h3>
                <p className={styles.sub2}>
                  Progresi gabungan Skala TOEIC (10–990) &amp; Skala Nilai
                  (0–100)
                </p>
              </div>
              <div className={styles.legend}>
                <span className={styles.cap}>
                  <i style={{ background: '#2e7d32' }} />
                  Skala TOEIC (10–990)
                </span>
                <span className={styles.cap}>
                  <i style={{ background: '#66bb6a' }} />
                  Skala Nilai Kelas (0–100)
                </span>
              </div>
              <svg
                className={styles.chart}
                viewBox="0 0 430 190"
                role="img"
                aria-label="Grafik tren skor semester 1 sampai 5"
              >
                <defs>
                  <linearGradient id="trenArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor="#2e7d32" stopOpacity=".18" />
                    <stop offset="1" stopColor="#2e7d32" stopOpacity="0" />
                  </linearGradient>
                </defs>
                <text
                  x="30"
                  y="30"
                  style={{ fill: '#2e7d32', fontWeight: 600 }}
                >
                  TOEIC (10–990)
                </text>
                <text x="400" y="30" textAnchor="end">
                  Nilai (0–100)
                </text>
                <line
                  x1="30"
                  x2="400"
                  y1={chartBottom}
                  y2={chartBottom}
                  stroke="#dcece0"
                  strokeDasharray="3 3"
                />
                <text x="26" y="170" textAnchor="end">
                  0
                </text>
                <text x="404" y="170">
                  0
                </text>
                <line
                  x1="30"
                  x2="400"
                  y1={128.5}
                  y2={128.5}
                  stroke="#dcece0"
                  strokeDasharray="3 3"
                />
                <text x="26" y="131.5" textAnchor="end">
                  330
                </text>
                <text x="404" y="131.5">
                  33
                </text>
                <line
                  x1="30"
                  x2="400"
                  y1={90}
                  y2={90}
                  stroke="#dcece0"
                  strokeDasharray="3 3"
                />
                <text x="26" y="93" textAnchor="end">
                  660
                </text>
                <text x="404" y="93">
                  66
                </text>
                <line
                  x1="30"
                  x2="400"
                  y1={chartTop}
                  y2={chartTop}
                  stroke="#dcece0"
                  strokeDasharray="3 3"
                />
                <text x="26" y="54.9" textAnchor="end">
                  990
                </text>
                <text x="404" y="54.9">
                  100
                </text>
                {areaPath && <path d={areaPath} fill="url(#trenArea)" />}
                {linePath && (
                  <path
                    d={linePath}
                    fill="none"
                    stroke="#2e7d32"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                  />
                )}
                {points.map((point, index) => {
                  if (!point.available) return null

                  const isLast = index === points.length - 1
                  const label = formatScore(point.nilai)
                  const labelWidth = Math.max(24, label.length * 5.5)
                  const labelX = point.chartX - labelWidth / 2
                  const labelY = point.chartY - 13

                  return (
                    <g key={point.semester}>
                      <rect
                        x={labelX}
                        y={labelY}
                        width={labelWidth}
                        height="13"
                        rx="6.5"
                        fill={isLast ? '#2e7d32' : '#f1f8f2'}
                        stroke={isLast ? '#2e7d32' : '#dcece0'}
                      />
                      <text
                        className={styles.vl}
                        x={point.chartX}
                        y={labelY + 9.5}
                        textAnchor="middle"
                        style={isLast ? { fill: '#fff' } : undefined}
                      >
                        {label}
                      </text>
                      <circle
                        cx={point.chartX}
                        cy={point.chartY}
                        r="4"
                        fill={isLast ? '#2e7d32' : '#fff'}
                        stroke={isLast ? '#fff' : '#2e7d32'}
                        strokeWidth="2"
                      />
                    </g>
                  )
                })}
                {points.map((point) => (
                  <text
                    key={`label-${point.semester}`}
                    x={point.chartX}
                    y="181"
                    textAnchor="middle"
                    style={
                      point.semester === 5
                        ? { fill: '#2e7d32', fontWeight: 600 }
                        : undefined
                    }
                  >
                    S{point.semester} (
                    {testShortNames[point.kode_tes] ?? point.kode_tes})
                  </text>
                ))}
              </svg>
            </section>
          </div>
        </>
      )}
    </AppLayout>
  )
}

export default SearchPage
