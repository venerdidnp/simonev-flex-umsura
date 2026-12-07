import { useEffect, useRef, useState } from 'react'

import AppLayout from '../components/AppLayout'
import RuleIcon from '../components/RuleIcons'
import ScoreIcon from '../components/ScoreIcons'
import {
  api,
  getErrorMessage,
} from '../services/api'
import type {
  Rule,
  RuleParameter,
} from '../services/api'
import styles from './RulesPage.module.css'

const defaultName = 'Standar Kelulusan Program FLEX 2024/2025'
const defaultThreshold = 440
const defaultBanner =
  'Standar kelulusan TOEIC Int. (S5) ≥ 440 dan kelengkapan seluruh skor Semester 1–5 menjadi acuan otomatis pada menu Kandidat Rekomendasi.'

type SemesterRequirement = {
  title: string
  description: string
  wide?: boolean
}

const semesters: SemesterRequirement[] = [
  {
    title: 'Mapping (Semester 1)',
    description: 'Skor dasar 0–100',
  },
  {
    title: 'MKU (Semester 2)',
    description: 'Skor mata kuliah 0–100',
  },
  {
    title: 'Conversation (Semester 3)',
    description: 'Skor praktik 0–100',
  },
  {
    title: 'TOEIC Belajar (Semester 4)',
    description: 'Skor simulasi 10–990',
  },
  {
    title: 'TOEIC Internasional (Semester 5)',
    description: 'Skor resmi kelulusan universitas (10–990)',
    wide: true,
  },
]

function formatDate(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
}

function bannerFor(
  threshold: number,
  selectedSemesters: boolean[],
): string {
  const required = selectedSemesters
    .map((checked, index) => (checked ? index + 1 : null))
    .filter((semester): semester is number => semester !== null)
  const semesterText =
    required.length === 0
      ? 'tanpa semester wajib'
      : required.length === 5
        ? 'seluruh skor Semester 1–5'
        : `skor ${required.map((semester) => `Semester ${semester}`).join(', ')}`
  return `Standar kelulusan TOEIC Int. (S5) ≥ ${threshold} dan kelengkapan ${semesterText} menjadi acuan otomatis pada menu Kandidat Rekomendasi.`
}

function descriptionFor(rule: Rule): string {
  const threshold = Number(rule.parameter.nilai_min_kelulusan ?? 0)
  const required = rule.parameter.semester_wajib ?? [1, 2, 3, 4, 5]
  const semestersText =
    required.length > 0
      ? required.map((semester) => `S${semester}`).join(', ')
      : 'tanpa semester wajib'
  return `TOEIC Int. (S5) ≥ ${threshold} • Kelengkapan ${semestersText}`
}

