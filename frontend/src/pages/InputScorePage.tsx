import { useState } from 'react'
import type { ChangeEvent, DragEvent } from 'react'

import AppLayout from '../components/AppLayout'
import ScoreIcon from '../components/ScoreIcons'
import styles from './InputScorePage.module.css'

type TabKey = 'excel' | 'manual' | 'riwayat'

type RowError = {
  message: string
  field?: 'identity' | 'score'
}

type ScoreRow = {
  nim: string
  name: string
  mapping: string
  mku: string
  conversation: string
  learning: string
  real: string
  error: RowError | null
}

const initialRows: ScoreRow[] = [
  {
    nim: '00000000001',
    name: 'Nama Contoh A',
    mapping: '540',
    mku: '86',
    conversation: '91',
    learning: '720',
    real: '815',
    error: null,
  },
  {
    nim: '00000000002',
    name: 'Nama Contoh B',
    mapping: '505',
    mku: '84',
    conversation: '89',
    learning: '695',
    real: '790',
    error: null,
  },
  {
    nim: '00000000003',
    name: 'Nama Contoh C',
    mapping: '480',
    mku: '78',
    conversation: '80',
    learning: '610',
    real: '650',
    error: { message: 'NIM tidak ditemukan', field: 'identity' },
  },
  {
    nim: '00000000004',
    name: 'Nama Contoh D',
    mapping: '460',
    mku: '78',
    conversation: '82',
    learning: '635',
    real: '710',
    error: null,
  },
  {
    nim: '00000000005',
    name: 'Nama Contoh E',
    mapping: '510',
    mku: '82',
    conversation: '85',
    learning: '640',
    real: '1050',
    error: { message: 'Nilai di luar rentang (10–990)', field: 'score' },
  },
  {
    nim: '00000000006',
    name: 'Nama Contoh F',
    mapping: '495',
    mku: '80',
    conversation: '84',
    learning: '670',
    real: '745',
    error: null,
  },
]

function InputScorePage() {
  const [activeTab, setActiveTab] = useState<TabKey>('excel')
  const [rows, setRows] = useState<ScoreRow[]>(initialRows)
  const [fileName, setFileName] = useState<string | null>(null)
  const [isDragOver, setIsDragOver] = useState(false)

  const badCount = rows.filter((row) => row.error).length
  const validCount = rows.length - badCount
  const canSave = rows.length > 0 && badCount === 0

  const handleFile = (file: File | undefined) => {
    if (!file) return

    const isExcel = /\.xlsx$/i.test(file.name)
    const isWithinLimit = file.size <= 5 * 1024 * 1024

    if (!isExcel || !isWithinLimit) {
      window.alert(
        'File harus berformat .xlsx dengan ukuran maksimal 5 MB.',
      )
      return
    }

    setFileName(file.name)
  }

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    handleFile(event.target.files?.[0])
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
    handleFile(event.dataTransfer.files?.[0])
  }

  const handleRemoveInvalid = () => {
    setRows((current) => current.filter((row) => !row.error))
  }

  const handleSave = () => {
    if (!canSave) return
    window.alert('Baris valid siap disimpan.')
  }

  return (
    <AppLayout
      activeNav="input"
      label="Input & Impor Skor"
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
          onClick={() => setActiveTab('excel')}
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
          onClick={() => setActiveTab('manual')}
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
          onClick={() => setActiveTab('riwayat')}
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
                  Unggah file spreadsheet berisi skor Semester 1–5 mahasiswa
                  untuk divalidasi sebelum disimpan.
                </p>
              </div>
              <button type="button" className={styles.dl}>
                <ScoreIcon name="template" />
                Unduh Template (.xlsx)
              </button>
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
              />
              <span className={styles.dic}>
                <span className={styles.ms}>cloud_upload</span>
              </span>
              <b>
                {fileName ??
                  'Tarik dan letakkan file .xlsx di sini, atau klik untuk memilih file'}
              </b>
              <span className={`${styles.cap} ${styles.dropCap}`}>
                Format yang didukung: .xlsx • Maksimal ukuran file 5 MB
              </span>
            </label>
          </section>

          {badCount > 0 && (
            <div className={styles.alert} role="alert">
              <div className={styles.am}>
                <span className={styles.ms}>error</span>
                <span>
                  {badCount} dari {rows.length} baris memiliki kesalahan data.
                  Perbaiki atau hapus baris bermasalah sebelum menyimpan.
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
                <span className={styles.chip}>{rows.length} Baris</span>
              </div>
              <div className={styles.r}>
                <span className={`${styles.cnt} ${styles.ok}`}>
                  {validCount} Valid
                </span>
                <span className={`${styles.cnt} ${styles.bad}`}>
                  {badCount} Bermasalah
                </span>
              </div>
            </div>

            <div className={styles.tw}>
              <table className={styles.imp}>
                <thead>
                  <tr>
                    <th>Baris</th>
                    <th>NIM</th>
                    <th>Nama</th>
                    <th className={styles.n}>Mapping (S1)</th>
                    <th className={styles.n}>MKU (S2)</th>
                    <th className={styles.n}>Conversation (S3)</th>
                    <th className={styles.n}>TOEIC Belajar (S4)</th>
                    <th className={styles.n}>TOEIC Asli (S5)</th>
                    <th>Status Validasi</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, index) => {
                    const identityError = row.error?.field === 'identity'
                    const scoreError = row.error?.field === 'score'

                    return (
                      <tr
                        key={row.nim}
                        className={row.error ? styles.err : undefined}
                      >
                        <td>{index + 1}</td>
                        <td className={identityError ? styles.e : undefined}>
                          {row.nim}
                        </td>
                        <td className={identityError ? styles.e : undefined}>
                          {row.name}
                        </td>
                        <td className={styles.n}>{row.mapping}</td>
                        <td className={styles.n}>{row.mku}</td>
                        <td className={styles.n}>{row.conversation}</td>
                        <td className={styles.n}>{row.learning}</td>
                        <td
                          className={`${styles.n} ${styles.s5} ${
                            scoreError ? styles.e : ''
                          }`}
                        >
                          {row.real}
                        </td>
                        <td>
                          <span
                            className={`${styles.v} ${
                              row.error ? styles.x : ''
                            }`}
                          >
                            <span className={styles.ms}>
                              {row.error ? 'cancel' : 'check_circle'}
                            </span>
                            {row.error ? row.error.message : 'Valid'}
                          </span>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <section className={`${styles.card} ${styles.foot}`}>
            <span className={styles.fl}>
              <ScoreIcon name="info" />
              Aktif jika tidak ada kesalahan data
            </span>
            <button
              type="button"
              className={styles.save}
              disabled={!canSave}
              onClick={handleSave}
            >
              <ScoreIcon name="save" />
              Simpan Baris Valid
            </button>
          </section>
        </div>
      )}

      {activeTab === 'manual' && (
        <div
          className={styles.card}
          role="tabpanel"
          id="panel-manual"
          aria-labelledby="tab-manual"
        >
          <div className={styles.ph}>
            Formulir input manual skor akan ditampilkan di sini.
          </div>
        </div>
      )}

      {activeTab === 'riwayat' && (
        <div
          className={styles.card}
          role="tabpanel"
          id="panel-riwayat"
          aria-labelledby="tab-riwayat"
        >
          <div className={styles.ph}>
            Riwayat impor akan ditampilkan di sini.
          </div>
        </div>
      )}
    </AppLayout>
  )
}

export default InputScorePage
