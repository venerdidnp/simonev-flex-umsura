import { useEffect, useState } from 'react'
import type { ChangeEvent, DragEvent, FormEvent, ReactNode } from 'react'

import AppLayout from '../components/AppLayout'
import ScoreIcon from '../components/ScoreIcons'
import { ApiError, api, getErrorMessage } from '../services/api'
import type {
  ImportBatch,
  ReferenceData,
  TendikImportPreview,
  TendikItem,
  TendikListResponse,
  TendikStatus,
} from '../services/api'
import own from './DosenPage.module.css'
import styles from './InputScorePage.module.css'

type TabKey = 'daftar' | 'excel' | 'manual' | 'riwayat'

const PAGE_SIZE = 25

function currentYear(): string {
  return String(new Date().getFullYear())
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

function formatNilai(value: string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—'
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return value
  return parsed.toLocaleString('id-ID', { maximumFractionDigits: 2 })
}

function parseNilai(value: string): number | null {
  if (value.trim() === '') return null
  const parsed = Number(value.replace(',', '.'))
  return Number.isFinite(parsed) ? parsed : null
}

function StatusBadge({
  status,
  batas,
}: {
  status: TendikStatus
  batas: number
}) {
  const className =
    status === 'LULUS' ? own.ok : status === 'REMEDIAL' ? own.warn : ''
  const text =
    status === 'LULUS'
      ? `Lulus ≥ ${batas}`
      : status === 'REMEDIAL'
        ? 'Remedial'
        : 'Belum ikut'
  return <span className={`${own.status} ${className}`}>{text}</span>
}

function TendikPage() {
  const [activeTab, setActiveTab] = useState<TabKey>('daftar')
  const [references, setReferences] = useState<ReferenceData | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  // Daftar tendik
  const [query, setQuery] = useState('')
  const [unit, setUnit] = useState('')
  const [page, setPage] = useState(1)
  const [list, setList] = useState<TendikListResponse | null>(null)
  const [isListLoading, setIsListLoading] = useState(true)
  const [reloadKey, setReloadKey] = useState(0)

  // Impor Excel
  const [preview, setPreview] = useState<TendikImportPreview | null>(null)
  const [fileName, setFileName] = useState<string | null>(null)
  const [isDragOver, setIsDragOver] = useState(false)
  const [isUploading, setIsUploading] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [isCancelling, setIsCancelling] = useState(false)

  // Input manual
  const [nip, setNip] = useState('')
  const [lookup, setLookup] = useState<TendikItem | null>(null)
  const [lookupState, setLookupState] = useState<
    'idle' | 'loading' | 'found' | 'new'
  >('idle')
  const [nama, setNama] = useState('')
  const [namaUnit, setNamaUnit] = useState('')
  const [tahun, setTahun] = useState(currentYear)
  const [nilai, setNilai] = useState('')
  const [editingId, setEditingId] = useState<number | null>(null)
  const [isManualSaving, setIsManualSaving] = useState(false)

  // Riwayat impor
  const [batches, setBatches] = useState<ImportBatch[]>([])
  const [isHistoryLoading, setIsHistoryLoading] = useState(false)
  const [cancellingBatchId, setCancellingBatchId] = useState<number | null>(
    null,
  )

  const aturan = references?.tendik
  const batas = aturan?.batas_lulus ?? 75
  const pelatihan = aturan?.nama_pelatihan ?? 'Office Communication'
  const units = aturan?.unit_kerja ?? []
  const totalPages = list ? Math.max(1, Math.ceil(list.count / PAGE_SIZE)) : 1
  const previewValid = preview?.baris.filter((row) => row.valid).length ?? 0
  const previewBad = preview ? preview.baris.length - previewValid : 0
  const manualNilai = parseNilai(nilai)
  const isNewUnit =
    lookupState === 'new' &&
    namaUnit.trim() !== '' &&
    !units.some(
      (item) =>
        item.nama.toLowerCase().replace(/\s+/g, ' ') ===
        namaUnit.trim().toLowerCase().replace(/\s+/g, ' '),
    )

  const loadReferences = () => {
    api
      .getReferences()
      .then(setReferences)
      .catch((loadError: unknown) => setError(getErrorMessage(loadError)))
  }

  useEffect(loadReferences, [])

  useEffect(() => {
    let active = true
    const timer = window.setTimeout(() => {
      api
        .getTendikList({
          q: query.trim() || undefined,
          unit: unit || undefined,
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
  }, [query, unit, page, reloadKey])

  const reloadList = () => {
    setIsListLoading(true)
    setReloadKey((current) => current + 1)
    // Unit kerja baru bisa muncul dari impor/input manual.
    loadReferences()
  }

  const loadBatches = async () => {
    setIsHistoryLoading(true)
    try {
      const response = await api.getBatches('TENDIK')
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
    setNilai('')
    setTahun(currentYear())
  }

  const resetManual = () => {
    setNip('')
    setLookup(null)
    setLookupState('idle')
    setNama('')
    setNamaUnit('')
    resetScoreForm()
  }

  const checkNip = async (value: string) => {
    const cleaned = value.replace(/[\s.-]+/g, '')
    if (!/^\d{5,20}$/.test(cleaned)) {
      setLookup(null)
      setLookupState('idle')
      return
    }
    setLookupState('loading')
    try {
      setLookup(await api.getTendik(cleaned))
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

  const editScore = (tendik: TendikItem, idSkor: number) => {
    const skor = tendik.skor.find((item) => item.id_skor === idSkor)
    if (!skor) return
    setEditingId(skor.id_skor)
    setTahun(String(skor.tahun))
    setNilai(String(Number(skor.nilai)))
  }

  const openManualFor = (tendik: TendikItem) => {
    resetScoreForm()
    setNip(tendik.nip)
    setLookup(tendik)
    setLookupState('found')
    openTab('manual')
  }

  const handleManualSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    setNotice('')

    if (!nip.trim() || !tahun.trim() || manualNilai === null) {
      setError('NIP, tahun, dan nilai akhir wajib diisi.')
      return
    }
    if (lookupState === 'new' && (!nama.trim() || !namaUnit.trim())) {
      setError('Tendik belum terdaftar: isi nama dan unit kerja.')
      return
    }

    setIsManualSaving(true)
    try {
      const values = { tahun, nilai: nilai.replace(',', '.') }
      const response =
        editingId !== null
          ? await api.updateOfficeScore(editingId, values)
          : await api.createOfficeScore({
              nip,
              nama: lookupState === 'new' ? nama.trim() : undefined,
              unit: lookupState === 'new' ? namaUnit.trim() : undefined,
              ...values,
            })
      const saved = response.skor.find(
        (item) => item.id_skor === response.id_skor,
      )
      const extras: string[] = []
      if ('tendik_baru' in response && response.tendik_baru) {
        extras.push('Tendik baru didaftarkan.')
      }
      if ('unit_baru' in response && response.unit_baru) {
        extras.push(`Unit kerja "${response.unit.nama}" dibuat.`)
      }
      setNotice(
        [
          `Nilai ${pelatihan} ${response.nama} tahun ${saved?.tahun ?? tahun} ${
            editingId !== null ? 'diperbarui' : 'disimpan'
          }: ${formatNilai(saved?.nilai)}.`,
          ...extras,
        ].join(' '),
      )
      setLookup(response)
      setLookupState('found')
      resetScoreForm()
      reloadList()
    } catch (saveError: unknown) {
      if (
        saveError instanceof ApiError &&
        saveError.status === 409 &&
        typeof saveError.payload.id_skor === 'number'
      ) {
        setEditingId(saveError.payload.id_skor)
        setError(
          `${saveError.message} Tekan "Perbarui Nilai" untuk mengganti nilainya.`,
        )
        void checkNip(nip)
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
      const response = await api.previewTendikImport(file)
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
      const response = await api.confirmTendikImport(preview.token)
      const { ringkasan } = response
      setNotice(
        `${ringkasan.valid} nilai ${pelatihan} disimpan ke batch #${response.batch.id_batch}.` +
          (ringkasan.tendik_baru > 0
            ? ` ${ringkasan.tendik_baru} tendik baru didaftarkan.`
            : '') +
          (ringkasan.unit_baru > 0
            ? ` ${ringkasan.unit_baru} unit kerja baru dibuat.`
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
      await api.downloadTendikTemplate()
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
        `Batch #${batch.id_batch} dibatalkan. ${response.skor_dihapus} nilai dihapus.`,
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
      label: 'Daftar Tendik',
      icon: <span className={styles.ms}>groups</span>,
    },
    { key: 'excel', label: 'Impor Excel', icon: <ScoreIcon name="excel" /> },
    { key: 'manual', label: 'Input Manual', icon: <ScoreIcon name="manual" /> },
    { key: 'riwayat', label: 'Riwayat Impor', icon: <ScoreIcon name="history" /> },
  ]

  return (
    <AppLayout
      activeNav="tendik"
      label={`Data ${pelatihan} Tendik`}
      labelIcon={<ScoreIcon name="upload" />}
    >
      <div className={styles.tabs} role="tablist" aria-label="Data tendik">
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
                <label htmlFor="tendik-cari">Cari nama atau NIP</label>
                <input
                  id="tendik-cari"
                  type="search"
                  placeholder="mis. Siti atau 1980…"
                  value={query}
                  onChange={(event) => {
                    setIsListLoading(true)
                    setQuery(event.target.value)
                    setPage(1)
                  }}
                />
              </div>
              <div className={styles.field}>
                <label htmlFor="tendik-unit">Unit Kerja</label>
                <select
                  id="tendik-unit"
                  value={unit}
                  onChange={(event) => {
                    setIsListLoading(true)
                    setUnit(event.target.value)
                    setPage(1)
                  }}
                >
                  <option value="">Semua Unit</option>
                  {units.map((item) => (
                    <option key={item.id_unit} value={item.id_unit}>
                      {item.nama} ({item.jumlah_tendik})
                    </option>
                  ))}
                </select>
              </div>
              <span className={styles.cap}>
                Status memakai nilai tertinggi • lulus bila nilai ≥ {batas}
              </span>
            </div>

            <div className={styles.tw}>
              <table className={styles.imp}>
                <thead>
                  <tr>
                    <th>NIP</th>
                    <th>Nama</th>
                    <th>Unit Kerja</th>
                    <th className={styles.n}>Pelatihan</th>
                    <th className={styles.n}>Tahun</th>
                    <th className={styles.n}>Nilai Akhir</th>
                    <th>Status</th>
                    <th>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {!list || list.results.length === 0 ? (
                    <tr>
                      <td colSpan={8}>
                        <span className={styles.reason}>
                          {isListLoading
                            ? 'Memuat data tendik...'
                            : 'Belum ada tendik yang cocok. Tambahkan lewat Impor Excel atau Input Manual.'}
                        </span>
                      </td>
                    </tr>
                  ) : (
                    list.results.map((tendik) => (
                      <tr key={tendik.nip}>
                        <td>{tendik.nip}</td>
                        <td>{tendik.nama}</td>
                        <td>{tendik.unit.nama}</td>
                        <td className={styles.n}>{tendik.skor.length}</td>
                        <td className={styles.n}>
                          {tendik.terbaik?.tahun ?? '—'}
                        </td>
                        <td className={`${styles.n} ${styles.s5}`}>
                          {formatNilai(tendik.terbaik?.nilai)}
                        </td>
                        <td>
                          <StatusBadge status={tendik.status} batas={batas} />
                        </td>
                        <td>
                          <button
                            type="button"
                            className={own.linkBtn}
                            onClick={() => openManualFor(tendik)}
                          >
                            Tambah / Ubah Nilai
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
                  ? `${list.count} tendik • halaman ${page} dari ${totalPages}`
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
                <h2>Unggah Nilai {pelatihan} Tendik</h2>
                <p>
                  Kolom: NIP, Nama, Unit Kerja, Tahun, Nilai (0–100). Tendik
                  dan unit kerja baru dibuat saat impor dikonfirmasi.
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
                  <h3>Pratinjau Impor {pelatihan}</h3>
                  <span className={styles.chip}>{preview.baris.length} Baris</span>
                </div>
                <div className={styles.r}>
                  <span className={`${styles.cnt} ${styles.ok}`}>
                    {previewValid} Valid
                  </span>
                  <span className={`${styles.cnt} ${styles.bad}`}>
                    {previewBad} Bermasalah
                  </span>
                  {preview.ringkasan.tendik_baru > 0 && (
                    <span className={`${styles.cnt} ${styles.baru}`}>
                      {preview.ringkasan.tendik_baru} Tendik Baru
                    </span>
                  )}
                  {preview.ringkasan.unit_baru > 0 && (
                    <span className={`${styles.cnt} ${styles.baru}`}>
                      {preview.ringkasan.unit_baru} Unit Baru
                    </span>
                  )}
                </div>
              </div>

              <div className={styles.tw}>
                <table className={styles.imp}>
                  <thead>
                    <tr>
                      <th>Baris</th>
                      <th>NIP</th>
                      <th>Nama</th>
                      <th>Unit Kerja</th>
                      <th className={styles.n}>Tahun</th>
                      <th className={styles.n}>Nilai</th>
                      <th>Status</th>
                      <th>Keterangan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.baris.map((row) => (
                      <tr
                        key={`${row.baris}-${row.nip}`}
                        className={row.valid ? undefined : styles.err}
                      >
                        <td>{row.baris}</td>
                        <td>{row.nip || '—'}</td>
                        <td>{row.nama || '—'}</td>
                        <td>{row.unit || '—'}</td>
                        <td className={styles.n}>{row.tahun ?? '—'}</td>
                        <td className={`${styles.n} ${styles.s5}`}>
                          {formatNilai(row.nilai)}
                        </td>
                        <td>
                          <span className={`${styles.v} ${row.valid ? '' : styles.x}`}>
                            <span className={styles.ms}>
                              {row.valid ? 'check_circle' : 'cancel'}
                            </span>
                            {row.status}
                          </span>
                          {row.valid && row.tendik_baru && (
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
                  Belum ada pratinjau. Unduh template, isi nilai {pelatihan}{' '}
                  tendik, lalu unggah berkas .xlsx.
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
            <h2>Input Nilai {pelatihan} Manual</h2>
            <p>
              Satu nilai per tendik per tahun. Nilai remedial dicatat pada
              tahun berikutnya; status memakai nilai tertinggi.
            </p>
          </div>

          {messages}

          <form className={styles.formGrid} onSubmit={handleManualSubmit}>
            <div className={styles.field}>
              <label htmlFor="office-nip">NIP</label>
              <input
                id="office-nip"
                type="text"
                inputMode="numeric"
                maxLength={30}
                placeholder="5–20 digit"
                value={nip}
                onChange={(event) => {
                  setNip(event.target.value)
                  setLookup(null)
                  setLookupState('idle')
                  resetScoreForm()
                }}
                onBlur={() => void checkNip(nip)}
              />
            </div>

            {lookupState === 'new' && (
              <>
                <div className={styles.field}>
                  <label htmlFor="office-nama">Nama Tendik (baru)</label>
                  <input
                    id="office-nama"
                    type="text"
                    maxLength={100}
                    value={nama}
                    onChange={(event) => setNama(event.target.value)}
                  />
                </div>
                <div className={styles.field}>
                  <label htmlFor="office-unit">
                    Unit Kerja{isNewUnit ? ' (unit baru)' : ''}
                  </label>
                  <input
                    id="office-unit"
                    type="text"
                    maxLength={100}
                    list="office-unit-list"
                    placeholder="Pilih atau ketik nama unit"
                    value={namaUnit}
                    onChange={(event) => setNamaUnit(event.target.value)}
                  />
                  <datalist id="office-unit-list">
                    {units.map((item) => (
                      <option key={item.id_unit} value={item.nama} />
                    ))}
                  </datalist>
                </div>
              </>
            )}

            <p className={own.lookup} aria-live="polite">
              {lookupState === 'loading' && 'Mencari data tendik...'}
              {lookupState === 'new' &&
                (isNewUnit
                  ? `NIP belum terdaftar. Unit "${namaUnit.trim()}" belum ada dan akan dibuat — pastikan tidak salah ketik.`
                  : 'NIP belum terdaftar: tendik akan didaftarkan bersama nilai ini.')}
              {lookupState === 'found' && lookup && (
                <>
                  Terdaftar: <b>{lookup.nama}</b> • {lookup.unit.nama} •{' '}
                  {lookup.skor.length} nilai tersimpan
                  {lookup.skor.length > 0 && ' — klik tahun untuk mengubah:'}
                </>
              )}
              {lookupState === 'idle' &&
                'Isi NIP lalu pindah kolom untuk mengecek data tendik.'}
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
                    {skor.tahun}: {formatNilai(skor.nilai)}
                  </button>
                ))}
                {editingId !== null && (
                  <button type="button" onClick={resetScoreForm}>
                    + Nilai tahun baru
                  </button>
                )}
              </div>
            )}

            <div className={styles.field}>
              <label htmlFor="office-tahun">Tahun Pelatihan</label>
              <input
                id="office-tahun"
                type="number"
                min={aturan?.tahun_min ?? 2000}
                max={aturan?.tahun_maks}
                value={tahun}
                onChange={(event) => setTahun(event.target.value)}
              />
            </div>
            <div className={styles.field}>
              <label htmlFor="office-nilai">Nilai Akhir (0–100)</label>
              <input
                id="office-nilai"
                type="number"
                step="0.01"
                min={0}
                max={100}
                value={nilai}
                onChange={(event) => setNilai(event.target.value)}
              />
            </div>
            <div className={own.final}>
              <span>Status</span>
              {manualNilai === null ? (
                <b>—</b>
              ) : (
                <span
                  className={`${own.status} ${
                    manualNilai >= batas ? own.ok : own.warn
                  }`}
                >
                  {manualNilai >= batas ? `Lulus (≥ ${batas})` : `Remedial (< ${batas})`}
                </span>
              )}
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
                    ? 'Perbarui Nilai'
                    : 'Simpan Nilai'}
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
              <h3>Riwayat Impor {pelatihan}</h3>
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
                  <th className={styles.n}>Nilai Aktif</th>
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
                          : `Belum ada riwayat impor ${pelatihan}.`}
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

export default TendikPage
