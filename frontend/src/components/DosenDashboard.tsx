import { useEffect, useState } from 'react'

import chevronRightIcon from '../assets/icons/chevron-right.svg'
import styles from '../pages/DashboardPage.module.css'
import { DOSEN_TANPA_PRODI, api, getErrorMessage } from '../services/api'
import type {
  DosenDashboardData,
  DosenItem,
  DosenStats,
  DosenStatus,
} from '../services/api'
import ScoreTrendChart from './ScoreTrendChart'

type Lingkup = { kode: string; nama: string }

/** null = universitas; fakultas saja = tingkat fakultas; + prodi = tingkat prodi. */
export type DosenScope = {
  fakultas: Lingkup
  prodi?: Lingkup
} | null

const STATUS_TEXT: Record<DosenStatus, string> = {
  TERCAPAI: 'Tercapai',
  PENDAMPINGAN: 'Pendampingan',
  BELUM_TES: 'Belum tes',
}

function numberValue(value: string | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function formatScore(value: string | number | null | undefined): string {
  const parsed = typeof value === 'number' ? value : numberValue(value)
  if (parsed === null) return '—'
  return parsed.toLocaleString('id-ID', { maximumFractionDigits: 0 })
}

function formatPercent(value: string | number | null | undefined): string {
  const parsed = typeof value === 'number' ? value : numberValue(value)
  if (parsed === null) return '—'
  return `${parsed.toLocaleString('id-ID', { maximumFractionDigits: 1 })}%`
}

function formatSigned(value: string | number | null | undefined): string {
  const parsed = typeof value === 'number' ? value : numberValue(value)
  if (parsed === null) return '—'
  return `${parsed >= 0 ? '+' : ''}${formatPercent(parsed)}`
}

function initialsFor(name: string): string {
  const words = name
    .replace(/^(Fakultas|Dr\.?|Prof\.?)\s+/gi, '')
    .split(/\s+/)
    .filter((word) => /^[A-Za-z]/.test(word) && word.length > 2)
  return (
    words
      .slice(0, 3)
      .map((word) => word[0].toUpperCase())
      .join('') || name.slice(0, 2).toUpperCase()
  )
}

function componentsText(stats: DosenStats): string {
  const { listening, structure, reading } = stats.rata_rata
  return `L: ${formatScore(listening)} • S: ${formatScore(structure)} • R: ${formatScore(reading)}`
}

function DosenDashboard({
  scope,
  onScopeChange,
}: {
  scope: DosenScope
  onScopeChange: (scope: DosenScope) => void
}) {
  const [data, setData] = useState<DosenDashboardData | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    api
      .getDosenDashboard(scope?.fakultas.kode, scope?.prodi?.kode)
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
  }, [scope?.fakultas.kode, scope?.prodi?.kode])

  const changeScope = (next: DosenScope) => {
    const key = (value: DosenScope) =>
      value ? `${value.fakultas.kode}/${value.prodi?.kode ?? ''}` : ''
    if (key(next) === key(scope)) return
    setIsLoading(true)
    setError('')
    onScopeChange(next)
  }

  const aturan = data?.aturan
  const batas = aturan?.batas_lulus ?? 500
  const target = aturan?.target_persen ?? 50
  const targetYear = aturan?.target_tahun ?? 2029
  const summary = data?.ringkasan
  // Skala TOEFL ITP dari backend (cadangan: 31-68 per komponen, 310-677 final).
  const skalaKomponen = (kode: string): string => {
    const item = data?.skala?.komponen.find((komponen) => komponen.kode === kode)
    return item ? `${item.nilai_min}\u2013${item.nilai_maks}` : '31\u201368'
  }
  const skorFinal = data?.skala?.skor_final ?? { nilai_min: 310, nilai_maks: 677 }
  const years = data?.tahunan ?? []
  const latestYear = years[years.length - 1]
  const previousYear = years[years.length - 2]
  const yearDelta =
    latestYear && previousYear
      ? (numberValue(latestYear.persen_tercapai) ?? 0) -
        (numberValue(previousYear.persen_tercapai) ?? 0)
      : null
  const proyeksi = data?.proyeksi ?? null
  const groups = data?.kelompok ?? []
  const lecturers = data?.dosen ?? []
  const isFaculty = scope !== null
  // Tingkat prodi: daftar dosen. Tingkat fakultas: kelompok per prodi.
  const isProdi = Boolean(scope?.prodi)
  const scopeName =
    scope?.prodi?.nama ?? scope?.fakultas.nama ?? 'Tingkat Universitas'
  const prodiTerisi = groups.filter(
    (group) => group.kode !== DOSEN_TANPA_PRODI && group.jumlah_dosen > 0,
  ).length
  const tanpaProdi = groups.find((group) => group.kode === DOSEN_TANPA_PRODI)
  const groupScope = (group: { kode: string; nama: string }): DosenScope =>
    scope
      ? { fakultas: scope.fakultas, prodi: { kode: group.kode, nama: group.nama } }
      : { fakultas: { kode: group.kode, nama: group.nama } }
  const groupBadge = (kode: string) => (kode === DOSEN_TANPA_PRODI ? '—' : kode)
  const rankedGroups = [...groups].sort(
    (first, second) =>
      (numberValue(second.persen_tercapai) ?? -1) -
      (numberValue(first.persen_tercapai) ?? -1),
  )
  const topLecturers = lecturers.filter((item) => item.terbaik).slice(0, 3)
  const targetChip = summary?.target_tercapai
    ? 'Tercapai'
    : proyeksi?.sesuai_jalur
      ? 'Sesuai jalur'
      : 'Perlu percepatan'

  const dosenRow = (item: DosenItem) => (
    <div key={item.nidn} className={styles.frow}>
      <div className={styles.ava}>{initialsFor(item.nama)}</div>
      <div className={styles.fname}>
        <b>{item.nama}</b>
        <span className={styles.cap}>NIDN/NIP {item.nidn}</span>
      </div>
      <div className={styles.bars}>
        <span className={styles.b1}>
          {item.terbaik
            ? `L: ${item.terbaik.listening} • S: ${item.terbaik.structure} • R: ${item.terbaik.reading}`
            : 'Belum ada skor'}
        </span>
        {item.terbaik && (
          <span className={styles.b2}>
            Skor Final: {item.terbaik.skor_final}
            <i>• {item.terbaik.tahun}</i>
          </span>
        )}
      </div>
      <div className={styles.fr}>
        <span className={styles.cap}>
          {item.skor.length} tes • nilai tertinggi
        </span>
        <span
          className={`${styles.pill} ${
            item.status === 'TERCAPAI' ? styles.pillOk : ''
          }`}
        >
          {item.status === 'TERCAPAI'
            ? `Capai ≥ ${batas}`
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
              Pusat Bahasa Universitas • Evaluasi TOEFL Dosen (Listening,
              Structure/Grammar, Reading &amp; Skor Final)
            </p>
          </div>
          <nav className={styles.crumbs} aria-label="Jalur drill-down">
            <button
              type="button"
              className={`${styles.cb} ${!isFaculty ? styles.on : ''}`}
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
                <button
                  type="button"
                  className={`${styles.cb} ${!isProdi ? styles.on : ''}`}
                  onClick={() => changeScope({ fakultas: scope.fakultas })}
                >
                  {scope.fakultas.nama}
                </button>
              </>
            )}
            {scope?.prodi && (
              <>
                <img
                  className={styles.crumb}
                  src={chevronRightIcon}
                  alt=""
                  aria-hidden="true"
                />
                <button type="button" className={`${styles.cb} ${styles.on}`}>
                  {scope.prodi.nama}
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
            <div className={styles.cap}>Total Dosen</div>
            <div className={styles.kv}>
              <span className={styles.big}>{summary?.jumlah_dosen ?? 0}</span>
              <span className={styles.pill}>
                {summary?.n_tes ?? 0} sudah tes
              </span>
            </div>
            <div className={styles.ksub}>
              {isProdi
                ? `${summary?.belum_tes ?? 0} dosen belum tes`
                : isFaculty
                  ? `${prodiTerisi} Prodi • ${summary?.belum_tes ?? 0} belum tes${
                      tanpaProdi ? ` • ${tanpaProdi.jumlah_dosen} belum ada prodi` : ''
                    }`
                  : `${groups.length} Fakultas • Evaluasi TOEFL`}
            </div>
          </div>
          <div className={styles.kpi}>
            <div className={styles.cap}>Rata-rata Listening</div>
            <div className={styles.kv}>
              <span className={styles.big}>
                {formatScore(summary?.rata_rata.listening)}
              </span>
              <span className={styles.pill}>n = {summary?.n_tes ?? 0}</span>
            </div>
            <div className={styles.ksub}>Komponen 1 • Skala {skalaKomponen('listening')}</div>
          </div>
          <div className={styles.kpi}>
            <div className={styles.cap}>Structure / Grammar</div>
            <div className={styles.kv}>
              <span className={styles.big}>
                {formatScore(summary?.rata_rata.structure)}
              </span>
              <span className={styles.pill}>n = {summary?.n_tes ?? 0}</span>
            </div>
            <div className={styles.ksub}>Komponen 2 • Skala {skalaKomponen('structure')}</div>
          </div>
          <div className={styles.kpi}>
            <div className={styles.cap}>Reading &amp; Skor Final</div>
            <div className={styles.kv}>
              <span className={`${styles.big} ${styles.g}`}>
                {formatScore(summary?.rata_rata.skor_final)}
              </span>
              <span className={styles.pill}>
                R: {formatScore(summary?.rata_rata.reading)}
              </span>
            </div>
            <div className={styles.ksub}>
              Skor Final {skorFinal.nilai_min}–{skorFinal.nilai_maks} • nilai tertinggi per dosen
            </div>
          </div>
          <div className={styles.kpi}>
            <div className={styles.cap}>
              Target {targetYear} (≥ {batas})
            </div>
            <div className={styles.kv}>
              <span className={styles.big}>
                {formatPercent(summary?.persen_tercapai)}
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
              {summary?.tercapai ?? 0}/{summary?.jumlah_dosen ?? 0} dosen ≥{' '}
              {batas}
              {proyeksi?.laju_per_tahun
                ? ` • ${formatSigned(proyeksi.laju_per_tahun)}/thn`
                : ''}
            </div>
          </div>
        </div>

        <div>
          <div className={styles.secH}>
            <h2 className={styles.h2}>
              {isProdi
                ? `Daftar Dosen ${scopeName}`
                : isFaculty
                  ? `Ringkasan Capaian TOEFL Dosen per Prodi • ${scopeName}`
                  : 'Ringkasan Capaian TOEFL Dosen per Fakultas'}
            </h2>
            <span className={styles.cap}>
              {isProdi
                ? 'Urut dari skor final tertinggi'
                : '3 Komponen (Listening, Structure/Grammar, Reading) + Skor Final • klik untuk melihat dosen'}
            </span>
          </div>
          <div className={styles.rows}>
            {isLoading && !data ? (
              <p className={styles.state}>Memuat data dosen...</p>
            ) : isProdi ? (
              lecturers.length === 0 ? (
                <p className={styles.state}>Belum ada dosen di prodi ini.</p>
              ) : (
                lecturers.map(dosenRow)
              )
            ) : groups.length === 0 ? (
              <p className={styles.state}>
                {isFaculty
                  ? 'Belum ada prodi atau dosen di fakultas ini.'
                  : 'Belum ada data dosen. Tambahkan lewat menu Data Dosen.'}
              </p>
            ) : (
              groups.map((group) => (
                <button
                  key={group.kode}
                  type="button"
                  className={styles.frow}
                  onClick={() => changeScope(groupScope(group))}
                >
                  <div className={styles.ava}>{groupBadge(group.kode)}</div>
                  <div className={styles.fname}>
                    <b>{group.nama}</b>
                    <span className={styles.cap}>
                      n = {group.jumlah_dosen} dosen
                    </span>
                  </div>
                  <div className={styles.bars}>
                    <span className={styles.b1}>{componentsText(group)}</span>
                    <span className={styles.b2}>
                      Skor Final: {formatScore(group.rata_rata.skor_final)}
                    </span>
                  </div>
                  <div className={styles.fr}>
                    <span className={styles.cap}>
                      {group.tercapai}/{group.jumlah_dosen} capai ≥ {batas} (
                      {formatPercent(group.persen_tercapai)})
                    </span>
                    <span className={styles.lnk}>Lihat Dosen →</span>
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
              {isFaculty ? 'Dosen dengan Skor Tertinggi' : 'Capaian per Fakultas'}
            </h3>
            <span className={styles.chip}>
              {isFaculty ? `${lecturers.length} Dosen` : `${groups.length} Fakultas`}
            </span>
          </div>
          <div className={styles.list}>
            {isFaculty ? (
              topLecturers.length === 0 ? (
                <p className={styles.state}>Belum ada skor TOEFL.</p>
              ) : (
                topLecturers.map((item, index) => (
                  <div
                    key={item.nidn}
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
                    {!isProdi && (
                      <span className={styles.muted}>
                        {item.prodi?.nama ?? 'Belum ada prodi'}
                      </span>
                    )}
                    <div className={styles.tags}>
                      <span className={index === 0 ? styles.t1 : styles.t3}>
                        L {item.terbaik?.listening} • S{' '}
                        {item.terbaik?.structure} • R {item.terbaik?.reading}
                      </span>
                      <span className={index === 0 ? styles.t2 : styles.t4}>
                        Final: {item.terbaik?.skor_final}
                      </span>
                    </div>
                  </div>
                ))
              )
            ) : rankedGroups.length === 0 ? (
              <p className={styles.state}>Belum ada data.</p>
            ) : (
              rankedGroups.slice(0, 3).map((group, index) => {
                const featured = index === 0 && group.n_tes > 0
                return (
                  <button
                    key={group.kode}
                    type="button"
                    className={`${styles.sc} ${
                      featured ? styles.featured : ''
                    }`}
                    onClick={() =>
                      changeScope(groupScope(group))
                    }
                  >
                    <div className={styles.row}>
                      <b>{group.nama}</b>
                      <span
                        className={`${styles.npill} ${
                          featured ? '' : styles.w
                        }`}
                      >
                        • n = {group.jumlah_dosen}
                      </span>
                    </div>
                    {featured && (
                      <span className={styles.muted}>
                        Persentase dosen ≥ {batas} tertinggi
                      </span>
                    )}
                    <div className={styles.tags}>
                      <span className={featured ? styles.t1 : styles.t3}>
                        {formatPercent(group.persen_tercapai)} capai
                      </span>
                      <span className={featured ? styles.t2 : styles.t4}>
                        Final: {formatScore(group.rata_rata.skor_final)}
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
              Perkembangan Tahunan &amp; Target {targetYear} ({target}%)
            </h2>
            <span
              className={`${styles.chip} ${
                summary?.target_tercapai ? styles.chipOk : ''
              }`}
            >
              Target {targetYear}: {target}% • {targetChip}
            </span>
          </div>
          {isLoading && !data ? (
            <p className={styles.state}>Memuat perkembangan tahunan...</p>
          ) : !latestYear ? (
            <p className={styles.state}>Belum ada skor TOEFL pada lingkup ini.</p>
          ) : (
            <>
              <div className={styles.yg}>
                {previousYear ? (
                  <div className={styles.yc}>
                    <div className={styles.yr}>{previousYear.tahun}</div>
                    <div className={styles.ylab}>Dosen ≥ {batas}</div>
                    <div className={styles.yv}>
                      {formatPercent(previousYear.persen_tercapai)}
                    </div>
                    <span className={styles.pill}>
                      {previousYear.tercapai}/{summary?.jumlah_dosen ?? 0} dosen
                    </span>
                  </div>
                ) : (
                  <div className={styles.yc}>
                    <div className={styles.yr}>—</div>
                    <div className={styles.ylab}>Tahun sebelumnya</div>
                    <div className={styles.yv}>—</div>
                    <span className={styles.pill}>Belum ada tes</span>
                  </div>
                )}
                <div className={styles.yc}>
                  <div className={`${styles.yr} ${styles.hi}`}>
                    {latestYear.tahun}
                  </div>
                  <div className={styles.ylab}>Dosen ≥ {batas}</div>
                  <div className={`${styles.yv} ${styles.gr}`}>
                    {formatPercent(latestYear.persen_tercapai)}
                  </div>
                  <span className={`${styles.dpill} ${styles.dk}`}>
                    {yearDelta !== null && previousYear
                      ? `${formatSigned(yearDelta)} dr ${previousYear.tahun}`
                      : `${latestYear.tercapai}/${summary?.jumlah_dosen ?? 0} dosen`}{' '}
                    • Progres {targetYear}
                  </span>
                </div>
                <div className={styles.yc}>
                  <div className={styles.cap}>
                    Rata-rata Skor Final ({latestYear.tahun})
                  </div>
                  <div className={styles.yv}>
                    {formatScore(latestYear.rata_rata)}
                  </div>
                  <span className={styles.pill}>
                    {latestYear.n_tes} tes • Standar ≥ {batas}
                  </span>
                </div>
                <div className={styles.yc}>
                  <div className={styles.cap}>Perlu Pendampingan</div>
                  <div className={styles.yv}>
                    {summary?.pendampingan ?? 0} dosen
                  </div>
                  <span className={styles.dpill}>Skor Final &lt; {batas}</span>
                  {(summary?.belum_tes ?? 0) > 0 && (
                    <span className={styles.cap}>
                      + {summary?.belum_tes} dosen belum tes
                    </span>
                  )}
                </div>
              </div>
              <p className={styles.muted}>
                Persentase dihitung dari seluruh dosen terdaftar saat ini,
                memakai nilai tertinggi sampai tahun tersebut.
                {proyeksi && !summary?.target_tercapai && proyeksi.butuh_per_tahun
                  ? ` Perlu naik ${formatPercent(proyeksi.butuh_per_tahun)}/tahun untuk mencapai ${target}% pada ${targetYear}.`
                  : ''}
              </p>
            </>
          )}
        </section>
      </div>

      <section className={`${styles.card} ${styles.trend}`}>
        <div className={styles.row}>
          <div>
            <h2 className={styles.h2}>Grafik Tren Rata-rata TOEFL Dosen</h2>
            <p className={styles.muted}>
              Rata-rata skor final tes per tahun • {scopeName} • standar ≥{' '}
              {batas}
            </p>
          </div>
          <span className={styles.chip}>{scopeName}</span>
        </div>
        <ScoreTrendChart
          valueLabel="Rata-rata Skor Final"
          periodLabel="Tahun"
          nUnit="tes"
          points={years.map((year) => ({
            semester: year.tahun,
            label: String(year.tahun),
            nama: '',
            nilai: year.rata_rata,
            nilai_min: String(skorFinal.nilai_min),
            nilai_maks: String(skorFinal.nilai_maks),
            n: year.n_tes,
          }))}
        />
      </section>
    </>
  )
}

export default DosenDashboard
