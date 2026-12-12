import { useEffect, useState } from 'react'
import type { ChangeEvent, DragEvent, FormEvent } from 'react'

import AppLayout from '../components/AppLayout'
import ImporGabunganPreview from '../components/ImporGabunganPreview'
import ScoreIcon from '../components/ScoreIcons'
import {
  ApiError,
  JALUR_LABEL,
  api,
  getErrorMessage,
} from '../services/api'
import type {
  ImporGabunganPreview as GabunganPreview,
  ImportBatch,
  ImportPreview,
  Jalur,
  JenisTes,
  ReferenceData,
} from '../services/api'
import styles from './InputScorePage.module.css'

type TabKey = 'excel' | 'manual' | 'riwayat'
type ImportMode = 'gabungan' | 'per_tes'

const IMPORT_MODES: { key: ImportMode; label: string }[] = [
  { key: 'gabungan', label: 'Gabungan S1–S5 (satu file)' },
  { key: 'per_tes', label: 'Per jenis tes' },
]

function formatDateTime(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}

/** Pilihan jenis tes, dikelompokkan per jalur (Non-FAI / FAI). */
function JenisTesOptions({ jenisTes }: { jenisTes: JenisTes[] | undefined }) {
  const jalurList: Jalur[] = ['NON_FAI', 'FAI']
  return (
    <>
      {jalurList.map((jalur) => {
        const items = (jenisTes ?? []).filter((jenis) => jenis.jalur === jalur)
        if (items.length === 0) return null
        return (
          <optgroup key={jalur} label={JALUR_LABEL[jalur]}>
            {items.map((jenis) => (
              <option key={jenis.kode_tes} value={jenis.kode_tes}>
                {jenis.nama} (S{jenis.semester})
              </option>
            ))}
          </optgroup>
        )
      })}
    </>
  )
}

function attemptLabel(percobaan: number | undefined): string {
  return percobaan && percobaan > 1 ? ` (Tes ke-${percobaan})` : ''
}

/** Pilihan tes ke-1 / tes ke-2 untuk tes kelulusan (S5). */
function AttemptPicker({
  name,
  value,
  batasLulus,
  onChange,
}: {
  name: string
  value: number
  batasLulus: string
  onChange: (value: number) => void
}) {
  return (
    <fieldset className={styles.attempt}>
      <legend>Percobaan</legend>
      <div className={styles.attemptOptions}>
        {[1, 2].map((item) => (
          <label
            key={item}
            className={value === item ? styles.attemptOn : ''}
          >
            <input
              type="radio"
              name={name}
              value={item}
              checked={value === item}
              onChange={() => onChange(item)}
            />
            {item === 1 ? 'Tes ke-1' : 'Tes ke-2 (ulang)'}
          </label>
        ))}
      </div>
      <span className={styles.cap}>
        {value === 2
          ? `Hanya untuk mahasiswa dengan tes ke-1 di bawah ${batasLulus}. Kesempatan terakhir; nilai tertinggi yang dipakai.`
          : `Tes ke-1 di bawah ${batasLulus} boleh diulang satu kali.`}
      </span>
    </fieldset>
  )
}

