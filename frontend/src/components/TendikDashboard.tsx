import { useEffect, useState } from 'react'

import chevronRightIcon from '../assets/icons/chevron-right.svg'
import styles from '../pages/DashboardPage.module.css'
import { api, getErrorMessage } from '../services/api'
import type {
  TendikDashboardData,
  TendikItem,
  TendikStatus,
} from '../services/api'
import ScoreTrendChart from './ScoreTrendChart'

export type TendikScope = {
  id: number
  nama: string
} | null

const STATUS_TEXT: Record<TendikStatus, string> = {
  LULUS: 'Lulus',
  REMEDIAL: 'Remedial',
  BELUM_IKUT: 'Belum ikut',
}

function numberValue(value: string | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function formatScore(value: string | number | null | undefined): string {
  const parsed = typeof value === 'number' ? value : numberValue(value)
  if (parsed === null) return '—'
  return parsed.toLocaleString('id-ID', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })
}

function formatPercent(value: string | number | null | undefined): string {
  const parsed = typeof value === 'number' ? value : numberValue(value)
  if (parsed === null) return '—'
  return `${parsed.toLocaleString('id-ID', { maximumFractionDigits: 1 })}%`
}

function signed(value: number, text: string): string {
  return `${value >= 0 ? '+' : ''}${text}`
}

function initialsFor(name: string): string {
  const words = name
    .split(/[\s&]+/)
    .filter((word) => /^[A-Za-z]/.test(word) && !/^(dan|dr|sdr|sdri)\.?$/i.test(word))
  return (
    words
      .slice(0, 2)
      .map((word) => word[0].toUpperCase())
      .join('') || name.slice(0, 2).toUpperCase()
  )
}

