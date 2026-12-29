import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent, DragEvent, FormEvent } from 'react'

import AppLayout from '../components/AppLayout'
import TanggalInput from '../components/TanggalInput'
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
  StudentInfo,
} from '../services/api'
import {
  PERIODE_S5_DEFAULT,
  labelSemester,
  namaDenganLabel,
  peringatanSemester,
  semesterPada,
  todayIso,
} from '../services/periodeS5'
import { labelMulai, minimalUntukNim } from '../services/aturanAngkatan'
import { TAMPILKAN_IMPOR_PER_TES } from '../fitur'
import styles from './InputScorePage.module.css'

// NIM 11 digit; FKG 12 digit (kode fakultas 3 digit, mis. 202511090020).
const NIM_POLA = /^\d{11,12}$/

type TabKey = 'excel' | 'manual' | 'riwayat'
type ImportMode = 'gabungan' | 'per_tes'

/** Label singkat pilihan kolom Total: Non-FAI (TOEIC) / FAI (TOAFL). */
const LABEL_KEGIATAN_TOTAL: Record<number, string> = {
  1: 'Mapping TOEIC / TOAFL',
  2: 'MKU Inggris / Arab',
  3: 'Conversation Inggris / Arab',
  4: 'Pembelajaran TOEIC / TOAFL',
  5: 'TOEIC / TOAFL',
}

const IMPORT_MODES: { key: ImportMode; label: string }[] = [
  { key: 'gabungan', label: 'Laporan Pusat Bahasa (kolom Total)' },
  { key: 'per_tes', label: 'Per jenis tes' },
]

function semesterLabel(semester: number | null | undefined): string {
  return semester ? ` (tes di semester ${semester})` : ''
}

/** Rentang skor satu bagian (Listening / Reading) tes berskala TOEIC. */
const KOMPONEN_MIN = 0
const KOMPONEN_MAKS = 495

/** Skor satu bagian sebagai bilangan bulat dalam rentang, atau null. */
function komponenSah(value: string): number | null {
  const text = value.trim()
  if (!/^\d+$/.test(text)) return null
  const angka = Number(text)
  return angka >= KOMPONEN_MIN && angka <= KOMPONEN_MAKS ? angka : null
}

/** ' = 640 (L 300 + R 340)' untuk pesan berhasil; '' tanpa komponen. */
function labelNilaiKomponen(skor: {
  nilai: string
  listening?: number | null
  reading?: number | null
}): string {
  if (skor.listening == null || skor.reading == null) return ''
  return ` = ${Number(skor.nilai)} (L ${skor.listening} + R ${skor.reading})`
}

/** Isian tanggal Public Test untuk impor (berlaku untuk nilai baru di file). */
function TanggalTesField({
  id,
  value,
  onChange,
  hint,
}: {
  id: string
  value: string
  onChange: (value: string) => void
  hint: string
}) {
  return (
    <div className={`${styles.field} ${styles.dateField}`}>
      <label htmlFor={id}>Tanggal Public Test</label>
      <TanggalInput
        id={id}
        max={todayIso()}
        value={value}
        aria-describedby={`${id}-hint`}
        onChange={onChange}
      />
      <span id={`${id}-hint`} className={styles.cap}>
        {hint}
      </span>
    </div>
  )
}

/** Ringkasan tanggal Public Test di atas pratinjau impor. */
function TanggalBanner({
  tanpaTanggal,
  peringatan,
}: {
  tanpaTanggal: number
  peringatan: number
}) {
  if (tanpaTanggal === 0 && peringatan === 0) return null
  return (
    <div className={styles.warnBox} role="status">
      <span className={styles.ms}>event</span>
      <span>
        {tanpaTanggal > 0 &&
          `${tanpaTanggal} nilai Public Test baru belum punya tanggal tes, jadi semester tesnya tidak tercatat. Isi Tanggal Public Test lalu unggah ulang jika perlu. `}
        {peringatan > 0 &&
          `${peringatan} nilai Public Test diambil sebelum semester 5 (ditandai kuning); tetap bisa disimpan.`}
      </span>
    </div>
  )
}

