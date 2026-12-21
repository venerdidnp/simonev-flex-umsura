import type { TugasPdf } from '../services/api'
import styles from './PdfProgress.module.css'

function waktu(detik: number) {
  const menit = Math.floor(detik / 60)
  const sisa = detik % 60
  return `${menit}:${String(sisa).padStart(2, '0')}`
}

function angka(nilai: number) {
  return nilai.toLocaleString('id-ID')
}

/** Kartu kecil selama PDF dibuat di server (bisa beberapa menit). */
export function PdfProgress({ tugas }: { tugas: TugasPdf | null }) {
  const kemajuan = tugas?.kemajuan ?? null
  let judul = 'Meminta server membuat PDF...'
  let rincian = ''
  if (tugas?.status === 'antre' && tugas.posisi_antrean > 0) {
    judul = 'Menunggu giliran...'
    rincian = `${tugas.posisi_antrean} PDF lain sedang dibuat lebih dulu.`
  } else if (tugas?.status === 'proses' && !kemajuan) {
    judul = 'Menyiapkan data...'
  } else if (kemajuan) {
    judul = 'Menyusun halaman PDF...'
    rincian = `${angka(kemajuan.selesai)} dari ${angka(kemajuan.total)} baris`
  } else if (tugas?.status === 'selesai') {
    judul = 'Mengambil PDF...'
  }
  const persen =
    kemajuan && kemajuan.total > 0
      ? Math.round((kemajuan.selesai / kemajuan.total) * 100)
      : null

  return (
    <div className={styles.card} role="status" aria-live="polite">
      <div className={styles.top}>
        <span className={styles.spinner} aria-hidden="true" />
        <strong className={styles.title}>{judul}</strong>
        {tugas && <span className={styles.time}>{waktu(tugas.detik)}</span>}
      </div>
      {rincian && <div className={styles.detail}>{rincian}</div>}
      {persen !== null && (
        <div
          className={styles.bar}
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={persen}
        >
          <span style={{ width: `${Math.max(persen, 3)}%` }} />
        </div>
      )}
      <div className={styles.note}>
        PDF besar bisa beberapa menit. Pratinjau muncul otomatis; tidak perlu
        klik ulang.
      </div>
    </div>
  )
}
