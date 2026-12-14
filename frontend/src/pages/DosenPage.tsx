import { useEffect, useState } from 'react'
import type { ChangeEvent, DragEvent, FormEvent, ReactNode } from 'react'

import AppLayout from '../components/AppLayout'
import ScoreIcon from '../components/ScoreIcons'
import {
  ApiError,
  DOSEN_TANPA_PRODI,
  api,
  getErrorMessage,
} from '../services/api'
import type {
  DosenImportPreview,
  DosenItem,
  DosenListResponse,
  DosenStatus,
  ImportBatch,
  KomponenToefl,
  ReferenceData,
} from '../services/api'
import own from './DosenPage.module.css'
import styles from './InputScorePage.module.css'

type TabKey = 'daftar' | 'excel' | 'manual' | 'riwayat'

const PAGE_SIZE = 25

const KOMPONEN_DEFAULT: {
  kode: KomponenToefl
  nama: string
  nilai_min: number
  nilai_maks: number
}[] = [
  { kode: 'listening', nama: 'Listening', nilai_min: 31, nilai_maks: 68 },
  { kode: 'structure', nama: 'Structure / Grammar', nilai_min: 31, nilai_maks: 68 },
  { kode: 'reading', nama: 'Reading', nilai_min: 31, nilai_maks: 67 },
]

const EMPTY_SCORES: Record<KomponenToefl, string> = {
  listening: '',
  structure: '',
  reading: '',
}