function TendikDashboard({
  scope,
  onScopeChange,
}: {
  scope: TendikScope
  onScopeChange: (scope: TendikScope) => void
}) {
  const [data, setData] = useState<TendikDashboardData | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    api
      .getTendikDashboard(scope?.id)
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
  }, [scope?.id])

  const changeScope = (next: TendikScope) => {
    if ((next?.id ?? null) === (scope?.id ?? null)) return
    setIsLoading(true)
    setError('')
    onScopeChange(next)
  }

  const batas = data?.aturan.batas_lulus ?? 75
  const target = data?.aturan.target_persen ?? 90
  const pelatihan = data?.aturan.nama_pelatihan ?? 'Office Communication'
  const summary = data?.ringkasan
  const years = data?.tahunan ?? []
  const latestYear = years[years.length - 1]
  const previousYear = years[years.length - 2]
  const yearDelta =
    latestYear && previousYear
      ? (numberValue(latestYear.persen_lulus) ?? 0) -
        (numberValue(previousYear.persen_lulus) ?? 0)
      : null
  const gain = data?.peningkatan ?? null
  const gainValue = numberValue(gain?.nilai)
  const groups = data?.kelompok ?? []
  const staff = data?.tendik ?? []
  const isUnit = scope !== null
  const scopeName = scope?.nama ?? 'Tingkat Universitas'
  const rankedGroups = [...groups].sort(
    (first, second) =>
      (numberValue(second.persen_lulus) ?? -1) -
      (numberValue(first.persen_lulus) ?? -1),
  )
  const topStaff = staff.filter((item) => item.terbaik).slice(0, 3)

  const staffRow = (item: TendikItem) => (
    <div key={item.nip} className={styles.frow}>
      <div className={styles.ava}>{initialsFor(item.nama)}</div>
      <div className={styles.fname}>
        <b>{item.nama}</b>
        <span className={styles.cap}>NIP {item.nip}</span>
      </div>
      <div className={styles.bars}>
        <span className={styles.b1}>
          {item.skor.length > 0
            ? item.skor
                .map((skor) => `${skor.tahun}: ${formatScore(skor.nilai)}`)
                .join(' • ')
            : 'Belum ikut pelatihan'}
        </span>
        {item.terbaik && (
          <span className={styles.b2}>
            Nilai Akhir: {formatScore(item.terbaik.nilai)}
          </span>
        )}
      </div>
      <div className={styles.fr}>
        <span className={styles.cap}>nilai tertinggi</span>
        <span
          className={`${styles.pill} ${
            item.status === 'LULUS' ? styles.pillOk : ''
          }`}
        >
          {item.status === 'LULUS'
            ? `Lulus ≥ ${batas}`
            : STATUS_TEXT[item.status]}
        </span>
      </div>
    </div>
  )

  return (
    <>
      <section className={`${styles.card} ${styles.hero}`}>
        <div className={styles.hd}>
          <div>
            <h1 className={styles.h1}>Monitoring &amp; Evaluasi Program FLEX</h1>
            <p>
              Pusat Bahasa Universitas • Pelatihan {pelatihan} Tenaga
              Kependidikan (Tendik)
            </p>
          </div>
          <nav className={styles.crumbs} aria-label="Jalur drill-down">
            <button
              type="button"
              className={`${styles.cb} ${!isUnit ? styles.on : ''}`}
              onClick={() => changeScope(null)}
            >
              Tingkat Universitas
            </button>
            {scope && (
              <>
                <img
                  className={styles.crumb}
                  src={chevronRightIcon}
                  alt=""
                  aria-hidden="true"
                />
                <button type="button" className={`${styles.cb} ${styles.on}`}>
                  {scope.nama}
                </button>
              </>
            )}
          </nav>
        </div>

        {error && (
          <p className={styles.state} role="alert">
            {error}
          </p>
        )}

        <div className={styles.kpis}>
          <div className={styles.kpi}>
            <div className={styles.cap}>Total Tendik</div>
            <div className={styles.kv}>
              <span className={styles.big}>{summary?.jumlah_tendik ?? 0}</span>
              <span className={styles.pill}>
                n = {summary?.jumlah_tendik ?? 0}
              </span>
            </div>
            <div className={styles.ksub}>
              {isUnit ? scopeName : `${groups.length} Unit Kerja & Biro`}
            </div>
          </div>
          <div className={styles.kpi}>
            <div className={styles.cap}>Peserta {pelatihan}</div>
            <div className={styles.kv}>
              <span className={styles.big}>{summary?.peserta ?? 0}</span>
              <span className={styles.pill}>
                {summary?.belum_ikut ?? 0} belum ikut
              </span>
            </div>
            <div className={styles.ksub}>
              {formatPercent(summary?.persen_partisipasi)} partisipasi
            </div>
          </div>
          <div className={styles.kpi}>
            <div className={styles.cap}>Rata-rata Nilai Akhir</div>
            <div className={styles.kv}>
              <span className={`${styles.big} ${styles.g}`}>
                {formatScore(summary?.rata_rata)}
              </span>
              <span className={styles.pill}>n = {summary?.peserta ?? 0}</span>
            </div>
            <div className={styles.ksub}>
              Skala 0–100 • nilai tertinggi per tendik
            </div>
          </div>
          <div className={styles.kpi}>
            <div className={styles.cap}>Peningkatan Tahunan</div>
            <div className={styles.kv}>
              <span className={styles.gain}>
                {gainValue === null
                  ? '—'
                  : signed(gainValue, `${formatScore(gainValue)} poin`)}
              </span>
            </div>
            <div className={styles.ksub}>
              {gain
                ? `Rata-rata ${gain.ke_tahun} dibanding ${gain.dari_tahun}`
                : 'Butuh nilai minimal dua tahun'}
            </div>
          </div>
          <div className={styles.kpi}>
            <div className={styles.cap}>Kelulusan Pelatihan</div>
            <div className={styles.kv}>
              <span className={styles.big}>
                {formatPercent(summary?.persen_lulus)}
              </span>
              <span
                className={`${styles.pill} ${
                  summary?.target_tercapai ? styles.pillOk : ''
                }`}
              >
                Target {target}%
              </span>
            </div>
            <div className={styles.ksub}>
              {summary && summary.peserta > 0
                ? `${summary.lulus}/${summary.peserta} tendik ≥ ${batas} • ${
                    summary.target_tercapai ? 'Tercapai' : `Belum capai ${target}%`
                  }`
                : 'Belum ada peserta'}
            </div>
          </div>
        </div>

        <div>
          <div className={styles.secH}>
            <h2 className={styles.h2}>
              {isUnit
                ? `Daftar Tendik ${scopeName}`
                : `Ringkasan Capaian ${pelatihan} per Unit`}
            </h2>
            <span className={styles.cap}>
              {isUnit
                ? 'Urut dari nilai akhir tertinggi'
                : `Nilai Akhir Pelatihan ${pelatihan} (Standar ≥ ${batas}) • klik untuk melihat tendik`}
            </span>
          </div>
          <div className={styles.rows}>
            {isLoading && !data ? (
              <p className={styles.state}>Memuat data tendik...</p>
            ) : isUnit ? (
              staff.length === 0 ? (
                <p className={styles.state}>Belum ada tendik di unit ini.</p>
              ) : (
                staff.map(staffRow)
              )
            ) : groups.length === 0 ? (
              <p className={styles.state}>
                Belum ada data tendik. Tambahkan lewat menu Data Tendik.
              </p>
            ) : (
              groups.map((group) => (
                <button
                  key={group.id_unit}
                  type="button"
                  className={styles.frow}
                  onClick={() =>
                    changeScope({ id: group.id_unit, nama: group.nama })
                  }
                >
                  <div className={styles.ava}>{initialsFor(group.nama)}</div>
                  <div className={styles.fname}>
                    <b>{group.nama}</b>
                    <span className={styles.cap}>
                      n = {group.jumlah_tendik} tendik
                    </span>
                  </div>
                  <div className={styles.bars}>
                    <span className={styles.b1}>{pelatihan}</span>
                    <span className={styles.b2}>
                      Nilai Akhir: {formatScore(group.rata_rata)}
                    </span>
                  </div>
                  <div className={styles.fr}>
                    <span className={styles.cap}>
                      {group.lulus}/{group.peserta} lulus (
                      {formatPercent(group.persen_lulus)})
                    </span>
                    <span className={styles.lnk}>Lihat Tendik →</span>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      </section>

      <div className={styles.grid2}>
        <section className={`${styles.card} ${styles.col}`}>
          <div className={styles.row}>
            <h3 className={styles.h3}>
              {isUnit ? 'Nilai Tertinggi' : 'Kelulusan per Unit'}
            </h3>
            <span className={styles.chip}>
              {isUnit ? `${staff.length} Tendik` : `${groups.length} Unit`}
            </span>
          </div>
          <div className={styles.list}>
            {isUnit ? (
              topStaff.length === 0 ? (
                <p className={styles.state}>Belum ada nilai.</p>
              ) : (
                topStaff.map((item, index) => (
                  <div
                    key={item.nip}
                    className={`${styles.sc} ${
                      index === 0 ? styles.featured : ''
                    }`}
                  >
                    <div className={styles.row}>
                      <b>{item.nama}</b>
                      <span
                        className={`${styles.npill} ${
                          index === 0 ? '' : styles.w
                        }`}
                      >
                        • {item.terbaik?.tahun}
                      </span>
                    </div>
                    <div className={styles.tags}>
                      <span className={index === 0 ? styles.t1 : styles.t3}>
                        NIP {item.nip}
                      </span>
                      <span className={index === 0 ? styles.t2 : styles.t4}>
                        Nilai: {formatScore(item.terbaik?.nilai)}
                      </span>
                    </div>
                  </div>
                ))
              )
            ) : rankedGroups.length === 0 ? (
              <p className={styles.state}>Belum ada data.</p>
            ) : (
              rankedGroups.slice(0, 3).map((group, index) => {
                const featured = index === 0 && group.peserta > 0
                return (
                  <button
                    key={group.id_unit}
                    type="button"
                    className={`${styles.sc} ${
                      featured ? styles.featured : ''
                    }`}
                    onClick={() =>
                      changeScope({ id: group.id_unit, nama: group.nama })
                    }
                  >
                    <div className={styles.row}>
                      <b>{group.nama}</b>
                      <span
                        className={`${styles.npill} ${
                          featured ? '' : styles.w
                        }`}
                      >
                        • n = {group.peserta}
                      </span>
                    </div>
                    {featured && (
                      <span className={styles.muted}>
                        Persentase kelulusan tertinggi
                      </span>
                    )}
                    <div className={styles.tags}>
                      <span className={featured ? styles.t1 : styles.t3}>
                        {formatPercent(group.persen_lulus)} lulus
                      </span>
                      <span className={featured ? styles.t2 : styles.t4}>
                        Nilai: {formatScore(group.rata_rata)}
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
            <h2 className={styles.h2}>Perkembangan Tahunan {pelatihan}</h2>
            <span
              className={`${styles.chip} ${
                latestYear?.target_tercapai ? styles.chipOk : ''
              }`}
            >
              {latestYear
                ? `Target: ${target}% • ${
                    latestYear.target_tercapai
                      ? `Tercapai (${latestYear.tahun})`
                      : 'Belum Tercapai'
                  }`
                : `Target: ${target}%`}
            </span>
          </div>
          {isLoading && !data ? (
            <p className={styles.state}>Memuat perkembangan tahunan...</p>
          ) : !latestYear ? (
            <p className={styles.state}>Belum ada nilai pada lingkup ini.</p>
          ) : (
            <>
              <div className={styles.yg}>
                {previousYear ? (
                  <div className={styles.yc}>
                    <div className={styles.yr}>{previousYear.tahun}</div>
                    <div className={styles.ylab}>Kelulusan Tendik</div>
                    <div className={styles.yv}>
                      {formatPercent(previousYear.persen_lulus)}
                    </div>
                    <span className={styles.pill}>
                      {previousYear.lulus}/{previousYear.peserta} tendik
                    </span>
                  </div>
                ) : (
                  <div className={styles.yc}>
                    <div className={styles.yr}>—</div>
                    <div className={styles.ylab}>Tahun sebelumnya</div>
                    <div className={styles.yv}>—</div>
                    <span className={styles.pill}>Belum ada nilai</span>
                  </div>
                )}
                <div className={styles.yc}>
                  <div className={`${styles.yr} ${styles.hi}`}>
                    {latestYear.tahun}
                  </div>
                  <div className={styles.ylab}>Kelulusan Tendik</div>
                  <div className={`${styles.yv} ${styles.gr}`}>
                    {formatPercent(latestYear.persen_lulus)}
                  </div>
                  <span className={`${styles.dpill} ${styles.dk}`}>
                    {yearDelta !== null && previousYear
                      ? `${signed(yearDelta, formatPercent(yearDelta))} dr ${previousYear.tahun} • `
                      : `${latestYear.lulus}/${latestYear.peserta} tendik • `}
                    {latestYear.target_tercapai ? 'Tercapai' : `Target ${target}%`}
                  </span>
                </div>
                <div className={styles.yc}>
                  <div className={styles.cap}>
                    Rata-rata Nilai Akhir ({latestYear.tahun})
                  </div>
                  <div className={styles.yv}>
                    {formatScore(latestYear.rata_rata)}
                  </div>
                  <span className={styles.pill}>
                    {latestYear.n_tes} peserta • Standar ≥ {batas}
                  </span>
                </div>
                <div className={styles.yc}>
                  <div className={styles.cap}>Belum Tuntas</div>
                  <div className={styles.yv}>
                    {summary?.remedial ?? 0} tendik
                  </div>
                  <span className={styles.dpill}>
                    Nilai &lt; {batas} (Remedial)
                  </span>
                  {(summary?.belum_ikut ?? 0) > 0 && (
                    <span className={styles.cap}>
                      + {summary?.belum_ikut} tendik belum ikut
                    </span>
                  )}
                </div>
              </div>
              <p className={styles.muted}>
                Kelulusan dihitung dari peserta yang sudah punya nilai sampai
                tahun tersebut, memakai nilai tertinggi (remedial dicatat di
                tahun berikutnya).
              </p>
            </>
          )}
        </section>
      </div>

      <section className={`${styles.card} ${styles.trend}`}>
        <div className={styles.row}>
          <div>
            <h2 className={styles.h2}>Grafik Tren Nilai Akhir {pelatihan}</h2>
            <p className={styles.muted}>
              Rata-rata nilai akhir pelatihan per tahun • {scopeName} • standar
              ≥ {batas}
            </p>
          </div>
          <span className={styles.chip}>{scopeName}</span>
        </div>
        <ScoreTrendChart
          valueLabel="Rata-rata Nilai Akhir"
          periodLabel="Tahun"
          nUnit="peserta"
          points={years.map((year) => ({
            semester: year.tahun,
            label: String(year.tahun),
            nama: '',
            nilai: year.rata_rata,
            nilai_min: '0',
            nilai_maks: '100',
            n: year.n_tes,
          }))}
        />
      </section>
    </>
  )
}

export default TendikDashboard
