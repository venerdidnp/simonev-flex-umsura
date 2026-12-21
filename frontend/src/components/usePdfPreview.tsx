import { useCallback, useEffect, useRef, useState } from 'react'
import { api, type JenisPdf, type TugasPdf } from '../services/api'
import { PdfPreviewModal } from './PdfPreviewModal'
import { PdfProgress } from './PdfProgress'

type PreviewState = {
  jenis: JenisPdf
  filters: Record<string, unknown>
  url: string
  filename: string
}

/**
 * Ekspor PDF dengan pratinjau: openPreview membuat PDF (tanpa dicatat di
 * log audit) lalu menampilkannya; log baru ditulis saat admin mengunduh.
 * Selama server membuat PDF, kartu kemajuan tampil di bawah layar.
 * Error dari openPreview dilempar ke pemanggil agar ditampilkan di halaman.
 */
export function usePdfPreview() {
  const [preview, setPreview] = useState<PreviewState | null>(null)
  const [menunggu, setMenunggu] = useState(false)
  const [tugas, setTugas] = useState<TugasPdf | null>(null)
  const pembatal = useRef<AbortController | null>(null)

  useEffect(() => {
    if (!preview) return undefined
    return () => URL.revokeObjectURL(preview.url)
  }, [preview])

  // Pindah halaman: berhenti menanyakan status (PDF di server dibiarkan).
  useEffect(() => () => pembatal.current?.abort(), [])

  const openPreview = useCallback(
    async (jenis: JenisPdf, filters: Record<string, unknown>) => {
      pembatal.current?.abort()
      const controller = new AbortController()
      pembatal.current = controller
      setTugas(null)
      setMenunggu(true)
      try {
        const { blob, filename } = await api.previewPdf(jenis, filters, {
          onStatus: setTugas,
          signal: controller.signal,
        })
        setPreview({
          jenis,
          filters,
          url: URL.createObjectURL(blob),
          filename,
        })
      } finally {
        if (pembatal.current === controller) {
          pembatal.current = null
          setMenunggu(false)
          setTugas(null)
        }
      }
    },
    [],
  )

  const closePreview = useCallback(() => setPreview(null), [])

  const download = useCallback(async () => {
    if (!preview) return
    const link = document.createElement('a')
    link.href = preview.url
    link.download = preview.filename
    document.body.appendChild(link)
    link.click()
    link.remove()
    await api.logPdfExport(preview.jenis, preview.filters, preview.filename)
  }, [preview])

  const previewModal = preview ? (
    <PdfPreviewModal
      url={preview.url}
      filename={preview.filename}
      onDownload={download}
      onClose={closePreview}
    />
  ) : menunggu ? (
    <PdfProgress tugas={tugas} />
  ) : null

  return { openPreview, previewModal }
}
