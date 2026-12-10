const API_BASE = '/api/v1'
const CSRF_COOKIE = 'csrftoken'

export type Admin = {
  id_admin: number
  username: string
  aktif: boolean
  gagal_masuk: number
  terkunci_hingga: string | null
}

export type LoginResponse = {
  authenticated: boolean
  admin: Admin
  csrfToken: string
}

export type MeResponse = LoginResponse

export type JenisTes = {
  kode_tes: string
  semester: number
  nama: string
  nilai_min: string
  nilai_maks: string
  jalur: Jalur
  /** True untuk tes kelulusan (S5) yang boleh diulang satu kali. */
  bisa_diulang?: boolean
  /** Batas lulus, hanya untuk tes kelulusan. */
  batas_lulus?: string | null
}

/** Jalur Program FLEX: Non-FAI (TOEIC) atau FAI/FSIP (TOAFL). */
export type Jalur = 'NON_FAI' | 'FAI'

export const JALUR_LABEL: Record<Jalur, string> = {
  NON_FAI: 'Non-FAI (TOEIC)',
  FAI: 'FAI (TOAFL)',
}

export const TUJUAN_JALUR: Record<Jalur, string> = {
  NON_FAI: 'KELULUSAN_FLEX',
  FAI: 'KELULUSAN_FLEX_FAI',
}

/** Status tes ulang tes kelulusan untuk satu mahasiswa. */
export type TesUlangStatus = 'PERLU_TES_ULANG' | 'PENDAMPINGAN' | null

export type ReferenceData = {
  jalur: {
    kode: Jalur
    label: string
  }[]
  fakultas: {
    kode_fakultas: string
    nama: string
    jalur: Jalur
  }[]
  prodi: {
    kode_prodi: string
    nama: string
    kode_fakultas: string
  }[]
  angkatan: number[]
  jenis_tes: JenisTes[]
  kelulusan: Record<
    Jalur,
    {
      kode_tes: string
      batas_lulus: string
    }
  >
  maks_percobaan: number
  status_rekomendasi: {
    nilai: string
    label: string
  }[]
  aksi_audit: {
    nilai: string
    label: string
  }[]
}

export type SemesterStats = {
  semester: number
  label: string
  kode_tes: string
  nama: string
  nilai_min: string
  nilai_maks: string
  n: number
  jumlah_responden: number
  rata_rata: string | null
  dipilih: boolean
}

export type GroupStats = {
  kode: string
  nama: string
  jumlah_mahasiswa: number
  jumlah_skor: number
  n: number
  rata_rata: string | null
  per_semester: SemesterStats[]
}

/** Statistik kelulusan tes kelulusan (S5) untuk sekelompok mahasiswa. */
export type CapaianStats = {
  jumlah_mahasiswa: number
  /** Mahasiswa yang sudah punya nilai S5. */
  n_tes: number
  lulus: number
  persen_lulus: string | null
  tercapai: boolean
  rata_rata: string | null
  perlu_tes_ulang: number
  pendampingan: number
  kategori: {
    kategori: string
    jumlah: number
  }[]
  peningkatan: {
    n: number
    rata_rata: string | null
  }
}

export type DashboardGroup = GroupStats & {
  capaian: CapaianStats
}

export type TopCandidate = {
  peringkat: number
  nim: string
  nama: string
  angkatan: number
  prodi: {
    kode_prodi: string
    nama: string
  }
  fakultas: {
    kode_fakultas: string
    nama: string
  }
  nilai: string
  kategori: string | null
  status: string
}

export type DashboardData = {
  filter: {
    tingkat: string
    kode: string | null
    angkatan: number | null
    kode_tes: string | null
    jalur: Jalur
  }
  kelulusan: {
    kode_tes: string
    nama_tes: string
    batas_lulus: string
    target_persen: number
    peningkatan: {
      dari_semester: number
      dari_label: string
      dari_nama: string
      ke_semester: number
      ke_label: string
      ke_nama: string
    } | null
  }
  jalur: {
    kode: Jalur
    label: string
  }
  capaian: CapaianStats
  tahunan: (CapaianStats & { angkatan: number })[]
  kandidat_teratas: {
    jumlah_maks: number
    total: number
    hasil: TopCandidate[]
  }
  ringkasan: {
    jumlah_mahasiswa: number
    jumlah_skor: number
    n: number
    rata_rata: string | null
    per_semester: SemesterStats[]
    kategori: {
      kategori: string
      jumlah: number
    }[]
  }
  kelompok: DashboardGroup[]
}

export type ComparisonData = {
  dimensi: string
  filter: {
    angkatan: number | null
    kode_fakultas: string | null
    kode_tes: string | null
  }
  hasil: GroupStats[]
}

