import { useState } from 'react'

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
}

type Panel = {
  key: string
  min: number
  max: number
  points: TrendChartPoint[]
}

const CHART = { width: 320, height: 170, left: 40, right: 18, top: 22, bottom: 34 }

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

/** Semester berurutan dengan skala yang sama digabung dalam satu panel. */
function toPanels(points: TrendChartPoint[]): Panel[] {
  const panels: Panel[] = []
  for (const point of [...points].sort((a, b) => a.semester - b.semester)) {
    const min = Number(point.nilai_min)
    const max = Number(point.nilai_maks)
    const last = panels[panels.length - 1]
    if (last && last.min === min && last.max === max) {
      last.points.push(point)
    } else {
      panels.push({ key: String(point.semester), min, max, points: [point] })
    }
  }
  return panels
}

function TrendPanel({
  panel,
  valueLabel,
  nUnit,
}: {
  panel: Panel
  valueLabel: string
  nUnit: string
}) {
  const [hovered, setHovered] = useState<number | null>(null)
  const plotWidth = CHART.width - CHART.left - CHART.right
  const plotHeight = CHART.height - CHART.top - CHART.bottom
  const range = panel.max - panel.min || 1
  const count = panel.points.length
  const slot = plotWidth / Math.max(count, 2)
  const xFor = (index: number) =>
    CHART.left + (count === 1 ? plotWidth / 2 : (plotWidth * index) / (count - 1))
  const yFor = (value: number) =>
    CHART.top +
    plotHeight -
    ((Math.min(Math.max(value, panel.min), panel.max) - panel.min) / range) *
      plotHeight
  const ticks = [panel.min, panel.min + range / 2, panel.max]

  const plotted = panel.points.flatMap((point, index) => {
    const value = numberValue(point.nilai)
    return value === null ? [] : [{ index, value }]
  })
  const path = plotted
    .map(
      (item, order) =>
        `${order === 0 ? 'M' : 'L'}${xFor(item.index).toFixed(1)},${yFor(item.value).toFixed(1)}`,
    )
    .join(' ')
  const active = hovered === null ? null : panel.points[hovered]

  return (
    <figure className={styles.panel}>
      <figcaption className={styles.cap}>
        {panel.points.map((point) => point.label).join(', ')} • Skala{' '}
        {formatScore(panel.min)}–{formatScore(panel.max)}
      </figcaption>
      <div className={styles.plot}>
        <svg
          viewBox={`0 0 ${CHART.width} ${CHART.height}`}
          role="img"
          aria-label={`${valueLabel} ${panel.points
            .map((point) => `${point.label} ${formatScore(point.nilai)}`)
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
                {formatScore(tick)}
              </text>
            </g>
          ))}
          {plotted.length > 1 && <path d={path} className={styles.line} />}
          {panel.points.map((point, index) => {
            const value = numberValue(point.nilai)
            const x = xFor(index)
            return (
              <g key={point.semester}>
                <text
                  x={x}
                  y={CHART.height - 12}
                  className={styles.axis}
                  textAnchor="middle"
                >
                  {point.nama ? `${point.label} ${point.nama}` : point.label}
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
                      {formatScore(value)}
                    </text>
                  </>
                )}
                <rect
                  x={x - slot / 2}
                  y={CHART.top}
                  width={slot}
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
              {active.nama ? `${active.label} • ${active.nama}` : active.label}
            </b>
            <span>
              {valueLabel} {formatScore(active.nilai)}
            </span>
            {active.n !== undefined && (
              <span>
                n = {active.n} {nUnit}
              </span>
            )}
          </div>
        )}
      </div>
    </figure>
  )
}

/**
 * Tren skor S1-S5. Tes dengan skala berbeda (mis. 0-100 dan 10-990)
 * digambar di panel terpisah, masing-masing dengan sumbunya sendiri.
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
  const panels = toPanels(points)
  if (panels.length === 0) {
    return <p className={styles.empty}>Belum ada data skor.</p>
  }
  const showTest = points.some((point) => point.nama)

  return (
    <>
      <div
        className={`${styles.grid2} ${
          panels.length === 1 ? styles.single : ''
        }`}
      >
        {panels.map((panel) => (
          <TrendPanel
            key={panel.key}
            panel={panel}
            valueLabel={valueLabel}
            nUnit={nUnit}
          />
        ))}
      </div>
      <table className={styles.srOnly}>
        <caption>
          {valueLabel} per {periodLabel.toLowerCase()}
        </caption>
        <thead>
          <tr>
            <th>{periodLabel}</th>
            {showTest && <th>Tes</th>}
            <th>{valueLabel}</th>
          </tr>
        </thead>
        <tbody>
          {points.map((point) => (
            <tr key={point.semester}>
              <td>{point.label}</td>
              {showTest && <td>{point.nama}</td>}
              <td>{formatScore(point.nilai)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}

export default ScoreTrendChart
