import { useEffect, useState } from 'react'

import chevronDownIcon from '../assets/icons/chevron-down.svg'
import AppLayout from '../components/AppLayout'
import { usePdfPreview } from '../components/usePdfPreview'
import RecommendationIcon from '../components/RecommendationIcons'
import {
  JALUR_LABEL,
  TUJUAN_JALUR,
  api,
  getErrorMessage,
} from '../services/api'
import type {
  CalculateResponse,
  CandidateResult,
  Jalur,
  ReferenceData,
  RuleParameter,
} from '../services/api'
import { labelSemester } from '../services/periodeS5'
import styles from './CandidatesPage.module.css'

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

function statusLabel(candidate: CandidateResult): string {
  if (candidate.status === 'RECOMMENDED') return 'RECOMMENDED'
  if (candidate.status === 'NOT_RECOMMENDED') return 'NOT RECOMMENDED'
  return 'DATA BELUM LENGKAP'
}

/** Pilihan standar simulasi per jalur, selain standar aturan aktif. */
const STANDARD_OPTIONS: Record<Jalur, number[]> = {
  NON_FAI: [440, 500],
  FAI: [400, 450],
}

const TEST_SHORT: Record<Jalur, string> = {
  NON_FAI: 'TOEIC',
  FAI: 'TOAFL',
}

const SEMUA_KEGIATAN = [1, 2, 3, 4, 5]

const NILAI_KEY = { 1: 's1', 2: 's2', 3: 's3', 4: 's4', 5: 's5' } as const

function ruleDescription(candidate: CandidateResult): string {
  const missing = candidate.rincian.semester_kosong
  if (candidate.status === 'DATA_BELUM_LENGKAP') {
    return `${missing.map(labelSemester).join(', ')} belum ada nilai`
  }
  const cek = candidate.rincian.cek_kegiatan ?? []
  const kurang = cek.filter((item) => !item.tercapai)
  if (kurang.length > 0) {
    return kurang
      .map(
        (item) =>
          `${labelSemester(item.semester)} ${formatScore(item.nilai)} < ${formatScore(item.minimal)} ✗`,
      )
      .join(', ')
  }
  return cek.length === 1
    ? `${labelSemester(cek[0].semester)} capai minimal ✓`
    : 'Semua kegiatan capai minimal ✓'
}

