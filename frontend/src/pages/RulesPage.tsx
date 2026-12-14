import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'

import AppLayout from '../components/AppLayout'
import KonfirmasiAturanDialog from '../components/KonfirmasiAturanDialog'
import type { PerubahanAturan } from '../components/KonfirmasiAturanDialog'
import PesertaRulePanel from '../components/PesertaRulePanel'
import RuleIcon from '../components/RuleIcons'
import ScoreIcon from '../components/ScoreIcons'
import {
  JALUR_LABEL,
  TUJUAN_JALUR,
  api,
  getErrorMessage,
} from '../services/api'
import type {
  Jalur,
  JenisTes,
  PesertaAturan,
  Rule,
  RuleParameter,
} from '../services/api'
import {
  SEMESTER_PUBLIC_TEST,
  labelSemester,
} from '../services/periodeS5'
import styles from './RulesPage.module.css'

type PesertaPilihan = 'MAHASISWA' | PesertaAturan

const PESERTA_LABEL: Record<PesertaPilihan, string> = {
  MAHASISWA: 'Mahasiswa',
  DOSEN: 'Dosen',
  TENDIK: 'Tendik',
}

function parsePeserta(value: string | null): PesertaPilihan {
  const upper = (value ?? '').toUpperCase()
  return upper === 'DOSEN' || upper === 'TENDIK' ? upper : 'MAHASISWA'
}

const DEFAULT_NAME: Record<Jalur, string> = {
  NON_FAI: 'Standar Kelulusan Program FLEX 2024/2025',
  FAI: 'Standar Kelulusan Program FLEX FAI',
}

type SemesterRequirement = {
  semester: number
  title: string
  description: string
  wide?: boolean
}

function formatNumber(value: string | number): string {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return String(value)
  return parsed.toLocaleString('id-ID', { maximumFractionDigits: 1 })
}

function semestersFor(jenisTes: JenisTes[]): SemesterRequirement[] {
  return [...jenisTes]
    .sort((first, second) => first.semester - second.semester)
    .map((jenis, index, list) => ({
      semester: jenis.semester,
      title:
        jenis.semester === SEMESTER_PUBLIC_TEST
          ? jenis.nama
          : `${jenis.nama} (Semester ${jenis.semester})`,
      description: `${
        jenis.is_kelulusan ? 'Tes kelulusan, sekali tes • ' : ''
      }Skala ${formatNumber(jenis.nilai_min)}–${formatNumber(jenis.nilai_maks)}`,
      wide: index === list.length - 1 && list.length % 2 === 1,
    }))
}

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
  testName: string,
  threshold: number,
  required: number[],
  total: number,
): string {
  const semesterText =
    required.length === 0
      ? 'tanpa semester wajib'
      : required.length === total
        ? 'seluruh skor S1–S4 dan Public Test'
        : `skor ${required.map(labelSemester).join(', ')}`
  return `Standar kelulusan ${testName} ≥ ${threshold} dan kelengkapan ${semesterText} menjadi acuan otomatis pada menu Kandidat Rekomendasi.`
}

function descriptionFor(rule: Rule, testName: string): string {
  const threshold = Number(rule.parameter.nilai_min_kelulusan ?? 0)
  const required = rule.parameter.semester_wajib ?? [1, 2, 3, 4, 5]
  const semestersText =
    required.length > 0
      ? required.map(labelSemester).join(', ')
      : 'tanpa semester wajib'
  return `${testName} ≥ ${threshold} • Kelengkapan ${semestersText}`
}

function RulesPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const peserta = parsePeserta(searchParams.get('peserta'))
  const [jalur, setJalur] = useState<Jalur>('NON_FAI')
  const [jenisTes, setJenisTes] = useState<JenisTes[]>([])
  const [name, setName] = useState(DEFAULT_NAME.NON_FAI)
  const [threshold, setThreshold] = useState('')
  const [veryGood, setVeryGood] = useState('')
  const [selectedSemesters, setSelectedSemesters] = useState<number[]>([])
  const [baseParameter, setBaseParameter] = useState<RuleParameter>({})
  const [defaultParameter, setDefaultParameter] = useState<RuleParameter>({})
  const [versions, setVersions] = useState<Rule[]>([])
  const [activeRule, setActiveRule] = useState<Rule | null>(null)
  const [selectedVersion, setSelectedVersion] = useState(0)
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')
  // Aturan yang menunggu konfirmasi "Ya, simpan" dari admin.
  const [pending, setPending] = useState<{
    parameter: RuleParameter
    perubahan: PerubahanAturan[]
  } | null>(null)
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

  const jenisJalur = jenisTes.filter((item) => item.jalur === jalur)
  const semesters = semestersFor(jenisJalur)
  const finalTest = jenisJalur.find((item) => item.is_kelulusan)
  const testName = finalTest?.nama ?? 'Tes kelulusan'
  const scaleMin = Number(finalTest?.nilai_min ?? 0)
  const scaleMax = Number(finalTest?.nilai_maks ?? 990)

  const applyParameter = (parameter: RuleParameter, nextJalur: Jalur) => {
    const thresholdValue = Number(parameter.nilai_min_kelulusan ?? 0)
    const veryGoodValue = Number(
      parameter.kategori?.['Sangat Bagus']?.min ?? thresholdValue + 60,
    )
    setBaseParameter(parameter)
    setName(parameter.nama ?? DEFAULT_NAME[nextJalur])
    setThreshold(String(thresholdValue))
    setVeryGood(String(veryGoodValue))
    setSelectedSemesters(parameter.semester_wajib ?? [1, 2, 3, 4, 5])
  }

  const loadRules = async (nextJalur: Jalur) => {
    const response = await api.getRules(TUJUAN_JALUR[nextJalur])
    setActiveRule(response.aktif)
    setVersions(response.versi)
    setDefaultParameter(response.default ?? {})
    applyParameter(response.aktif?.parameter ?? response.default ?? {}, nextJalur)
    setSelectedVersion(
      Math.max(0, response.versi.findIndex((item) => item.aktif)),
    )
  }

  useEffect(() => {
    let active = true

    Promise.all([api.getReferences(), api.getRules(TUJUAN_JALUR.NON_FAI)])
      .then(([references, response]) => {
        if (!active) return
        setJenisTes(references.jenis_tes)
        setActiveRule(response.aktif)
        setVersions(response.versi)
        setDefaultParameter(response.default ?? {})
        applyParameter(
          response.aktif?.parameter ?? response.default ?? {},
          'NON_FAI',
        )
        setSelectedVersion(
          Math.max(0, response.versi.findIndex((item) => item.aktif)),
        )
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
  }, [])

  const handleJalurChange = async (nextJalur: Jalur) => {
    if (nextJalur === jalur) return
    setJalur(nextJalur)
    setIsLoading(true)
    setError('')
    try {
      await loadRules(nextJalur)
    } catch (loadError: unknown) {
      setError(getErrorMessage(loadError))
    } finally {
      setIsLoading(false)
    }
  }

  const selectedCount = selectedSemesters.length
  const thresholdNumber = Number.parseInt(threshold, 10)
  const veryGoodNumber = Number.parseInt(veryGood, 10)

  const handleReset = () => {
    applyParameter(defaultParameter, jalur)
    showToast('Aturan dikembalikan ke default (belum disimpan)')
  }

  const handleSave = async () => {
    if (
      Number.isNaN(thresholdNumber) ||
      thresholdNumber < scaleMin ||
      thresholdNumber > scaleMax
    ) {
      setError(`Nilai minimal harus antara ${scaleMin} dan ${scaleMax}.`)
      return
    }

    if (
      Number.isNaN(veryGoodNumber) ||
      veryGoodNumber <= thresholdNumber ||
      veryGoodNumber > scaleMax
    ) {
      setError(
        `Batas Sangat Bagus harus di atas ${thresholdNumber} dan paling tinggi ${scaleMax}.`,
      )
      return
    }

    if (selectedCount === 0) {
      setError('Pilih minimal satu semester wajib.')
      return
    }

    const parameter: RuleParameter = {
      ...baseParameter,
      nama: name.trim() || DEFAULT_NAME[jalur],
      nilai_min_kelulusan: thresholdNumber,
      semester_wajib: [...selectedSemesters].sort((a, b) => a - b),
      kategori: {
        'Sangat Bagus': { min: veryGoodNumber, maks: scaleMax },
        Bagus: { min: thresholdNumber, maks: veryGoodNumber - 1 },
        Cukup: { min: 0, maks: Math.max(thresholdNumber - 1, 0) },
      },
    }

    const lama = activeRule?.parameter
    const belumAda = '—'
    const semuaPerubahan: PerubahanAturan[] = [
      {
        label: 'Nama aturan',
        dari: lama ? (lama.nama ?? DEFAULT_NAME[jalur]) : belumAda,
        ke: parameter.nama ?? DEFAULT_NAME[jalur],
      },
      {
        label: `Nilai minimal lulus ${testName}`,
        dari: lama ? String(lama.nilai_min_kelulusan ?? 0) : belumAda,
        ke: String(thresholdNumber),
      },
      {
        label: 'Batas Sangat Bagus',
        dari: lama
          ? String(
              lama.kategori?.['Sangat Bagus']?.min ??
                Number(lama.nilai_min_kelulusan ?? 0) + 60,
            )
          : belumAda,
        ke: String(veryGoodNumber),
      },
      {
        label: 'Semester wajib',
        dari: lama
          ? (lama.semester_wajib ?? [1, 2, 3, 4, 5])
              .map(labelSemester)
              .join(', ')
          : belumAda,
        ke: (parameter.semester_wajib ?? []).map(labelSemester).join(', '),
      },
    ]
    const perubahan = lama
      ? semuaPerubahan.filter((item) => item.dari !== item.ke)
      : semuaPerubahan

    // Tanpa perubahan, tidak ada versi baru (mencegah versi dobel).
    if (lama && perubahan.length === 0) {
      setError('')
      showToast('Tidak ada perubahan yang perlu disimpan')
      return
    }

    setError('')
    setPending({ parameter, perubahan })
  }

  const handleConfirmSave = async () => {
    if (!pending) return
    setIsSaving(true)
    setError('')

    try {
      await api.saveRule(TUJUAN_JALUR[jalur], pending.parameter)
      await loadRules(jalur)
      showToast('Perubahan aturan disimpan')
    } catch (saveError: unknown) {
      setError(getErrorMessage(saveError))
    } finally {
      setIsSaving(false)
      setPending(null)
    }
  }

  const toggleSemester = (semester: number) => {
    setSelectedSemesters((current) =>
      current.includes(semester)
        ? current.filter((item) => item !== semester)
        : [...current, semester],
    )
  }

  const bannerText = activeRule
    ? bannerFor(
        testName,
        Number(activeRule.parameter.nilai_min_kelulusan ?? 0),
        activeRule.parameter.semester_wajib ?? [1, 2, 3, 4, 5],
        semesters.length || 5,
      )
    : `Jalur ${JALUR_LABEL[jalur]} belum punya aturan aktif. Form di bawah berisi nilai default; simpan untuk mengaktifkannya.`

  const pesertaSwitch = (
    <div className={styles.jalur} role="group" aria-label="Peserta">
      {(Object.keys(PESERTA_LABEL) as PesertaPilihan[]).map((item) => (
        <button
          key={item}
          type="button"
          className={item === peserta ? styles.on : ''}
          aria-pressed={item === peserta}
          disabled={isSaving}
          onClick={() => {
            setError('')
            setSearchParams(
              item === 'MAHASISWA' ? {} : { peserta: item.toLowerCase() },
            )
          }}
        >
          {PESERTA_LABEL[item]}
        </button>
      ))}
    </div>
  )

  const toastElement = (
    <div
      className={`${styles.toast} ${toast ? styles.show : ''}`}
      role="status"
      aria-live="polite"
    >
      {toast}
    </div>
  )

  if (peserta !== 'MAHASISWA') {
    return (
      <AppLayout
        activeNav="rules"
        label="Aturan Evaluasi"
        labelIcon={<RuleIcon name="tune" />}
        actions={pesertaSwitch}
      >
        <PesertaRulePanel key={peserta} peserta={peserta} onSaved={showToast} />
        {toastElement}
      </AppLayout>
    )
  }

  return (
    <AppLayout
      activeNav="rules"
      label="Aturan Evaluasi"
      labelIcon={<RuleIcon name="tune" />}
      actions={pesertaSwitch}
    >
      <div className={styles.banner}>
        <RuleIcon name="badge" />
        <div className={styles.bt}>
          <b>Aturan Evaluasi Aktif</b>
          <span>
            {isLoading ? 'Memuat aturan dari server...' : bannerText}
          </span>
          {activeRule && (
            <span className={styles.live}>
              <i />
              Aktif Digunakan
            </span>
          )}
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
              Tetapkan ambang batas minimal skor {testName} dan komponen
              semester wajib untuk penentuan status rekomendasi mahasiswa
              jalur {JALUR_LABEL[jalur]}.
            </p>
          </header>

          <div className={styles.jalur} role="group" aria-label="Jalur">
            {(Object.keys(JALUR_LABEL) as Jalur[]).map((item) => (
              <button
                key={item}
                type="button"
                className={item === jalur ? styles.on : ''}
                aria-pressed={item === jalur}
                disabled={isLoading || isSaving}
                onClick={() => void handleJalurChange(item)}
              >
                {JALUR_LABEL[item]}
              </button>
            ))}
          </div>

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
                Minimal {testName}
              </label>
              <input
                id="rule-threshold"
                type="number"
                min={scaleMin}
                max={scaleMax}
                value={threshold}
                onChange={(event) => setThreshold(event.target.value)}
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
              {semesters.map((semester) => (
                <label
                  key={semester.semester}
                  className={`${styles.ck} ${
                    semester.wide ? styles.wide : ''
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={selectedSemesters.includes(semester.semester)}
                    onChange={() => toggleSemester(semester.semester)}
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
              <b>Rentang Kategori Capaian {testName}</b>
            </div>
            <div className={styles.f}>
              <label htmlFor="rule-very-good">Sangat Bagus mulai dari</label>
              <input
                id="rule-very-good"
                type="number"
                min={scaleMin}
                max={scaleMax}
                value={veryGood}
                onChange={(event) => setVeryGood(event.target.value)}
              />
            </div>
            <div className={styles.rg}>
              <div className={`${styles.rc} ${styles.g}`}>
                <small>Sangat Bagus</small>
                <strong>≥ {Number.isNaN(veryGoodNumber) ? '—' : veryGoodNumber}</strong>
              </div>
              <div className={styles.rc}>
                <small>Bagus (Lulus)</small>
                <strong>
                  {Number.isNaN(thresholdNumber) ? '—' : thresholdNumber} –{' '}
                  {Number.isNaN(veryGoodNumber) ? '—' : veryGoodNumber - 1}
                </strong>
              </div>
              <div className={`${styles.rc} ${styles.y}`}>
                <small>Cukup (Belum Lulus)</small>
                <strong>
                  &lt; {Number.isNaN(thresholdNumber) ? '—' : thresholdNumber}
                </strong>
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
                    {descriptionFor(version, testName)}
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

      {toastElement}
      {pending && (
        <KonfirmasiAturanDialog
          judul={`Aturan ${JALUR_LABEL[jalur]}`}
          perubahan={pending.perubahan}
          isSaving={isSaving}
          onCancel={() => setPending(null)}
          onConfirm={() => void handleConfirmSave()}
        />
      )}
    </AppLayout>
  )
}

export default RulesPage
