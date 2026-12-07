import { useEffect, useState } from 'react'

import chevronDownIcon from '../assets/icons/chevron-down.svg'
import AppLayout from '../components/AppLayout'
import RecommendationIcon from '../components/RecommendationIcons'
import {
  api,
  getErrorMessage,
} from '../services/api'
import type {
  CalculateResponse,
  CandidateResult,
  ReferenceData,
  RuleParameter,
} from '../services/api'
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

function ruleDescription(
  candidate: CandidateResult,
  threshold: number,
): string {
  if (candidate.status === 'DATA_BELUM_LENGKAP') {
    const missing = candidate.rincian.semester_kosong
    if (missing.length > 0) {
      return `Semester ${missing.join(', ')} belum lengkap`
    }
    return 'Skor TOEIC Int. belum ada'
  }

  const finalScore = formatScore(candidate.s5)
  if (candidate.status === 'RECOMMENDED') {
    return `TOEIC ${finalScore} ≥ ${threshold} ✓, Skor Lengkap ✓`
  }
  return `TOEIC ${finalScore} < ${threshold} ✗`
}

function CandidatesPage() {
  const [references, setReferences] = useState<ReferenceData | null>(null)
  const [ruleParameter, setRuleParameter] = useState<RuleParameter>({})
  const [standard, setStandard] = useState('440')
  const [prodi, setProdi] = useState('')
  const [angkatan, setAngkatan] = useState('')
  const [activeThreshold, setActiveThreshold] = useState(440)
  const [result, setResult] = useState<CalculateResponse | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isExporting, setIsExporting] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true

    const initialize = async () => {
      try {
        const [referenceResponse, ruleResponse] = await Promise.all([
          api.getReferences(),
          api.getRules(),
        ])
        if (!active) return

        const parameter = ruleResponse.aktif?.parameter ?? {}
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
    new Set([ruleThreshold, 440, 500]),
  ).sort((first, second) => first - second)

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
      await api.downloadPdf('kandidat', {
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
          <b>Aturan Evaluasi Aktif:</b> Standar kelulusan TOEIC Int. (S5) ≥{' '}
          {activeThreshold} dan kelengkapan skor Semester 1–5.
        </p>
      </div>

      {error && (
        <p className={styles.state} role="alert">
          {error}
        </p>
      )}

      <section className={styles.card}>
        <div className={styles.filt}>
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
                    TOEIC Int. (S5) ≥ {threshold}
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
                {references?.prodi.map((item) => (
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
                <th className={styles.n}>Map (S1)</th>
                <th className={styles.n}>MKU (S2)</th>
                <th className={styles.n}>Conv. (S3)</th>
                <th className={styles.n}>TOEIC Bel. (S4)</th>
                <th className={styles.n}>TOEIC Int. (S5)</th>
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
                        {ruleDescription(candidate, activeThreshold)}
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </AppLayout>
  )
}

export default CandidatesPage