/** Pop-up konfirmasi jika Public Test diambil sebelum semester 5. */
function KonfirmasiSemesterDialog({
  semester,
  semesterMulai,
  peringatan,
  nama,
  tanggal,
  onCancel,
  onConfirm,
}: {
  semester: number
  semesterMulai: number
  peringatan: string | null
  nama: string
  tanggal: string
  onCancel: () => void
  onConfirm: () => void
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel])

  return (
    <div className={styles.backdrop} onClick={onCancel}>
      <div
        className={styles.dialog}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="konfirmasi-semester-judul"
        aria-describedby="konfirmasi-semester-isi"
        onClick={(event) => event.stopPropagation()}
      >
        <h3 id="konfirmasi-semester-judul">
          Tes di semester {semester}, sebelum semester {semesterMulai}
        </h3>
        <p id="konfirmasi-semester-isi">
          {nama} mengikuti Public Test tanggal {tanggal.split('-').reverse().join('/')}
          , yaitu saat semester <b>{semester}</b>.
          {peringatan ? ` ${peringatan}.` : ''} Semester ini akan tercatat
          bersama nilainya. Lanjut simpan?
        </p>
        <div className={styles.dialogActions}>
          <button type="button" className={styles.secondary} onClick={onCancel}>
            Ubah tanggal
          </button>
          <button
            type="button"
            className={styles.save}
            onClick={onConfirm}
            autoFocus
          >
            Ya, simpan (semester {semester})
          </button>
        </div>
      </div>
    </div>
  )
}

function formatDateTime(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}

/** Pilihan jenis tes, dikelompokkan per jalur (Non-FAI / FAI). */
/**
 * Nilai di bawah minimal aturan yang berlaku untuk angkatan pada NIM
 * (informasi saja, tetap boleh disimpan).
 */
function dibawahMinimal(
  nilai: string | number | null | undefined,
  jenis: JenisTes | null | undefined,
  nim: string | null | undefined,
): boolean {
  if (nilai === null || nilai === undefined || nilai === '') return false
  const minimal = minimalUntukNim(jenis, nim)
  if (minimal === null) return false
  const angka = Number(nilai)
  return Number.isFinite(angka) && angka < Number(minimal)
}

function teksMinimal(jenis: JenisTes | null | undefined): string {
  const daftar = jenis?.minimal_angkatan ?? []
  const semuaMulai = daftar.map((item) => item.mulai_angkatan)
  if (new Set(daftar.map((item) => item.minimal)).size > 1) {
    return ` • minimal ${daftar
      .map(
        (item) =>
          `${item.minimal === null ? 'tidak ada' : Number(item.minimal)} (angkatan ${labelMulai(item.mulai_angkatan, semuaMulai)})`,
      )
      .join(', ')}`
  }
  return jenis?.minimal == null ? '' : ` • minimal ${Number(jenis.minimal)}`
}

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
                {namaDenganLabel(jenis.nama, labelSemester(jenis.semester))}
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

