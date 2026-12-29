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
  LEVEL_JALUR,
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
  RuleResponse,
} from '../services/api'
import { aturanAktif, aturanUntuk, labelMulai } from '../services/aturanAngkatan'
import {
  SEMESTER_PUBLIC_TEST,
  labelSemester,
} from '../services/periodeS5'
import { TAMPILKAN_DOSEN_TENDIK } from '../fitur'
import styles from './RulesPage.module.css'

type PesertaPilihan = 'MAHASISWA' | PesertaAturan

const PESERTA_LABEL: Record<PesertaPilihan, string> = {
  MAHASISWA: 'Mahasiswa',
  DOSEN: 'Dosen',
  TENDIK: 'Tendik',
}

function parsePeserta(value: string | null): PesertaPilihan {
  const upper = (value ?? '').toUpperCase()
  if (!TAMPILKAN_DOSEN_TENDIK) return 'MAHASISWA'
  return upper === 'DOSEN' || upper === 'TENDIK' ? upper : 'MAHASISWA'
}

const DEFAULT_NAME: Record<Jalur, string> = {
  NON_FAI: 'Standar Kelulusan Program FLEX 2024/2025',
  FAI: 'Standar Kelulusan Program FLEX FSIP',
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

/** True jika parameter sudah memakai level jalurnya (bukan kategori lama). */
function levelLengkap(parameter: RuleParameter, jalur: Jalur): boolean {
  const kategori = parameter.kategori ?? {}
  return LEVEL_JALUR[jalur].every((level) => kategori[level] !== undefined)
}

/** Batas bawah tiap level sebagai teks untuk isian. */
function levelDari(
  parameter: RuleParameter,
  jalur: Jalur,
): Record<string, string> {
  const kategori = parameter.kategori ?? {}
  return Object.fromEntries(
    LEVEL_JALUR[jalur].map((level) => [
      level,
      kategori[level] !== undefined ? String(kategori[level].min) : '',
    ]),
  )
}

function teksMinimal(
  minimal: Record<string, number | null> | undefined,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(minimal ?? {}).map(([kode, nilai]) => [
      kode,
      nilai === null || nilai === undefined ? '' : String(nilai),
    ]),
  )
}

function RulesPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const peserta = parsePeserta(searchParams.get('peserta'))
  const [jalur, setJalur] = useState<Jalur>('NON_FAI')
  const [jenisTes, setJenisTes] = useState<JenisTes[]>([])
  const [name, setName] = useState(DEFAULT_NAME.NON_FAI)
  const [threshold, setThreshold] = useState('')
  // Batas bawah tiap level; level terendah selalu mulai dari 0.
  const [levelMin, setLevelMin] = useState<Record<string, string>>({})
  const [selectedSemesters, setSelectedSemesters] = useState<number[]>([])
  // Nilai minimal kegiatan S1-S4 per kode tes; '' = tanpa minimal.
  const [minKegiatan, setMinKegiatan] = useState<Record<string, string>>({})
  const [targetPersen, setTargetPersen] = useState('90')
  const [baseParameter, setBaseParameter] = useState<RuleParameter>({})
  const [defaultParameter, setDefaultParameter] = useState<RuleParameter>({})
  const [versions, setVersions] = useState<Rule[]>([])
  // Angkatan mulai aturan yang sedang diisi di form.
  const [mulaiAngkatan, setMulaiAngkatan] = useState(0)
  const [angkatanPilihan, setAngkatanPilihan] = useState<number[]>([])
  const [selectedVersion, setSelectedVersion] = useState(0)
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')
  // Aturan yang menunggu konfirmasi "Ya, simpan" dari admin.
  const [pending, setPending] = useState<{
    parameter: RuleParameter
    perubahan: PerubahanAturan[]
    keterangan: string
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
  // Kegiatan S1-S4 (selain tes kelulusan) yang punya nilai minimal sendiri.
  const kegiatanBiasa = [...jenisJalur]
    .filter((item) => !item.is_kelulusan)
    .sort((first, second) => first.semester - second.semester)
  const testName = finalTest?.nama ?? 'Tes kelulusan'
  const scaleMin = Number(finalTest?.nilai_min ?? 0)
  const scaleMax = Number(finalTest?.nilai_maks ?? 990)

  const applyParameter = (
    parameter: RuleParameter,
    nextJalur: Jalur,
    fallback: RuleParameter,
  ) => {
    const thresholdValue = Number(parameter.nilai_min_kelulusan ?? 0)
    // Aturan lama (Sangat Bagus/Bagus/Cukup) memakai rentang level default.
    const sumber = levelLengkap(parameter, nextJalur) ? parameter : fallback
    setBaseParameter(parameter)
    setName(parameter.nama ?? DEFAULT_NAME[nextJalur])
    setThreshold(String(thresholdValue))
    setLevelMin(levelDari(sumber, nextJalur))
    setSelectedSemesters(parameter.semester_wajib ?? [1, 2, 3, 4, 5])
    // Aturan lama tanpa nilai minimal kegiatan memakai default jalurnya.
    setMinKegiatan(teksMinimal(parameter.nilai_min_kegiatan ?? fallback.nilai_min_kegiatan))
    // Aturan lama tanpa target memakai default (settings, 90%).
    setTargetPersen(String(parameter.target_persen ?? fallback.target_persen ?? 90))
  }

  /** Isi form dari aturan yang berlaku untuk angkatan `mulai`. */
  const pilihMulai = (
    mulai: number,
    daftar: Rule[],
    nextJalur: Jalur,
    bawaan: RuleParameter,
  ) => {
    const rule = aturanUntuk(daftar, mulai)
    setMulaiAngkatan(mulai)
    applyParameter(rule?.parameter ?? bawaan, nextJalur, bawaan)
    setSelectedVersion(
      Math.max(0, daftar.findIndex((item) => item.versi === rule?.versi)),
    )
  }

  const terapkanRespons = (
    response: RuleResponse,
    nextJalur: Jalur,
    mulai?: number,
  ) => {
    const pilihan = response.angkatan_pilihan ?? []
    setAngkatanPilihan(pilihan)
    setVersions(response.versi)
    setDefaultParameter(response.default ?? {})
    // Bawaan: angkatan terbaru ke atas, agar angkatan lama tidak ikut berubah.
    pilihMulai(
      mulai ??
        pilihan[pilihan.length - 1] ??
        response.aktif?.mulai_angkatan ??
        0,
      response.versi,
      nextJalur,
      response.default ?? {},
    )
  }

  const loadRules = async (nextJalur: Jalur, mulai?: number) => {
    const response = await api.getRules(TUJUAN_JALUR[nextJalur])
    terapkanRespons(response, nextJalur, mulai)
  }

  useEffect(() => {
    let active = true

    Promise.all([api.getReferences(), api.getRules(TUJUAN_JALUR.NON_FAI)])
      .then(([references, response]) => {
        if (!active) return
        setJenisTes(references.jenis_tes)
        terapkanRespons(response, 'NON_FAI')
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

  const aktif = aturanAktif(versions)
  const semuaMulai = aktif.map((item) => item.mulai_angkatan ?? 0)
  // Aturan yang sekarang berlaku untuk angkatan terpilih (pembanding form).
  const activeRule = aturanUntuk(versions, mulaiAngkatan)
  const angkatanTerbaru =
    angkatanPilihan[angkatanPilihan.length - 1] ?? mulaiAngkatan
  // Angkatan terbaru: berlaku seterusnya. Angkatan lama: hanya angkatan itu
  // (backend mempertahankan aturan angkatan sesudahnya).
  const labelForm =
    mulaiAngkatan < angkatanTerbaru
      ? String(mulaiAngkatan)
      : `${mulaiAngkatan} dan seterusnya`

  const selectedCount = selectedSemesters.length
  const thresholdNumber = Number.parseInt(threshold, 10)
  const levels = LEVEL_JALUR[jalur]
  const levelTerendah = levels[0]
  const levelAngka = levels.map((level, index) =>
    index === 0 ? 0 : Number.parseInt(levelMin[level] ?? '', 10),
  )
  // Rentang tiap level untuk ditampilkan dan disimpan.
  const rentangLevel = levels.map((level, index) => {
    const min = levelAngka[index]
    const maks =
      index + 1 < levelAngka.length ? levelAngka[index + 1] - 1 : scaleMax
    return { level, min, maks }
  })

  const handleReset = () => {
    applyParameter(defaultParameter, jalur, defaultParameter)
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

    for (let index = 1; index < levels.length; index += 1) {
      const nilai = levelAngka[index]
      const sebelumnya = levelAngka[index - 1]
      if (Number.isNaN(nilai) || nilai <= sebelumnya || nilai > scaleMax) {
        setError(
          `Batas ${levels[index]} harus di atas ${
            Number.isNaN(sebelumnya) ? 'level sebelumnya' : sebelumnya
          } dan paling tinggi ${scaleMax}.`,
        )
        return
      }
    }

    const targetNumber = Number(targetPersen)
    if (!targetPersen.trim() || !(targetNumber > 0 && targetNumber <= 100)) {
      setError('Target lulus harus antara 1 dan 100%.')
      return
    }

    if (selectedCount === 0) {
      setError('Pilih minimal satu semester wajib.')
      return
    }

    const nilaiMinKegiatan: Record<string, number | null> = {}
    for (const jenis of kegiatanBiasa) {
      const teks = (minKegiatan[jenis.kode_tes] ?? '').trim()
      if (!teks) {
        nilaiMinKegiatan[jenis.kode_tes] = null
        continue
      }
      const nilai = Number(teks)
      const minimum = Number(jenis.nilai_min)
      const maksimum = Number(jenis.nilai_maks)
      if (!Number.isFinite(nilai) || nilai < minimum || nilai > maksimum) {
        setError(
          `Nilai minimal ${jenis.nama} harus antara ${formatNumber(jenis.nilai_min)} dan ${formatNumber(jenis.nilai_maks)}, atau dikosongkan.`,
        )
        return
      }
      nilaiMinKegiatan[jenis.kode_tes] = nilai
    }

    const parameter: RuleParameter = {
      ...baseParameter,
      nama: name.trim() || DEFAULT_NAME[jalur],
      nilai_min_kelulusan: thresholdNumber,
      nilai_min_kegiatan: nilaiMinKegiatan,
      target_persen: targetNumber,
      semester_wajib: [...selectedSemesters].sort((a, b) => a - b),
      kategori: Object.fromEntries(
        rentangLevel.map((item) => [item.level, { min: item.min, maks: item.maks }]),
      ),
    }
    delete parameter.kategori_sementara

    const lama = activeRule?.parameter
    const belumAda = '—'
    const lamaLengkap = lama ? levelLengkap(lama, jalur) : false
    // Batas level aturan lama; aturan versi lama memakai default.
    const levelLama = lama
      ? levelDari(lamaLengkap ? lama : defaultParameter, jalur)
      : null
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
        label: 'Target lulus',
        dari: lama
          ? `${lama.target_persen ?? defaultParameter.target_persen ?? 90}%`
          : belumAda,
        ke: `${targetNumber}%`,
      },
      ...kegiatanBiasa.map((jenis) => {
        const tampil = (nilai: number | null | undefined) =>
          nilai === null || nilai === undefined ? 'Tanpa minimal' : String(nilai)
        const sumberLama =
          lama?.nilai_min_kegiatan ?? defaultParameter.nilai_min_kegiatan
        return {
          label: `Nilai minimal ${jenis.nama}`,
          dari: lama ? tampil(sumberLama?.[jenis.kode_tes]) : belumAda,
          ke: tampil(nilaiMinKegiatan[jenis.kode_tes]),
        }
      }),
      ...levels.slice(1).map((level) => ({
        label: `${level} mulai dari`,
        dari: levelLama ? levelLama[level] : belumAda,
        ke: String(Number.parseInt(levelMin[level] ?? '', 10)),
      })),
      ...(lama && !lamaLengkap
        ? [
            {
              label: 'Kategori',
              dari: 'Kategori lama',
              ke: `${levels[0]} – ${levels[levels.length - 1]}`,
            },
          ]
        : []),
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
    setPending({
      parameter,
      perubahan,
      keterangan:
        `Hanya berlaku untuk angkatan ${labelForm}. Angkatan lain tidak berubah.`,
    })
  }

  const handleConfirmSave = async () => {
    if (!pending) return
    setIsSaving(true)
    setError('')

    try {
      await api.saveRule(TUJUAN_JALUR[jalur], pending.parameter, mulaiAngkatan)
      await loadRules(jalur, mulaiAngkatan)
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

  const bannerText = aktif.length > 1
    ? `Standar kelulusan ${testName}: ${aktif
        .map(
          (item) =>
            `≥ ${Number(item.parameter.nilai_min_kelulusan ?? 0)} (angkatan ${labelMulai(item.mulai_angkatan ?? 0, semuaMulai)})`,
        )
        .join(', ')}. Menjadi acuan otomatis pada menu Kandidat Rekomendasi.`
    : aktif.length === 1
    ? bannerFor(
        testName,
        Number(aktif[0].parameter.nilai_min_kelulusan ?? 0),
        aktif[0].parameter.semester_wajib ?? [1, 2, 3, 4, 5],
        semesters.length || 5,
      )
    : `Jalur ${JALUR_LABEL[jalur]} belum punya aturan aktif. Form di bawah berisi nilai default; simpan untuk mengaktifkannya.`

  const pesertaSwitch = TAMPILKAN_DOSEN_TENDIK && (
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
          {aktif.length > 0 && (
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

          <div>
            <div className={styles.f}>
              <label htmlFor="rule-angkatan">Angkatan</label>
              <select
                id="rule-angkatan"
                value={mulaiAngkatan}
                disabled={isLoading || isSaving}
                onChange={(event) => {
                  setError('')
                  pilihMulai(
                    Number(event.target.value),
                    versions,
                    jalur,
                    defaultParameter,
                  )
                }}
              >
                {[...angkatanPilihan].reverse().map((angkatan) => (
                  <option key={angkatan} value={angkatan}>
                    {angkatan === angkatanTerbaru
                      ? `${angkatan} dan seterusnya`
                      : angkatan}
                  </option>
                ))}
              </select>
            </div>
            <p className={styles.note} aria-live="polite">
              Perubahan hanya berlaku untuk angkatan {labelForm}. Angkatan lain
              tidak berubah.
            </p>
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
          <div className={styles.two}>
            <p className={styles.note}>
              Target capaian: persentase mahasiswa yang nilai {testName}-nya
              mencapai minimal lulus. Dipakai di Dashboard (Tercapai / Belum
              capai) dan Chat.
            </p>
            <div className={styles.f}>
              <label htmlFor="rule-target">Target Lulus (%)</label>
              <input
                id="rule-target"
                type="number"
                min={1}
                max={100}
                value={targetPersen}
                onChange={(event) => setTargetPersen(event.target.value)}
              />
            </div>
          </div>

          <div>
            <div className={styles.sh}>
              <b>Nilai Minimal per Kegiatan</b>
              <span>Kosongkan = tanpa minimal</span>
            </div>
            <div className={styles.levelInputs}>
              {kegiatanBiasa.map((jenis) => {
                const id = `rule-min-${jenis.kode_tes.toLowerCase()}`
                return (
                  <div key={jenis.kode_tes} className={styles.f}>
                    <label htmlFor={id}>
                      {jenis.nama} ({labelSemester(jenis.semester)}) • skala{' '}
                      {formatNumber(jenis.nilai_min)}–{formatNumber(jenis.nilai_maks)}
                    </label>
                    <input
                      id={id}
                      type="number"
                      min={Number(jenis.nilai_min)}
                      max={Number(jenis.nilai_maks)}
                      placeholder="Tanpa minimal"
                      value={minKegiatan[jenis.kode_tes] ?? ''}
                      onChange={(event) => {
                        const value = event.target.value
                        setMinKegiatan((current) => ({
                          ...current,
                          [jenis.kode_tes]: value,
                        }))
                      }}
                    />
                  </div>
                )
              })}
            </div>
            <p className={styles.note}>
              Dipakai di halaman Kandidat: mahasiswa direkomendasikan bila
              setiap kegiatan yang dicentang mencapai minimalnya. Minimal{' '}
              {testName} diatur pada isian Nilai minimal lulus di atas.
            </p>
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
              <b>Level Capaian {testName}</b>
              <span>{levelTerendah} mulai dari 0</span>
            </div>
            <div className={styles.levelInputs}>
              {levels.slice(1).map((level, index) => {
                const id = `rule-level-${index + 1}`
                return (
                  <div key={level} className={styles.f}>
                    <label htmlFor={id}>{level} mulai dari</label>
                    <input
                      id={id}
                      type="number"
                      min={scaleMin}
                      max={scaleMax}
                      value={levelMin[level] ?? ''}
                      onChange={(event) => {
                        const value = event.target.value
                        setLevelMin((current) => ({ ...current, [level]: value }))
                      }}
                    />
                  </div>
                )
              })}
            </div>
            <div className={`${styles.rg} ${styles.rg5}`}>
              {rentangLevel.map((item, index) => {
                const valid = !Number.isNaN(item.min) && !Number.isNaN(item.maks)
                return (
                  <div
                    key={item.level}
                    className={`${styles.rc} ${
                      index === levels.length - 1
                        ? styles.g
                        : index === 0
                          ? styles.y
                          : ''
                    }`}
                  >
                    <small>{item.level}</small>
                    <strong>
                      {!valid
                        ? '—'
                        : index === 0
                          ? `< ${item.maks + 1}`
                          : `${item.min} – ${item.maks}`}
                    </strong>
                  </div>
                )
              })}
            </div>
            <p className={styles.note}>
              Nilai minimal lulus ({Number.isNaN(thresholdNumber) ? '—' : thresholdNumber})
              diatur terpisah di atas dan menentukan status rekomendasi; level
              hanya menggambarkan capaian.
            </p>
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
                  onClick={() => {
                    setSelectedVersion(index)
                    // Aturan aktif langsung dimuat ke form.
                    if (version.aktif && version.mulai_angkatan != null) {
                      setError('')
                      pilihMulai(
                        version.mulai_angkatan,
                        versions,
                        jalur,
                        defaultParameter,
                      )
                    }
                  }}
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
                  {version.mulai_angkatan != null && (
                    <span className={styles.d}>
                      {version.aktif
                        ? `Angkatan ${labelMulai(version.mulai_angkatan, semuaMulai)}`
                        : `Mulai angkatan ${version.mulai_angkatan}`}
                    </span>
                  )}
                  <span className={styles.m}>
                    Disimpan {formatDate(version.berlaku_sejak)} •{' '}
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
          keterangan={pending.keterangan}
          isSaving={isSaving}
          onCancel={() => setPending(null)}
          onConfirm={() => void handleConfirmSave()}
        />
      )}
    </AppLayout>
  )
}

export default RulesPage
