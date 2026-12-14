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

function ruleDescription(
  candidate: CandidateResult,
  threshold: number,
  testShort: string,
): string {
  if (candidate.status === 'DATA_BELUM_LENGKAP') {
    const missing = candidate.rincian.semester_kosong
    if (missing.length > 0) {
      return `${missing.map(labelSemester).join(', ')} belum lengkap`
    }
    return `Skor ${testShort} Public Test belum ada`
  }

  const finalScore = formatScore(candidate.s5)
  if (candidate.status === 'RECOMMENDED') {
    return `${testShort} ${finalScore} ≥ ${threshold} ✓, Skor Lengkap ✓`
  }
  return `${testShort} ${finalScore} < ${threshold} ✗`
}

function CandidatesPage() {
  const [references, setReferences] = useState<ReferenceData | null>(null)
  const [jalur, setJalur] = useState<Jalur>('NON_FAI')
  const [ruleParameter, setRuleParameter] = useState<RuleParameter>({})
  const [standard, setStandard] = useState('440')
  const [prodi, setProdi] = useState('')
  const [angkatan, setAngkatan] = useState('')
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
          <b>Aturan Evaluasi Aktif ({JALUR_LABEL[jalur]}):</b> Standar
          kelulusan {testName(5)} ≥ {activeThreshold} dan kelengkapan
          skor S1–S4 dan Public Test.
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
                {[1, 2, 3, 4, 5].map((semester) => (
                  <th key={semester} className={styles.n}>
                    {testName(semester)} (S{semester})
                  </th>
                ))}
                <th>Kategori</th>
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
                  const s5Class = `${styles.n} ${styles.s5} ${
                    candidate.s5 === null
                      ? styles.na
                      : Number(candidate.s5) >= activeThreshold
                        ? ''
                        : styles.off
                  }`

                  return (
                    <tr key={candidate.nim}>
                      <td>{candidate.nim}</td>
                      <td className={styles.nm}>{candidate.nama}</td>
                      <td className={styles.pr}>{candidate.prodi.nama}</td>
                      <td className={styles.n}>{formatScore(candidate.s1)}</td>
                      <td className={styles.n}>{formatScore(candidate.s2)}</td>
                      <td className={styles.n}>{formatScore(candidate.s3)}</td>
                      <td className={styles.n}>{formatScore(candidate.s4)}</td>
                      <td className={s5Class}>
                        {formatScore(candidate.s5)}
                      </td>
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
                        {ruleDescription(candidate, activeThreshold, testShort)}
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
