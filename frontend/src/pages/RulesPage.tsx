import { useEffect, useRef, useState } from 'react'

import AppLayout from '../components/AppLayout'
import RuleIcon from '../components/RuleIcons'
import ScoreIcon from '../components/ScoreIcons'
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

type RuleVersion = {
  title: string
  status: string
  description: string
  meta: string
}

const versions: RuleVersion[] = [
  {
    title: 'Standar Universitas 2024/2025',
    status: 'Aktif',
    description: 'TOEIC Int. (S5) ≥ 440 • Kelengkapan S1–S5',
    meta: 'Berlaku sejak 01 Sep 2024 • Admin Pusat Bahasa',
  },
  {
    title: 'Seleksi Program Khusus',
    status: 'Nonaktif',
    description: 'TOEIC Int. (S5) ≥ 550 • Kelengkapan S1–S5',
    meta: 'Dibuat 15 Agu 2024 • Admin Pusat Bahasa',
  },
  {
    title: 'Standar Transisi 2023/2024',
    status: 'Arsip',
    description: 'TOEIC Int. (S5) ≥ 400 • Kelengkapan S1–S4',
    meta: 'Diarsipkan 31 Agu 2024 • Admin Pusat Bahasa',
  },
]

function RulesPage() {
  const [name, setName] = useState(defaultName)
  const [threshold, setThreshold] = useState(String(defaultThreshold))
  const [categoryThreshold, setCategoryThreshold] = useState(defaultThreshold)
  const [selectedSemesters, setSelectedSemesters] = useState(
    semesters.map(() => true),
  )
  const [bannerText, setBannerText] = useState(defaultBanner)
  const [selectedVersion, setSelectedVersion] = useState(0)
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
    showToast('Aturan dikembalikan ke default')
  }

  const handleSave = () => {
    const parsed = Number.parseInt(threshold, 10)

    if (Number.isNaN(parsed) || parsed < 10 || parsed > 990) {
      showToast('Nilai minimal harus antara 10 dan 990')
      return
    }

    const lastChecked = selectedSemesters.reduce(
      (last, checked, index) => (checked ? index + 1 : last),
      0,
    )

    setBannerText(
      `Standar kelulusan TOEIC Int. (S5) ≥ ${parsed} dan kelengkapan seluruh skor Semester 1–${lastChecked} menjadi acuan otomatis pada menu Kandidat Rekomendasi.`,
    )
    showToast('Perubahan aturan disimpan')
  }

  const toggleSemester = (index: number) => {
    setSelectedSemesters((current) =>
      current.map((checked, itemIndex) =>
        itemIndex === index ? !checked : checked,
      ),
    )
  }

  return (
    <AppLayout
      activeNav="rules"
      label="Aturan Evaluasi"
      labelIcon={<RuleIcon name="tune" />}
    >
      <div className={styles.banner}>
        <RuleIcon name="badge" />
        <div className={styles.bt}>
          <b>Aturan Evaluasi Aktif — Periode 2024/2025</b>
          <span>{bannerText}</span>
          <span className={styles.live}>
            <i />
            Aktif Digunakan
          </span>
        </div>
      </div>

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
                <strong>≥ {categoryThreshold + 60}</strong>
              </div>
              <div className={styles.rc}>
                <small>Bagus (Lulus)</small>
                <strong>
                  {categoryThreshold} – {categoryThreshold + 59}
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
              disabled={selectedCount === 0}
              onClick={handleSave}
            >
              <ScoreIcon name="save" />
              Simpan Perubahan Aturan
            </button>
          </div>
        </section>

        <section className={`${styles.card} ${styles.vers}`}>
          <div className={styles.vh}>
            <h2>Daftar Versi Aturan</h2>
            <span className={`${styles.chip} ${styles.vchip}`}>
              3 Versi
            </span>
          </div>
          <div className={styles.vl}>
            {versions.map((version, index) => (
              <button
                key={version.title}
                type="button"
                className={`${styles.ver} ${
                  selectedVersion === index ? styles.on : ''
                }`}
                aria-pressed={selectedVersion === index}
                onClick={() => setSelectedVersion(index)}
              >
                <span className={styles.r}>
                  <b>{version.title}</b>
                  <span className={styles.bd}>{version.status}</span>
                </span>
                <span className={styles.d}>{version.description}</span>
                <span className={styles.m}>{version.meta}</span>
              </button>
            ))}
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
