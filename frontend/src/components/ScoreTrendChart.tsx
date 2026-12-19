import { useId, useState } from 'react'

import styles from './ScoreTrendChart.module.css'

/** Satu titik tren: nilai (atau rata-rata) satu semester. */
export type TrendChartPoint = {
  semester: number
  label: string
  nama: string
  nilai: string | null
  nilai_min: string
  nilai_maks: string
  /** Jumlah data di balik nilai (untuk rata-rata); opsional. */
  n?: number
  /** Nilai minimal kegiatan (aturan); dipakai bila skala tes berbeda-beda. */
  minimal?: string | null
}

const CHART = { width: 1040, height: 196, right: 84, top: 30, bottom: 48 }

function numberValue(value: string | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function formatScore(value: number | string | null | undefined): string {
  const parsed = typeof value === 'number' ? value : numberValue(value)
  if (parsed === null) return '—'
  return parsed.toLocaleString('id-ID', { maximumFractionDigits: 1 })
}

/** 'S1 Mapping', tetapi 'TOEIC Public Test' (label sudah ada di nama). */
function judulTitik(point: TrendChartPoint, pemisah = ' '): string {
  if (!point.nama) return point.label
  if (point.nama.toLowerCase().includes(point.label.toLowerCase())) {
    return point.nama
  }
  return `${point.label}${pemisah}${point.nama}`
}

function scaleText(point: TrendChartPoint): string {
  return `${formatScore(point.nilai_min)}–${formatScore(point.nilai_maks)}`
}

function minimalOf(point: TrendChartPoint): number | null {
  const minimal = numberValue(point.minimal)
  return minimal !== null && minimal > 0 ? minimal : null
}

function formatRasio(value: number): string {
  return `${Math.round(value * 100)}%`
}

/** Posisi nilai pada skala tesnya sendiri: 0 = batas bawah, 1 = batas atas. */
function ratio(point: TrendChartPoint, value: number): number {
  const min = Number(point.nilai_min)
  const max = Number(point.nilai_maks)
  const range = max - min || 1
  return Math.min(Math.max((value - min) / range, 0), 1)
}

/**
 * Tren skor dalam satu garis. Bila semua titik memakai skala yang sama,
 * sumbu y menampilkan nilai aslinya. Bila skalanya berbeda (mis. 0-100 dan
 * 10-990) dan tiap titik punya nilai minimal, tinggi titik = nilai dibagi
 * minimal kegiatannya (garis 100% = batas minimal), jadi titik bisa
 * dibandingkan. Tanpa minimal, tinggi titik = posisinya pada skala tes
 * masing-masing. Label di atas titik selalu nilai asli.
 */
function ScoreTrendChart({
  points,
  valueLabel = 'Nilai',
  periodLabel = 'Semester',
  nUnit = 'mahasiswa',
}: {
  points: TrendChartPoint[]
  valueLabel?: string
  /** Nama sumbu x, mis. 'Semester' atau 'Tahun'. */
  periodLabel?: string
  /** Satuan n pada tooltip, mis. 'mahasiswa' atau 'tes'. */
  nUnit?: string
}) {
  const gradientId = useId()
  const [hovered, setHovered] = useState<number | null>(null)

  const sorted = [...points].sort((a, b) => a.semester - b.semester)
  if (sorted.length === 0) {
    return <p className={styles.empty}>Belum ada data skor.</p>
  }

  const mixedScale = new Set(sorted.map(scaleText)).size > 1
  const berisi = sorted.filter((point) => numberValue(point.nilai) !== null)
  const modeMinimal =
    mixedScale &&
    berisi.length > 0 &&
    berisi.every((point) => minimalOf(point) !== null)
  const rasioBerisi = berisi.map(
    (point) => (numberValue(point.nilai) ?? 0) / (minimalOf(point) ?? 1),
  )
  // Rentang sumbu: minimal 50%–150%, melebar bila ada nilai di luar itu.
  const rasioBawah = Math.max(
    0,
    Math.min(0.5, Math.floor(Math.min(...rasioBerisi, 1) * 10) / 10 - 0.1),
  )
  const rasioAtas = Math.max(
    1.5,
    Math.ceil(Math.max(...rasioBerisi, 1) * 10) / 10 + 0.1,
  )
  const posisi = (point: TrendChartPoint, value: number): number => {
    if (!modeMinimal) return ratio(point, value)
    const rasio = value / (minimalOf(point) ?? 1)
    return Math.min(
      Math.max((rasio - rasioBawah) / (rasioAtas - rasioBawah), 0),
      1,
    )
  }
  const posisiMinimal = (1 - rasioBawah) / (rasioAtas - rasioBawah)
  const left = mixedScale ? 84 : 76
  const plotWidth = CHART.width - left - CHART.right
  const plotHeight = CHART.height - CHART.top - CHART.bottom
  const baseline = CHART.top + plotHeight
  const count = sorted.length
  const slot = plotWidth / Math.max(count - 1, 1)
  const xFor = (index: number) =>
    left + (count === 1 ? plotWidth / 2 : (plotWidth * index) / (count - 1))
  const yForRatio = (value: number) => CHART.top + plotHeight * (1 - value)

  const plotted = sorted.flatMap((point, index) => {
    const value = numberValue(point.nilai)
    return value === null
      ? []
      : [{ index, value, x: xFor(index), y: yForRatio(posisi(point, value)) }]
  })
  const lastPlotted = plotted[plotted.length - 1]?.index
  const linePoints = plotted
    .map((item) => `${item.x.toFixed(1)},${item.y.toFixed(1)}`)
    .join(' ')
  const areaPoints =
    plotted.length > 1
      ? `${linePoints} ${plotted[plotted.length - 1].x.toFixed(1)},${baseline} ${plotted[0].x.toFixed(1)},${baseline}`
      : ''

  const first = sorted[0]
  const ticks = modeMinimal
    ? [0, 1].map((value) => ({
        value,
        label: formatRasio(rasioBawah + (rasioAtas - rasioBawah) * value),
      }))
    : [0, 0.5, 1].map((value) => ({
        value,
        label: mixedScale
          ? null
          : formatScore(
              Number(first.nilai_min) +
                (Number(first.nilai_maks) - Number(first.nilai_min)) * value,
            ),
      }))

  const active = hovered === null ? null : sorted[hovered]
  const activeX = hovered === null ? 0 : xFor(hovered)
  const tipAlign =
    hovered === null || count === 1
      ? styles.tipCenter
      : hovered === 0
        ? styles.tipStart
        : hovered === count - 1
          ? styles.tipEnd
          : styles.tipCenter

  return (
    <>
      <div className={styles.scroll}>
        <div className={styles.plot}>
          <svg
            viewBox={`0 0 ${CHART.width} ${CHART.height}`}
            role="img"
            aria-label={`${valueLabel} ${sorted
              .map((point) => `${point.label} ${formatScore(point.nilai)}`)
              .join(', ')}`}
          >
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" className={styles.areaTop} />
                <stop offset="100%" className={styles.areaBottom} />
              </linearGradient>
            </defs>

            {ticks.map((tick) => (
              <g key={tick.value}>
                <line
                  x1={left}
                  x2={CHART.width - CHART.right}
                  y1={yForRatio(tick.value)}
                  y2={yForRatio(tick.value)}
                  className={tick.value === 0 ? styles.base : styles.grid}
                />
                {tick.label && (
                  <text
                    x={left - 10}
                    y={yForRatio(tick.value)}
                    className={styles.axis}
                    textAnchor="end"
                    dominantBaseline="middle"
                  >
                    {tick.label}
                  </text>
                )}
              </g>
            ))}

            {modeMinimal && (
              <g>
                <line
                  x1={left}
                  x2={CHART.width - CHART.right}
                  y1={yForRatio(posisiMinimal)}
                  y2={yForRatio(posisiMinimal)}
                  className={styles.minLine}
                />
                {/* Di ujung kanan garis, agar tidak bertabrakan dengan angka titik pertama. */}
                <text
                  x={CHART.width - CHART.right + 16}
                  y={yForRatio(posisiMinimal)}
                  className={styles.minText}
                  textAnchor="start"
                  dominantBaseline="middle"
                >
                  minimal
                </text>
              </g>
            )}

            {hovered !== null && (
              <line
                x1={activeX}
                x2={activeX}
                y1={CHART.top}
                y2={baseline}
                className={styles.cross}
              />
            )}

            {areaPoints && (
              <polygon points={areaPoints} fill={`url(#${gradientId})`} />
            )}
            {plotted.length > 1 && (
              <polyline points={linePoints} className={styles.line} />
            )}

            {sorted.map((point, index) => {
              const x = xFor(index)
              const item = plotted.find((entry) => entry.index === index)
              const emphasis = index === lastPlotted
              const isHovered = hovered === index
              return (
                <g key={point.semester}>
                  <text
                    x={x}
                    y={baseline + 22}
                    className={emphasis ? styles.xLabelStrong : styles.xLabel}
                    textAnchor="middle"
                  >
                    {judulTitik(point)}
                  </text>
                  {mixedScale && (
                    <text
                      x={x}
                      y={baseline + 38}
                      className={styles.scale}
                      textAnchor="middle"
                    >
                      {modeMinimal && minimalOf(point) !== null
                        ? `minimal ≥ ${formatScore(minimalOf(point))}`
                        : `Skala ${scaleText(point)}`}
                    </text>
                  )}
                  {item ? (
                    <>
                      <circle
                        cx={x}
                        cy={item.y}
                        r={isHovered || emphasis ? 6 : 5}
                        className={emphasis ? styles.dotStrong : styles.dot}
                      />
                      <text
                        x={x}
                        y={item.y - 13}
                        className={
                          modeMinimal && item.value < (minimalOf(point) ?? 0)
                            ? styles.valUnder
                            : emphasis
                              ? styles.valStrong
                              : styles.val
                        }
                        textAnchor="middle"
                      >
                        {formatScore(item.value)}
                      </text>
                    </>
                  ) : (
                    <text
                      x={x}
                      y={baseline - 8}
                      className={styles.scale}
                      textAnchor="middle"
                    >
                      Belum ada
                    </text>
                  )}
                  <rect
                    x={x - slot / 2}
                    y={CHART.top - 20}
                    width={slot}
                    height={plotHeight + 20}
                    className={styles.hit}
                    onMouseEnter={() => setHovered(index)}
                    onMouseLeave={() => setHovered(null)}
                  />
                </g>
              )
            })}
          </svg>

          {active && (
            <div
              className={`${styles.tip} ${tipAlign}`}
              style={{ left: `${(activeX / CHART.width) * 100}%` }}
              role="status"
            >
              <b>
                {judulTitik(active, ' • ')}
              </b>
              <span>
                {valueLabel} {formatScore(active.nilai)}
              </span>
              <span>Skala {scaleText(active)}</span>
              {minimalOf(active) !== null && (
                <span>Minimal ≥ {formatScore(minimalOf(active))}</span>
              )}
              {active.n !== undefined && (
                <span>
                  n = {active.n} {nUnit}
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {modeMinimal ? (
        <p className={styles.note}>
          Tes memakai skala berbeda, jadi tinggi titik dibandingkan dengan nilai
          minimal kegiatannya masing-masing. Titik di atas garis putus-putus
          berarti sudah capai minimal; angka merah berarti masih di bawah
          minimal. Angka di atas titik adalah nilai aslinya.
        </p>
      ) : (
        mixedScale && (
          <p className={styles.note}>
            Tes memakai skala berbeda, jadi tinggi titik menunjukkan posisi nilai
            pada skala tesnya masing-masing. Angka di atas titik adalah nilai
            aslinya.
          </p>
        )
      )}

      <table className={styles.srOnly}>
        <caption>
          {valueLabel} per {periodLabel.toLowerCase()}
        </caption>
        <thead>
          <tr>
            <th>{periodLabel}</th>
            {sorted.some((point) => point.nama) && <th>Tes</th>}
            <th>{valueLabel}</th>
            <th>Skala</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((point) => (
            <tr key={point.semester}>
              <td>{point.label}</td>
              {sorted.some((item) => item.nama) && <td>{point.nama}</td>}
              <td>{formatScore(point.nilai)}</td>
              <td>{scaleText(point)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}

export default ScoreTrendChart
