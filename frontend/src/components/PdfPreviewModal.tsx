import { useEffect, useRef, useState } from 'react'
import styles from './PdfPreviewModal.module.css'

type PdfPreviewModalProps = {
  url: string
  filename: string
  onDownload: () => Promise<void>
  onClose: () => void
}

// Browser HP (mis. Chrome Android) tidak bisa menampilkan PDF di dalam
// iframe; di sana tampilkan tombol buka di tab baru sebagai gantinya.
const canEmbedPdf =
  typeof navigator === 'undefined' ||
  !('pdfViewerEnabled' in navigator) ||
  navigator.pdfViewerEnabled

export function PdfPreviewModal({
  url,
  filename,
  onDownload,
  onClose,
}: PdfPreviewModalProps) {
  const closeRef = useRef<HTMLButtonElement>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeRef.current?.focus()

    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKey)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', handleKey)
    }
  }, [onClose])

  const handleDownload = async () => {
    setIsSaving(true)
    setNotice('')
    try {
      await onDownload()
    } catch {
      setNotice(
        'File sudah diunduh, tetapi pencatatan ke log audit gagal. ' +
          'Coba unduh sekali lagi.',
      )
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div className={styles.backdrop} onClick={onClose}>
      <section
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="pdf-preview-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header className={styles.head}>
          <div className={styles.titleWrap}>
            <span className={styles.ms} aria-hidden="true">
              picture_as_pdf
            </span>
            <div>
              <b id="pdf-preview-title">Pratinjau PDF</b>
              <span className={styles.filename}>{filename}</span>
            </div>
          </div>
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.download}
              onClick={() => void handleDownload()}
              disabled={isSaving}
            >
              <span className={styles.ms} aria-hidden="true">
                download
              </span>
              {isSaving ? 'Mengunduh...' : 'Unduh PDF'}
            </button>
            <button
              type="button"
              ref={closeRef}
              className={styles.close}
              onClick={onClose}
              aria-label="Tutup pratinjau"
            >
              <span className={styles.ms} aria-hidden="true">
                close
              </span>
            </button>
          </div>
        </header>

        {notice && <p className={styles.notice}>{notice}</p>}

        {canEmbedPdf ? (
          <iframe className={styles.frame} src={url} title={filename} />
        ) : (
          <div className={styles.fallback}>
            <span className={styles.bigIcon} aria-hidden="true">
              picture_as_pdf
            </span>
            <p>
              Browser ini tidak bisa menampilkan PDF di dalam halaman. Buka
              pratinjau di tab baru, lalu kembali ke sini untuk mengunduh.
            </p>
            <a
              className={styles.openTab}
              href={url}
              target="_blank"
              rel="noopener"
            >
              Buka pratinjau di tab baru
            </a>
          </div>
        )}
      </section>
    </div>
  )
}
