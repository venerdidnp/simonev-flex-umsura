import { useEffect, useRef, useState } from 'react'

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
import { teksBatas } from '../services/aturanAngkatan'
import { TAMPILKAN_SIMULASI_STANDAR } from '../fitur'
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

type StatusFilter = '' | CandidateResult['status']

/** Kegiatan wajib menurut aturan (semester_wajib + Public Test) = default centang. */
function kegiatanWajib(parameter: RuleParameter): number[] {
  const wajib = parameter.semester_wajib ?? SEMUA_KEGIATAN
  return Array.from(new Set([...wajib.map(Number), 5]))
    .filter((semester) => SEMUA_KEGIATAN.includes(semester))
    .sort((first, second) => first - second)
}

const samaKegiatan = (first: number[], second: number[]): boolean =>
  first.length === second.length &&
  first.every((semester, index) => semester === second[index])

const NILAI_KEY = { 1: 's1', 2: 's2', 3: 's3', 4: 's4', 5: 's5' } as const

/**
 * Urutkan kandidat menurut nilai satu kegiatan: urut = '5-desc' (Public Test
 * tertinggi dulu) atau '1-asc' (S1 terendah dulu). Yang belum punya nilai
 * selalu di bawah. Sama dengan urutan di PDF (backend).
 */