export type StudentSearchResponse = {
  query: string
  count: number
  results: StudentInfo[]
}

export type ChatReference = {
  nim: string
  nama: string
  label: string
}

export type ChatResponse = {
  answer: string
  intent: string
  references: ChatReference[]
  meta: {
    model: string
    fallback: boolean
  }
}

export type StudentInfo = {
  nim: string
  nama: string
  angkatan: number
  prodi: {
    kode_prodi: string
    nama: string
  }
  fakultas: {
    kode_fakultas: string
    nama: string
  }
  jalur?: Jalur
}

export type StudentScore = {
  semester: number
  label: string
  kode_tes: string
  nama: string
  nilai: string | null
  id_skor: number | null
  tersedia: boolean
  /** Semua percobaan (tes ke-1, tes ke-2) untuk semester ini. */
  percobaan?: {
    percobaan: number
    nilai: string
    id_skor: number
    dipakai: boolean
  }[]
}

export type TrendPoint = {
  semester: number
  label: string
  kode_tes: string
  nilai: string | null
}

export type RecommendationDetail = {
  semester_wajib: number[]
  semester_terisi: number[]
  semester_kosong: number[]
  nilai: Record<string, string>
  kode_tes_kelulusan: string
  ambang_kelulusan: string
  kategori: string | null
  nilai_akhir: string | null
  aturan_versi?: number
  simulasi?: boolean
  tes_ulang?: {
    percobaan: Record<string, string>
    status: TesUlangStatus
  }
}

export type ProfileData = {
  mahasiswa: StudentInfo
  jalur: {
    kode: Jalur
    label: string
  }
  skor: Record<string, StudentScore>
  semester: StudentScore[]
  nilai_semester: Record<string, string | null>
  s1: string | null
  s2: string | null
  s3: string | null
  s4: string | null
  s5: string | null
  rata_rata_s2_s3: string | null
  rata_rata_kelas_s2_s3: {
    n: number
    rata_rata: string | null
  }
  peningkatan_s5_s1: string | null
  /** Peningkatan dari tes awal berskala sama dengan tes kelulusan. */
  peningkatan: {
    dari_label: string
    dari_nama: string
    ke_label: string
    ke_nama: string
    nilai: string | null
  } | null
  kategori: string | null
  status_rekomendasi: string
  rincian_rekomendasi: RecommendationDetail
  tes_ulang: {
    kode_tes: string
    batas_lulus: string
    status: TesUlangStatus
  }
  titik_tren: TrendPoint[]
}

export type TrendData = {
  mahasiswa: StudentInfo
  titik_tren: TrendPoint[]
  rata_rata_s2_s3: string | null
  peningkatan_s5_s1: string | null
  kategori: string | null
  status_rekomendasi: string
}

export type AuditLog = {
  id_log: number
  aksi: string
  waktu: string
  detail: string
  admin: {
    id_admin: number
    username: string
  } | null
}

export type AuditResponse = {
  count: number
  page: number
  page_size: number
  total_pages: number
  results: AuditLog[]
}

export type ImportRow = {
  baris: number
  nim: string
  nama: string
  nilai: string | null
  valid: boolean
  status: string
  alasan: string | null
  /** NIM belum terdaftar; mahasiswa didaftarkan otomatis saat konfirmasi. */
  mahasiswa_baru: boolean
  keterangan: string | null
}

export type ImportPreview = {
  token: string
  kode_tes: string
  jenis_tes: string
  percobaan: number
  nama_berkas: string
  kedaluwarsa_pada: string
  ringkasan: {
    total: number
    valid: number
    ditolak: number
    mahasiswa_baru: number
  }
  valid: number
  ditolak: number
  mahasiswa_baru: number
  baris: ImportRow[]
}

export type ImportBatch = {
  id_batch: number
  kode_tes: string
  nama_berkas: string
  waktu: string
  admin: {
    id_admin: number
    username: string
  }
  jumlah_valid: number
  jumlah_ditolak: number
  percobaan: number
  status: string
  jumlah_skor: number
}

export type BatchListResponse = {
  count: number
  results: ImportBatch[]
}

export type ManualScore = {
  id_skor: number
  nim: string
  nama: string
  kode_tes: string
  semester: number
  nilai: string
  percobaan: number
  dipakai: boolean
  id_batch: number | null
  sumber: string
  dibuat_pada: string
}

export type RuleCategory = {
  min: number
  maks: number
}

export type RuleParameter = {
  kode_tes_kelulusan?: string
  nilai_min_kelulusan?: number
  semester_wajib?: number[]
  kategori?: Record<string, RuleCategory>
  nama?: string
  [key: string]: unknown
}

export type Rule = {
  versi: number
  tujuan: string
  parameter: RuleParameter
  berlaku_sejak: string
  dibuat_oleh: {
    id_admin: number
    username: string
  }
  aktif: boolean
}

