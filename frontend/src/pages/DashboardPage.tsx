import { Fragment, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

import chevronDownIcon from '../assets/icons/chevron-down.svg'
import chevronRightIcon from '../assets/icons/chevron-right.svg'
import dashboardIcon from '../assets/icons/dashboard.svg'
import printIcon from '../assets/icons/print.svg'
import AppLayout from '../components/AppLayout'
import { usePdfPreview } from '../components/usePdfPreview'
import DosenDashboard from '../components/DosenDashboard'
import type { DosenScope } from '../components/DosenDashboard'
import ScoreTrendChart from '../components/ScoreTrendChart'
import TendikDashboard from '../components/TendikDashboard'
import TerbaikKegiatan from '../components/TerbaikKegiatan'
import type { TendikScope } from '../components/TendikDashboard'
import { api, getErrorMessage, profilMahasiswaUrl } from '../services/api'
import type {
  CapaianStats,
  StatusS5Ringkasan,
  DashboardData,
  DashboardGroup,
  Jalur,
  Peserta,
  ReferenceData,
  SemesterStats,
} from '../services/api'
import {
  SEMESTER_PUBLIC_TEST,
  STATUS_S5_TONE,
  labelSemester,
} from '../services/periodeS5'
import { TAMPILKAN_DOSEN_TENDIK } from '../fitur'
import styles from './DashboardPage.module.css'

type ScopeLevel = 'universitas' | 'fakultas' | 'prodi'

type Scope = {
  level: ScopeLevel
  kode: string | null
  nama: string
}

const initialScope: Scope = {
  level: 'universitas',
  kode: null,
  nama: 'Tingkat Universitas',
}

/** Nama level tanpa terjemahan, mis. "Jayyid Jiddan (Baik Sekali)" → "Jayyid Jiddan". */
function namaLevel(kategori: string): string {
  return kategori.replace(/\s*\(.*\)$/, '')
}

/**
 * "TOEIC Public Test" (label sudah ada di nama) atau "Mapping S1", supaya
 * tidak tertulis dobel "TOEIC Public Test Public Test".
 */
function namaKegiatan(nama: string, label: string): string {
  return nama.toLowerCase().includes(label.toLowerCase())
    ? nama
    : `${nama} ${label}`
}

/** Gabung bagian kalimat: "a", "a dan b", "a, b, dan c". */
function gabungKalimat(bagian: string[]): string {
  if (bagian.length <= 1) return bagian.join('')
  return `${bagian.slice(0, -1).join(', ')}${bagian.length > 2 ? ',' : ''} dan ${
    bagian[bagian.length - 1]
  }`
}

function semesterOf(
  semesterStats: SemesterStats[] | undefined,
  semester: number,
): SemesterStats | undefined {
  return semesterStats?.find((item) => item.semester === semester)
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
  return parsed.toLocaleString('id-ID', { maximumFractionDigits: 1 })
}

function formatPercent(value: string | number | null | undefined): string {
  const parsed = typeof value === 'number' ? value : numberValue(value)
  if (parsed === null) return '—'
  return `${parsed.toLocaleString('id-ID', { maximumFractionDigits: 1 })}%`
}

function formatGain(value: string | null | undefined, unit = ' poin'): string {
  const parsed = numberValue(value)
  if (parsed === null) return '—'
  const sign = parsed >= 0 ? '+' : ''
  return `${sign}${formatScore(value)}${unit}`
}

function scaleText(stats: SemesterStats | undefined): string {
  if (!stats) return '—'
  return `Skala ${formatScore(stats.nilai_min)}–${formatScore(stats.nilai_maks)}`
}

function initialsFor(kode: string, name: string): string {
  if (/^[A-Z]{2,4}$/.test(kode)) return kode
  const initials = name
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((part) => part[0])
    .join('')
    .slice(0, 3)
    .toUpperCase()
  return initials || '—'
}

/** Status Public Test (syarat ijazah, sekali tes) dan kapan tes diambil. */
/** Capaian nilai minimal tiap kegiatan + jumlah direkomendasikan (= Kandidat). */
function MinimalStrip({ data }: { data: CapaianStats }) {
  const kegiatan = data.kegiatan ?? []
  if (kegiatan.length === 0) return null
  return (
    <div className={styles.s5Strip}>
      <div className={styles.s5Head}>
        <span className={styles.cap}>
          Capaian Nilai Minimal per Kegiatan • sesuai halaman Aturan
        </span>
        <span className={styles.ksub}>
          Direkomendasikan (semua kegiatan wajib capai minimal):{' '}
          <b>
            {data.direkomendasikan ?? 0}/{data.jumlah_mahasiswa}
          </b>{' '}
          ({formatPercent(data.persen_direkomendasikan)})
        </span>
      </div>
      <ul className={styles.s5List}>
        {kegiatan.map((item) => (
          <li
            key={item.kode_tes}
            className={`${styles.s5Item} ${
              item.n > 0 && item.capai === item.n ? styles.s5ok : ''
            }`}
            title={
              item.n > 0
                ? `${item.capai} dari ${item.n} mahasiswa yang sudah punya nilai`
                : 'Belum ada nilai untuk kegiatan ini'
            }
          >
            {item.n > 0 && <b>{formatPercent(item.persen_capai)}</b>}
            <span>
              {item.semester === SEMESTER_PUBLIC_TEST
                ? item.nama
                : `${item.label} ${item.nama}`}{' '}
              {item.minimal === null ? '(tanpa minimal)' : `≥ ${formatScore(item.minimal)}`}
              {' • '}
              {item.n > 0 ? `${item.capai}/${item.n}` : 'belum ada nilai'}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function StatusS5Strip({ data }: { data: StatusS5Ringkasan }) {
  const waktu = data.waktu_tes
  const mulai = data.semester_mulai
  // Hanya bagian yang ada isinya, mis. "15 tanpa tanggal tes".
  const semesterLanjut = waktu.per_semester
    .filter((item) => item.semester > mulai && item.jumlah > 0)
    .map((item) => `semester ${item.semester}: ${item.jumlah}`)
  const bagianWaktu = [
    waktu.tepat > 0 ? `${waktu.tepat} tepat di semester ${mulai}` : '',
    waktu.menunda > 0
      ? `${waktu.menunda} di semester ${mulai + 1} ke atas${
          semesterLanjut.length ? ` (${semesterLanjut.join(', ')})` : ''
        }`
      : '',
    waktu.lebih_awal > 0 ? `${waktu.lebih_awal} sebelum semester ${mulai}` : '',
    waktu.tanpa_tanggal > 0 ? `${waktu.tanpa_tanggal} tanpa tanggal tes` : '',
  ].filter(Boolean)

  // Angkatan yang belum ada di semester 5 dan belum ada yang tes: cukup satu kalimat.
  if (data.boleh_tes === 0 && data.sudah_tes === 0) {
    return (
      <div className={styles.s5Strip}>
        <span className={styles.cap}>
          Status Public Test • syarat ijazah, sekali tes, mulai semester {mulai}
        </span>
        <span className={styles.ksub}>
          Belum ada mahasiswa yang sampai semester {mulai}, jadi belum ada yang
          wajib Public Test.
        </span>
      </div>
    )
  }

  return (
    <div className={styles.s5Strip}>
      <div className={styles.s5Head}>
        <span className={styles.cap}>
          Status Public Test • syarat ijazah, sekali tes, mulai semester{' '}
          {data.semester_mulai}
        </span>
        <span className={styles.ksub}>
          {data.boleh_tes} mahasiswa sudah semester {data.semester_mulai}+
          {data.belum_tes_boleh > 0 && <> • {data.belum_tes_boleh} di antaranya belum tes</>}
        </span>
      </div>
      <ul className={styles.s5List}>
        {data.jumlah.map((item) => (
          <li
            key={item.status}
            className={`${styles.s5Item} ${
              styles[`s5${STATUS_S5_TONE[item.status]}`] ?? ''
            }`}
          >
            <b>{item.jumlah}</b>
            <span>{item.label}</span>
          </li>
        ))}
      </ul>
      {bagianWaktu.length > 0 && (
        <div className={styles.ksub}>
          Waktu tes dari {data.sudah_tes} yang sudah tes:{' '}
          {gabungKalimat(bagianWaktu)}.
        </div>
      )}
    </div>
  )
}

function categorySummary(capaian: CapaianStats): string {
  if (capaian.n_tes === 0) return 'Belum ada nilai Public Test'
  // Tampilkan level yang ada isinya saja, dengan nama lengkap.
  return capaian.kategori
    .filter((item) => item.jumlah > 0)
    .map((item) => `${item.jumlah} ${namaLevel(item.kategori)}`)
    .join(' • ')
}

/** Kelompok dengan rata-rata Public Test tertinggi lebih dulu; tanpa data di akhir. */
/** Rata-rata kelompok pada kegiatan dasar peringkat (Public Test = capaian). */
function rataKegiatan(group: DashboardGroup, semester: number): number | null {
  return numberValue(
    semester === SEMESTER_PUBLIC_TEST
      ? group.capaian.rata_rata
      : semesterOf(group.per_semester, semester)?.rata_rata,
  )
}

/** Urut rata-rata tertinggi; kelompok tanpa nilai di bawah. */
function byRataKegiatan(semester: number) {
  return (first: DashboardGroup, second: DashboardGroup): number => {
    const a = rataKegiatan(first, semester)
    const b = rataKegiatan(second, semester)
    if (a === null && b === null) return first.nama.localeCompare(second.nama)
    if (a === null) return 1
    if (b === null) return -1
    return b - a || first.nama.localeCompare(second.nama)
  }
}

/**
 * Lingkup dashboard mahasiswa disimpan di sessionStorage, supaya saat admin
 * membuka profil dari daftar peringkat lalu kembali, dashboard tetap di
 * fakultas/prodi, jalur, dan angkatan yang sama.
 */
// v2: angkatan null = belum dipilih (pakai angkatan terbaru). Nilai '' dari
// v1 dulu berarti default "Semua Angkatan", jadi tidak dibawa.
const VIEW_STORAGE_KEY = 'flex.dashboard.view.v2'

type DashboardView = {
  trail: Scope[]
  jalur: Jalur
  // null = belum dipilih; '' = Semua Angkatan; '2026' = satu angkatan.
  angkatan: string | null
}

const DEFAULT_VIEW: DashboardView = {
  trail: [initialScope],
  jalur: 'NON_FAI',
  angkatan: null,
}

/** Angkatan yang sudah punya nilai Mapping S1 di jalur ini (urut naik). */
function angkatanJalur(references: ReferenceData | null, jalur: Jalur) {
  return references?.angkatan_jalur?.[jalur] ?? []
}

/** Default filter: angkatan terbaru yang sudah ada nilai Mapping, atau semua. */
function angkatanDefault(references: ReferenceData | null, jalur: Jalur) {
  const daftar = angkatanJalur(references, jalur)
  return daftar.length ? String(daftar[daftar.length - 1]) : ''
}

/** Pertahankan pilihan bila masih ada di jalur ini; selain itu default. */
function angkatanSah(
  references: ReferenceData | null,
  jalur: Jalur,
  angkatan: string | null,
) {
  if (angkatan === null) return angkatanDefault(references, jalur)
  if (angkatan === '') return ''
  return angkatanJalur(references, jalur).includes(Number(angkatan))
    ? angkatan
    : angkatanDefault(references, jalur)
}

function isScope(value: unknown): value is Scope {
  if (!value || typeof value !== 'object') return false
  const scope = value as Record<string, unknown>
  return (
    ['universitas', 'fakultas', 'prodi'].includes(scope.level as string) &&
    (scope.kode === null || typeof scope.kode === 'string') &&
    typeof scope.nama === 'string'
  )
}

function loadView(): DashboardView {
  try {
    const raw = window.sessionStorage.getItem(VIEW_STORAGE_KEY)
    if (!raw) return DEFAULT_VIEW
    const parsed = JSON.parse(raw) as Partial<DashboardView>
    const trail = Array.isArray(parsed.trail) ? parsed.trail : []
    if (
      trail.length === 0 ||
      trail.length > 3 ||
      !trail.every(isScope) ||
      trail[0].level !== 'universitas' ||
      (parsed.jalur !== 'NON_FAI' && parsed.jalur !== 'FAI') ||
      (parsed.angkatan !== null && typeof parsed.angkatan !== 'string')
    ) {
      return DEFAULT_VIEW
    }
    return { trail, jalur: parsed.jalur, angkatan: parsed.angkatan ?? null }
  } catch {
    return DEFAULT_VIEW
  }
}

function DashboardPage() {
  const [initialView] = useState(loadView)
  const [peserta, setPeserta] = useState<Peserta>('MAHASISWA')
  const [dosenScope, setDosenScope] = useState<DosenScope>(null)
  const [tendikScope, setTendikScope] = useState<TendikScope>(null)
  const [trail, setTrail] = useState<Scope[]>(initialView.trail)
  const [jalur, setJalur] = useState<Jalur>(initialView.jalur)
  const [angkatan, setAngkatan] = useState<string | null>(initialView.angkatan)
  const [references, setReferences] = useState<ReferenceData | null>(null)
  const [data, setData] = useState<DashboardData | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')
  const [exportError, setExportError] = useState('')
  const [isExporting, setIsExporting] = useState(false)
  // Kegiatan panel Rekomendasi Kandidat: null = aturan lengkap (semua).
  const [kegiatanKandidat, setKegiatanKandidat] = useState<number | null>(null)
  // '' = rekap semua semester (S1–S4 + Public Test); selain itu kode tes satu semester.
  const [exportTes, setExportTes] = useState('')
  const { openPreview, previewModal } = usePdfPreview()

  const current = trail[trail.length - 1]

  useEffect(() => {
    try {
      window.sessionStorage.setItem(
        VIEW_STORAGE_KEY,
        JSON.stringify({ trail, jalur, angkatan }),
      )
    } catch {
      // Penyimpanan tidak tersedia: dashboard tetap jalan tanpa mengingat.
    }
  }, [trail, jalur, angkatan])

  useEffect(() => {
    let active = true
    api
      .getReferences()
      .then((response) => {
        if (!active) return
        setReferences(response)
        // Pilihan tersimpan dipertahankan bila masih ada; selain itu angkatan
        // terbaru yang sudah punya nilai Mapping S1 di jalur ini.
        setAngkatan((pilihan) => angkatanSah(response, initialView.jalur, pilihan))
      })
      .catch((loadError: unknown) => {
        if (!active) return
        setError(getErrorMessage(loadError))
        // Tanpa referensi, tetap muat dashboard (semua angkatan).
        setAngkatan((pilihan) => pilihan ?? '')
      })
    return () => {
      active = false
    }
  }, [initialView.jalur])

  useEffect(() => {
    if (peserta !== 'MAHASISWA') return
    // Tunggu default angkatan ditentukan agar tidak memuat dua kali.
    if (angkatan === null) return
    let active = true

    api
      .getDashboard({
        tingkat: current.level,
        kode: current.kode ?? undefined,
        angkatan: angkatan || undefined,
        jalur,
      })
      .then((response) => {
        if (active) setData(response)
      })
      .catch((loadError: unknown) => {
        if (active) {
          setError(getErrorMessage(loadError))
          setData(null)
        }
      })
      .finally(() => {
        if (active) setIsLoading(false)
      })

    return () => {
      active = false
    }
  }, [angkatan, current.kode, current.level, jalur, peserta])

  const beginLoading = () => {
    setIsLoading(true)
    setError('')
  }

  const handleCrumb = (index: number) => {
    if (index === trail.length - 1) return
    beginLoading()
    setTrail((currentTrail) => currentTrail.slice(0, index + 1))
  }

  const handleGroupClick = (group: DashboardGroup) => {
    if (current.level === 'prodi') return
    const nextLevel: ScopeLevel =
      current.level === 'universitas' ? 'fakultas' : 'prodi'
    beginLoading()
    setTrail((currentTrail) => [
      ...currentTrail,
      { level: nextLevel, kode: group.kode, nama: group.nama },
    ])
  }

  const handlePesertaChange = (value: Peserta) => {
    if (value === peserta) return
    setExportError('')
    if (value === 'MAHASISWA') beginLoading()
    setPeserta(value)
  }

  const handleJalurChange = (value: Jalur) => {
    if (value === jalur) return
    beginLoading()
    setData(null)
    setJalur(value)
    setTrail([initialScope])
    // Daftar angkatan berbeda per jalur (mis. FSIP belum punya Mapping 2027).
    setAngkatan((pilihan) => angkatanSah(references, value, pilihan))
  }

  const handleAngkatanChange = (value: string) => {
    if (value === angkatan) return
    beginLoading()
    setAngkatan(value)
  }

  // Terbaru di atas (sekaligus default); "Semua Angkatan" di bawah.
  const opsiAngkatan = [...angkatanJalur(references, jalur)].reverse()

  const handleExport = async () => {
    setIsExporting(true)
    setExportError('')

    if (peserta !== 'MAHASISWA') {
      try {
        if (peserta === 'DOSEN') {
          await openPreview(
            'dosen',
            dosenScope
              ? {
                  kode_fakultas: dosenScope.fakultas.kode,
                  ...(dosenScope.prodi ? { kode_prodi: dosenScope.prodi.kode } : {}),
                }
              : {},
          )
        } else {
          await openPreview(
            'tendik',
            tendikScope ? { unit: tendikScope.id } : {},
          )
        }
      } catch (exportFailure: unknown) {
        setExportError(getErrorMessage(exportFailure))
      } finally {
        setIsExporting(false)
      }
      return
    }

    try {
      await openPreview(
        'rekap',
        exportTesAktif
          ? { ...rekapFilters(), kode_tes: exportTesAktif }
          : rekapFilters(),
      )
    } catch (exportFailure: unknown) {
      setExportError(getErrorMessage(exportFailure))
    } finally {
      setIsExporting(false)
    }
  }

  // Pilihan semester ekspor hanya berlaku bila tes itu ada di jalur aktif.
  const opsiExportTes = (references?.jenis_tes ?? [])
    .filter((jenis) => jenis.jalur === jalur)
    .sort((a, b) => a.semester - b.semester)
  const exportTesAktif = opsiExportTes.some(
    (jenis) => jenis.kode_tes === exportTes,
  )
    ? exportTes
    : ''

  const rekapFilters = () => {
    const filters: Record<string, string | number> = { jalur }
    if (current.level === 'fakultas' && current.kode) {
      filters.kode_fakultas = current.kode
    }
    if (current.level === 'prodi' && current.kode) {
      filters.prodi = current.kode
    }
    if (angkatan) {
      filters.angkatan = angkatan
    }
    return filters
  }

  // Rekap satu kegiatan (mis. Mapping S1) tanpa menunggu Public Test.
  // Sama dengan tabel "Rekomendasi Kandidat Terbaik": RECOMMENDED, urut
  // Public Test tertinggi, N teratas (20 universitas, 10 fakultas, 5 prodi).
  const handleExportKandidatTerbaik = async () => {
    if (!candidates) return
    setIsExporting(true)
    setExportError('')
    try {
      await openPreview('kandidat', {
        ...rekapFilters(),
        status: 'RECOMMENDED',
        ...(kandidatKegiatan
          ? {
              kegiatan: String(kandidatKegiatan.semester),
              urut: `${kandidatKegiatan.semester}-desc`,
            }
          : { urut: `${SEMESTER_PUBLIC_TEST}-desc` }),
        teratas: candidates.jumlah_maks,
      })
    } catch (exportFailure: unknown) {
      setExportError(getErrorMessage(exportFailure))
    } finally {
      setIsExporting(false)
    }
  }

  const handleExportKegiatan = async (kodeTes: string, teratas: number) => {
    setIsExporting(true)
    setExportError('')
    try {
      // Sama dengan daftar di panel: 20 universitas, 10 fakultas, 5 prodi.
      await openPreview('rekap', { ...rekapFilters(), kode_tes: kodeTes, teratas })
    } catch (exportFailure: unknown) {
      setExportError(getErrorMessage(exportFailure))
    } finally {
      setIsExporting(false)
    }
  }

  const summary = data?.ringkasan
  const capaian = data?.capaian
  const semuaAngkatan = data?.kelulusan_semua_angkatan
  const tahunSemua = semuaAngkatan?.angkatan ?? []
  // Mis. "Semua angkatan (2024–2026)", agar tidak terbaca sebagai angka 2026.
  const labelSemuaAngkatan =
    tahunSemua.length > 1
      ? `Semua angkatan (${tahunSemua[0]}–${tahunSemua[tahunSemua.length - 1]})`
      : tahunSemua.length === 1
        ? `Semua angkatan (${tahunSemua[0]})`
        : 'Semua angkatan'
  const kelulusan = data?.kelulusan
  const peningkatan = kelulusan?.peningkatan ?? null
  const batas = formatScore(kelulusan?.batas_lulus)
  const target = kelulusan?.target_persen ?? 90
  const namaTes = kelulusan?.nama_tes ?? 'Tes Kelulusan'
  const mappingStats = semesterOf(summary?.per_semester, 1)
  const mappingCapai = capaian?.kegiatan?.find((item) => item.semester === 1)
  const finalStats = semesterOf(
    summary?.per_semester,
    peningkatan?.ke_semester ?? 5,
  )
  const totalStudents = capaian?.jumlah_mahasiswa ?? 0
  const groups = data?.kelompok ?? []
  // Dasar peringkat "Skor per ...": kegiatan terakhir yang sudah punya nilai
  // di lingkup ini (mis. Mapping S1 sebelum ada Public Test).
  const kegiatanBerisi = (summary?.per_semester ?? [])
    .filter((item) => item.n > 0)
    .sort((first, second) => first.semester - second.semester)
  const basis = kegiatanBerisi[kegiatanBerisi.length - 1] ?? null
  const basisSemester = basis?.semester ?? SEMESTER_PUBLIC_TEST
  const basisNama = basis
    ? basis.semester === SEMESTER_PUBLIC_TEST
      ? basis.nama
      : `${basis.nama} ${basis.label}`
    : namaTes
  const rankedGroups = [...groups].sort(byRataKegiatan(basisSemester))
  // Fakultas/prodi diurut dari rata-rata tertinggi; angkatan tetap urut tahun.
  const barisRingkasan = current.level === 'prodi' ? groups : rankedGroups
  const groupUnit =
    current.level === 'universitas'
      ? 'Fakultas'
      : current.level === 'fakultas'
        ? 'Prodi'
        : 'Angkatan'
  const groupsWithStudents = groups.filter(
    (group) => group.jumlah_mahasiswa > 0,
  ).length
  const yearsWithStudents = (data?.tahunan ?? []).filter(
    (year) => year.jumlah_mahasiswa > 0,
  )
  // Perkembangan Tahunan memakai kegiatan dasar yang sama dengan "Skor per
  // ...": Public Test bila sudah ada; sebelum itu kegiatan terakhir berisi
  // (mis. capaian minimal Mapping S1 per angkatan).
  const tahunPublic = basisSemester === SEMESTER_PUBLIC_TEST
  const yearsWithScores = (data?.tahunan ?? [])
    .map((year) => {
      if (tahunPublic) {
        return {
          angkatan: year.angkatan,
          n: year.n_tes,
          capai: year.lulus,
          persen: year.persen_lulus,
          tercapai: year.tercapai,
          rata: year.rata_rata,
          jumlah: year.jumlah_mahasiswa,
          belumPublic: year.status_s5?.belum_tes_boleh ?? 0,
          semesterMulai: year.status_s5?.semester_mulai ?? 5,
        }
      }
      const kegiatan = year.kegiatan?.find(
        (item) => item.semester === basisSemester,
      )
      return {
        angkatan: year.angkatan,
        n: kegiatan?.n ?? 0,
        capai: kegiatan?.capai ?? 0,
        persen: kegiatan?.persen_capai ?? null,
        tercapai: false,
        rata: kegiatan?.rata_rata ?? null,
        jumlah: year.jumlah_mahasiswa,
        belumPublic: 0,
        semesterMulai: 5,
      }
    })
    .filter((year) => year.n > 0)
  const latestYear = yearsWithScores[yearsWithScores.length - 1]
  const previousYear = yearsWithScores[yearsWithScores.length - 2]
  const yearDelta =
    latestYear && previousYear
      ? (numberValue(latestYear.persen) ?? 0) -
        (numberValue(previousYear.persen) ?? 0)
      : null
  const minimalBasis = capaian?.kegiatan?.find(
    (item) => item.semester === basisSemester,
  )?.minimal
  // Label baris kartu: "Kelulusan Public Test" atau "Capai Minimal Mapping S1".
  const labelTahun = tahunPublic
    ? 'Kelulusan Public Test'
    : `Capai Minimal ${basisNama}`
  const opsiKandidat = data?.kandidat_per_kegiatan ?? []
  // Kegiatan yang tidak ada di jalur ini kembali ke Semua.
  const kandidatKegiatan =
    opsiKandidat.find((item) => item.semester === kegiatanKandidat) ?? null
  const candidates = kandidatKegiatan ?? data?.kandidat_teratas
  const judulKandidatKegiatan = kandidatKegiatan
    ? kandidatKegiatan.nama.toLowerCase().includes(kandidatKegiatan.label.toLowerCase())
      ? kandidatKegiatan.nama
      : `${kandidatKegiatan.label} • ${kandidatKegiatan.nama}`
    : ''
  const scopeLabel =
    current.level === 'universitas' ? 'Kampus' : current.nama
  const gainLabel = peningkatan
    ? `${peningkatan.ke_label} − ${peningkatan.dari_label}`
    : 'Public Test'
  const isFai = jalur === 'FAI'
  const jalurText = isFai ? 'FSIP (Bahasa Arab)' : 'Non-FSIP'

  return (
    <AppLayout
      activeNav="dashboard"
      label="Dashboard Analitik"
      labelSebagaiH1={peserta !== 'MAHASISWA'}
      labelIcon={dashboardIcon}
      actions={
        <>
          {TAMPILKAN_DOSEN_TENDIK && (
          <div className={styles.seg} role="group" aria-label="Jenis peserta">
            {(
              [
                ['MAHASISWA', 'Mahasiswa'],
                ['DOSEN', 'Dosen'],
                ['TENDIK', 'Tendik'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={peserta === value ? styles.on : ''}
                aria-pressed={peserta === value}
                onClick={() => handlePesertaChange(value)}
              >
                {label}
              </button>
            ))}
          </div>
          )}
          {peserta === 'MAHASISWA' && (
          <>
          <div className={styles.seg} role="group" aria-label="Jalur fakultas">
            <button
              type="button"
              className={!isFai ? styles.on : ''}
              aria-pressed={!isFai}
              onClick={() => handleJalurChange('NON_FAI')}
            >
              Non-FSIP (TOEIC)
            </button>
            <button
              type="button"
              className={isFai ? styles.on : ''}
              aria-pressed={isFai}
              onClick={() => handleJalurChange('FAI')}
            >
              FSIP (TOAFL)
            </button>
          </div>
          <div className={styles.selw}>
            <select
              aria-label="Filter angkatan"
              value={angkatan ?? ''}
              disabled={angkatan === null}
              onChange={(event) => handleAngkatanChange(event.target.value)}
            >
              {opsiAngkatan.map((year) => (
                <option key={year} value={year}>
                  Angkatan {year}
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
          </>
          )}
          {peserta === 'MAHASISWA' && (
            <div className={styles.selw}>
              <select
                aria-label="Isi rekap PDF"
                value={exportTesAktif}
                onChange={(event) => setExportTes(event.target.value)}
              >
                <option value="">Ekspor: Semua (S1–S4 + Public Test)</option>
                {opsiExportTes.map((jenis) => (
                  <option key={jenis.kode_tes} value={jenis.kode_tes}>
                    {jenis.semester === SEMESTER_PUBLIC_TEST
                      ? `Ekspor: ${jenis.nama} saja`
                      : `Ekspor: ${labelSemester(jenis.semester)} saja • ${jenis.nama}`}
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
          )}
          <button
            type="button"
            className={styles.pillbtn}
            onClick={handleExport}
            disabled={isExporting}
          >
            <img src={printIcon} alt="" aria-hidden="true" />
            {isExporting ? 'Menyiapkan...' : 'Ekspor Rekap PDF'}
          </button>
        </>
      }
    >
      {exportError && peserta !== 'MAHASISWA' && (
        <p className={styles.state} role="alert">
          {exportError}
        </p>
      )}
      {peserta === 'DOSEN' ? (
        <DosenDashboard scope={dosenScope} onScopeChange={setDosenScope} />
      ) : peserta === 'TENDIK' ? (
        <TendikDashboard scope={tendikScope} onScopeChange={setTendikScope} />
      ) : (
      <>
      <section className={`${styles.card} ${styles.hero}`}>
        <div className={styles.hd}>
          <div>
            <h1 className={styles.h1}>
              Monitoring &amp; Evaluasi Program FLEX
            </h1>
            <p>
              Pusat Bahasa Universitas • {jalurText}: {mappingStats?.nama ?? 'Mapping'}{' '}
              (S1) dan {namaTes}
            </p>
          </div>
          <nav className={styles.crumbs} aria-label="Jalur drill-down">
            {trail.map((scope, index) => (
              <Fragment key={`${scope.level}-${scope.kode ?? 'all'}`}>
                {index > 0 && (
                  <img
                    className={styles.crumb}
                    src={chevronRightIcon}
                    alt=""
                    aria-hidden="true"
                  />
                )}
                <button
                  type="button"
                  className={`${styles.cb} ${
                    index === trail.length - 1 ? styles.on : ''
                  }`}
                  onClick={() => handleCrumb(index)}
                >
                  {scope.nama}
                </button>
              </Fragment>
            ))}
          </nav>
        </div>

        {error && (
          <p className={styles.state} role="alert">
            {error}
          </p>
        )}
        {exportError && (
          <p className={styles.state} role="alert">
            {exportError}
          </p>
        )}

        <div className={styles.kpis}>
          <div className={styles.kpi}>
            <div className={styles.cap}>Total Mahasiswa</div>
            <div className={styles.kv}>
              <span className={styles.big}>{totalStudents}</span>
              <span className={styles.pill}>n = {totalStudents}</span>
            </div>
            <div className={styles.ksub}>
              {angkatan
                ? `Angkatan ${angkatan}`
                : `${yearsWithStudents.length} Angkatan`}{' '}
              • {groupsWithStudents} {groupUnit}
            </div>
          </div>
          <div className={styles.kpi}>
            <div className={styles.cap}>Rata-rata Mapping (S1)</div>
            <div className={styles.kv}>
              <span className={styles.big}>
                {formatScore(mappingStats?.rata_rata)}
              </span>
              <span className={styles.pill}>n = {mappingStats?.n ?? 0}</span>
            </div>
            <div className={styles.ksub}>
              Pre-test • {scaleText(mappingStats)}
              {mappingCapai && mappingCapai.minimal !== null && mappingCapai.n > 0 &&
                ` • ${mappingCapai.capai}/${mappingCapai.n} capai ≥ ${formatScore(mappingCapai.minimal)}`}
            </div>
          </div>
          <div className={styles.kpi}>
            <div className={styles.cap}>Rata-rata {namaTes}</div>
            <div className={styles.kv}>
              <span className={`${styles.big} ${styles.g}`}>
                {formatScore(capaian?.rata_rata)}
              </span>
              <span className={styles.pill}>n = {capaian?.n_tes ?? 0}</span>
            </div>
            <div className={styles.ksub}>
              {(capaian?.n_tes ?? 0) > 0
                ? `${scaleText(finalStats)} • sekali tes`
                : `Belum ada nilai ${namaTes}${angkatan ? ` di angkatan ${angkatan}` : ''}`}
            </div>
          </div>
          <div className={styles.kpi}>
            <div className={styles.cap}>Rata-rata Peningkatan</div>
            <div className={styles.kv}>
              {/* Tanpa data: angka "—" biasa, bukan pil hijau kosong. */}
              {numberValue(capaian?.peningkatan.rata_rata) !== null ? (
                <span className={styles.gain}>
                  {formatGain(capaian?.peningkatan.rata_rata)}
                </span>
              ) : (
                <span className={styles.big}>—</span>
              )}
              <span className={styles.pill}>
                n = {capaian?.peningkatan.n ?? 0}
              </span>
            </div>
            <div className={styles.ksub}>
              {!peningkatan
                ? 'Belum ada tes dengan skala yang sama'
                : (capaian?.peningkatan.n ?? 0) > 0
                  ? `${namaKegiatan(peningkatan.ke_nama, peningkatan.ke_label)} − ${namaKegiatan(peningkatan.dari_nama, peningkatan.dari_label)}`
                  : `Muncul setelah ada nilai ${namaKegiatan(peningkatan.ke_nama, peningkatan.ke_label)}`}
            </div>
          </div>
          {/* Target kelulusan selalu dari semua angkatan dalam lingkup ini
              (fakultas/prodi tetap ikut): angkatan terbaru belum Public Test. */}
          <div className={styles.kpi}>
            <div className={styles.cap}>Lulus {namaTes} (≥ {batas})</div>
            <div className={styles.kv}>
              <span className={styles.big}>
                {formatPercent(semuaAngkatan?.persen_lulus)}
              </span>
              <span
                className={`${styles.pill} ${
                  semuaAngkatan?.tercapai ? styles.pillOk : ''
                }`}
              >
                Target {target}%
              </span>
            </div>
            <div className={styles.ksub}>
              <b>
                {semuaAngkatan && semuaAngkatan.n_tes > 0
                  ? `${semuaAngkatan.lulus} dari ${semuaAngkatan.n_tes} lulus • ${
                      semuaAngkatan.tercapai ? 'Target tercapai' : `Belum capai ${target}%`
                    }`
                  : 'Belum ada nilai Public Test'}
              </b>
            </div>
            <div className={styles.ksub}>
              {labelSemuaAngkatan}
              {(semuaAngkatan?.belum_tes ?? 0) > 0 &&
                ` • ${semuaAngkatan?.belum_tes} belum tes`}
            </div>
          </div>
        </div>

        {capaian?.status_s5 && <StatusS5Strip data={capaian.status_s5} />}
        {capaian && <MinimalStrip data={capaian} />}

        <div>
          <div className={styles.secH}>
            <h2 className={styles.h2}>Ringkasan Capaian per {groupUnit}</h2>
            <span className={styles.cap}>
              {current.level === 'prodi'
                ? 'Rincian per angkatan'
                : `Urut rata-rata ${basisNama} tertinggi • klik baris untuk melihat ${
                    current.level === 'universitas' ? 'prodi' : 'angkatan'
                  }`}
            </span>
          </div>
          <div className={styles.rows}>
            {isLoading && groups.length === 0 ? (
              <p className={styles.state}>Memuat data capaian...</p>
            ) : groups.length === 0 ? (
              <p className={styles.state}>Belum ada data pada filter ini.</p>
            ) : (
              barisRingkasan.map((group, index) => {
                const canDrill = current.level !== 'prodi'
                const adaPublic = group.capaian.n_tes > 0
                const gain = group.capaian.peningkatan.rata_rata
                const tertinggi =
                  canDrill &&
                  index === 0 &&
                  rankedGroups.length > 1 &&
                  rataKegiatan(group, basisSemester) !== null
                const content = (
                  <>
                    <div className={styles.ava}>
                      {initialsFor(group.kode, group.nama)}
                    </div>
                    <div className={styles.fname}>
                      <b>{group.nama}</b>
                      <span className={styles.cap}>
                        n = {group.jumlah_mahasiswa} mahasiswa
                      </span>
                      {tertinggi && (
                        <span className={styles.topBadge}>
                          Tertinggi • {basisNama}
                        </span>
                      )}
                    </div>
                    <div className={styles.bars}>
                      {numberValue(semesterOf(group.per_semester, 1)?.rata_rata) !==
                        null && (
                        <span className={styles.b1}>
                          Mapping S1:{' '}
                          {formatScore(semesterOf(group.per_semester, 1)?.rata_rata)}
                        </span>
                      )}
                      {/* Belum ada Public Test: cukup teks di kanan, tanpa pil kosong. */}
                      {adaPublic && (
                        <span className={styles.b2}>
                          {namaTes}: {formatScore(group.capaian.rata_rata)}
                          {numberValue(gain) !== null && (
                            <i title={gainLabel}>• {formatGain(gain)}</i>
                          )}
                        </span>
                      )}
                    </div>
                    <div className={styles.fr}>
                      <span className={styles.cap}>
                        {group.jumlah_mahasiswa === 0
                          ? 'Belum ada mahasiswa'
                          : categorySummary(group.capaian)}
                      </span>
                      <span className={styles.lnk}>
                        {current.level === 'universitas'
                          ? 'Lihat Prodi →'
                          : current.level === 'fakultas'
                            ? 'Lihat Angkatan →'
                            : `${formatPercent(group.capaian.persen_lulus)} lulus`}
                      </span>
                    </div>
                  </>
                )

                return canDrill ? (
                  <button
                    key={group.kode}
                    type="button"
                    className={styles.frow}
                    onClick={() => handleGroupClick(group)}
                  >
                    {content}
                  </button>
                ) : (
                  <div key={group.kode} className={styles.frow}>
                    {content}
                  </div>
                )
              })
            )}
          </div>
        </div>
      </section>

      <section className={`${styles.card} ${styles.col} ${styles.y}`}>
          <div className={styles.row}>
            <h2 className={styles.h2}>
              {tahunPublic
                ? `Perkembangan Tahunan & Target ${target}%`
                : `Perkembangan Tahunan • ${basisNama}`}
            </h2>
            <span
              className={`${styles.chip} ${
                tahunPublic && latestYear?.tercapai ? styles.chipOk : ''
              }`}
            >
              {!tahunPublic
                ? `Minimal ≥ ${formatScore(minimalBasis)}`
                : latestYear
                  ? `Target: ${target}% • ${
                      latestYear.tercapai
                        ? `Tercapai (${latestYear.angkatan})`
                        : 'Belum Tercapai'
                    }`
                  : `Target: ${target}%`}
            </span>
          </div>
          {isLoading && !data ? (
            <p className={styles.state}>Memuat perkembangan tahunan...</p>
          ) : !latestYear ? (
            <p className={styles.state}>
              Belum ada nilai {basisNama} pada lingkup ini.
            </p>
          ) : (
            <div className={styles.yg}>
              {/* Tanpa angkatan sebelumnya: kartunya tidak ditampilkan. */}
              {previousYear && (
                <div className={styles.yc}>
                  <div className={styles.yr}>{previousYear.angkatan}</div>
                  <div className={styles.ylab}>{labelTahun}</div>
                  <div className={styles.yv}>
                    {formatPercent(previousYear.persen)}
                  </div>
                  <span className={styles.pill}>
                    {previousYear.capai}/{previousYear.n} mhs
                    {tahunPublic &&
                      ` • ${previousYear.tercapai ? 'Tercapai' : 'Belum capai'}`}
                  </span>
                </div>
              )}
              <div className={styles.yc}>
                <div className={`${styles.yr} ${styles.hi}`}>
                  {latestYear.angkatan}
                </div>
                <div className={styles.ylab}>{labelTahun}</div>
                <div className={`${styles.yv} ${styles.gr}`}>
                  {formatPercent(latestYear.persen)}
                </div>
                <span className={`${styles.dpill} ${styles.dk}`}>
                  {yearDelta !== null && previousYear
                    ? `${yearDelta >= 0 ? '+' : ''}${formatPercent(yearDelta)} dr ${previousYear.angkatan}`
                    : `${latestYear.capai}/${latestYear.n} mhs`}
                  {tahunPublic &&
                    ` • ${latestYear.tercapai ? 'Tercapai' : `Target ${target}%`}`}
                </span>
              </div>
              <div className={styles.yc}>
                <div className={styles.cap}>
                  Rata-rata {basisNama} ({latestYear.angkatan})
                </div>
                <div className={styles.yv}>{formatScore(latestYear.rata)}</div>
                <span className={styles.pill}>
                  {tahunPublic
                    ? `Standar ≥ ${batas}`
                    : `Minimal ≥ ${formatScore(minimalBasis)}`}
                </span>
              </div>
              {tahunPublic ? (
                <div className={styles.yc}>
                  <div className={styles.cap}>
                    Belum Public Test ({latestYear.angkatan})
                  </div>
                  <div className={styles.yv}>{latestYear.belumPublic} mhs</div>
                  <span className={styles.dpill}>
                    Sudah semester {latestYear.semesterMulai}+
                  </span>
                </div>
              ) : (
                <div className={styles.yc}>
                  <div className={styles.cap}>
                    Sudah Ikut {basisNama} ({latestYear.angkatan})
                  </div>
                  <div className={styles.yv}>{latestYear.n} mhs</div>
                  <span className={styles.dpill}>
                    dari {latestYear.jumlah} mahasiswa
                  </span>
                </div>
              )}
            </div>
          )}
        </section>

      <section className={`${styles.card} ${styles.trend}`}>
        <div className={styles.row}>
          <div>
            <h2 className={styles.h2}>
              Grafik Tren Rata-rata Skor (Semester 1–5)
            </h2>
            <p className={styles.muted}>
              Progresi rata-rata {current.nama} • {jalurText}
            </p>
          </div>
          <span className={styles.chip}>{current.nama}</span>
        </div>
        <ScoreTrendChart
          valueLabel="Rata-rata"
          points={(summary?.per_semester ?? []).map((item) => ({
            ...item,
            nilai: item.rata_rata,
            minimal:
              capaian?.kegiatan?.find((kegiatan) => kegiatan.semester === item.semester)
                ?.minimal ?? null,
          }))}
        />
      </section>

      {/* Dua daftar peringkat berdampingan di layar lebar. */}
      <div className={styles.grid2}>
      <section className={`${styles.card} ${styles.cands}`}>
        <div className={styles.row}>
          <div>
            <h2 className={styles.h2}>Rekomendasi Kandidat Terbaik</h2>
            <p className={styles.muted}>
              {!candidates
                ? 'Memuat kandidat...'
                : kandidatKegiatan
                  ? `Menampilkan ${Math.min(
                      candidates.total,
                      candidates.jumlah_maks,
                    )} dari ${candidates.total} mahasiswa yang mencapai nilai minimal ${judulKandidatKegiatan} di ${scopeLabel}, diurutkan dari nilai tertinggi. Tidak menunggu Public Test.`
                  : `Menampilkan ${Math.min(
                      candidates.total,
                      candidates.jumlah_maks,
                    )} dari ${candidates.total} kandidat RECOMMENDED di ${scopeLabel}, diurutkan dari nilai Public Test tertinggi`}
            </p>
          </div>
          <span className={`${styles.chip} ${styles.chipOk}`}>
            {candidates?.jumlah_maks ?? '—'} Terbaik •{' '}
            {kandidatKegiatan
              ? kandidatKegiatan.label
              : current.level === 'universitas'
                ? 'Kampus'
                : current.nama}
          </span>
        </div>
        <div className={styles.kegiatanBar}>
          {opsiKandidat.length > 0 && (
            <div className={styles.selw}>
              <select
                aria-label="Pilih kegiatan kandidat"
                value={kandidatKegiatan ? String(kandidatKegiatan.semester) : ''}
                onChange={(event) =>
                  setKegiatanKandidat(
                    event.target.value ? Number(event.target.value) : null,
                  )
                }
              >
                <option value="">Semua kegiatan (aturan lengkap)</option>
                {opsiKandidat.map((item) => (
                  <option key={item.semester} value={item.semester}>
                    {item.nama.toLowerCase().includes(item.label.toLowerCase())
                      ? item.nama
                      : `${item.label} • ${item.nama}`}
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
          )}
          <button
            type="button"
            className={styles.pillbtn}
            onClick={() => void handleExportKandidatTerbaik()}
            disabled={!candidates || candidates.total === 0 || isExporting}
          >
            <img src={printIcon} alt="" aria-hidden="true" />
            {isExporting
              ? 'Menyiapkan...'
              : `Ekspor PDF ${candidates?.jumlah_maks ?? ''} Kandidat Terbaik${
                  kandidatKegiatan ? ` ${kandidatKegiatan.label}` : ''
                }`}
          </button>
        </div>
        <div
          className={styles.candList}
          tabIndex={0}
          aria-label="Daftar peringkat kandidat terbaik"
        >
          {candidates && candidates.hasil.length === 0 ? (
            <p className={styles.state}>
              {kandidatKegiatan
                ? `Belum ada mahasiswa yang mencapai nilai minimal ${judulKandidatKegiatan} pada lingkup ini.`
                : 'Belum ada mahasiswa berstatus RECOMMENDED pada lingkup ini.'}
            </p>
          ) : (
            candidates?.hasil.map((candidate) => (
              <Link
                key={candidate.nim}
                to={profilMahasiswaUrl(candidate.nim)}
                className={`${styles.cand} ${styles.candLink}`}
                title="Lihat profil mahasiswa"
              >
                <div className={styles.candL}>
                  <span
                    className={`${styles.rank} ${
                      candidate.peringkat <= 3 ? styles.rankTop : ''
                    }`}
                  >
                    #{candidate.peringkat}
                  </span>
                  <div className={styles.candInfo}>
                    <b>
                      {candidate.nama}{' '}
                      <span className={styles.cap}>• {candidate.nim}</span>
                    </b>
                    <span className={styles.cap}>
                      {candidate.prodi.nama} • {candidate.fakultas.nama}
                    </span>
                  </div>
                </div>
                <div className={styles.candR}>
                  <span className={styles.dpill}>
                    {kandidatKegiatan ? kandidatKegiatan.label : 'Public Test'}:{' '}
                    {formatScore(candidate.nilai)}
                  </span>
                  <span className={styles.recBadge}>RECOMMENDED</span>
                </div>
              </Link>
            ))
          )}
        </div>
      </section>

      {/* Tunggu default angkatan agar panel tidak memuat dua kali. */}
      {angkatan !== null && (
        <TerbaikKegiatan
          key={jalur}
          tingkat={current.level}
          kode={current.kode}
          scopeLabel={scopeLabel}
          angkatan={angkatan}
          jalur={jalur}
          isExporting={isExporting}
          onExport={(kodeTes, teratas) => void handleExportKegiatan(kodeTes, teratas)}
        />
      )}
      </div>
      </>
      )}
      {previewModal}
    </AppLayout>
  )
}

export default DashboardPage
