import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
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
  RECOMMENDED: 'Recommended',
  NOT_RECOMMENDED: 'Not Recommended',
  DATA_BELUM_LENGKAP: 'Data Belum Lengkap',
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

const NIM_CONTOH = '00000000001'

function SearchPage() {
  // ?nim=... dari daftar peringkat di dashboard: langsung buka profilnya.
  const [searchParams, setSearchParams] = useSearchParams()
  const [nimAwal] = useState(() => (searchParams.get('nim') ?? '').trim())
  const [references, setReferences] = useState<ReferenceData | null>(null)
  const [query, setQuery] = useState(nimAwal || NIM_CONTOH)
  const [results, setResults] = useState<StudentInfo[]>([])
  const [profile, setProfile] = useState<ProfileData | null>(null)
  const [trend, setTrend] = useState<TrendData | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isExporting, setIsExporting] = useState(false)
  const { openPreview, previewModal } = usePdfPreview()
  const [error, setError] = useState('')

  useEffect(() => {
    api
      .getReferences()
      .then(setReferences)
      .catch(() => setReferences(null))
  }, [])

  const loadStudent = async (nim: string) => {
    setIsLoading(true)
    setError('')

    try {
      const [profileResponse, trendResponse] = await Promise.all([
        api.getStudent(nim),
        api.getTrend(nim),
      ])
      setProfile(profileResponse)
      setTrend(trendResponse)
    } catch (loadError: unknown) {
      setProfile(null)
      setTrend(null)
      setError(getErrorMessage(loadError))
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    let active = true

    if (nimAwal) {
      api
        .searchStudents(nimAwal)
        // Daftar contoh cepat hanya pelengkap; profil tetap dimuat.
        .catch((): StudentInfo[] => [])
        .then((found) => {
          if (!active) return
          setResults(found)
          return loadStudent(nimAwal)
        })
      return () => {
        active = false
      }
    }

    api
      .searchStudents(NIM_CONTOH)
      .then((found) => {
        if (!active) return
        setResults(found)
        if (found[0]) {
          return loadStudent(found[0].nim)
        }
        setError('Data mahasiswa contoh tidak ditemukan.')
        setIsLoading(false)
      })
      .catch((loadError: unknown) => {
        if (active) {
          setError(getErrorMessage(loadError))
          setIsLoading(false)
        }
      })

    return () => {
      active = false
    }
    // Muat data contoh hanya sekali saat halaman dibuka.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Setelah admin mencari mahasiswa lain, ?nim lama dibuang supaya
  // reload tidak kembali ke profil sebelumnya.
  const lepasNimDariUrl = () => {
    if (searchParams.has('nim')) {
      setSearchParams({}, { replace: true })
    }
  }

  const handleSearch = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const keyword = query.trim()

    if (!keyword) {
      setError('Masukkan NIM atau nama mahasiswa.')
      return
    }

    setIsLoading(true)
    setError('')
    lepasNimDariUrl()

    try {
      const found = await api.searchStudents(keyword)
      setResults(found)

      if (found[0]) {
        await loadStudent(found[0].nim)
      } else {
        setProfile(null)
        setTrend(null)
        setIsLoading(false)
        setError('Mahasiswa tidak ditemukan.')
      }
    } catch (loadError: unknown) {
      setIsLoading(false)
      setError(getErrorMessage(loadError))
    }
  }

  const handleQuickSelect = (nim: string) => {
    setQuery(nim)
    lepasNimDariUrl()
    void loadStudent(nim)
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
    }
  })
  const classAverage = profile?.rata_rata_kelas_s2_s3.rata_rata ?? null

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
            onChange={(event) => setQuery(event.target.value)}
          />
        </form>
        <div className={styles.quick}>
          <span className={styles.cap}>Contoh cepat:</span>
          {results.length === 0 ? (
            <span className={styles.cap}>Belum ada hasil.</span>
          ) : (
            results.slice(0, 3).map((result) => (
              <button
                key={result.nim}
                type="button"
                className={`${styles.qc} ${
                  profile?.mahasiswa.nim === result.nim ? styles.on : ''
                }`}
                onClick={() => handleQuickSelect(result.nim)}
              >
                {result.nim} • {result.nama}
              </button>
            ))
          )}
        </div>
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
            {isLoading ? 'Memuat data mahasiswa...' : 'Pilih mahasiswa untuk melihat detail.'}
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
              <span className={styles.sb}>
                {profile.kategori ?? 'Belum Lengkap'}
              </span>
              {profile.status_s5 &&
                ['BELUM_WAKTUNYA', 'BELUM_TES', 'MELEWATI_BATAS'].includes(
                  profile.status_s5.status,
                ) && (
                  <span
                    className={`${styles.retest} ${
                      profile.status_s5.status === 'MELEWATI_BATAS'
                        ? styles.retestPusba
                        : profile.status_s5.status === 'BELUM_WAKTUNYA'
                          ? styles.s5Muted
                          : ''
                    }`}
                    title={`Tes S5 (syarat ijazah) boleh diambil semester ${profile.status_s5.semester_mulai}–${profile.status_s5.semester_maks}`}
                  >
                    {profile.status_s5.status === 'BELUM_WAKTUNYA'
                      ? `S5 mulai semester ${profile.status_s5.semester_mulai}`
                      : profile.status_s5.status === 'BELUM_TES'
                        ? `Belum tes S5 • sisa ${profile.status_s5.sisa_semester} semester`
                        : `Melewati batas semester ${profile.status_s5.semester_maks}`}
                  </span>
                )}
              {profile.tes_ulang.status && (
                <span
                  className={`${styles.retest} ${
                    profile.tes_ulang.status === 'PENDAMPINGAN'
                      ? styles.retestPusba
                      : ''
                  }`}
                  title={`Batas lulus ${profile.tes_ulang.batas_lulus}`}
                >
                  {profile.tes_ulang.status === 'PENDAMPINGAN'
                    ? 'Pendampingan Pusba'
                    : 'Perlu Tes Ulang'}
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
              <span className={styles.cap}>{s5Jenis?.nama ?? 'Tes'} S5</span>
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
                  ? ` ${profile.peningkatan.ke_label}–${profile.peningkatan.dari_label}`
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
                <h3 className={styles.h3}>Rincian Skor 5 Semester</h3>
                <span className={styles.chip}>
                  {profile.semester.length} Evaluasi
                </span>
              </div>
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Semester</th>
                      <th>Komponen Evaluasi</th>
                      <th>Skor / Nilai</th>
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
                          {((score.percobaan?.length ?? 0) > 1 ||
                            score.percobaan?.some(
                              (item) => item.semester_tes != null,
                            )) && (
                            <span className={styles.attempts}>
                              {score.percobaan
                                ?.map((item) => {
                                  const multi = (score.percobaan?.length ?? 0) > 1
                                  const waktu =
                                    item.semester_tes != null
                                      ? `${multi ? ' • ' : ''}diambil semester ${item.semester_tes} (${formatTanggal(item.tanggal_tes)})`
                                      : ''
                                  return multi
                                    ? `Tes ke-${item.percobaan}: ${formatScore(item.nilai)}${
                                        item.dipakai ? ' (dipakai)' : ''
                                      }${waktu}`
                                    : waktu.replace(/^d/, 'D')
                                })
                                .join(' | ')}
                            </span>
                          )}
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
                  Tren Perkembangan Skor (Semester 1–5)
                </h3>
                <p className={styles.sub2}>
                  Semester 1 sampai 5 • {profile.jalur.label}
                </p>
              </div>
              {references ? (
                <ScoreTrendChart points={trendPoints} />
              ) : (
                <p className={styles.sub2}>Memuat skala nilai...</p>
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