export type RuleResponse = {
  aktif: Rule | null
  versi: Rule[]
  jalur?: Jalur
  /** Parameter bawaan bila jalur ini belum punya aturan aktif. */
  default?: RuleParameter
}

export type SaveRuleResponse = {
  detail: string
  aturan: Rule
}

export type CandidateResult = {
  nim: string
  nama: string
  angkatan: number
  prodi: {
    kode_prodi: string
    nama: string
  }
  s1: string | null
  s2: string | null
  s3: string | null
  s4: string | null
  s5: string | null
  status: string
  kategori: string | null
  rincian: RecommendationDetail
}

export type CalculateResponse = {
  aturan: Rule
  parameter: RuleParameter
  filter: {
    prodi: string | null
    angkatan: string | null
  }
  ringkasan: {
    total: number
    recommended: number
    not_recommended: number
    data_belum_lengkap: number
  }
  hasil: CandidateResult[]
}

export class ApiError extends Error {
  status: number
  payload: Record<string, unknown>

  constructor(
    message: string,
    status: number,
    payload: Record<string, unknown> = {},
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.payload = payload
  }
}

type RequestOptions = RequestInit & {
  redirectOnUnauthorized?: boolean
}

function readCookie(name: string): string | null {
  const prefix = `${name}=`
  const cookie = document.cookie
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix))

  return cookie ? decodeURIComponent(cookie.slice(prefix.length)) : null
}

function isMutation(method: string): boolean {
  return !['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase())
}

async function ensureCsrfToken(): Promise<string> {
  const existing = readCookie(CSRF_COOKIE)
  if (existing) {
    return existing
  }

  const response = await fetch(`${API_BASE}/auth/login`, {
    credentials: 'include',
    headers: { Accept: 'application/json' },
  })

  const tokenFromCookie = readCookie(CSRF_COOKIE)
  if (tokenFromCookie) {
    return tokenFromCookie
  }

  if (response.ok) {
    const data = (await response.json()) as { csrfToken?: string }
    if (data.csrfToken) {
      return data.csrfToken
    }
  }

  throw new ApiError('Sesi keamanan tidak tersedia. Muat ulang halaman.', 0)
}

async function parseError(response: Response): Promise<ApiError> {
  let payload: Record<string, unknown> = {}

  try {
    const data: unknown = await response.json()
    if (data && typeof data === 'object') {
      payload = data as Record<string, unknown>
    }
  } catch {
    payload = {}
  }

  const detail =
    typeof payload.detail === 'string'
      ? payload.detail
      : `Permintaan gagal (HTTP ${response.status}).`

  return new ApiError(detail, response.status, payload)
}

async function execute(
  path: string,
  options: RequestOptions = {},
): Promise<Response> {
  const method = (options.method ?? 'GET').toUpperCase()
  const headers = new Headers(options.headers)

  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json')
  }

  if (
    options.body &&
    !(options.body instanceof FormData) &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json')
  }

  if (isMutation(method)) {
    headers.set('X-CSRFToken', await ensureCsrfToken())
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    method,
    headers,
    credentials: 'include',
  })

  if (
    response.status === 401 &&
    options.redirectOnUnauthorized !== false &&
    !path.startsWith('/auth/login') &&
    window.location.pathname !== '/'
  ) {
    window.location.assign('/')
  }

  return response
}

async function request<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const response = await execute(path, options)
  if (!response.ok) {
    throw await parseError(response)
  }

  if (response.status === 204) {
    return undefined as T
  }

  return (await response.json()) as T
}

function withQuery(
  path: string,
  params: Record<string, string | number | null | undefined>,
): string {
  const search = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => {
    if (value !== null && value !== undefined && value !== '') {
      search.set(key, String(value))
    }
  })
  const query = search.toString()
  return query ? `${path}?${query}` : path
}

