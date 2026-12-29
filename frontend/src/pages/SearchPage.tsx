import { useEffect, useRef, useState } from 'react'
import type { FormEvent, KeyboardEvent } from 'react'
import { useSearchParams } from 'react-router-dom'

import cariMahasiswaIcon from '../assets/icons/cari-mahasiswa.svg'
import downloadReportIcon from '../assets/icons/download-report.svg'
import recommendedIcon from '../assets/icons/recommended.svg'
import AppLayout from '../components/AppLayout'
import { usePdfPreview } from '../components/usePdfPreview'
import ScoreTrendChart from '../components/ScoreTrendChart'
import {
  api,
  getErrorMessage,
} from '../services/api'
import type {
  JenisTes,
  ProfileData,
  ReferenceData,
  StudentInfo,
  TrendData,
} from '../services/api'
import { formatTanggal } from '../services/periodeS5'
import styles from './SearchPage.module.css'

const statusLabels: Record<string, string> = {
  RECOMMENDED: 'Direkomendasikan',
  NOT_RECOMMENDED: 'Tidak Direkomendasikan',
  DATA_BELUM_LENGKAP: 'Data Belum Lengkap',
}

/** Alasan status rekomendasi dari pengecekan nilai minimal per kegiatan. */
function alasanStatus(profile: ProfileData): string {
  const kosong = profile.semester.filter((score) => score.nilai === null)
  if (kosong.length > 0) {
    return `belum ada nilai ${kosong.map((score) => score.label).join(', ')}`
  }
  const kurang = profile.semester.filter((score) => score.capai === false)
  if (kurang.length > 0) {
    return `di bawah minimal: ${kurang
      .map(
        (score) =>
          `${score.label} ${formatScore(score.nilai)} < ${formatScore(score.minimal)}`,
      )
      .join(', ')}`
  }
  return 'semua kegiatan sudah capai nilai minimal'
}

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

function formatGain(value: string | null): string {
  const parsed = numberValue(value)
  if (parsed === null) return '—'
  const sign = parsed >= 0 ? '+' : ''
  return `${sign}${formatScore(String(parsed))} poin`
}

function initialsFor(name: string): string {
  const initials = name
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()
  return initials || '—'
}

function jenisFor(
  jenisTes: JenisTes[] | undefined,
  kodeTes: string,
): JenisTes | undefined {
  return jenisTes?.find((item) => item.kode_tes === kodeTes)
}

function scaleOf(jenis: JenisTes | undefined): string {
  return jenis
    ? `skala ${formatScore(jenis.nilai_min)}–${formatScore(jenis.nilai_maks)}`
    : ''
}

// Saran muncul mulai dari 2 huruf, dengan jeda singkat supaya server tidak
// dihujani permintaan di setiap ketikan.
const MIN_HURUF_SARAN = 2
const JEDA_SARAN_MS = 250