function InputScorePage() {
  const [activeTab, setActiveTab] = useState<TabKey>('excel')
  const [references, setReferences] = useState<ReferenceData | null>(null)
  const [mode, setMode] = useState<ImportMode>('gabungan')
  const [gabPreview, setGabPreview] = useState<GabunganPreview | null>(null)
  const [kodeTes, setKodeTes] = useState('')
  const [percobaan, setPercobaan] = useState(1)
  const [fileName, setFileName] = useState<string | null>(null)
  const [preview, setPreview] = useState<ImportPreview | null>(null)
  const [isDragOver, setIsDragOver] = useState(false)
  const [isUploading, setIsUploading] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [isCancelling, setIsCancelling] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [batches, setBatches] = useState<ImportBatch[]>([])
  const [isHistoryLoading, setIsHistoryLoading] = useState(false)
  const [historyError, setHistoryError] = useState('')
  const [cancellingBatchId, setCancellingBatchId] = useState<number | null>(
    null,
  )
  const [manualNim, setManualNim] = useState('')
  const [manualKodeTes, setManualKodeTes] = useState('')
  const [manualPercobaan, setManualPercobaan] = useState(1)
  const [manualNilai, setManualNilai] = useState('')
  const [isManualSaving, setIsManualSaving] = useState(false)

  useEffect(() => {
    api
      .getReferences()
      .then((response) => {
        setReferences(response)
        setKodeTes((current) => current || response.jenis_tes[0]?.kode_tes || '')
        setManualKodeTes(
          (current) => current || response.jenis_tes[0]?.kode_tes || '',
        )
      })
      .catch((loadError: unknown) => {
        setError(getErrorMessage(loadError))
      })
  }, [])

  const loadBatches = async () => {
    setIsHistoryLoading(true)
    setHistoryError('')

    try {
      const response = await api.getBatches()
      setBatches(response.results)
    } catch (loadError: unknown) {
      setHistoryError(getErrorMessage(loadError))
    } finally {
      setIsHistoryLoading(false)
    }
  }

  const openTab = (tab: TabKey) => {
    setActiveTab(tab)
    if (tab === 'riwayat') {
      void loadBatches()
    }
  }

  const selectedJenis =
    references?.jenis_tes.find((item) => item.kode_tes === kodeTes) ?? null
  const importPercobaan = selectedJenis?.bisa_diulang ? percobaan : 1
  const badCount = preview?.baris.filter((row) => !row.valid).length ?? 0
  const validCount = preview?.baris.filter((row) => row.valid).length ?? 0
  const newStudentCount =
    preview?.baris.filter((row) => row.valid && row.mahasiswa_baru).length ??
    0
  const canSave = Boolean(preview && validCount > 0 && !isSaving)

  const handleFile = async (file: File | undefined) => {
    if (!file) return

    const isExcel = /\.xlsx$/i.test(file.name)
    const isWithinLimit = file.size <= 5 * 1024 * 1024

    if (!isExcel || !isWithinLimit) {
      setError('File harus berformat .xlsx dengan ukuran maksimal 5 MB.')
      return
    }

    if (mode === 'per_tes' && !kodeTes) {
      setError('Pilih jenis tes sebelum mengunggah berkas.')
      return
    }

    setFileName(file.name)
    setPreview(null)
    setGabPreview(null)
    setError('')
    setNotice('')
    setIsUploading(true)

    try {
      if (mode === 'gabungan') {
        const response = await api.previewImportGabungan(file)
        setGabPreview(response)
        setFileName(response.nama_berkas)
        return
      }
      const response = await api.previewImport(file, kodeTes, importPercobaan)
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

  const handleDragEnter = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault()
    setIsDragOver(true)
  }

  const handleDragOver = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault()
    setIsDragOver(true)
  }

  const handleDragLeave = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault()
    setIsDragOver(false)
  }

  const handleDrop = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault()
    setIsDragOver(false)
    void handleFile(event.dataTransfer.files?.[0])
  }

  const handleKodeTesChange = (value: string) => {
    setKodeTes(value)
    setPercobaan(1)
    setPreview(null)
    setFileName(null)
    setNotice('')
    setError('')
  }

  const handleModeChange = (value: ImportMode) => {
    setMode(value)
    setPreview(null)
    setGabPreview(null)
    setFileName(null)
    setNotice('')
    setError('')
  }

  const handleSaveGabungan = async (terapkan: string[]) => {
    if (!gabPreview) return

    setIsSaving(true)
    setError('')
    setNotice('')

    try {
      const response = await api.confirmImportGabungan(
        gabPreview.token,
        terapkan,
      )
      const { disimpan, diubah, mahasiswa_baru: baru } = response.ringkasan
      const parts = [
        baru > 0 ? `${baru} mahasiswa baru didaftarkan` : '',
        disimpan > 0 ? `${disimpan} nilai baru disimpan` : '',
        diubah > 0 ? `${diubah} nilai diubah` : '',
      ].filter(Boolean)
      setNotice(`Batch #${response.batch.id_batch}: ${parts.join(', ')}.`)
      setGabPreview(null)
      setFileName(null)
      await loadBatches()
    } catch (saveError: unknown) {
      setError(getErrorMessage(saveError))
    } finally {
      setIsSaving(false)
    }
  }

  const handleCancelGabungan = async () => {
    if (!gabPreview) return

    setIsCancelling(true)
    setError('')
    setNotice('')

    try {
      await api.cancelPreview(gabPreview.token)
      setNotice('Pratinjau impor dibatalkan.')
      setGabPreview(null)
      setFileName(null)
    } catch (cancelError: unknown) {
      setError(getErrorMessage(cancelError))
    } finally {
      setIsCancelling(false)
    }
  }

  const handleRemoveInvalid = () => {
    setPreview((current) => {
      if (!current) return current
      const validRows = current.baris.filter((row) => row.valid)
      return {
        ...current,
        baris: validRows,
        ringkasan: {
          ...current.ringkasan,
          total: validRows.length,
          valid: validRows.length,
          ditolak: 0,
        },
        valid: validRows.length,
        ditolak: 0,
      }
    })
  }

  const handleSave = async () => {
    if (!preview || !canSave) return

    setIsSaving(true)
    setError('')
    setNotice('')

    try {
      const response = await api.confirmImport(preview.token)
      const newStudents = response.ringkasan.mahasiswa_baru
      setNotice(
        `${response.ringkasan.valid} baris valid berhasil disimpan ke batch #${response.batch.id_batch}.` +
          (newStudents > 0
            ? ` ${newStudents} mahasiswa baru didaftarkan otomatis.`
            : ''),
      )
      setPreview(null)
      setFileName(null)
      await loadBatches()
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
    setNotice('')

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
    if (mode === 'gabungan') {
      setError('')
      try {
        await api.downloadTemplateGabungan()
      } catch (downloadError: unknown) {
        setError(getErrorMessage(downloadError))
      }
      return
    }
    if (!kodeTes) {
      setError('Pilih jenis tes sebelum mengunduh template.')
      return
    }

    setError('')
    try {
      await api.downloadTemplate(kodeTes)
    } catch (downloadError: unknown) {
      setError(getErrorMessage(downloadError))
    }
  }

  const handleManualSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    setNotice('')

    const nim = manualNim.trim()
    const nilai = manualNilai.trim()

    if (!nim || !manualKodeTes || !nilai) {
      setError('NIM, jenis tes, dan nilai wajib diisi.')
      return
    }

    setIsManualSaving(true)
    try {
      const response = await api.createScore({
        nim,
        kode_tes: manualKodeTes,
        nilai,
        percobaan: manualAttempt,
      })
      setNotice(
        `Skor ${response.kode_tes}${attemptLabel(response.percobaan)} untuk ${response.nim} berhasil disimpan.${
          response.percobaan > 1 && !response.dipakai
            ? ' Nilai tes ke-1 lebih tinggi, jadi tetap nilai tes ke-1 yang dipakai.'
            : ''
        }`,
      )
      setManualNim('')
      setManualNilai('')
    } catch (saveError: unknown) {
      if (saveError instanceof ApiError && saveError.status === 409) {
        try {
          const profile = await api.getStudent(nim)
          const existing = profile.semester
            .find((score) => score.kode_tes === manualKodeTes)
            ?.percobaan?.find((item) => item.percobaan === manualAttempt)

          if (existing === undefined) {
            throw saveError
          }

          const updated = await api.updateScore(existing.id_skor, { nilai })
          setNotice(
            `Skor ${updated.kode_tes}${attemptLabel(updated.percobaan)} untuk ${updated.nim} sudah ada dan berhasil diperbarui.`,
          )
          setManualNim('')
          setManualNilai('')
          return
        } catch (updateError: unknown) {
          setError(getErrorMessage(updateError))
          return
        }
      }

      setError(getErrorMessage(saveError))
    } finally {
      setIsManualSaving(false)
    }
  }

  const handleCancelBatch = async (batch: ImportBatch) => {
    setCancellingBatchId(batch.id_batch)
    setHistoryError('')
    setNotice('')

    try {
      const response = await api.cancelBatch(batch.id_batch)
      const restored = response.nilai_dikembalikan ?? 0
      const skipped = response.perubahan_dilewati ?? 0
      const removed = response.mahasiswa_dihapus ?? 0
      setNotice(
        `Batch #${batch.id_batch} dibatalkan. ${response.skor_dihapus} skor dihapus` +
          (restored > 0 ? `, ${restored} nilai dikembalikan ke nilai lama` : '') +
          (removed > 0 ? `, ${removed} mahasiswa yang didaftarkan batch ini dihapus` : '') +
          '.' +
          (skipped > 0
            ? ` ${skipped} nilai tidak dikembalikan karena sudah diubah lagi setelah impor.`
            : ''),
      )
      await loadBatches()
    } catch (cancelError: unknown) {
      setHistoryError(getErrorMessage(cancelError))
    } finally {
      setCancellingBatchId(null)
    }
  }

  const manualJenis =
    references?.jenis_tes.find(
      (item) => item.kode_tes === manualKodeTes,
    ) ?? null
  const manualAttempt = manualJenis?.bisa_diulang ? manualPercobaan : 1

  return (
    <AppLayout
      activeNav="input"
      label="Input & Impor Skor Mahasiswa"
      labelIcon={<ScoreIcon name="upload" />}
    >
      <div className={styles.tabs} role="tablist" aria-label="Metode input skor">
        <button
          type="button"
          role="tab"
          id="tab-excel"
          aria-selected={activeTab === 'excel'}
          aria-controls="panel-excel"
          className={`${styles.tab} ${
            activeTab === 'excel' ? styles.on : ''
          }`}
          onClick={() => openTab('excel')}
        >
          <ScoreIcon name="excel" />
          Impor Excel
        </button>
        <button
          type="button"
          role="tab"
          id="tab-manual"
          aria-selected={activeTab === 'manual'}
          aria-controls="panel-manual"
          className={`${styles.tab} ${
            activeTab === 'manual' ? styles.on : ''
          }`}
          onClick={() => openTab('manual')}
        >
          <ScoreIcon name="manual" />
          Input Manual
        </button>
        <button
          type="button"
          role="tab"
          id="tab-riwayat"
          aria-selected={activeTab === 'riwayat'}
          aria-controls="panel-riwayat"
          className={`${styles.tab} ${
            activeTab === 'riwayat' ? styles.on : ''
          }`}
          onClick={() => openTab('riwayat')}
        >
          <ScoreIcon name="history" />
          Riwayat Impor
        </button>
      </div>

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
                <h2>Unggah File Skor Program FLEX</h2>
                <p>
                  {mode === 'gabungan'
                    ? 'Unggah satu file berisi kolom S1–S5. File yang sama boleh diunggah ulang tiap semester: nilai baru disimpan, nilai yang sama dilewati, dan nilai yang berbeda ditandai kuning.'
                    : 'Pilih jenis tes, unduh template, lalu unggah file .xlsx untuk divalidasi sebelum disimpan.'}
                </p>
              </div>
              <button type="button" className={styles.dl} onClick={handleTemplate}>
                <ScoreIcon name="template" />
                Unduh Template (.xlsx)
              </button>
            </div>

            <div className={styles.config}>
              <fieldset className={styles.attempt}>
                <legend>Mode Impor</legend>
                <div className={styles.attemptOptions}>
                  {IMPORT_MODES.map((item) => (
                    <label
                      key={item.key}
                      className={mode === item.key ? styles.attemptOn : ''}
                    >
                      <input
                        type="radio"
                        name="import-mode"
                        value={item.key}
                        checked={mode === item.key}
                        onChange={() => handleModeChange(item.key)}
                      />
                      {item.label}
                    </label>
                  ))}
                </div>
              </fieldset>
              {mode === 'gabungan' ? (
                <span className={`${styles.cap} ${styles.modeHint}`}>
                  Judul kolom: S1–S5 (atau nama tes, mis. Mapping, TOEIC
                  Pembelajaran) dan “S5 Tes 2” untuk tes ulang. Boleh hanya
                  sebagian kolom, mis. S4 saja. Kolom diterjemahkan sesuai
                  jalur mahasiswa (Non-FAI / FAI). Untuk mendaftarkan
                  mahasiswa dulu, cukup isi NIM dan Nama.
                </span>
              ) : (
                <>
                  <div className={styles.field}>
                    <label htmlFor="import-jenis-tes">Jenis Tes</label>
                    <select
                      id="import-jenis-tes"
                      value={kodeTes}
                      onChange={(event) => handleKodeTesChange(event.target.value)}
                    >
                      <option value="">Pilih jenis tes</option>
                      <JenisTesOptions jenisTes={references?.jenis_tes} />
                    </select>
                  </div>
                  <span className={styles.cap}>
                    {selectedJenis
                      ? `Rentang nilai ${selectedJenis.nilai_min}–${selectedJenis.nilai_maks} • khusus mahasiswa ${JALUR_LABEL[selectedJenis.jalur]}`
                      : 'Jenis tes menentukan validasi nilai.'}
                  </span>
                  {selectedJenis?.bisa_diulang && (
                    <AttemptPicker
                      name="import-percobaan"
                      value={percobaan}
                      batasLulus={selectedJenis.batas_lulus ?? ''}
                      onChange={(value) => {
                        setPercobaan(value)
                        setPreview(null)
                        setFileName(null)
                      }}
                    />
                  )}
                </>
              )}
            </div>

            <label
              className={`${styles.drop} ${
                isDragOver ? styles.over : ''
              }`}
              onDragEnter={handleDragEnter}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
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

          {preview && (
            <>
              {badCount > 0 && (
                <div className={styles.alert} role="alert">
                  <div className={styles.am}>
                    <span className={styles.ms}>error</span>
                    <span>
                      {badCount} dari {preview.baris.length} baris memiliki
                      kesalahan data. Hanya baris valid yang akan disimpan.
                    </span>
                  </div>
                  <button
                    type="button"
                    className={styles.del}
                    onClick={handleRemoveInvalid}
                  >
                    <ScoreIcon name="delete" />
                    Hapus Baris Bermasalah
                  </button>
                </div>
              )}

              <section className={`${styles.card} ${styles.prev}`}>
                <div className={styles.pvh}>
                  <div className={styles.l}>
                    <h3>Pratinjau Data Impor</h3>
                    <span className={styles.chip}>
                      {preview.baris.length} Baris
                    </span>
                    <span className={styles.chip}>
                      {preview.jenis_tes}
                      {attemptLabel(preview.percobaan)}
                    </span>
                  </div>
                  <div className={styles.r}>
                    <span className={`${styles.cnt} ${styles.ok}`}>
                      {validCount} Valid
                    </span>
                    <span className={`${styles.cnt} ${styles.bad}`}>
                      {badCount} Bermasalah
                    </span>
                    {newStudentCount > 0 && (
                      <span className={`${styles.cnt} ${styles.baru}`}>
                        {newStudentCount} Mahasiswa Baru
                      </span>
                    )}
                  </div>
                </div>

                <div className={styles.tw}>
                  <table className={styles.imp}>
                    <thead>
                      <tr>
                        <th>Baris</th>
                        <th>NIM</th>
                        <th>Nama</th>
                        <th className={styles.n}>
                          Nilai {selectedJenis?.nama ?? preview.kode_tes}
                        </th>
                        <th>Status</th>
                        <th>Keterangan</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.baris.map((row) => (
                        <tr
                          key={`${row.baris}-${row.nim}`}
                          className={row.valid ? undefined : styles.err}
                        >
                          <td>{row.baris}</td>
                          <td>{row.nim || '—'}</td>
                          <td>{row.nama || '—'}</td>
                          <td className={`${styles.n} ${styles.s5}`}>
                            {row.nilai ?? '—'}
                          </td>
                          <td>
                            <span
                              className={`${styles.v} ${
                                row.valid ? '' : styles.x
                              }`}
                            >
                              <span className={styles.ms}>
                                {row.valid ? 'check_circle' : 'cancel'}
                              </span>
                              {row.status}
                            </span>
                            {row.valid && row.mahasiswa_baru && (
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
                    Data valid tersimpan setelah dikonfirmasi.
                  </span>
                  <div className={styles.footActions}>
                    <button
                      type="button"
                      className={styles.secondary}
                      disabled={isCancelling || isSaving}
                      onClick={handleCancelPreview}
                    >
                      {isCancelling ? 'Membatalkan...' : 'Batalkan Pratinjau'}
                    </button>
                    <button
                      type="button"
                      className={styles.save}
                      disabled={!canSave}
                      onClick={handleSave}
                    >
                      <ScoreIcon name="save" />
                      {isSaving ? 'Menyimpan...' : 'Simpan Baris Valid'}
                    </button>
                  </div>
                </div>
              </section>
            </>
          )}

          {gabPreview && (
            <ImporGabunganPreview
              key={gabPreview.token}
              preview={gabPreview}
              isSaving={isSaving}
              isCancelling={isCancelling}
              onSave={(terapkan) => void handleSaveGabungan(terapkan)}
              onCancel={() => void handleCancelGabungan()}
            />
          )}

          {!preview && !gabPreview && !isUploading && (
            <section className={`${styles.card} ${styles.prev}`}>
              <div className={styles.ph}>
                {mode === 'gabungan'
                  ? 'Belum ada pratinjau. Unggah file .xlsx berisi kolom S1–S5 untuk memulai validasi.'
                  : 'Belum ada pratinjau. Pilih jenis tes dan unggah berkas .xlsx untuk memulai validasi.'}
              </div>
            </section>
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
            <h2>Input Skor Manual</h2>
            <p>
              Tambahkan skor satu mahasiswa. Jika kombinasi NIM dan jenis tes
              sudah ada, nilai skor tersebut akan diperbarui.
            </p>
          </div>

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

          <form className={styles.formGrid} onSubmit={handleManualSubmit}>
            <div className={styles.field}>
              <label htmlFor="manual-nim">NIM Mahasiswa</label>
              <input
                id="manual-nim"
                type="text"
                inputMode="numeric"
                maxLength={11}
                placeholder="00000000001"
                value={manualNim}
                onChange={(event) => setManualNim(event.target.value)}
              />
            </div>
            <div className={styles.field}>
              <label htmlFor="manual-jenis-tes">Jenis Tes</label>
              <select
                id="manual-jenis-tes"
                value={manualKodeTes}
                onChange={(event) => {
                  setManualKodeTes(event.target.value)
                  setManualPercobaan(1)
                }}
              >
                <option value="">Pilih jenis tes</option>
                <JenisTesOptions jenisTes={references?.jenis_tes} />
              </select>
            </div>
            <div className={styles.field}>
              <label htmlFor="manual-nilai">Nilai</label>
              <input
                id="manual-nilai"
                type="number"
                step="any"
                min={manualJenis?.nilai_min}
                max={manualJenis?.nilai_maks}
                placeholder={
                  manualJenis
                    ? `${manualJenis.nilai_min}–${manualJenis.nilai_maks}`
                    : 'Pilih jenis tes'
                }
                value={manualNilai}
                onChange={(event) => setManualNilai(event.target.value)}
              />
            </div>
            {manualJenis?.bisa_diulang && (
              <AttemptPicker
                name="manual-percobaan"
                value={manualPercobaan}
                batasLulus={manualJenis.batas_lulus ?? ''}
                onChange={setManualPercobaan}
              />
            )}
            <div className={styles.formActions}>
              <button
                type="submit"
                className={styles.save}
                disabled={isManualSaving}
              >
                <ScoreIcon name="save" />
                {isManualSaving ? 'Menyimpan...' : 'Simpan Skor'}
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
              <h3>Riwayat Impor</h3>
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

          {historyError && (
            <div className={styles.alert} role="alert">
              <div className={styles.am}>
                <span className={styles.ms}>error</span>
                <span>{historyError}</span>
              </div>
            </div>
          )}

          <div className={styles.tw}>
            <table className={styles.imp}>
              <thead>
                <tr>
                  <th>Batch</th>
                  <th>Waktu</th>
                  <th>Berkas</th>
                  <th>Jenis Tes</th>
                  <th className={styles.n}>Valid</th>
                  <th className={styles.n}>Ditolak</th>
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
                          : 'Belum ada riwayat impor.'}
                      </span>
                    </td>
                  </tr>
                ) : (
                  batches.map((batch) => (
                    <tr key={batch.id_batch}>
                      <td>#{batch.id_batch}</td>
                      <td>{formatDateTime(batch.waktu)}</td>
                      <td>{batch.nama_berkas}</td>
                      <td>
                        {batch.jenis_tes}
                        {attemptLabel(batch.percobaan)}
                        {(batch.jumlah_mahasiswa_baru ?? 0) > 0 && (
                          <span className={styles.reason}>
                            {' '}• {batch.jumlah_mahasiswa_baru} mhs baru
                          </span>
                        )}
                      </td>
                      <td className={styles.n}>{batch.jumlah_valid}</td>
                      <td className={styles.n}>{batch.jumlah_ditolak}</td>
                      <td>
                        <span
                          className={`${styles.v} ${
                            batch.status === 'AKTIF' ? '' : styles.x
                          }`}
                        >
                          {batch.status === 'AKTIF'
                            ? 'Aktif'
                            : 'Dibatalkan'}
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

export default InputScorePage