function InputScorePage() {
  const [activeTab, setActiveTab] = useState<TabKey>('excel')
  const [references, setReferences] = useState<ReferenceData | null>(null)
  const [mode, setMode] = useState<ImportMode>('gabungan')
  const [gabPreview, setGabPreview] = useState<GabunganPreview | null>(null)
  const [kodeTes, setKodeTes] = useState('')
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
  const [manualNilai, setManualNilai] = useState('')
  // Tes ber-komponen (Mapping, TOEIC Pembelajaran, Public Test Non-FSIP).
  const [manualListening, setManualListening] = useState('')
  const [manualReading, setManualReading] = useState('')
  const [isManualSaving, setIsManualSaving] = useState(false)
  // Tanggal Public Test: impor (opsional, satu untuk satu file) dan manual.
  const [tanggalTes, setTanggalTes] = useState('')
  // Laporan Pusat Bahasa: kolom "Total" = nilai kegiatan ini (semester).
  const [kegiatanTotal, setKegiatanTotal] = useState('')
  const [manualTanggal, setManualTanggal] = useState(todayIso())
  // Hasil cek NIM di form manual (untuk menghitung semester Public Test).
  const [manualLookup, setManualLookup] = useState<{
    nim: string
    student: StudentInfo | null
  } | null>(null)
  // Semester yang sedang dikonfirmasi lewat pop-up (bukan semester 5).
  const [konfirmasiSemester, setKonfirmasiSemester] = useState<number | null>(
    null,
  )
  const manualDateRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const nim = manualNim.trim()
    const jenis = references?.jenis_tes.find(
      (item) => item.kode_tes === manualKodeTes,
    )
    if (!jenis?.is_kelulusan || !NIM_POLA.test(nim)) return
    let cancelled = false
    const timer = window.setTimeout(() => {
      api
        .getStudent(nim)
        .then((profile) => {
          if (!cancelled) setManualLookup({ nim, student: profile.mahasiswa })
        })
        .catch(() => {
          if (!cancelled) setManualLookup({ nim, student: null })
        })
    }, 350)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [manualNim, manualKodeTes, references])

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
  // Pilihan kegiatan untuk kolom Total: per semester, nama tes Non-FAI / FAI.
  const opsiKegiatanTotal = Array.from(
    new Set((references?.jenis_tes ?? []).map((item) => item.semester)),
  )
    .sort((first, second) => first - second)
    .map((semester) => ({
      semester,
      label: `${semester === 5 ? 'Public Test' : `S${semester}`} – ${
        LABEL_KEGIATAN_TOTAL[semester] ??
        (references?.jenis_tes ?? [])
          .filter((item) => item.semester === semester)
          .map((item) => item.nama)
          .join(' / ')
      }`,
    }))
  const badCount = preview?.baris.filter((row) => !row.valid).length ?? 0
  const validCount = preview?.baris.filter((row) => row.valid).length ?? 0
  const dibawahCount =
    preview?.baris.filter(
      (row) => row.valid && dibawahMinimal(row.nilai, selectedJenis, row.nim),
    ).length ?? 0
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

    if (mode === 'gabungan' && !kegiatanTotal) {
      setError('Pilih kegiatan sebelum mengunggah berkas.')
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
        const response = await api.previewImportGabungan(
          file,
          tanggalTes,
          kegiatanTotal,
        )
        setGabPreview(response)
        setFileName(response.nama_berkas)
        return
      }
      const response = await api.previewImport(
        file,
        kodeTes,
        1,
        selectedJenis?.is_kelulusan ? tanggalTes : '',
      )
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
    setPreview(null)
    setFileName(null)
    setNotice('')
    setError('')
  }

  const handleTanggalTesChange = (value: string) => {
    setTanggalTes(value)
    // Pratinjau lama memakai tanggal sebelumnya: unggah ulang.
    if (preview || gabPreview) {
      setPreview(null)
      setGabPreview(null)
      setFileName(null)
      setNotice('Tanggal tes diubah. Unggah ulang file untuk memperbarui pratinjau.')
    }
  }

  const handleModeChange = (value: ImportMode) => {
    setMode(value)
    setPreview(null)
    setGabPreview(null)
    setFileName(null)
    setNotice('')
    setError('')
  }

  // Betulkan NIM salah ketik di pratinjau; hasil validasi ulang menggantikan pratinjau.
  const handleKoreksiGabungan = async (
    koreksi: Record<string, string>,
  ): Promise<boolean> => {
    if (!gabPreview) return false
    setError('')
    try {
      const response = await api.koreksiImportGabungan(gabPreview.token, koreksi)
      setGabPreview(response)
      return true
    } catch (koreksiError: unknown) {
      setError(getErrorMessage(koreksiError))
      return false
    }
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
      const dilengkapi = response.ringkasan.dilengkapi ?? 0
      const parts = [
        baru > 0 ? `${baru} mahasiswa baru didaftarkan` : '',
        disimpan > 0 ? `${disimpan} nilai baru disimpan` : '',
        diubah > 0 ? `${diubah} nilai diubah` : '',
        dilengkapi > 0 ? `${dilengkapi} nilai dilengkapi Listening/Reading` : '',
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

  const resetManualForm = () => {
    setManualNim('')
    setManualNilai('')
    setManualListening('')
    setManualReading('')
    setManualLookup(null)
    setKonfirmasiSemester(null)
  }

  // Isi nilai yang dikirim: Listening + Reading untuk tes ber-komponen.
  const manualPayload = () =>
    manualKomponen
      ? { listening: manualListening.trim(), reading: manualReading.trim() }
      : { nilai: manualNilai.trim() }

  const handleManualSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    setNotice('')

    const nim = manualNim.trim()
    const nilai = manualNilai.trim()

    if (!nim || !manualKodeTes) {
      setError('NIM dan jenis tes wajib diisi.')
      return
    }
    if (manualKomponen) {
      if (!manualListening.trim() || !manualReading.trim()) {
        setError('Skor Listening dan Reading wajib diisi.')
        return
      }
      if (komponenSah(manualListening) === null || komponenSah(manualReading) === null) {
        setError(
          `Skor Listening dan Reading harus bilangan bulat ${KOMPONEN_MIN}–${KOMPONEN_MAKS}.`,
        )
        return
      }
    } else if (!nilai) {
      setError('NIM, jenis tes, dan nilai wajib diisi.')
      return
    }
    if (manualIsS5 && !manualTanggal) {
      setError('Tanggal tes wajib diisi untuk Public Test.')
      return
    }
    // Public Test sebelum semester 5: minta konfirmasi dulu lewat pop-up.
    if (
      manualIsS5 &&
      manualSemester !== null &&
      manualSemester < periode.semester_mulai
    ) {
      setKonfirmasiSemester(manualSemester)
      return
    }
    void saveManual()
  }

  const saveManual = async () => {
    const nim = manualNim.trim()
    const nilai = manualPayload()
    const tanggal = manualIsS5 ? manualTanggal : undefined
    setKonfirmasiSemester(null)
    setIsManualSaving(true)
    try {
      const response = await api.createScore({
        nim,
        kode_tes: manualKodeTes,
        ...nilai,
        tanggal_tes: tanggal,
      })
      setNotice(
        `Skor ${response.kode_tes} untuk ${response.nim} berhasil disimpan${labelNilaiKomponen(response)}${semesterLabel(response.semester_tes)}.`,
      )
      resetManualForm()
    } catch (saveError: unknown) {
      if (saveError instanceof ApiError && saveError.status === 409) {
        try {
          const profile = await api.getStudent(nim)
          const existing = profile.semester
            .find((score) => score.kode_tes === manualKodeTes)
            ?.percobaan?.find((item) => item.percobaan === 1)

          if (existing === undefined) {
            throw saveError
          }

          const updated = await api.updateScore(existing.id_skor, {
            ...nilai,
            ...(tanggal ? { tanggal_tes: tanggal } : {}),
          })
          setNotice(
            `Skor ${updated.kode_tes} untuk ${updated.nim} sudah ada dan berhasil diperbarui${labelNilaiKomponen(updated)}${semesterLabel(updated.semester_tes)}.`,
          )
          resetManualForm()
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
  const manualIsS5 = Boolean(manualJenis?.is_kelulusan)
  const manualKomponen = Boolean(manualJenis?.komponen)
  const manualL = komponenSah(manualListening)
  const manualR = komponenSah(manualReading)
  // Total dihitung otomatis dari Listening + Reading.
  const manualTotal = manualL !== null && manualR !== null ? manualL + manualR : null
  const periode = references?.periode_s5 ?? PERIODE_S5_DEFAULT
  const manualNimTrim = manualNim.trim()
  // undefined = masih dicek, null = NIM tidak terdaftar.
  const manualMhs =
    manualLookup && manualLookup.nim === manualNimTrim
      ? manualLookup.student
      : undefined
  const manualSemester =
    manualMhs && manualTanggal
      ? semesterPada(manualMhs.angkatan, manualTanggal, periode)
      : null
  const manualPeringatan =
    manualSemester !== null ? peringatanSemester(manualSemester, periode) : null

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
                    ? 'Satu file per kegiatan. Nilai baru disimpan, nilai yang sama dilewati, dan nilai yang berbeda ditandai kuning.'
                    : 'Pilih jenis tes, unduh template, lalu unggah file .xlsx untuk divalidasi sebelum disimpan.'}
                </p>
              </div>
              <button type="button" className={styles.dl} onClick={handleTemplate}>
                <ScoreIcon name="template" />
                Unduh Template (.xlsx)
              </button>
            </div>

            {mode === 'gabungan' && (
              <ol className={styles.langkah}>
                <li>
                  <b>Siapkan file .xlsx</b> berkolom NIM, Nama, Skor Listening,
                  Skor Reading, dan Total (Prodi opsional), atau pakai
                  template.
                </li>
                <li>
                  <b>Pilih kegiatan</b>; isi tanggal tes hanya jika file berisi
                  Public Test.
                </li>
                <li>
                  <b>Unggah file</b>, periksa pratinjau, lalu simpan.
                </li>
              </ol>
            )}

            <div className={styles.config}>
              {TAMPILKAN_IMPOR_PER_TES && (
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
              )}
              {mode === 'gabungan' && (
                <div className={styles.fieldRow}>
                  <div className={styles.field}>
                    <label htmlFor="import-kegiatan-total">Kegiatan</label>
                    <select
                      id="import-kegiatan-total"
                      value={kegiatanTotal}
                      onChange={(event) => {
                        setKegiatanTotal(event.target.value)
                        setGabPreview(null)
                        setFileName(null)
                      }}
                    >
                      <option value="">Pilih kegiatan</option>
                      {opsiKegiatanTotal.map((item) => (
                        <option key={item.semester} value={item.semester}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                    <span className={styles.cap}>
                      Wajib dipilih. FSIP otomatis ke tes Arab.
                    </span>
                  </div>
                  <TanggalTesField
                    id="import-tanggal-gabungan"
                    value={tanggalTes}
                    onChange={handleTanggalTesChange}
                    hint="Opsional. Kosongkan jika file tidak berisi Public Test."
                  />
                </div>
              )}
              {mode === 'gabungan' ? (
                <details className={`${styles.modeHint} ${styles.aturanFile}`}>
                  <summary>Aturan file selengkapnya</summary>
                  <ul>
                    <li>
                      Mapping, TOEIC Pembelajaran, dan Public Test Non-FSIP:
                      Skor Listening dan Skor Reading ikut disimpan, dan Total
                      dihitung sistem (L + R). Jika Total di file berbeda,
                      yang disimpan hasil hitungan dan barisnya ditandai ⚠.
                    </li>
                    <li>
                      Kegiatan lain dan jalur FSIP: nilai diambil dari kolom
                      Total.
                    </li>
                    <li>Total 0 dianggap tidak hadir.</li>
                    <li>
                      Hanya sheet yang terbuka saat file disimpan yang dibaca
                      (satu sheet per unggahan).
                    </li>
                    <li>
                      Semester Public Test dihitung otomatis per mahasiswa dari
                      tanggal tes. Public Test cukup sekali, tidak ada tes
                      ulang.
                    </li>
                  </ul>
                </details>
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
                      ? `Rentang nilai ${selectedJenis.nilai_min}–${selectedJenis.nilai_maks}${teksMinimal(selectedJenis)} • khusus mahasiswa ${JALUR_LABEL[selectedJenis.jalur]}`
                      : 'Jenis tes menentukan validasi nilai.'}
                  </span>
                  {selectedJenis?.is_kelulusan && (
                    <TanggalTesField
                      id="import-tanggal-per-tes"
                      value={tanggalTes}
                      onChange={handleTanggalTesChange}
                      hint={`Opsional. Semester tes dihitung otomatis per mahasiswa (boleh mulai semester ${periode.semester_mulai}, sekali tes). Bisa juga kolom "Tanggal Tes" di file.`}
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

              <TanggalBanner
                tanpaTanggal={preview.ringkasan.s5_tanpa_tanggal ?? 0}
                peringatan={preview.ringkasan.peringatan ?? 0}
              />

              {dibawahCount > 0 && (
                <p className={styles.warnText}>
                  ▼ {dibawahCount} nilai valid di bawah minimal aturan
                  angkatannya. Tetap bisa
                  disimpan; hanya sebagai informasi untuk rekomendasi.
                </p>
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
                          <td
                            className={`${styles.n} ${styles.s5} ${
                              row.valid && dibawahMinimal(row.nilai, selectedJenis, row.nim)
                                ? styles.warnText
                                : ''
                            }`}
                            title={
                              row.valid && dibawahMinimal(row.nilai, selectedJenis, row.nim)
                                ? `Di bawah minimal ${Number(minimalUntukNim(selectedJenis, row.nim))}`
                                : undefined
                            }
                          >
                            {row.nilai ?? '—'}
                            {row.valid &&
                              dibawahMinimal(row.nilai, selectedJenis, row.nim) &&
                              ' ▼'}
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
                          <td
                            className={`${styles.reason} ${
                              row.valid && row.peringatan ? styles.warnText : ''
                            }`}
                          >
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
              onKoreksi={handleKoreksiGabungan}
            />
          )}

          {!preview && !gabPreview && !isUploading && (
            <section className={`${styles.card} ${styles.prev}`}>
              <div className={styles.ph}>
                {mode === 'gabungan'
                  ? 'Belum ada pratinjau. Pilih kegiatan, lalu unggah file .xlsx berisi kolom NIM, Nama, Skor Listening, Skor Reading, dan Total untuk memulai validasi.'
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
                maxLength={12}
                placeholder="00000000001"
                value={manualNim}
                onChange={(event) => {
                  setManualNim(event.target.value)
                  setKonfirmasiSemester(null)
                }}
              />
            </div>
            <div className={styles.field}>
              <label htmlFor="manual-jenis-tes">Jenis Tes</label>
              <select
                id="manual-jenis-tes"
                value={manualKodeTes}
                onChange={(event) => setManualKodeTes(event.target.value)}
              >
                <option value="">Pilih jenis tes</option>
                <JenisTesOptions jenisTes={references?.jenis_tes} />
              </select>
            </div>
            {manualKomponen ? (
              <>
                <div className={styles.field}>
                  <label htmlFor="manual-listening">Skor Listening</label>
                  <input
                    id="manual-listening"
                    type="number"
                    step={1}
                    min={KOMPONEN_MIN}
                    max={KOMPONEN_MAKS}
                    placeholder={`${KOMPONEN_MIN}–${KOMPONEN_MAKS}`}
                    value={manualListening}
                    onChange={(event) => setManualListening(event.target.value)}
                  />
                </div>
                <div className={styles.field}>
                  <label htmlFor="manual-reading">Skor Reading</label>
                  <input
                    id="manual-reading"
                    type="number"
                    step={1}
                    min={KOMPONEN_MIN}
                    max={KOMPONEN_MAKS}
                    placeholder={`${KOMPONEN_MIN}–${KOMPONEN_MAKS}`}
                    value={manualReading}
                    onChange={(event) => setManualReading(event.target.value)}
                  />
                </div>
                <div className={styles.field}>
                  <label htmlFor="manual-total">Total (otomatis)</label>
                  <output
                    id="manual-total"
                    className={styles.totalOut}
                    htmlFor="manual-listening manual-reading"
                    aria-live="polite"
                  >
                    {manualTotal !== null ? manualTotal : '—'}
                  </output>
                </div>
                <p
                  className={`${styles.semInfo} ${styles.komponenInfo} ${
                    dibawahMinimal(manualTotal, manualJenis, manualNim) ? styles.semWarn : ''
                  }`}
                >
                  {manualJenis?.nama} diisi per bagian: Listening dan Reading{' '}
                  ({KOMPONEN_MIN}–{KOMPONEN_MAKS}). Total = Listening + Reading,
                  dihitung sistem.
                  {dibawahMinimal(manualTotal, manualJenis, manualNim) &&
                    ` Di bawah minimal ${Number(minimalUntukNim(manualJenis, manualNim))} (tetap bisa disimpan).`}
                </p>
              </>
            ) : (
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
                {dibawahMinimal(manualNilai, manualJenis, manualNim) && (
                  <span className={`${styles.semInfo} ${styles.semWarn}`}>
                    Di bawah minimal{' '}
                    {Number(minimalUntukNim(manualJenis, manualNim))} (tetap bisa
                    disimpan)
                  </span>
                )}
              </div>
            )}
            {manualIsS5 && (
              <div className={`${styles.field} ${styles.dateField}`}>
                <label htmlFor="manual-tanggal">Tanggal Tes</label>
                <TanggalInput
                  inputRef={manualDateRef}
                  id="manual-tanggal"
                  max={todayIso()}
                  value={manualTanggal}
                  aria-describedby="manual-tanggal-info"
                  onChange={(tanggal) => {
                    setManualTanggal(tanggal)
                    setKonfirmasiSemester(null)
                  }}
                />
                <span
                  id="manual-tanggal-info"
                  className={`${styles.semInfo} ${
                    manualPeringatan ? styles.semWarn : ''
                  }`}
                  aria-live="polite"
                >
                  {!NIM_POLA.test(manualNimTrim)
                    ? 'Isi NIM untuk melihat semester tes.'
                    : manualMhs === undefined
                      ? 'Mengecek NIM...'
                      : manualMhs === null
                        ? 'NIM tidak terdaftar.'
                        : manualSemester === null
                          ? 'Isi tanggal tes.'
                          : `→ Semester ${manualSemester} (angkatan ${manualMhs.angkatan})${
                              manualPeringatan ? ` • ${manualPeringatan}` : ''
                            }`}
                </span>
              </div>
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

          {konfirmasiSemester !== null && (
            <KonfirmasiSemesterDialog
              semester={konfirmasiSemester}
              semesterMulai={periode.semester_mulai}
              peringatan={peringatanSemester(konfirmasiSemester, periode)}
              nama={manualMhs?.nama ?? manualNimTrim}
              tanggal={manualTanggal}
              onCancel={() => {
                setKonfirmasiSemester(null)
                manualDateRef.current?.focus()
              }}
              onConfirm={() => void saveManual()}
            />
          )}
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