function SearchPage() {
  // ?nim=... dari daftar peringkat di dashboard: langsung buka profilnya.
  const [searchParams, setSearchParams] = useSearchParams()
  const [nimAwal] = useState(() => (searchParams.get('nim') ?? '').trim())
  const [references, setReferences] = useState<ReferenceData | null>(null)
  const [referencesGagal, setReferencesGagal] = useState(false)
  const [query, setQuery] = useState(nimAwal)
  const [suggestions, setSuggestions] = useState<StudentInfo[]>([])
  const [suggestOpen, setSuggestOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const [profile, setProfile] = useState<ProfileData | null>(null)
  const [trend, setTrend] = useState<TrendData | null>(null)
  const [isLoading, setIsLoading] = useState(Boolean(nimAwal))
  const [isExporting, setIsExporting] = useState(false)
  const { openPreview, previewModal } = usePdfPreview()
  const [error, setError] = useState('')
  // Hanya jawaban permintaan terbaru yang dipakai; jawaban lama diabaikan
  // supaya profil yang tampil selalu sesuai dengan yang terakhir dipilih.
  const profileRequest = useRef(0)
  const suggestRequest = useRef(0)

  useEffect(() => {
    api
      .getReferences()
      .then(setReferences)
      .catch(() => setReferencesGagal(true))
  }, [])

  const loadStudent = async (nim: string) => {
    const requestId = ++profileRequest.current
    setIsLoading(true)
    setError('')

    try {
      const [profileResponse, trendResponse] = await Promise.all([
        api.getStudent(nim),
        api.getTrend(nim),
      ])
      if (requestId !== profileRequest.current) return
      setProfile(profileResponse)
      setTrend(trendResponse)
    } catch (loadError: unknown) {
      if (requestId !== profileRequest.current) return
      setProfile(null)
      setTrend(null)
      setError(getErrorMessage(loadError))
    } finally {
      if (requestId === profileRequest.current) setIsLoading(false)
    }
  }

  useEffect(() => {
    // Dibuka dari dashboard dengan ?nim: muat profilnya sekali saja.
    if (!nimAwal) return
    const timer = window.setTimeout(() => void loadStudent(nimAwal), 0)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Saran nama/NIM selagi mengetik.
  useEffect(() => {
    const keyword = query.trim()
    if (!suggestOpen || keyword.length < MIN_HURUF_SARAN) return

    const requestId = ++suggestRequest.current
    const timer = window.setTimeout(() => {
      api
        .searchStudents(keyword)
        .then((found) => {
          if (requestId !== suggestRequest.current) return
          setSuggestions(found)
          setActiveIndex(-1)
        })
        .catch(() => {
          if (requestId === suggestRequest.current) setSuggestions([])
        })
    }, JEDA_SARAN_MS)
    return () => window.clearTimeout(timer)
  }, [query, suggestOpen])

  // Setelah admin mencari mahasiswa lain, ?nim lama dibuang supaya
  // reload tidak kembali ke profil sebelumnya.
  const lepasNimDariUrl = () => {
    if (searchParams.has('nim')) {
      setSearchParams({}, { replace: true })
    }
  }

  const pilihMahasiswa = (student: StudentInfo) => {
    suggestRequest.current += 1
    setQuery(student.nama)
    setSuggestOpen(false)
    setActiveIndex(-1)
    lepasNimDariUrl()
    void loadStudent(student.nim)
  }

  const handleSearch = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const keyword = query.trim()

    if (!keyword) {
      setError('Masukkan NIM atau nama mahasiswa.')
      return
    }

    // Enter saat ada saran yang disorot: buka mahasiswa itu.
    const disorot = suggestOpen ? suggestions[activeIndex] : undefined
    if (disorot) {
      pilihMahasiswa(disorot)
      return
    }

    const requestId = ++suggestRequest.current
    setIsLoading(true)
    setError('')

    try {
      const found = await api.searchStudents(keyword)
      if (requestId !== suggestRequest.current) return

      // NIM yang persis sama, atau hasil tunggal, langsung dibuka. Kalau
      // hasilnya banyak, admin memilih sendiri dari daftar.
      const pilihan =
        found.find((item) => item.nim === keyword) ??
        (found.length === 1 ? found[0] : undefined)

      if (pilihan) {
        pilihMahasiswa(pilihan)
      } else if (found.length === 0) {
        profileRequest.current += 1
        setProfile(null)
        setTrend(null)
        setIsLoading(false)
        setError('Mahasiswa tidak ditemukan.')
      } else {
        setSuggestions(found)
        setActiveIndex(-1)
        setSuggestOpen(true)
        setIsLoading(false)
      }
    } catch (loadError: unknown) {
      if (requestId !== suggestRequest.current) return
      setIsLoading(false)
      setError(getErrorMessage(loadError))
    }
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      setSuggestOpen(false)
      setActiveIndex(-1)
    } else if (event.key === 'ArrowDown' && suggestions.length > 0) {
      event.preventDefault()
      setSuggestOpen(true)
      setActiveIndex((index) => (index + 1) % suggestions.length)
    } else if (event.key === 'ArrowUp' && suggestions.length > 0) {
      event.preventDefault()
      setActiveIndex((index) =>
        index <= 0 ? suggestions.length - 1 : index - 1,
      )
    }
  }

  const handleExport = async () => {
    if (!profile) return

    setIsExporting(true)
    setError('')
    try {
      await openPreview('profil', { nim: profile.mahasiswa.nim })
    } catch (exportError: unknown) {
      setError(getErrorMessage(exportError))
    } finally {
      setIsExporting(false)
    }
  }

  const student = profile?.mahasiswa
  const s1Jenis = profile?.semester.find((score) => score.semester === 1)
  const s5Jenis = profile?.semester.find((score) => score.semester === 5)
  const trendPoints = (profile?.semester ?? []).map((score) => {
    const jenis = jenisFor(references?.jenis_tes, score.kode_tes)
    const fromTrend = trend?.titik_tren.find(
      (point) => point.semester === score.semester,
    )
    return {
      semester: score.semester,
      label: score.label,
      nama: score.nama,
      nilai: fromTrend?.nilai ?? score.nilai,
      nilai_min: jenis?.nilai_min ?? '0',
      nilai_maks: jenis?.nilai_maks ?? '100',
      minimal: score.minimal ?? null,
    }
  })
  const classAverage = profile?.rata_rata_kelas_s2_s3.rata_rata ?? null
  const keywordSaran = query.trim()
  const daftarTampil =
    suggestOpen &&
    keywordSaran.length >= MIN_HURUF_SARAN &&
    suggestions.length > 0

  return (
    <AppLayout
      activeNav="search"
      label="Cari Mahasiswa"
      labelIcon={cariMahasiswaIcon}
    >
      <section className={`${styles.card} ${styles.search}`}>
        <form className={styles.sbox} role="search" onSubmit={handleSearch}>
          <span className={styles.ms}>search</span>
          <input
            type="search"
            value={query}
            placeholder="Cari berdasarkan NIM atau nama mahasiswa"
            aria-label="Cari mahasiswa"
            autoFocus
            autoComplete="off"
            role="combobox"
            aria-expanded={daftarTampil}
            aria-controls="saran-mahasiswa"
            aria-autocomplete="list"
            aria-activedescendant={
              daftarTampil && activeIndex >= 0
                ? `saran-${suggestions[activeIndex]?.nim}`
                : undefined
            }
            onChange={(event) => {
              setQuery(event.target.value)
              setSuggestOpen(true)
              setActiveIndex(-1)
            }}
            onFocus={() => setSuggestOpen(true)}
            onBlur={() => setSuggestOpen(false)}
            onKeyDown={handleKeyDown}
          />
          {daftarTampil && (
            <ul
              id="saran-mahasiswa"
              className={styles.sug}
              role="listbox"
              aria-label="Saran mahasiswa"
              // Cegah input kehilangan fokus sebelum pilihan terklik.
              onMouseDown={(event) => event.preventDefault()}
            >
              {suggestions.map((result, index) => (
                <li
                  key={result.nim}
                  id={`saran-${result.nim}`}
                  role="option"
                  aria-selected={index === activeIndex}
                  className={`${styles.opt} ${
                    index === activeIndex ? styles.on : ''
                  }`}
                  onClick={() => pilihMahasiswa(result)}
                  onMouseEnter={() => setActiveIndex(index)}
                >
                  <span className={styles.optName}>{result.nama}</span>
                  <span className={styles.cap}>
                    {result.nim} • {result.prodi.nama} • Angkatan{' '}
                    {result.angkatan}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </form>
      </section>

      {error && (
        <section className={styles.card}>
          <p className={styles.state} role="alert">
            {error}
          </p>
        </section>
      )}

      {!profile || !student ? (
        <section className={styles.card}>
          <p className={styles.state}>
            {isLoading
              ? 'Memuat data mahasiswa...'
              : 'Ketik NIM atau nama mahasiswa, lalu pilih dari saran untuk melihat profilnya.'}
          </p>
        </section>
      ) : (
        <>
          <section className={`${styles.card} ${styles.prow}`}>
            <div className={styles.pav}>{initialsFor(student.nama)}</div>
            <div className={styles.pinfo}>
              <div className={styles.pname}>
                <h2>{student.nama}</h2>
                <span className={styles.cap}>NIM {student.nim}</span>
              </div>
              <div className={styles.tg}>
                <span>{student.prodi.nama}</span>
                <span>{student.fakultas.nama}</span>
                <span>Angkatan {student.angkatan}</span>
                {profile.status_s5 && profile.status_s5.semester_sekarang > 0 && (
                  <span>Semester {profile.status_s5.semester_sekarang}</span>
                )}
              </div>
            </div>
            <div className={styles.acts}>
              {profile.status_rekomendasi !== 'DATA_BELUM_LENGKAP' && (
                <span
                  className={`${styles.rec} ${
                    profile.status_rekomendasi !== 'RECOMMENDED'
                      ? styles.nr
                      : ''
                  }`}
                >
                  <img src={recommendedIcon} alt="" aria-hidden="true" />
                  {statusLabels[profile.status_rekomendasi] ??
                    profile.status_rekomendasi}
                </span>
              )}
              <span className={styles.sb}>
                {profile.kategori ?? 'Belum Lengkap'}
              </span>
              {profile.status_s5?.status === 'BELUM_TES' && (
                <span
                  className={`${styles.retest} ${
                    profile.status_s5.boleh_tes ? '' : styles.s5Muted
                  }`}
                  title={`Public Test (syarat ijazah) cukup sekali, boleh diambil mulai semester ${profile.status_s5.semester_mulai}`}
                >
                  {profile.status_s5.boleh_tes
                    ? 'Belum Public Test'
                    : `Public Test mulai semester ${profile.status_s5.semester_mulai}`}
                </span>
              )}
              <button
                type="button"
                className={styles.dl}
                onClick={handleExport}
                disabled={isExporting}
              >
                <img src={downloadReportIcon} alt="" aria-hidden="true" />
                {isExporting
                  ? 'Menyiapkan PDF...'
                  : 'Unduh Laporan Individu (PDF)'}
              </button>
            </div>
          </section>

          <div className={styles.stats}>
            <div className={styles.st}>
              <span className={styles.cap}>
                {s1Jenis?.nama ?? 'Mapping'} S1 (Pre-test)
              </span>
              <div className={styles.sv}>
                <span className={styles.big}>{formatScore(profile.s1)}</span>
                <span className={styles.cap}>
                  {scaleOf(jenisFor(references?.jenis_tes, s1Jenis?.kode_tes ?? ''))}
                </span>
              </div>
            </div>
            <div className={styles.st}>
              <span className={styles.cap}>{s5Jenis?.nama ?? 'Public Test'}</span>
              <div className={styles.sv}>
                <span className={`${styles.big} ${styles.g}`}>
                  {formatScore(profile.s5)}
                </span>
                <span className={styles.cap}>
                  {scaleOf(jenisFor(references?.jenis_tes, s5Jenis?.kode_tes ?? ''))}
                </span>
              </div>
            </div>
            <div className={`${styles.st} ${styles.gn}`}>
              <span className={styles.cap}>
                Peningkatan
                {profile.peningkatan
                  ? ` ${profile.peningkatan.dari_label} → ${profile.peningkatan.ke_label}`
                  : ''}
              </span>
              <span className={styles.gp}>
                {formatGain(profile.peningkatan?.nilai ?? null)}
              </span>
            </div>
            <div className={styles.st}>
              <span className={styles.cap}>Rata-rata Nilai Kelas S2–S3</span>
              <div className={styles.sv}>
                <span className={styles.big}>{formatScore(classAverage)}</span>
                <span className={styles.cap}>
                  {profile.rata_rata_kelas_s2_s3.n} sampel • skala 0–100
                </span>
              </div>
            </div>
          </div>

          <div className={styles.tgrid}>
            <section className={`${styles.card} ${styles.tcard}`}>
              <div className={styles.row}>
                <h3 className={styles.h3}>Rincian Skor S1–S4 &amp; Public Test</h3>
                <span className={styles.chip}>
                  {profile.semester.length} Evaluasi
                </span>
              </div>
              <p className={styles.sub2}>
                {statusLabels[profile.status_rekomendasi] ??
                  profile.status_rekomendasi}
                : {alasanStatus(profile)}
              </p>
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Semester</th>
                      <th>Komponen Evaluasi</th>
                      <th>Skor / Nilai</th>
                      <th>Minimal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {profile.semester.map((score) => (
                      <tr
                        key={score.semester}
                        className={
                          score.semester === 5 ? styles.last : undefined
                        }
                      >
                        <td>{score.label}</td>
                        <td>{score.nama}</td>
                        <td>
                          {formatScore(score.nilai)} /{' '}
                          {formatScore(
                            jenisFor(references?.jenis_tes, score.kode_tes)
                              ?.nilai_maks,
                          )}
                          {score.listening != null && score.reading != null && (
                            <span
                              className={styles.attempts}
                              title="Total = Listening + Reading"
                            >
                              Listening {score.listening} + Reading{' '}
                              {score.reading}
                            </span>
                          )}
                          {(() => {
                            // Public Test sekali tes: tampilkan kapan diambil.
                            const dipakai = score.percobaan?.find(
                              (item) => item.dipakai && item.semester_tes != null,
                            )
                            return dipakai ? (
                              <span className={styles.attempts}>
                                Diambil semester {dipakai.semester_tes} (
                                {formatTanggal(dipakai.tanggal_tes)})
                              </span>
                            ) : null
                          })()}
                        </td>
                        <td
                          className={
                            score.capai === false
                              ? styles.minBad
                              : score.capai
                                ? styles.minOk
                                : styles.minNa
                          }
                        >
                          {score.minimal == null
                            ? 'Tanpa minimal'
                            : `≥ ${formatScore(score.minimal)}`}
                          {score.capai === true && ' ✓'}
                          {score.capai === false && ' ✗'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className={`${styles.card} ${styles.tcard}`}>
              <div>
                <h3 className={styles.h3}>
                  Tren Perkembangan Skor
                </h3>
                <p className={styles.sub2}>
                  S1 sampai Public Test • {profile.jalur.label}
                </p>
              </div>
              {references ? (
                <ScoreTrendChart points={trendPoints} />
              ) : (
                <p className={styles.sub2}>
                  {referencesGagal
                    ? 'Skala nilai gagal dimuat, grafik tidak bisa ditampilkan. Muat ulang halaman.'
                    : 'Memuat skala nilai...'}
                </p>
              )}
            </section>
          </div>
        </>
      )}
      {previewModal}
    </AppLayout>
  )
}

export default SearchPage