function RulesPage() {
  const [name, setName] = useState(defaultName)
  const [threshold, setThreshold] = useState(String(defaultThreshold))
  const [categoryThreshold, setCategoryThreshold] = useState(defaultThreshold)
  const [selectedSemesters, setSelectedSemesters] = useState(
    semesters.map(() => true),
  )
  const [bannerText, setBannerText] = useState(defaultBanner)
  const [versions, setVersions] = useState<Rule[]>([])
  const [activeRule, setActiveRule] = useState<Rule | null>(null)
  const [selectedVersion, setSelectedVersion] = useState(0)
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')
  const toastTimer = useRef<number | null>(null)

  useEffect(
    () => () => {
      if (toastTimer.current !== null) {
        window.clearTimeout(toastTimer.current)
      }
    },
    [],
  )

  const showToast = (message: string) => {
    setToast(message)

    if (toastTimer.current !== null) {
      window.clearTimeout(toastTimer.current)
    }

    toastTimer.current = window.setTimeout(() => {
      setToast('')
      toastTimer.current = null
    }, 2200)
  }

  const applyActiveRule = (rule: Rule | null, allVersions: Rule[]) => {
    setActiveRule(rule)
    setVersions(allVersions)

    if (!rule) {
      setError('Aturan rekomendasi aktif belum tersedia.')
      return
    }

    const parameter = rule.parameter
    const thresholdValue = Number(parameter.nilai_min_kelulusan ?? 440)
    const requiredSemesters = parameter.semester_wajib ?? [1, 2, 3, 4, 5]
    const nextSelectedSemesters = semesters.map((_, index) =>
      requiredSemesters.includes(index + 1),
    )

    setName(parameter.nama ?? defaultName)
    setThreshold(String(thresholdValue))
    setCategoryThreshold(thresholdValue)
    setSelectedSemesters(nextSelectedSemesters)
    setBannerText(bannerFor(thresholdValue, nextSelectedSemesters))
    setSelectedVersion(
      Math.max(0, allVersions.findIndex((item) => item.aktif)),
    )
    setError('')
  }

  useEffect(() => {
    let active = true

    api
      .getRules()
      .then((response) => {
        if (active) {
          applyActiveRule(response.aktif, response.versi)
        }
      })
      .catch((loadError: unknown) => {
        if (active) {
          setError(getErrorMessage(loadError))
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const selectedCount = selectedSemesters.filter(Boolean).length

  const handleThresholdChange = (value: string) => {
    setThreshold(value)

    const parsed = Number.parseInt(value, 10)
    if (!Number.isNaN(parsed)) {
      setCategoryThreshold(parsed)
    }
  }

  const handleReset = () => {
    setName(defaultName)
    setThreshold(String(defaultThreshold))
    setCategoryThreshold(defaultThreshold)
    setSelectedSemesters(semesters.map(() => true))
    setBannerText(bannerFor(defaultThreshold, semesters.map(() => true)))
    showToast('Aturan dikembalikan ke default')
  }

  const handleSave = async () => {
    const parsed = Number.parseInt(threshold, 10)

    if (Number.isNaN(parsed) || parsed < 10 || parsed > 990) {
      setError('Nilai minimal harus antara 10 dan 990.')
      return
    }

    if (selectedCount === 0) {
      setError('Pilih minimal satu semester wajib.')
      return
    }

    const semesterWajib = selectedSemesters
      .map((checked, index) => (checked ? index + 1 : null))
      .filter((semester): semester is number => semester !== null)

    const parameter: RuleParameter = {
      ...(activeRule?.parameter ?? {}),
      nama: name.trim() || defaultName,
      nilai_min_kelulusan: parsed,
      semester_wajib: semesterWajib,
      kategori: {
        'Sangat Bagus': {
          min: Math.min(parsed + 60, 990),
          maks: 990,
        },
        Bagus: {
          min: parsed,
          maks: Math.min(parsed + 59, 990),
        },
        Cukup: {
          min: 0,
          maks: Math.max(parsed - 1, 0),
        },
      },
    }

    setIsSaving(true)
    setError('')

    try {
      await api.saveRule('KELULUSAN_FLEX', parameter)
      const response = await api.getRules()
      applyActiveRule(response.aktif, response.versi)
      setBannerText(bannerFor(parsed, selectedSemesters))
      showToast('Perubahan aturan disimpan')
    } catch (saveError: unknown) {
      setError(getErrorMessage(saveError))
    } finally {
      setIsSaving(false)
    }
  }

  const toggleSemester = (index: number) => {
    setSelectedSemesters((current) =>
      current.map((checked, itemIndex) =>
        itemIndex === index ? !checked : checked,
      ),
    )
  }

  const veryGoodMin = Math.min(categoryThreshold + 60, 990)
  const bagusMax = Math.min(categoryThreshold + 59, 990)

  return (
    <AppLayout
      activeNav="rules"
      label="Aturan Evaluasi"
      labelIcon={<RuleIcon name="tune" />}
    >
      <div className={styles.banner}>
        <RuleIcon name="badge" />
        <div className={styles.bt}>
          <b>Aturan Evaluasi Aktif</b>
          <span>
            {isLoading ? 'Memuat aturan dari server...' : bannerText}
          </span>
          <span className={styles.live}>
            <i />
            Aktif Digunakan
          </span>
        </div>
      </div>

      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      <div className={styles.cols}>
        <section className={`${styles.card} ${styles.cfg}`}>
          <header>
            <h2>Konfigurasi Aturan Kelulusan</h2>
            <p>
              Tetapkan ambang batas minimal skor TOEIC Internasional dan
              komponen semester wajib untuk penentuan status rekomendasi
              mahasiswa.
            </p>
          </header>

          <div className={styles.two}>
            <div className={styles.f}>
              <label htmlFor="rule-name">Nama Aturan</label>
              <input
                id="rule-name"
                type="text"
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </div>
            <div className={styles.f}>
              <label htmlFor="rule-threshold">
                Minimal TOEIC Int. (S5)
              </label>
              <input
                id="rule-threshold"
                type="number"
                min={10}
                max={990}
                value={threshold}
                onChange={(event) =>
                  handleThresholdChange(event.target.value)
                }
              />
            </div>
          </div>

          <div>
            <div className={styles.sh}>
              <b>Kelengkapan Skor Semester Wajib</b>
              <span>
                {selectedCount} dari {semesters.length} dipilih
              </span>
            </div>
            <div className={styles.chk}>
              {semesters.map((semester, index) => (
                <label
                  key={semester.title}
                  className={`${styles.ck} ${
                    semester.wide ? styles.wide : ''
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={selectedSemesters[index]}
                    onChange={() => toggleSemester(index)}
                  />
                  <span className={styles.box}>
                    <RuleIcon name="check" />
                  </span>
                  <span className={styles.tx}>
                    <b>{semester.title}</b>
                    <small>{semester.description}</small>
                  </span>
                </label>
              ))}
            </div>
          </div>

          <div>
            <div className={styles.sh}>
              <b>Rentang Kategori Capaian TOEIC Int. (S5)</b>
            </div>
            <div className={styles.rg}>
              <div className={`${styles.rc} ${styles.g}`}>
                <small>Sangat Bagus</small>
                <strong>≥ {veryGoodMin}</strong>
              </div>
              <div className={styles.rc}>
                <small>Bagus (Lulus)</small>
                <strong>
                  {categoryThreshold} – {bagusMax}
                </strong>
              </div>
              <div className={`${styles.rc} ${styles.y}`}>
                <small>Cukup (Belum Lulus)</small>
                <strong>&lt; {categoryThreshold}</strong>
              </div>
            </div>
          </div>

          <div className={styles.acts2}>
            <button
              type="button"
              className={styles.rst}
              onClick={handleReset}
            >
              <RuleIcon name="reset" />
              Reset Default
            </button>
            <button
              type="button"
              className={styles.sv}
              disabled={selectedCount === 0 || isSaving || isLoading}
              onClick={() => void handleSave()}
            >
              <ScoreIcon name="save" />
              {isSaving ? 'Menyimpan...' : 'Simpan Perubahan Aturan'}
            </button>
          </div>
        </section>

        <section className={`${styles.card} ${styles.vers}`}>
          <div className={styles.vh}>
            <h2>Daftar Versi Aturan</h2>
            <span className={`${styles.chip} ${styles.vchip}`}>
              {versions.length} Versi
            </span>
          </div>
          <div className={styles.vl}>
            {versions.length === 0 ? (
              <p className={styles.state}>
                {isLoading ? 'Memuat versi...' : 'Belum ada versi aturan.'}
              </p>
            ) : (
              versions.map((version, index) => (
                <button
                  key={version.versi}
                  type="button"
                  className={`${styles.ver} ${
                    selectedVersion === index ? styles.on : ''
                  }`}
                  aria-pressed={selectedVersion === index}
                  onClick={() => setSelectedVersion(index)}
                >
                  <span className={styles.r}>
                    <b>
                      {version.parameter.nama ??
                        `Aturan ${version.tujuan} v${version.versi}`}
                    </b>
                    <span className={styles.bd}>
                      {version.aktif ? 'Aktif' : 'Nonaktif'}
                    </span>
                  </span>
                  <span className={styles.d}>
                    {descriptionFor(version)}
                  </span>
                  <span className={styles.m}>
                    Berlaku sejak {formatDate(version.berlaku_sejak)} •{' '}
                    {version.dibuat_oleh.username}
                  </span>
                </button>
              ))
            )}
          </div>
        </section>
      </div>

      <div
        className={`${styles.toast} ${toast ? styles.show : ''}`}
        role="status"
        aria-live="polite"
      >
        {toast}
      </div>
    </AppLayout>
  )
}

export default RulesPage