function CandidatesPage() {
  const [references, setReferences] = useState<ReferenceData | null>(null)
  const [jalur, setJalur] = useState<Jalur>('NON_FAI')
  const [ruleParameter, setRuleParameter] = useState<RuleParameter>({})
  const [standard, setStandard] = useState('440')
  const [prodi, setProdi] = useState('')
  const [angkatan, setAngkatan] = useState('')
  // Kegiatan yang dinilai; semua = aturan lengkap (hasil resmi disimpan).
  const [kegiatan, setKegiatan] = useState<number[]>(SEMUA_KEGIATAN)
  const [activeThreshold, setActiveThreshold] = useState(440)
  const [result, setResult] = useState<CalculateResponse | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isExporting, setIsExporting] = useState(false)
  const { openPreview, previewModal } = usePdfPreview()
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true

    const initialize = async () => {
      try {
        const [referenceResponse, ruleResponse] = await Promise.all([
          api.getReferences(),
          api.getRules(TUJUAN_JALUR.NON_FAI),
        ])
        if (!active) return

        const parameter =
          ruleResponse.aktif?.parameter ?? ruleResponse.default ?? {}
        const threshold = Number(
          parameter.nilai_min_kelulusan ?? 440,
        )
        const latestYear =
          referenceResponse.angkatan[referenceResponse.angkatan.length - 1]

        setReferences(referenceResponse)
        setRuleParameter(parameter)
        setStandard(String(threshold))
        setActiveThreshold(threshold)
        setAngkatan(latestYear ? String(latestYear) : '')

        const response = await api.calculate({
          jalur: 'NON_FAI',
          angkatan: latestYear ? String(latestYear) : undefined,
        })
        if (active) {
          setResult(response)
          setActiveThreshold(
            Number(response.parameter.nilai_min_kelulusan ?? threshold),
          )
        }
      } catch (loadError: unknown) {
        if (active) {
          setError(getErrorMessage(loadError))
        }
      } finally {
        if (active) {
          setIsLoading(false)
        }
      }
    }

    void initialize()

    return () => {
      active = false
    }
  }, [])

  const ruleThreshold = Number(ruleParameter.nilai_min_kelulusan ?? 440)
  const thresholdOptions = Array.from(
    new Set([ruleThreshold, ...STANDARD_OPTIONS[jalur]]),
  ).sort((first, second) => first - second)
  const jenisJalur = (references?.jenis_tes ?? []).filter(
    (item) => item.jalur === jalur,
  )
  const testName = (semester: number): string =>
    jenisJalur.find((item) => item.semester === semester)?.nama ??
    `Semester ${semester}`
  const testShort = TEST_SHORT[jalur]
  const fakultasJalur = new Set(
    (references?.fakultas ?? [])
      .filter((item) => item.jalur === jalur)
      .map((item) => item.kode_fakultas),
  )
  const prodiOptions = (references?.prodi ?? []).filter((item) =>
    fakultasJalur.has(item.kode_fakultas),
  )
  const semuaDicentang = kegiatan.length === SEMUA_KEGIATAN.length
  const kegiatanParam = semuaDicentang ? undefined : kegiatan
  const minimalList = result?.minimal ?? []
  const minimalOf = (semester: number): string | null =>
    semester === 5
      ? String(Number(standard) || activeThreshold)
      : (minimalList.find((item) => item.semester === semester)?.minimal ?? null)
  // Kegiatan yang dinilai pada hasil yang sedang tampil.
  const dinilai = new Set(result?.kegiatan_dinilai ?? SEMUA_KEGIATAN)
  const syaratText = (result?.kegiatan_dinilai ?? [])
    .map((semester) => {
      const minimal =
        semester === 5
          ? String(activeThreshold)
          : (minimalList.find((item) => item.semester === semester)?.minimal ??
            null)
      return `${testName(semester)} ${
        minimal === null ? '(ada nilai)' : `≥ ${formatScore(minimal)}`
      }`
    })
    .join(', ')

  const toggleKegiatan = (semester: number) => {
    setKegiatan((current) =>
      current.includes(semester)
        ? current.length === 1
          ? current
          : current.filter((item) => item !== semester)
        : [...current, semester].sort((first, second) => first - second),
    )
  }

  const handleJalurChange = async (value: Jalur) => {
    setJalur(value)
    setProdi('')
    setIsLoading(true)
    setError('')

    try {
      const ruleResponse = await api.getRules(TUJUAN_JALUR[value])
      const parameter =
        ruleResponse.aktif?.parameter ?? ruleResponse.default ?? {}
      const threshold = Number(parameter.nilai_min_kelulusan ?? 0)
      setRuleParameter(parameter)
      setStandard(String(threshold))
      setActiveThreshold(threshold)

      const response = await api.calculate({
        jalur: value,
        angkatan: angkatan || undefined,
        kegiatan: kegiatanParam,
      })
      setResult(response)
      setActiveThreshold(
        Number(response.parameter.nilai_min_kelulusan ?? threshold),
      )
    } catch (loadError: unknown) {
      setError(getErrorMessage(loadError))
    } finally {
      setIsLoading(false)
    }
  }

  const handleCalculate = async () => {
    setIsLoading(true)
    setError('')

    try {
      const selectedThreshold = Number(standard)
      const parameter =
        selectedThreshold === ruleThreshold
          ? undefined
          : {
              ...ruleParameter,
              nilai_min_kelulusan: selectedThreshold,
            }
      const response = await api.calculate({
        jalur,
        prodi: prodi || undefined,
        angkatan: angkatan || undefined,
        kegiatan: kegiatanParam,
        parameter,
      })
      setResult(response)
      setActiveThreshold(
        Number(response.parameter.nilai_min_kelulusan ?? selectedThreshold),
      )
    } catch (loadError: unknown) {
      setError(getErrorMessage(loadError))
    } finally {
      setIsLoading(false)
    }
  }

  const handleExport = async () => {
    setIsExporting(true)
    setError('')

    try {
      await openPreview('kandidat', {
        jalur,
        prodi: prodi || undefined,
        angkatan: angkatan || undefined,
        kegiatan: result?.aturan_lengkap === false ? result.kegiatan_dinilai : undefined,
      })
    } catch (exportError: unknown) {
      setError(getErrorMessage(exportError))
    } finally {
      setIsExporting(false)
    }
  }

  const candidates = result?.hasil ?? []

  return (
    <AppLayout
      activeNav="candidates"
      label="Kandidat Rekomendasi"
      labelIcon={<RecommendationIcon name="candidate" />}
    >
      <div className={styles.rule}>
        <span className={styles.ms}>rule</span>
        <p>
          <b>
            {result?.aturan_lengkap === false
              ? `Penilaian Sebagian Kegiatan (${JALUR_LABEL[jalur]}):`
              : `Aturan Evaluasi Aktif (${JALUR_LABEL[jalur]}):`}
          </b>{' '}
          Direkomendasikan bila setiap kegiatan yang dinilai sudah ada nilainya
          dan mencapai minimal
          {syaratText ? `: ${syaratText}.` : '.'}
        </p>
      </div>

      {error && (
        <p className={styles.state} role="alert">
          {error}
        </p>
      )}

      <section className={styles.card}>
        <div className={styles.filt}>
          <div className={styles.fl}>
            <label htmlFor="candidate-jalur">Jalur</label>
            <div className={styles.selw}>
              <select
                id="candidate-jalur"
                value={jalur}
                onChange={(event) =>
                  void handleJalurChange(event.target.value as Jalur)
                }
                disabled={isLoading}
              >
                {(Object.keys(JALUR_LABEL) as Jalur[]).map((item) => (
                  <option key={item} value={item}>
                    {JALUR_LABEL[item]}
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

          <div className={`${styles.fl} ${styles.w}`}>
            <label htmlFor="candidate-standard">Standar</label>
            <div className={styles.selw}>
              <select
                id="candidate-standard"
                value={standard}
                disabled={!kegiatan.includes(5)}
                title={
                  kegiatan.includes(5)
                    ? undefined
                    : 'Centang Public Test untuk memakai standar ini'
                }
                onChange={(event) => setStandard(event.target.value)}
              >
                {thresholdOptions.map((threshold) => (
                  <option key={threshold} value={threshold}>
                    {testShort} Public Test ≥ {threshold}
                    {threshold === ruleThreshold ? ' (Aturan Aktif)' : ''}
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

          <div className={styles.fl}>
            <label htmlFor="candidate-prodi">Prodi</label>
            <div className={styles.selw}>
              <select
                id="candidate-prodi"
                value={prodi}
                onChange={(event) => setProdi(event.target.value)}
              >
                <option value="">Semua Prodi</option>
                {prodiOptions.map((item) => (
                  <option key={item.kode_prodi} value={item.kode_prodi}>
                    {item.nama}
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

          <div className={styles.fl}>
            <label htmlFor="candidate-angkatan">Angkatan</label>
            <div className={styles.selw}>
              <select
                id="candidate-angkatan"
                value={angkatan}
                onChange={(event) => setAngkatan(event.target.value)}
              >
                <option value="">Semua Angkatan</option>
                {references?.angkatan.map((year) => (
                  <option key={year} value={year}>
                    {year}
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

          <fieldset className={styles.keg}>
            <legend>Kegiatan yang dinilai</legend>
            <div className={styles.kegList}>
              {SEMUA_KEGIATAN.map((semester) => {
                const checked = kegiatan.includes(semester)
                const minimal = minimalOf(semester)
                return (
                  <label
                    key={semester}
                    className={`${styles.kegItem} ${checked ? styles.on : ''}`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={checked && kegiatan.length === 1}
                      onChange={() => toggleKegiatan(semester)}
                    />
                    {labelSemester(semester)} {testName(semester)}
                    <small>
                      {minimal === null ? 'tanpa minimal' : `≥ ${formatScore(minimal)}`}
                    </small>
                  </label>
                )
              })}
              {!semuaDicentang && (
                <button
                  type="button"
                  className={styles.kegAksi}
                  onClick={() => setKegiatan(SEMUA_KEGIATAN)}
                >
                  Centang semua
                </button>
              )}
            </div>
            <p className={styles.kegNote}>
              {semuaDicentang
                ? 'Semua kegiatan dicentang: hasil dihitung dengan aturan lengkap dan disimpan sebagai rekomendasi resmi.'
                : 'Sebagian kegiatan: hasil hanya untuk dilihat/diekspor, tidak menimpa rekomendasi resmi. Tekan Hitung setelah mengubah centang.'}
            </p>
          </fieldset>

          <div className={styles.fbtn}>
            <button
              type="button"
              className={styles.hit}
              onClick={() => void handleCalculate()}
              disabled={isLoading}
            >
              <RecommendationIcon name="calculate" />
              {isLoading ? 'Menghitung...' : 'Hitung'}
            </button>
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
        </div>
      </section>

      <section className={`${styles.card} ${styles.tcard2}`}>
        <div className={styles.tw}>
          <table className={styles.kt}>
            <thead>
              <tr>
                <th>NIM</th>
                <th>Nama</th>
                <th>Prodi</th>
                {SEMUA_KEGIATAN.map((semester) => (
                  <th
                    key={semester}
                    className={`${styles.n} ${dinilai.has(semester) ? '' : styles.na}`}
                  >
                    {semester === 5
                      ? testName(semester)
                      : `${testName(semester)} (${labelSemester(semester)})`}
                  </th>
                ))}
                <th>Level Public Test</th>
                <th>Status</th>
                <th>Aturan Terpenuhi / Tidak</th>
              </tr>
            </thead>
            <tbody>
              {candidates.length === 0 ? (
                <tr>
                  <td colSpan={11}>
                    <span className={styles.state}>
                      {isLoading
                        ? 'Menghitung rekomendasi...'
                        : 'Belum ada kandidat pada filter ini.'}
                    </span>
                  </td>
                </tr>
              ) : (
                candidates.map((candidate) => {
                  const incomplete =
                    candidate.status === 'DATA_BELUM_LENGKAP'
                  const recommended = candidate.status === 'RECOMMENDED'
                  const statusClass = incomplete
                    ? styles.wr
                    : recommended
                      ? styles.ok
                      : styles.no
                  const ruleClass = recommended
                    ? `${styles.ar} ${styles.arOk}`
                    : styles.ar
                  const cek = candidate.rincian.cek_kegiatan ?? []
                  const cellClass = (semester: number) => {
                    const nilai = candidate[NILAI_KEY[semester as keyof typeof NILAI_KEY]]
                    const hasil = cek.find((item) => item.semester === semester)
                    return [
                      styles.n,
                      semester === 5 ? styles.s5 : '',
                      !dinilai.has(semester) || nilai === null ? styles.na : '',
                      hasil && !hasil.tercapai ? styles.under : '',
                      semester === 5 && hasil?.tercapai === false ? styles.off : '',
                    ]
                      .filter(Boolean)
                      .join(' ')
                  }

                  return (
                    <tr key={candidate.nim}>
                      <td>{candidate.nim}</td>
                      <td className={styles.nm}>{candidate.nama}</td>
                      <td className={styles.pr}>{candidate.prodi.nama}</td>
                      {SEMUA_KEGIATAN.map((semester) => (
                        <td key={semester} className={cellClass(semester)}>
                          {formatScore(
                            candidate[NILAI_KEY[semester as keyof typeof NILAI_KEY]],
                          )}
                        </td>
                      ))}
                      <td
                        className={`${styles.kat} ${
                          incomplete ? styles.na : ''
                        }`}
                      >
                        {candidate.kategori ?? '–'}
                      </td>
                      <td>
                        <span className={`${styles.st} ${statusClass}`}>
                          {statusLabel(candidate)}
                        </span>
                      </td>
                      <td className={ruleClass}>
                        {ruleDescription(candidate)}
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
      {previewModal}
    </AppLayout>
  )
}

export default CandidatesPage
