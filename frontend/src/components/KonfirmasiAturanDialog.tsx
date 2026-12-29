import { useEffect } from 'react'
import styles from './KonfirmasiAturanDialog.module.css'

export type PerubahanAturan = {
  label: string
  dari: string
  ke: string
}

type Props = {
  judul: string
  perubahan: PerubahanAturan[]
  /** Angkatan yang terpengaruh (aturan mahasiswa). */
  keterangan?: string
  isSaving: boolean
  onCancel: () => void
  onConfirm: () => void
}

/** Pop-up konfirmasi sebelum aturan baru disimpan sebagai versi baru. */
function KonfirmasiAturanDialog({
  judul,
  perubahan,
  keterangan,
  isSaving,
  onCancel,
  onConfirm,
}: Props) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSaving) onCancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isSaving, onCancel])

  return (
    <div className={styles.backdrop} onClick={isSaving ? undefined : onCancel}>
      <div
        className={styles.dialog}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="konfirmasi-aturan-judul"
        aria-describedby="konfirmasi-aturan-isi"
        onClick={(event) => event.stopPropagation()}
      >
        <h3 id="konfirmasi-aturan-judul">Simpan perubahan aturan?</h3>
        <p id="konfirmasi-aturan-isi">
          {judul} akan disimpan sebagai versi baru dan langsung berlaku. Versi
          sebelumnya tetap ada di daftar versi.
          {keterangan && (
            <>
              {' '}
              <b>{keterangan}</b>
            </>
          )}
        </p>
        <ul className={styles.list}>
          {perubahan.map((item) => (
            <li key={item.label}>
              <span>{item.label}</span>
              <b>
                {item.dari} <i aria-hidden="true">→</i> {item.ke}
              </b>
            </li>
          ))}
        </ul>
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.secondary}
            onClick={onCancel}
            disabled={isSaving}
          >
            Batal
          </button>
          <button
            type="button"
            className={styles.primary}
            onClick={onConfirm}
            disabled={isSaving}
            autoFocus
          >
            {isSaving ? 'Menyimpan...' : 'Ya, simpan'}
          </button>
        </div>
      </div>
    </div>
  )
}

export default KonfirmasiAturanDialog
