import { useCallback, useEffect, useState } from 'react'
import { api, type JenisPdf } from '../services/api'
import { PdfPreviewModal } from './PdfPreviewModal'

type PreviewState = {
  jenis: JenisPdf
  filters: Record<string, unknown>
  url: string
  filename: string
}

/**
 * Ekspor PDF dengan pratinjau: openPreview membuat PDF (tanpa dicatat di
 * log audit) lalu menampilkannya; log baru ditulis saat admin mengunduh.
 * Error dari openPreview dilempar ke pemanggil agar ditampilkan di halaman.
 */
export function usePdfPreview() {
  const [preview, setPreview] = useState<PreviewState | null>(null)

  useEffect(() => {
    if (!preview) return undefined
    return () => URL.revokeObjectURL(preview.url)
  }, [preview])

  const openPreview = useCallback(
    async (jenis: JenisPdf, filters: Record<string, unknown>) => {
      const { blob, filename } = await api.previewPdf(jenis, filters)
      setPreview({
        jenis,
        filters,
        url: URL.createObjectURL(blob),
        filename,
      })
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
  ) : null

  return { openPreview, previewModal }
}