function formatDateTime(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function currentYear(): string {
  return String(new Date().getFullYear())
}

/** Sama dengan rumus backend: (L + S + R) × 10 / 3, dibulatkan. */
function finalScore(values: Record<KomponenToefl, string>): number | null {
  const numbers = Object.values(values).map((value) => Number(value))
  if (
    Object.values(values).some((value) => value.trim() === '') ||
    numbers.some((value) => !Number.isInteger(value))
  ) {
    return null
  }
  return Math.round(((numbers[0] + numbers[1] + numbers[2]) * 10) / 3)
}

function StatusBadge({
  status,
  batas,
}: {
  status: DosenStatus
  batas: number
}) {
  const className =
    status === 'TERCAPAI' ? own.ok : status === 'PENDAMPINGAN' ? own.warn : ''
  const text =
    status === 'TERCAPAI'
      ? `Capai ≥ ${batas}`
      : status === 'PENDAMPINGAN'
        ? 'Pendampingan'
        : 'Belum tes'
  return <span className={`${own.status} ${className}`}>{text}</span>
}

function DosenPage() {
  const [activeTab, setActiveTab] = useState<TabKey>('daftar')
  const [references, setReferences] = useState<ReferenceData | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  // Daftar dosen
  const [query, setQuery] = useState('')
  const [fakultas, setFakultas] = useState('')
  const [prodiFilter, setProdiFilter] = useState('')
  const [page, setPage] = useState(1)
  const [list, setList] = useState<DosenListResponse | null>(null)
  const [isListLoading, setIsListLoading] = useState(true)
  const [reloadKey, setReloadKey] = useState(0)

  // Impor Excel
  const [preview, setPreview] = useState<DosenImportPreview | null>(null)
  const [fileName, setFileName] = useState<string | null>(null)
  const [isDragOver, setIsDragOver] = useState(false)
  const [isUploading, setIsUploading] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [isCancelling, setIsCancelling] = useState(false)

  // Input manual
  const [nidn, setNidn] = useState('')
  const [lookup, setLookup] = useState<DosenItem | null>(null)
  const [lookupState, setLookupState] = useState<
    'idle' | 'loading' | 'found' | 'new'
  >('idle')
  const [nama, setNama] = useState('')
  const [kodeFakultas, setKodeFakultas] = useState('')
  const [kodeProdi, setKodeProdi] = useState('')
  const [tahun, setTahun] = useState(currentYear)
  const [scores, setScores] = useState(EMPTY_SCORES)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [isManualSaving, setIsManualSaving] = useState(false)

  // Riwayat impor
  const [batches, setBatches] = useState<ImportBatch[]>([])
  const [isHistoryLoading, setIsHistoryLoading] = useState(false)
  const [cancellingBatchId, setCancellingBatchId] = useState<number | null>(
    null,
  )

  const aturan = references?.dosen
  const batas = aturan?.batas_lulus ?? 500
  const komponen = aturan?.komponen ?? KOMPONEN_DEFAULT
  const fakultasList = references?.fakultas ?? []
  const prodiList = references?.prodi ?? []
  const prodiDi = (kode: string) =>
    prodiList.filter((item) => item.kode_fakultas === kode)
  // Prodi bisa dipilih untuk dosen baru, atau dosen lama yang belum punya prodi.
  const fakultasPilihanProdi =
    lookupState === 'new'
      ? kodeFakultas
      : lookupState === 'found' && lookup && !lookup.prodi
        ? lookup.fakultas.kode
        : ''
  const totalPages = list ? Math.max(1, Math.ceil(list.count / PAGE_SIZE)) : 1
  const previewValid = preview?.baris.filter((row) => row.valid).length ?? 0
  const previewBad = preview ? preview.baris.length - previewValid : 0
  const manualFinal = finalScore(scores)

  useEffect(() => {
    api
      .getReferences()
      .then(setReferences)
      .catch((loadError: unknown) => setError(getErrorMessage(loadError)))
  }, [])

  useEffect(() => {
    let active = true
    const timer = window.setTimeout(() => {
      api
        .getDosenList({
          q: query.trim() || undefined,
          kode_fakultas: fakultas || undefined,
          kode_prodi: prodiFilter || undefined,
          page,
          page_size: PAGE_SIZE,
        })
        .then((response) => {
          if (active) setList(response)
        })
        .catch((loadError: unknown) => {
          if (active) setError(getErrorMessage(loadError))
        })
        .finally(() => {
          if (active) setIsListLoading(false)
        })
    }, 250)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [query, fakultas, prodiFilter, page, reloadKey])

  const reloadList = () => {
    setIsListLoading(true)
    setReloadKey((current) => current + 1)
  }

  const loadBatches = async () => {
    setIsHistoryLoading(true)
    try {
      const response = await api.getBatches('DOSEN')
      setBatches(response.results)
    } catch (loadError: unknown) {
      setError(getErrorMessage(loadError))
    } finally {
      setIsHistoryLoading(false)
    }
  }

  const openTab = (tab: TabKey) => {
    setActiveTab(tab)
    setError('')
    setNotice('')
    if (tab === 'riwayat') void loadBatches()
  }

  // ---- Input manual ------------------------------------------------------

  const resetScoreForm = () => {
    setEditingId(null)
    setScores(EMPTY_SCORES)
    setTahun(currentYear())
  }

  const resetManual = () => {
    setNidn('')
    setLookup(null)
    setLookupState('idle')
    setNama('')
    setKodeFakultas('')
    setKodeProdi('')
    resetScoreForm()
  }

  const checkNidn = async (value: string) => {
    const cleaned = value.replace(/[\s.-]+/g, '')
    setKodeProdi('')
    if (!/^\d{8,20}$/.test(cleaned)) {
      setLookup(null)
      setLookupState('idle')
      return
    }
    setLookupState('loading')
    try {
      const dosen = await api.getDosen(cleaned)
      setLookup(dosen)
      setLookupState('found')
    } catch (lookupError: unknown) {
      setLookup(null)
      if (lookupError instanceof ApiError && lookupError.status === 404) {
        setLookupState('new')
      } else {
        setLookupState('idle')
        setError(getErrorMessage(lookupError))
      }
    }
  }

  const editScore = (dosen: DosenItem, idSkor: number) => {
    const skor = dosen.skor.find((item) => item.id_skor === idSkor)
    if (!skor) return
    setEditingId(skor.id_skor)
    setTahun(String(skor.tahun))
    setScores({
      listening: String(skor.listening),
      structure: String(skor.structure),
      reading: String(skor.reading),
    })
  }

  const openManualFor = (dosen: DosenItem) => {
    resetScoreForm()
    setNidn(dosen.nidn)
    setLookup(dosen)
    setLookupState('found')
    openTab('manual')
  }

  const handleManualSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    setNotice('')

    if (!nidn.trim() || !tahun.trim() || manualFinal === null) {
      setError('NIDN/NIP, tahun, dan ketiga skor komponen wajib diisi (bilangan bulat).')
      return
    }
    if (lookupState === 'new' && (!nama.trim() || !kodeFakultas)) {
      setError('Dosen belum terdaftar: isi nama dan fakultas.')
      return
    }

    setIsManualSaving(true)
    try {
      const values = { tahun, ...scores }
      const response =
        editingId !== null
          ? await api.updateToeflScore(editingId, values)
          : await api.createToeflScore({
              nidn,
              nama: lookupState === 'new' ? nama.trim() : undefined,
              kode_fakultas: lookupState === 'new' ? kodeFakultas : undefined,
              kode_prodi: (fakultasPilihanProdi && kodeProdi) || undefined,
              ...values,
            })
      const saved = response.skor.find(
        (item) => item.id_skor === response.id_skor,
      )
      setNotice(
        `Skor TOEFL ${response.nama} tahun ${saved?.tahun ?? tahun} ${
          editingId !== null ? 'diperbarui' : 'disimpan'
        }: skor final ${saved?.skor_final ?? manualFinal}.` +
          ('dosen_baru' in response && response.dosen_baru
            ? ' Dosen baru didaftarkan.'
            : lookup && !lookup.prodi && response.prodi
              ? ` Prodi dilengkapi: ${response.prodi.nama}.`
              : ''),
      )
      setLookup(response)
      setLookupState('found')
      setKodeProdi('')
      resetScoreForm()
      reloadList()
    } catch (saveError: unknown) {
      if (
        saveError instanceof ApiError &&
        saveError.status === 409 &&
        typeof saveError.payload.id_skor === 'number'
      ) {
        // Sudah ada skor tahun ini: alihkan ke mode ubah, tanpa menimpa diam-diam.
        setEditingId(saveError.payload.id_skor)
        setError(
          `${saveError.message} Tekan "Perbarui Skor" untuk mengganti nilainya.`,
        )
        void checkNidn(nidn)
      } else {
        setError(getErrorMessage(saveError))
      }
    } finally {
      setIsManualSaving(false)
    }
  }

  // ---- Impor Excel -------------------------------------------------------

  const handleFile = async (file: File | undefined) => {
    if (!file) return
    if (!/\.xlsx$/i.test(file.name) || file.size > 5 * 1024 * 1024) {
      setError('File harus berformat .xlsx dengan ukuran maksimal 5 MB.')
      return
    }
    setFileName(file.name)
    setPreview(null)
    setError('')
    setNotice('')
    setIsUploading(true)
    try {
      const response = await api.previewDosenImport(file)
      setPreview(response)
      setFileName(response.nama_berkas)
    } catch (uploadError: unknown) {
      setFileName(null)
      setError(getErrorMessage(uploadError))
    } finally {
      setIsUploading(false)
    }
  }

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    void handleFile(event.target.files?.[0])
    event.target.value = ''
  }

  const handleDrag = (event: DragEvent<HTMLLabelElement>, over: boolean) => {
    event.preventDefault()
    setIsDragOver(over)
  }

  const handleDrop = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault()
    setIsDragOver(false)
    void handleFile(event.dataTransfer.files?.[0])
  }

  const handleSaveImport = async () => {
    if (!preview) return
    setIsSaving(true)
    setError('')
    setNotice('')
    try {
      const response = await api.confirmDosenImport(preview.token)
      setNotice(
        `${response.ringkasan.valid} skor TOEFL disimpan ke batch #${response.batch.id_batch}.` +
          (response.ringkasan.dosen_baru > 0
            ? ` ${response.ringkasan.dosen_baru} dosen baru didaftarkan.`
            : '') +
          (response.ringkasan.prodi_dilengkapi > 0
            ? ` Prodi ${response.ringkasan.prodi_dilengkapi} dosen dilengkapi.`
            : ''),
      )
      setPreview(null)
      setFileName(null)
      reloadList()
    } catch (saveError: unknown) {
      setError(getErrorMessage(saveError))
    } finally {
      setIsSaving(false)
    }
  }

  const handleCancelPreview = async () => {
    if (!preview) return
    setIsCancelling(true)
    setError('')
    try {
      await api.cancelPreview(preview.token)
      setNotice('Pratinjau impor dibatalkan.')
      setPreview(null)
      setFileName(null)
    } catch (cancelError: unknown) {
      setError(getErrorMessage(cancelError))
    } finally {
      setIsCancelling(false)
    }
  }

  const handleTemplate = async () => {
    setError('')
    try {
      await api.downloadDosenTemplate()
    } catch (downloadError: unknown) {
      setError(getErrorMessage(downloadError))
    }
  }

  const handleCancelBatch = async (batch: ImportBatch) => {
    setCancellingBatchId(batch.id_batch)
    setError('')
    setNotice('')
    try {
      const response = await api.cancelBatch(batch.id_batch)
      setNotice(
        `Batch #${batch.id_batch} dibatalkan. ${response.skor_dihapus} skor TOEFL dihapus.`,
      )
      await loadBatches()
      reloadList()
    } catch (cancelError: unknown) {
      setError(getErrorMessage(cancelError))
    } finally {
      setCancellingBatchId(null)
    }
  }

  const messages = (
    <>
      {error && (
        <div className={styles.alert} role="alert">
          <div className={styles.am}>
            <span className={styles.ms}>error</span>
            <span>{error}</span>
          </div>
        </div>
      )}
      {notice && (
        <div className={styles.notice} role="status">
          <ScoreIcon name="info" />
          <span>{notice}</span>
        </div>
      )}
    </>
  )

  const tabs: { key: TabKey; label: string; icon: ReactNode }[] = [
    {
      key: 'daftar',
      label: 'Daftar Dosen',
      icon: <span className={styles.ms}>groups</span>,
    },
    { key: 'excel', label: 'Impor Excel', icon: <ScoreIcon name="excel" /> },
    { key: 'manual', label: 'Input Manual', icon: <ScoreIcon name="manual" /> },
    { key: 'riwayat', label: 'Riwayat Impor', icon: <ScoreIcon name="history" /> },
  ]

  return (
    <AppLayout
      activeNav="dosen"
      label="Data TOEFL Dosen"
      labelIcon={<ScoreIcon name="upload" />}
    >
      <div className={styles.tabs} role="tablist" aria-label="Data dosen">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            id={`tab-${tab.key}`}
            aria-selected={activeTab === tab.key}
            aria-controls={`panel-${tab.key}`}
            className={`${styles.tab} ${activeTab === tab.key ? styles.on : ''}`}
            onClick={() => openTab(tab.key)}
          >
            {tab.icon}
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'daftar' && (
        <div
          className={styles.panel}
          role="tabpanel"
          id="panel-daftar"
          aria-labelledby="tab-daftar"
        >
          {messages}
          <section className={`${styles.card} ${styles.prev}`}>
            <div className={own.toolbar}>
              <div className={styles.field}>
                <label htmlFor="dosen-cari">Cari nama atau NIDN/NIP</label>
                <input
                  id="dosen-cari"
                  type="search"
                  placeholder="mis. Ahmad atau 0012…"
                  value={query}
                  onChange={(event) => {
                    setIsListLoading(true)
                    setQuery(event.target.value)
                    setPage(1)
                  }}
                />
              </div>
              <div className={styles.field}>
                <label htmlFor="dosen-fakultas">Fakultas</label>
                <select
                  id="dosen-fakultas"
                  value={fakultas}
                  onChange={(event) => {
                    setIsListLoading(true)
                    setFakultas(event.target.value)
                    setProdiFilter('')
                    setPage(1)
                  }}
                >
                  <option value="">Semua Fakultas</option>
                  {fakultasList.map((item) => (
                    <option key={item.kode_fakultas} value={item.kode_fakultas}>
                      {item.nama}
                    </option>
                  ))}
                </select>
              </div>
              <div className={styles.field}>
                <label htmlFor="dosen-prodi">Prodi</label>
                <select
                  id="dosen-prodi"
                  value={prodiFilter}
                  disabled={!fakultas}
                  title={fakultas ? undefined : 'Pilih fakultas dulu'}
                  onChange={(event) => {
                    setIsListLoading(true)
                    setProdiFilter(event.target.value)
                    setPage(1)
                  }}
                >
                  <option value="">Semua Prodi</option>
                  {prodiDi(fakultas).map((item) => (
                    <option key={item.kode_prodi} value={item.kode_prodi}>
                      {item.nama}
                    </option>
                  ))}
                  {fakultas && (
                    <option value={DOSEN_TANPA_PRODI}>Belum ada prodi</option>
                  )}
                </select>
              </div>
              <span className={styles.cap}>
                Status memakai nilai tertinggi • standar skor final ≥ {batas}
              </span>
            </div>

            <div className={styles.tw}>
              <table className={styles.imp}>
                <thead>
                  <tr>
                    <th>NIDN/NIP</th>
                    <th>Nama</th>
                    <th>Fakultas</th>
                    <th>Prodi</th>
                    <th className={styles.n}>Tes</th>
                    <th className={styles.n}>Tahun</th>
                    <th className={styles.n}>L</th>
                    <th className={styles.n}>S</th>
                    <th className={styles.n}>R</th>
                    <th className={styles.n}>Skor Final</th>
                    <th>Status</th>
                    <th>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {!list || list.results.length === 0 ? (
                    <tr>
                      <td colSpan={12}>
                        <span className={styles.reason}>
                          {isListLoading
                            ? 'Memuat data dosen...'
                            : 'Belum ada dosen yang cocok. Tambahkan lewat Impor Excel atau Input Manual.'}
                        </span>
                      </td>
                    </tr>
                  ) : (
                    list.results.map((dosen) => (
                      <tr key={dosen.nidn}>
                        <td>{dosen.nidn}</td>
                        <td>{dosen.nama}</td>
                        <td>{dosen.fakultas.kode}</td>
                        <td>
                          {dosen.prodi ? (
                            dosen.prodi.nama
                          ) : (
                            <span className={styles.reason}>Belum ada</span>
                          )}
                        </td>
                        <td className={styles.n}>{dosen.skor.length}</td>
                        <td className={styles.n}>{dosen.terbaik?.tahun ?? '—'}</td>
                        <td className={styles.n}>{dosen.terbaik?.listening ?? '—'}</td>
                        <td className={styles.n}>{dosen.terbaik?.structure ?? '—'}</td>
                        <td className={styles.n}>{dosen.terbaik?.reading ?? '—'}</td>
                        <td className={`${styles.n} ${styles.s5}`}>
                          {dosen.terbaik?.skor_final ?? '—'}
                        </td>
                        <td>
                          <StatusBadge status={dosen.status} batas={batas} />
                        </td>
                        <td>
                          <button
                            type="button"
                            className={own.linkBtn}
                            onClick={() => openManualFor(dosen)}
                          >
                            Tambah / Ubah Skor
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className={own.pager}>
              <span className={styles.cap}>
                {list
                  ? `${list.count} dosen • halaman ${page} dari ${totalPages}`
                  : '—'}
              </span>
              <div className={own.pagerButtons}>
                <button
                  type="button"
                  className={styles.secondary}
                  disabled={page <= 1 || isListLoading}
                  onClick={() => {
                    setIsListLoading(true)
                    setPage((current) => current - 1)
                  }}
                >
                  Sebelumnya
                </button>
                <button
                  type="button"
                  className={styles.secondary}
                  disabled={page >= totalPages || isListLoading}
                  onClick={() => {
                    setIsListLoading(true)
                    setPage((current) => current + 1)
                  }}
                >
                  Berikutnya
                </button>
              </div>
            </div>
          </section>
        </div>
      )}

      {activeTab === 'excel' && (
        <div
          className={styles.panel}
          role="tabpanel"
          id="panel-excel"
          aria-labelledby="tab-excel"
        >
          <section className={`${styles.card} ${styles.up}`}>
            <div className={styles.uph}>
              <div>
                <h2>Unggah Skor TOEFL Dosen</h2>
                <p>
                  Kolom: NIDN/NIP, Nama, Kode Fakultas, Kode Prodi, Tahun,
                  Listening, Structure, Reading. Skor final dihitung otomatis;
                  dosen baru didaftarkan saat impor dikonfirmasi. Kode Prodi
                  juga melengkapi dosen terdaftar yang belum punya prodi.
                </p>
              </div>
              <button type="button" className={styles.dl} onClick={handleTemplate}>
                <ScoreIcon name="template" />
                Unduh Template (.xlsx)
              </button>
            </div>

            <label
              className={`${styles.drop} ${isDragOver ? styles.over : ''}`}
              onDragEnter={(event) => handleDrag(event, true)}
              onDragOver={(event) => handleDrag(event, true)}
              onDragLeave={(event) => handleDrag(event, false)}
              onDrop={handleDrop}
            >
              <input
                type="file"
                accept=".xlsx"
                onChange={handleFileChange}
                disabled={isUploading}
              />
              <span className={styles.dic}>
                <span className={styles.ms}>cloud_upload</span>
              </span>
              <b>
                {isUploading
                  ? 'Membaca dan memvalidasi berkas...'
                  : fileName ??
                    'Tarik dan letakkan file .xlsx di sini, atau klik untuk memilih file'}
              </b>
              <span className={`${styles.cap} ${styles.dropCap}`}>
                Format yang didukung: .xlsx • Maksimal ukuran file 5 MB
              </span>
            </label>
          </section>

          {messages}

          {preview ? (
            <section className={`${styles.card} ${styles.prev}`}>
              <div className={styles.pvh}>
                <div className={styles.l}>
                  <h3>Pratinjau Impor TOEFL Dosen</h3>
                  <span className={styles.chip}>{preview.baris.length} Baris</span>
                </div>
                <div className={styles.r}>
                  <span className={`${styles.cnt} ${styles.ok}`}>
                    {previewValid} Valid
                  </span>
                  <span className={`${styles.cnt} ${styles.bad}`}>
                    {previewBad} Bermasalah
                  </span>
                  {preview.ringkasan.dosen_baru > 0 && (
                    <span className={`${styles.cnt} ${styles.baru}`}>
                      {preview.ringkasan.dosen_baru} Dosen Baru
                    </span>
                  )}
                  {preview.ringkasan.prodi_dilengkapi > 0 && (
                    <span className={`${styles.cnt} ${styles.baru}`}>
                      {preview.ringkasan.prodi_dilengkapi} Prodi Dilengkapi
                    </span>
                  )}
                </div>
              </div>

              <div className={styles.tw}>
                <table className={styles.imp}>
                  <thead>
                    <tr>
                      <th>Baris</th>
                      <th>NIDN/NIP</th>
                      <th>Nama</th>
                      <th>Fak.</th>
                      <th>Prodi</th>
                      <th className={styles.n}>Tahun</th>
                      <th className={styles.n}>L</th>
                      <th className={styles.n}>S</th>
                      <th className={styles.n}>R</th>
                      <th className={styles.n}>Final</th>
                      <th>Status</th>
                      <th>Keterangan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.baris.map((row) => (
                      <tr
                        key={`${row.baris}-${row.nidn}`}
                        className={row.valid ? undefined : styles.err}
                      >
                        <td>{row.baris}</td>
                        <td>{row.nidn || '—'}</td>
                        <td>{row.nama || '—'}</td>
                        <td>{row.kode_fakultas || '—'}</td>
                        <td>{row.kode_prodi || '—'}</td>
                        <td className={styles.n}>{row.tahun ?? '—'}</td>
                        <td className={styles.n}>{row.listening ?? '—'}</td>
                        <td className={styles.n}>{row.structure ?? '—'}</td>
                        <td className={styles.n}>{row.reading ?? '—'}</td>
                        <td className={`${styles.n} ${styles.s5}`}>
                          {row.skor_final ?? '—'}
                        </td>
                        <td>
                          <span className={`${styles.v} ${row.valid ? '' : styles.x}`}>
                            <span className={styles.ms}>
                              {row.valid ? 'check_circle' : 'cancel'}
                            </span>
                            {row.status}
                          </span>
                          {row.valid && row.dosen_baru && (
                            <span className={styles.baruTag}>Baru</span>
                          )}
                        </td>
                        <td className={styles.reason}>
                          {row.alasan ?? row.keterangan ?? '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className={styles.foot}>
                <span className={styles.fl}>
                  <ScoreIcon name="info" />
                  Hanya baris valid yang disimpan setelah dikonfirmasi.
                </span>
                <div className={styles.footActions}>
                  <button
                    type="button"
                    className={styles.secondary}
                    disabled={isCancelling || isSaving}
                    onClick={() => void handleCancelPreview()}
                  >
                    {isCancelling ? 'Membatalkan...' : 'Batalkan Pratinjau'}
                  </button>
                  <button
                    type="button"
                    className={styles.save}
                    disabled={previewValid === 0 || isSaving}
                    onClick={() => void handleSaveImport()}
                  >
                    <ScoreIcon name="save" />
                    {isSaving ? 'Menyimpan...' : 'Simpan Baris Valid'}
                  </button>
                </div>
              </div>
            </section>
          ) : (
            !isUploading && (
              <section className={`${styles.card} ${styles.prev}`}>
                <div className={styles.ph}>
                  Belum ada pratinjau. Unduh template, isi skor TOEFL dosen,
                  lalu unggah berkas .xlsx.
                </div>
              </section>
            )
          )}
        </div>
      )}

      {activeTab === 'manual' && (
        <div
          className={`${styles.card} ${styles.manual}`}
          role="tabpanel"
          id="panel-manual"
          aria-labelledby="tab-manual"
        >
          <div>
            <h2>Input Skor TOEFL Manual</h2>
            <p>
              Satu skor per dosen per tahun. Skor final dihitung otomatis dari
              tiga komponen.
            </p>
          </div>

          {messages}

          <form className={styles.formGrid} onSubmit={handleManualSubmit}>
            <div className={styles.field}>
              <label htmlFor="toefl-nidn">NIDN/NIP</label>
              <input
                id="toefl-nidn"
                type="text"
                inputMode="numeric"
                maxLength={30}
                placeholder="8–20 digit"
                value={nidn}
                onChange={(event) => {
                  setNidn(event.target.value)
                  setLookup(null)
                  setLookupState('idle')
                  resetScoreForm()
                }}
                onBlur={() => void checkNidn(nidn)}
              />
            </div>

            {lookupState === 'new' && (
              <>
                <div className={styles.field}>
                  <label htmlFor="toefl-nama">Nama Dosen (baru)</label>
                  <input
                    id="toefl-nama"
                    type="text"
                    maxLength={100}
                    value={nama}
                    onChange={(event) => setNama(event.target.value)}
                  />
                </div>
                <div className={styles.field}>
                  <label htmlFor="toefl-fakultas">Fakultas</label>
                  <select
                    id="toefl-fakultas"
                    value={kodeFakultas}
                    onChange={(event) => {
                      setKodeFakultas(event.target.value)
                      setKodeProdi('')
                    }}
                  >
                    <option value="">Pilih fakultas</option>
                    {fakultasList.map((item) => (
                      <option key={item.kode_fakultas} value={item.kode_fakultas}>
                        {item.nama}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}

            {(lookupState === 'new' || fakultasPilihanProdi) && editingId === null && (
              <div className={styles.field}>
                <label htmlFor="toefl-prodi">
                  Prodi{lookupState === 'found' ? ' (lengkapi, belum ada)' : ''}
                </label>
                <select
                  id="toefl-prodi"
                  value={kodeProdi}
                  disabled={!fakultasPilihanProdi}
                  onChange={(event) => setKodeProdi(event.target.value)}
                >
                  <option value="">
                    {!fakultasPilihanProdi
                      ? 'Pilih fakultas dulu'
                      : lookupState === 'found'
                        ? 'Biarkan kosong'
                        : 'Belum ada prodi'}
                  </option>
                  {prodiDi(fakultasPilihanProdi).map((item) => (
                    <option key={item.kode_prodi} value={item.kode_prodi}>
                      {item.nama}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <p className={own.lookup} aria-live="polite">
              {lookupState === 'loading' && 'Mencari data dosen...'}
              {lookupState === 'new' &&
                'NIDN/NIP belum terdaftar: dosen akan didaftarkan bersama skor ini.'}
              {lookupState === 'found' && lookup && (
                <>
                  Terdaftar: <b>{lookup.nama}</b> • {lookup.fakultas.nama} •{' '}
                  {lookup.prodi?.nama ?? 'prodi belum ada'} •{' '}
                  {lookup.skor.length} skor tersimpan
                  {lookup.skor.length > 0 && ' — klik tahun untuk mengubah:'}
                </>
              )}
              {lookupState === 'idle' &&
                'Isi NIDN/NIP lalu pindah kolom untuk mengecek data dosen.'}
            </p>

            {lookupState === 'found' && lookup && lookup.skor.length > 0 && (
              <div className={own.history}>
                {lookup.skor.map((skor) => (
                  <button
                    key={skor.id_skor}
                    type="button"
                    className={editingId === skor.id_skor ? own.on : ''}
                    aria-pressed={editingId === skor.id_skor}
                    onClick={() => editScore(lookup, skor.id_skor)}
                  >
                    {skor.tahun}: {skor.skor_final}
                  </button>
                ))}
                {editingId !== null && (
                  <button type="button" onClick={resetScoreForm}>
                    + Skor tahun baru
                  </button>
                )}
              </div>
            )}

            <div className={styles.field}>
              <label htmlFor="toefl-tahun">Tahun Tes</label>
              <input
                id="toefl-tahun"
                type="number"
                min={aturan?.tahun_min ?? 2000}
                max={aturan?.tahun_maks}
                value={tahun}
                onChange={(event) => setTahun(event.target.value)}
              />
            </div>
            {komponen.map((item) => (
              <div key={item.kode} className={styles.field}>
                <label htmlFor={`toefl-${item.kode}`}>
                  {item.nama} ({item.nilai_min}–{item.nilai_maks})
                </label>
                <input
                  id={`toefl-${item.kode}`}
                  type="number"
                  step={1}
                  min={item.nilai_min}
                  max={item.nilai_maks}
                  value={scores[item.kode]}
                  onChange={(event) =>
                    setScores((current) => ({
                      ...current,
                      [item.kode]: event.target.value,
                    }))
                  }
                />
              </div>
            ))}

            <div className={own.final}>
              <span>Skor Final</span>
              <b>{manualFinal ?? '—'}</b>
              {manualFinal !== null && (
                <span
                  className={`${own.status} ${
                    manualFinal >= batas ? own.ok : own.warn
                  }`}
                >
                  {manualFinal >= batas ? `≥ ${batas}` : `< ${batas}`}
                </span>
              )}
              <span className={styles.cap}>(L + S + R) × 10 ÷ 3</span>
            </div>

            <div className={styles.formActions}>
              <button
                type="button"
                className={styles.secondary}
                onClick={resetManual}
                disabled={isManualSaving}
              >
                Kosongkan
              </button>
              <button
                type="submit"
                className={styles.save}
                disabled={isManualSaving}
              >
                <ScoreIcon name="save" />
                {isManualSaving
                  ? 'Menyimpan...'
                  : editingId !== null
                    ? 'Perbarui Skor'
                    : 'Simpan Skor'}
              </button>
            </div>
          </form>
        </div>
      )}

      {activeTab === 'riwayat' && (
        <div
          className={`${styles.card} ${styles.prev}`}
          role="tabpanel"
          id="panel-riwayat"
          aria-labelledby="tab-riwayat"
        >
          <div className={styles.pvh}>
            <div className={styles.l}>
              <h3>Riwayat Impor TOEFL Dosen</h3>
              <span className={styles.chip}>{batches.length} Batch</span>
            </div>
            <button
              type="button"
              className={styles.dl}
              onClick={() => void loadBatches()}
              disabled={isHistoryLoading}
            >
              <ScoreIcon name="history" />
              {isHistoryLoading ? 'Memuat...' : 'Muat Ulang'}
            </button>
          </div>

          {messages}

          <div className={styles.tw}>
            <table className={styles.imp}>
              <thead>
                <tr>
                  <th>Batch</th>
                  <th>Waktu</th>
                  <th>Berkas</th>
                  <th className={styles.n}>Valid</th>
                  <th className={styles.n}>Ditolak</th>
                  <th className={styles.n}>Skor Aktif</th>
                  <th>Status</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {batches.length === 0 ? (
                  <tr>
                    <td colSpan={8}>
                      <span className={styles.reason}>
                        {isHistoryLoading
                          ? 'Memuat riwayat...'
                          : 'Belum ada riwayat impor TOEFL dosen.'}
                      </span>
                    </td>
                  </tr>
                ) : (
                  batches.map((batch) => (
                    <tr key={batch.id_batch}>
                      <td>#{batch.id_batch}</td>
                      <td>{formatDateTime(batch.waktu)}</td>
                      <td>{batch.nama_berkas}</td>
                      <td className={styles.n}>{batch.jumlah_valid}</td>
                      <td className={styles.n}>{batch.jumlah_ditolak}</td>
                      <td className={styles.n}>{batch.jumlah_skor}</td>
                      <td>
                        <span
                          className={`${styles.v} ${
                            batch.status === 'AKTIF' ? '' : styles.x
                          }`}
                        >
                          {batch.status === 'AKTIF' ? 'Aktif' : 'Dibatalkan'}
                        </span>
                      </td>
                      <td>
                        {batch.status === 'AKTIF' ? (
                          <button
                            type="button"
                            className={styles.del}
                            disabled={cancellingBatchId === batch.id_batch}
                            onClick={() => void handleCancelBatch(batch)}
                          >
                            <ScoreIcon name="delete" />
                            {cancellingBatchId === batch.id_batch
                              ? 'Membatalkan...'
                              : 'Batalkan'}
                          </button>
                        ) : (
                          <span className={styles.cap}>—</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </AppLayout>
  )
}

export default DosenPage