function urutkanKandidat(
  hasil: CandidateResult[],
  urut: string,
): CandidateResult[] {
  const [semesterText, arah] = urut.split('-')
  const key = NILAI_KEY[Number(semesterText) as keyof typeof NILAI_KEY]
  if (!key) return hasil
  const faktor = arah === 'asc' ? 1 : -1
  return [...hasil].sort((first, second) => {
    const a = numberValue(first[key])
    const b = numberValue(second[key])
    if (a === null || b === null) {
      if (a !== b) return a === null ? 1 : -1
    } else if (a !== b) {
      return (a - b) * faktor
    }
    return first.nama.localeCompare(second.nama) || first.nim.localeCompare(second.nim)
  })
}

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
  const [fakultas, setFakultas] = useState('')
  const [prodi, setProdi] = useState('')
  const [angkatan, setAngkatan] = useState('')
  // Saring tabel per status (langsung, tanpa Hitung ulang).
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('')
  // '' = bawaan (NIM); '5-desc' = Public Test tertinggi dulu, dst.
  const [urut, setUrut] = useState('')
  // Kegiatan yang dinilai; default = kegiatan wajib aturan (hasil resmi disimpan).
  const [kegiatan, setKegiatan] = useState<number[]>(SEMUA_KEGIATAN)
  const [activeThreshold, setActiveThreshold] = useState(440)
  const [result, setResult] = useState<CalculateResponse | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isExporting, setIsExporting] = useState(false)
  const { openPreview, previewModal } = usePdfPreview()
  const [error, setError] = useState('')
  // Nomor permintaan Hitung terakhir: hasil yang datang terlambat diabaikan.
  const permintaanRef = useRef(0)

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
        // Default: Semua Angkatan. Rekomendasi butuh S1–S4 + Public Test,
        // jadi angkatan terbaru (baru Mapping) hampir selalu "belum lengkap".
        setReferences(referenceResponse)
        setRuleParameter(parameter)
        setKegiatan(kegiatanWajib(parameter))
        setStandard(String(threshold))
        setActiveThreshold(threshold)

        const response = await api.calculate({ jalur: 'NON_FAI' })
        if (active) {
          setResult(response)
          setKegiatan(response.kegiatan_wajib ?? kegiatanWajib(parameter))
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
  const fakultasOptions = (references?.fakultas ?? []).filter(
    (item) => item.jalur === jalur,
  )
  const fakultasJalur = new Set(
    fakultasOptions.map((item) => item.kode_fakultas),
  )
  const prodiOptions = (references?.prodi ?? []).filter((item) =>
    fakultas ? item.kode_fakultas === fakultas : fakultasJalur.has(item.kode_fakultas),
  )
  // Wajib menurut aturan semua angkatan di lingkup hasil yang tampil.
  const wajib = result?.kegiatan_wajib ?? kegiatanWajib(ruleParameter)
  // Sama dengan aturan: tidak perlu dikirim (backend pakai aturan aktif).
  const sesuaiAturan = samaKegiatan(kegiatan, wajib)
  // Mencakup semua kegiatan wajib: hasil resmi (disimpan).
  const mencakupWajib = wajib.every((semester) => kegiatan.includes(semester))
  const kegiatanParam = sesuaiAturan ? undefined : kegiatan
  const minimalList = result?.minimal ?? []
  const minimalOf = (semester: number): string => {
    // Simulasi standar: satu batas Public Test untuk semua angkatan.
    if (semester === 5 && Number(standard) !== ruleThreshold) {
      return teksBatas(undefined, standard, formatScore)
    }
    const item = minimalList.find((minimal) => minimal.semester === semester)
    if (!item && semester === 5) {
      return teksBatas(undefined, String(activeThreshold), formatScore)
    }
    return teksBatas(item?.minimal_angkatan, item?.minimal, formatScore)
  }
  // Kegiatan yang dinilai pada hasil yang sedang tampil.
  const dinilai = new Set(result?.kegiatan_dinilai ?? SEMUA_KEGIATAN)
  // Urutan hanya untuk kegiatan yang sedang dinilai; selain itu kembali bawaan.
  const urutAktif = dinilai.has(Number(urut.split('-')[0])) ? urut : ''
  const kolomKegiatan = SEMUA_KEGIATAN.filter((semester) => dinilai.has(semester))
  const ringkasan = result?.ringkasan
  const STATUS_CHIPS: { key: StatusFilter; label: string; jumlah: number }[] = [
    { key: '', label: 'Semua', jumlah: ringkasan?.total ?? 0 },
    { key: 'RECOMMENDED', label: 'Recommended', jumlah: ringkasan?.recommended ?? 0 },
    {
      key: 'NOT_RECOMMENDED',
      label: 'Belum Capai Minimal',
      jumlah: ringkasan?.not_recommended ?? 0,
    },
    {
      key: 'DATA_BELUM_LENGKAP',
      label: 'Data Belum Lengkap',
      jumlah: ringkasan?.data_belum_lengkap ?? 0,
    },
  ]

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
    // Daftar angkatan berbeda per jalur: pertahankan pilihan bila masih ada,
    // selain itu kembali ke Semua Angkatan.
    const daftarBaru = references?.angkatan_jalur?.[value] ?? []
    const angkatanBaru = daftarBaru.includes(Number(angkatan)) ? angkatan : ''
    const nomor = ++permintaanRef.current
    setJalur(value)
    setAngkatan(angkatanBaru)
    setFakultas('')
    setProdi('')
    setIsLoading(true)
    setError('')

    try {
      const ruleResponse = await api.getRules(TUJUAN_JALUR[value])
      const parameter =
        ruleResponse.aktif?.parameter ?? ruleResponse.default ?? {}
      const threshold = Number(parameter.nilai_min_kelulusan ?? 0)
      setRuleParameter(parameter)
      setKegiatan(kegiatanWajib(parameter))
      setStandard(String(threshold))
      setActiveThreshold(threshold)

      const response = await api.calculate({
        jalur: value,
        angkatan: angkatanBaru || undefined,
      })
      if (nomor !== permintaanRef.current) return
      setResult(response)
      setKegiatan(response.kegiatan_wajib ?? kegiatanWajib(parameter))
      setActiveThreshold(
        Number(response.parameter.nilai_min_kelulusan ?? threshold),
      )
    } catch (loadError: unknown) {
      if (nomor === permintaanRef.current) setError(getErrorMessage(loadError))
    } finally {
      if (nomor === permintaanRef.current) setIsLoading(false)
    }
  }

  /**
   * Hitung ulang. Fakultas/prodi/angkatan langsung menghitung saat diganti
   * (nilai barunya lewat `ubah`, karena state belum diperbarui); centang
   * kegiatan tetap lewat tombol Hitung karena bisa mengubah rekomendasi
   * resmi yang disimpan.
   */
  const hitung = async (
    ubah: { fakultas?: string; prodi?: string; angkatan?: string } = {},
  ) => {
    const nomor = ++permintaanRef.current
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
      const filterFakultas = ubah.fakultas ?? fakultas
      const filterProdi = ubah.prodi ?? prodi
      const filterAngkatan = ubah.angkatan ?? angkatan
      const response = await api.calculate({
        jalur,
        kode_fakultas: filterFakultas || undefined,
        prodi: filterProdi || undefined,
        angkatan: filterAngkatan || undefined,
        kegiatan: kegiatanParam,
        parameter,
      })
      if (nomor !== permintaanRef.current) return
      setResult(response)
      // Kegiatan wajib bisa berbeda per angkatan: centang ikut menyesuaikan.
      if (sesuaiAturan && response.kegiatan_wajib) {
        setKegiatan(response.kegiatan_wajib)
      }
      setActiveThreshold(
        Number(response.parameter.nilai_min_kelulusan ?? selectedThreshold),
      )
    } catch (loadError: unknown) {
      if (nomor === permintaanRef.current) setError(getErrorMessage(loadError))
    } finally {
      if (nomor === permintaanRef.current) setIsLoading(false)
    }
  }

  const handleCalculate = () => hitung()

  const handleExport = async () => {
    setIsExporting(true)
    setError('')

    try {
      await openPreview('kandidat', {
        jalur,
        kode_fakultas: fakultas || undefined,
        prodi: prodi || undefined,
        angkatan: angkatan || undefined,
        kegiatan: result?.kegiatan_dinilai,
        urut: urutAktif || undefined,
        status: statusFilter || undefined,
      })
    } catch (exportError: unknown) {
      setError(getErrorMessage(exportError))
    } finally {
      setIsExporting(false)
    }
  }

  // Urutan tabel (langsung, tanpa Hitung ulang); dipakai juga saat ekspor PDF.
  const candidates = urutkanKandidat(result?.hasil ?? [], urutAktif).filter(
    (candidate) => !statusFilter || candidate.status === statusFilter,
  )

  return (
    <AppLayout
      activeNav="candidates"
      label="Kandidat Rekomendasi"
      labelIcon={<RecommendationIcon name="candidate" />}
    >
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

          <div className={styles.fl}>
            <label htmlFor="candidate-fakultas">Fakultas</label>
            <div className={styles.selw}>
              <select
                id="candidate-fakultas"
                value={fakultas}
                onChange={(event) => {
                  setFakultas(event.target.value)
                  setProdi('')
                  void hitung({ fakultas: event.target.value, prodi: '' })
                }}
              >
                <option value="">Semua Fakultas</option>
                {fakultasOptions.map((item) => (
                  <option key={item.kode_fakultas} value={item.kode_fakultas}>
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

          {TAMPILKAN_SIMULASI_STANDAR && (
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
          )}

          <div className={styles.fl}>
            <label htmlFor="candidate-prodi">Prodi</label>
            <div className={styles.selw}>
              <select
                id="candidate-prodi"
                value={prodi}
                onChange={(event) => {
                  setProdi(event.target.value)
                  void hitung({ prodi: event.target.value })
                }}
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
                onChange={(event) => {
                  setAngkatan(event.target.value)
                  void hitung({ angkatan: event.target.value })
                }}
              >
                {/* Hanya angkatan yang sudah punya nilai Mapping S1, terbaru dulu. */}
                {[...(references?.angkatan_jalur?.[jalur] ?? [])]
                  .reverse()
                  .map((year) => (
                    <option key={year} value={year}>
                      {year}
                    </option>
                  ))}
                <option value="">Semua Angkatan</option>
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
            <label htmlFor="candidate-urut">Urutkan</label>
            <div className={styles.selw}>
              <select
                id="candidate-urut"
                value={urutAktif}
                onChange={(event) => setUrut(event.target.value)}
              >
                <option value="">Bawaan (NIM)</option>
                {SEMUA_KEGIATAN.filter((semester) => dinilai.has(semester)).flatMap(
                  (semester) => {
                    const nama =
                      semester === 5
                        ? testName(semester)
                        : `${labelSemester(semester)} ${testName(semester)}`
                    return [
                      <option key={`${semester}-desc`} value={`${semester}-desc`}>
                        {nama}: tertinggi → terendah
                      </option>,
                      <option key={`${semester}-asc`} value={`${semester}-asc`}>
                        {nama}: terendah → tertinggi
                      </option>,
                    ]
                  },
                )}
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
                    <small>{minimalOf(semester)}</small>
                  </label>
                )
              })}
              {!sesuaiAturan && (
                <button
                  type="button"
                  className={styles.kegAksi}
                  onClick={() => setKegiatan(wajib)}
                >
                  Sesuai aturan
                </button>
              )}
            </div>
            <p className={styles.kegNote}>
              {mencakupWajib
                ? '✓ Hasil disimpan sebagai rekomendasi resmi.'
                : '⚠ Sebagian kegiatan: hanya untuk dilihat/ekspor, tidak menimpa rekomendasi resmi.'}
              {' '}Fakultas, prodi, dan angkatan langsung dihitung ulang;
              setelah mengubah centang kegiatan, tekan Hitung.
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
        <div className={styles.chips} role="group" aria-label="Saring status">
          {STATUS_CHIPS.map((chip) => (
            <button
              key={chip.key || 'semua'}
              type="button"
              className={`${styles.chip} ${statusFilter === chip.key ? styles.chipOn : ''}`}
              aria-pressed={statusFilter === chip.key}
              onClick={() => setStatusFilter(chip.key)}
            >
              {chip.label} <b>{chip.jumlah}</b>
            </button>
          ))}
        </div>
        <div className={styles.tw}>
          <table className={styles.kt}>
            <thead>
              <tr>
                <th className={styles.nm}>Nama / NIM</th>
                <th>Prodi</th>
                {kolomKegiatan.map((semester) => (
                  <th key={semester} className={styles.n}>
                    {semester === 5
                      ? testName(semester)
                      : `${labelSemester(semester)} ${testName(semester)}`}
                  </th>
                ))}
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {candidates.length === 0 ? (
                <tr>
                  <td colSpan={kolomKegiatan.length + 3}>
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
                      nilai === null ? styles.na : '',
                      hasil && !hasil.tercapai ? styles.under : '',
                      semester === 5 && hasil?.tercapai === false ? styles.off : '',
                    ]
                      .filter(Boolean)
                      .join(' ')
                  }

                  return (
                    <tr key={candidate.nim}>
                      <td className={styles.nm}>
                        {candidate.nama}
                        <span className={styles.sub}>{candidate.nim}</span>
                      </td>
                      <td className={styles.pr}>{candidate.prodi.nama}</td>
                      {kolomKegiatan.map((semester) => {
                        const nilai =
                          candidate[NILAI_KEY[semester as keyof typeof NILAI_KEY]]
                        return (
                          <td key={semester} className={cellClass(semester)}>
                            {formatScore(nilai)}
                            {semester === 5 && nilai !== null && candidate.kategori && (
                              <span className={styles.sub}>{candidate.kategori}</span>
                            )}
                          </td>
                        )
                      })}
                      <td>
                        <span className={`${styles.st} ${statusClass}`}>
                          {statusLabel(candidate)}
                        </span>
                        <span className={`${styles.sub} ${ruleClass}`}>
                          {ruleDescription(candidate)}
                        </span>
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