function filenameFromResponse(response: Response, fallback: string): string {
  const disposition = response.headers.get('Content-Disposition') ?? ''
  const match = /filename\*?=(?:UTF-8''|")?([^";]+)/i.exec(disposition)
  return match ? decodeURIComponent(match[1].replace(/"/g, '')) : fallback
}

async function downloadFile(
  path: string,
  options: RequestOptions,
  fallbackName: string,
): Promise<string> {
  const response = await execute(path, options)
  if (!response.ok) {
    throw await parseError(response)
  }

  const blob = await response.blob()
  const filename = filenameFromResponse(response, fallbackName)
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
  return filename
}

function jsonBody(value: unknown): string {
  return JSON.stringify(value)
}

export const api = {
  login(username: string, password: string) {
    return request<LoginResponse>('/auth/login', {
      method: 'POST',
      body: jsonBody({ username, password }),
    })
  },

  me() {
    return request<MeResponse>('/auth/me', {
      redirectOnUnauthorized: false,
    })
  },

  logout() {
    return request<{ detail: string }>('/auth/logout', {
      method: 'POST',
    })
  },

  getReferences() {
    return request<ReferenceData>('/referensi')
  },

  getDashboard(params: {
    tingkat?: string
    kode?: string
    angkatan?: string | number
    kode_tes?: string
    jalur?: Jalur
  }) {
    return request<DashboardData>(withQuery('/dashboard', params))
  },

  getComparison(params: {
    dimensi?: string
    angkatan?: string | number
    kode_fakultas?: string
    kode_tes?: string
  }) {
    return request<ComparisonData>(withQuery('/perbandingan', params))
  },

  async searchStudents(query: string) {
    const response = await request<StudentSearchResponse>(
      withQuery('/mahasiswa', { q: query }),
    )
    return response.results
  },

  getStudent(nim: string) {
    return request<ProfileData>(`/mahasiswa/${encodeURIComponent(nim)}`)
  },

  getTrend(nim: string) {
    return request<TrendData>(
      `/mahasiswa/${encodeURIComponent(nim)}/tren`,
    )
  },

  sendChatMessage(
    message: string,
    history: {
      role: 'user' | 'assistant'
      content: string
    }[],
  ) {
    return request<ChatResponse>('/chat', {
      method: 'POST',
      body: jsonBody({ message, history }),
    })
  },

  getAudit(params: {
    q?: string
    aksi?: string
    dari?: string
    sampai?: string
    page?: number
    page_size?: number
  }) {
    return request<AuditResponse>(withQuery('/audit', params))
  },

  previewImport(file: File, kodeTes: string, percobaan = 1) {
    const formData = new FormData()
    formData.append('file', file)
    formData.append('kode_tes', kodeTes)
    formData.append('percobaan', String(percobaan))
    return request<ImportPreview>('/impor/pratinjau', {
      method: 'POST',
      body: formData,
    })
  },

  confirmImport(token: string) {
    return request<{
      batch: ImportBatch
      ringkasan: {
        total: number
        valid: number
        ditolak: number
        mahasiswa_baru: number
      }
    }>(`/impor/${encodeURIComponent(token)}/konfirmasi`, {
      method: 'POST',
    })
  },

  cancelPreview(token: string) {
    return request<{ detail: string }>(
      `/impor/${encodeURIComponent(token)}`,
      { method: 'DELETE' },
    )
  },

  getBatches() {
    return request<BatchListResponse>('/batch')
  },

  cancelBatch(idBatch: number) {
    return request<{
      batch: ImportBatch
      skor_dihapus: number
    }>(`/batch/${idBatch}/batal`, { method: 'POST' })
  },

  createScore(data: {
    nim: string
    kode_tes: string
    nilai: string | number
    percobaan?: number
  }) {
    return request<ManualScore>('/skor', {
      method: 'POST',
      body: jsonBody(data),
    })
  },

  updateScore(
    idSkor: number,
    data: { nilai: string | number },
  ) {
    return request<ManualScore>(`/skor/${idSkor}`, {
      method: 'PUT',
      body: jsonBody(data),
    })
  },

  getRules(tujuan = 'KELULUSAN_FLEX') {
    return request<RuleResponse>(
      withQuery('/aturan', { tujuan }),
    )
  },

  saveRule(tujuan: string, parameter: RuleParameter) {
    return request<SaveRuleResponse>(
      `/aturan/${encodeURIComponent(tujuan)}`,
      {
        method: 'PUT',
        body: jsonBody(parameter),
      },
    )
  },

  calculate(params: {
    tujuan?: string
    jalur?: Jalur
    prodi?: string
    angkatan?: string | number
    parameter?: RuleParameter
  }) {
    return request<CalculateResponse>('/rekomendasi/hitung', {
      method: 'POST',
      body: jsonBody(params),
    })
  },

  downloadPdf(
    jenis: 'rekap' | 'profil' | 'kandidat' | 'audit',
    filters: Record<string, unknown>,
  ) {
    return downloadFile(
      '/rekap/pdf',
      {
        method: 'POST',
        body: jsonBody({ jenis, filters }),
      },
      `rekap_${jenis}.pdf`,
    )
  },

  downloadTemplate(kodeTes: string) {
    return downloadFile(
      withQuery('/impor/template', { kode_tes: kodeTes }),
      {},
      `template_impor_${kodeTes.toLowerCase()}.xlsx`,
    )
  },
}

export function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    return error.message
  }
  if (error instanceof Error) {
    return error.message
  }
  return 'Terjadi kesalahan. Silakan coba lagi.'
}
