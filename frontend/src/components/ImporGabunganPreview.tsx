import { useState } from 'react'

import ScoreIcon from './ScoreIcons'
import type {
  ImporGabunganPreview as Preview,
  ImporGabunganRow,
  ImporGabunganSel,
} from '../services/api'
import { formatTanggal } from '../services/periodeS5'
import styles from '../pages/InputScorePage.module.css'

type Filter = 'semua' | 'baru' | 'berubah' | 'masalah' | 'totalBeda'

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'semua', label: 'Semua' },
  { key: 'baru', label: 'Ada nilai baru' },
  { key: 'berubah', label: 'Ada perubahan' },
  { key: 'masalah', label: 'Bermasalah' },
  // Hanya ditampilkan bila ada Total di file ≠ Listening + Reading.
  { key: 'totalBeda', label: 'Total beda' },
]

/** 65.00 -> 65, 72.50 -> 72.5 */
function angka(value: string | null): string {
  if (value === null) return '—'
  return value.replace(/\.00$/, '').replace(/(\.\d)0$/, '$1')
}

function cocok(row: ImporGabunganRow, filter: Filter): boolean {
  switch (filter) {
    case 'baru':
      return (
        row.mahasiswa_baru || row.sel.some((sel) => sel.status === 'BARU')
      )
    case 'berubah':
      return row.sel.some((sel) => sel.status === 'BERUBAH')
    case 'masalah':
      return !row.valid || row.sel.some((sel) => sel.status === 'DITOLAK')
    case 'totalBeda':
      return row.sel.some((sel) => Boolean(sel.catatan_total))
    default:
      return true
  }
}

function keterangan(row: ImporGabunganRow): string {
  if (!row.valid) return row.alasan ?? 'Baris ditolak'
  const items = row.sel
    .filter((sel) => sel.status === 'DITOLAK' && sel.alasan)
    .map((sel) => `${sel.kolom}: ${sel.alasan}`)
  for (const sel of row.sel) {
    if (sel.catatan_total) items.push(`${sel.kolom}: ${sel.catatan_total}`)
    if (sel.lengkapi) {
      items.push(`${sel.kolom}: dilengkapi Listening/Reading (total sama)`)
    }
  }
  if (row.keterangan) items.unshift(row.keterangan)
  return items.length > 0 ? items.join(' • ') : '—'
}

const adaKomponen = (l?: number | null, r?: number | null) =>
  l !== null && l !== undefined && r !== null && r !== undefined

/** Listening/Reading di bawah nilai; ⚠ bila Total di file berbeda. */
function KompTag({ sel }: { sel: ImporGabunganSel }) {
  if (!adaKomponen(sel.listening, sel.reading)) return null
  const lamaBeda =
    sel.status === 'BERUBAH' &&
    adaKomponen(sel.listening_lama, sel.reading_lama) &&
    (sel.listening_lama !== sel.listening || sel.reading_lama !== sel.reading)
  return (
    <small
      className={`${styles.gKomp} ${sel.catatan_total ? styles.gKompWarn : ''}`}
      title={
        sel.catatan_total ??
        (sel.lengkapi
          ? 'Nilai lama dilengkapi Listening/Reading (total sama)'
          : 'Total = Listening + Reading')
      }
    >
      {sel.catatan_total && <span aria-hidden="true">⚠ </span>}
      {sel.lengkapi && '+ '}
      {lamaBeda
        ? `L ${sel.listening_lama}→${sel.listening} · R ${sel.reading_lama}→${sel.reading}`
        : `L ${sel.listening} · R ${sel.reading}`}
      {sel.catatan_total && (
        <span>
          {' '}
          (file: {sel.total_file})
          <span className={styles.srOnly}>. {sel.catatan_total}</span>
        </span>
      )}
    </small>
  )
}

/** Semester saat Public Test diambil (dari tanggal tes). */
function SemTag({ sel }: { sel: ImporGabunganSel }) {
  if (sel.semester_tes === null || sel.semester_tes === undefined) return null
  const title = [
    `Tanggal tes ${formatTanggal(sel.tanggal_tes)}`,
    sel.peringatan,
  ]
    .filter(Boolean)
    .join(' • ')
  return (
    <small
      className={`${styles.gSem} ${sel.peringatan ? styles.gSemWarn : ''}`}
      title={title}
    >
      {sel.peringatan && <span aria-hidden="true">⚠ </span>}
      smt {sel.semester_tes}
      {sel.peringatan && (
        <span className={styles.srOnly}> ({sel.peringatan})</span>
      )}
    </small>
  )
}

function Sel({
  row,
  sel,
  approved,
  onToggle,
}: {
  row: ImporGabunganRow
  sel: ImporGabunganSel
  approved: boolean
  onToggle: (kunci: string) => void
}) {
  if (!row.valid) {
    return <td className={`${styles.n} ${styles.gDim}`}>{sel.nilai ?? '—'}</td>
  }

  switch (sel.status) {
    case 'BARU':
      return (
        <td className={styles.n}>
          <span className={`${styles.gVal} ${styles.gBaru}`} title="Nilai baru">
            {angka(sel.nilai)}
          </span>
          <KompTag sel={sel} />
          <SemTag sel={sel} />
        </td>
      )
    case 'SAMA':
      return (
        <td
          className={`${styles.n} ${sel.lengkapi ? '' : styles.gDim}`}
          title={
            sel.lengkapi
              ? 'Total sama; Listening/Reading dilengkapi otomatis'
              : 'Sama dengan data di sistem, dilewati'
          }
        >
          {angka(sel.nilai)}
          <KompTag sel={sel} />
          <SemTag sel={sel} />
        </td>
      )
    case 'BERUBAH':
      return (
        <td className={styles.n}>
          <label
            className={`${styles.gVal} ${styles.gUbah} ${
              approved ? styles.gUbahOn : ''
            }`}
            title={
              approved
                ? 'Perubahan akan diterapkan'
                : 'Belum disetujui: nilai lama tetap dipakai'
            }
          >
            <input
              type="checkbox"
              checked={approved}
              onChange={() => sel.kunci && onToggle(sel.kunci)}
              aria-label={`Terapkan perubahan ${sel.kolom} ${row.nim} dari ${angka(sel.nilai_lama)} menjadi ${angka(sel.nilai)}`}
            />
            <s>{angka(sel.nilai_lama)}</s>
            <span aria-hidden="true">→</span>
            <b>{angka(sel.nilai)}</b>
          </label>
          <KompTag sel={sel} />
          <SemTag sel={sel} />
        </td>
      )
    case 'DITOLAK':
      return (
        <td className={styles.n}>
          <span
            className={`${styles.gVal} ${styles.gTolak}`}
            title={sel.alasan ?? 'Ditolak'}
          >
            {sel.nilai ?? '—'}
          </span>
        </td>
      )
    default:
      // Sel kosong: tampilkan nilai di sistem (tidak berubah) jika ada.
      return (
        <td
          className={`${styles.n} ${styles.gDim}`}
          title={sel.nilai_lama ? 'Sel kosong; nilai di sistem tetap' : undefined}
        >
          {sel.nilai_lama ? angka(sel.nilai_lama) : '—'}
          {sel.nilai_lama && <SemTag sel={sel} />}
        </td>
      )
  }
}

function ImporGabunganPreview({
  preview,
  isSaving,
  isCancelling,
  onSave,
  onCancel,
  onKoreksi,
}: {
  preview: Preview
  isSaving: boolean
  isCancelling: boolean
  onSave: (terapkan: string[]) => void
  onCancel: () => void
  /** Kirim koreksi NIM; pratinjau dimuat ulang oleh halaman. */
  onKoreksi: (koreksi: Record<string, string>) => Promise<boolean>
}) {
  const [approved, setApproved] = useState<Set<string>>(() => new Set())
  const [filter, setFilter] = useState<Filter>('semua')
  // Koreksi NIM yang sedang diketik (belum diterapkan): kunci_baris -> NIM.
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [isKoreksi, setIsKoreksi] = useState(false)
  const { ringkasan } = preview
  const jumlahDraft = Object.keys(draft).length

  const mulaiUbah = (row: ImporGabunganRow) => {
    if (!row.kunci_baris) return
    setDraft((current) => ({ ...current, [row.kunci_baris as string]: row.nim }))
  }

  const batalUbah = (kunci: string) => {
    setDraft((current) => {
      const next = { ...current }
      delete next[kunci]
      return next
    })
  }

  const terapkanKoreksi = async (koreksi: Record<string, string>) => {
    setIsKoreksi(true)
    const berhasil = await onKoreksi(koreksi)
    setIsKoreksi(false)
    if (berhasil) setDraft({})
  }

  const kunciBerubah = preview.baris.flatMap((row) =>
    row.valid
      ? row.sel
          .filter((sel) => sel.status === 'BERUBAH' && sel.kunci)
          .map((sel) => sel.kunci as string)
      : [],
  )
  const semuaDisetujui =
    kunciBerubah.length > 0 && approved.size === kunciBerubah.length
  const ditolak = ringkasan.ditolak + ringkasan.baris_ditolak
  const sheetDibaca = (preview.sheet ?? []).filter((item) => item.dibaca)
  // Koreksi NIM yang belum diterapkan harus diterapkan atau dibatalkan dulu.
  const lengkapi = ringkasan.lengkapi ?? 0
  const totalBeda = ringkasan.total_beda ?? 0
  const bisaSimpan =
    ringkasan.baru + approved.size + ringkasan.mahasiswa_baru + lengkapi > 0 &&
    !isSaving &&
    !isKoreksi &&
    jumlahDraft === 0
  const rows = preview.baris.filter((row) => cocok(row, filter))

  const toggle = (kunci: string) => {
    setApproved((current) => {
      const next = new Set(current)
      if (next.has(kunci)) next.delete(kunci)
      else next.add(kunci)
      return next
    })
  }

  const toggleAll = () => {
    setApproved(semuaDisetujui ? new Set() : new Set(kunciBerubah))
  }

  const saveLabel = [
    ringkasan.mahasiswa_baru > 0
      ? `${ringkasan.mahasiswa_baru} mahasiswa baru`
      : '',
    ringkasan.baru > 0 ? `${ringkasan.baru} nilai baru` : '',
    approved.size > 0 ? `${approved.size} perubahan` : '',
    lengkapi > 0 ? `${lengkapi} dilengkapi L/R` : '',
  ]
    .filter(Boolean)
    .join(' + ')

  const tanpaTanggal = ringkasan.s5_tanpa_tanggal ?? 0
  const peringatan = ringkasan.peringatan ?? 0

  return (
    <>
      {preview.peringatan_kegiatan && (
        <div className={styles.warnBox} role="alert">
          <span className={styles.ms}>warning</span>
          <span>{preview.peringatan_kegiatan}</span>
        </div>
      )}
      {(tanpaTanggal > 0 || peringatan > 0) && (
        <div className={styles.warnBox} role="status">
          <span className={styles.ms}>event</span>
          <span>
            {tanpaTanggal > 0 &&
              `${tanpaTanggal} nilai Public Test baru belum punya tanggal tes, jadi semester tesnya tidak tercatat. Isi Tanggal Public Test di atas lalu unggah ulang jika perlu. `}
            {peringatan > 0 &&
              `${peringatan} nilai Public Test diambil sebelum semester 5 (ditandai ⚠); tetap bisa disimpan.`}
          </span>
        </div>
      )}

      {totalBeda > 0 && (
        <div className={styles.warnBox} role="alert">
          <span className={styles.ms}>calculate</span>
          <span>
            {totalBeda} nilai punya Total di file yang tidak sama dengan
            Listening + Reading (ditandai ⚠). Yang disimpan hasil hitungan
            sistem; cek lagi file sumbernya. Saring &quot;Total beda&quot;
            untuk melihatnya.
          </span>
        </div>
      )}

      {ringkasan.berubah > 0 && (
        <div className={styles.gWarn} role="status">
          <div className={styles.am}>
            <span className={styles.ms}>warning</span>
            <span>
              {ringkasan.berubah} nilai di file berbeda dengan data di sistem
              (ditandai kuning). Nilai lama tetap dipakai kecuali perubahannya
              dicentang.
            </span>
          </div>
          <label className={styles.gAll}>
            <input
              type="checkbox"
              checked={semuaDisetujui}
              onChange={toggleAll}
            />
            Terapkan semua perubahan ({approved.size}/{kunciBerubah.length})
          </label>
        </div>
      )}

      <section className={`${styles.card} ${styles.prev}`}>
        <div className={styles.pvh}>
          <div className={styles.l}>
            <h3>Pratinjau Impor Gabungan</h3>
            <span className={styles.chip}>{ringkasan.total} Baris</span>
            <span className={styles.chip}>
              Kolom: {preview.kolom.map((kolom) => kolom.kolom).join(', ') || '—'}
            </span>
            {(preview.tanggal_tes || preview.ada_kolom_tanggal) && (
              <span className={styles.chip}>
                Tanggal Public Test:{' '}
                {preview.tanggal_tes ? formatTanggal(preview.tanggal_tes) : ''}
                {preview.ada_kolom_tanggal
                  ? `${preview.tanggal_tes ? ' + ' : ''}kolom di file`
                  : ''}
              </span>
            )}
          </div>
          <div className={styles.r}>
            <span className={`${styles.cnt} ${styles.ok}`}>
              {ringkasan.baru} Baru
            </span>
            <span className={`${styles.cnt} ${styles.gCntUbah}`}>
              {ringkasan.berubah} Berubah
            </span>
            <span className={`${styles.cnt} ${styles.gCntSama}`}>
              {ringkasan.sama} Sama
            </span>
            <span className={`${styles.cnt} ${styles.bad}`}>
              {ditolak} Ditolak
            </span>
            {ringkasan.mahasiswa_baru > 0 && (
              <span className={`${styles.cnt} ${styles.baru}`}>
                {ringkasan.mahasiswa_baru} Mahasiswa Baru
              </span>
            )}
          </div>
        </div>

        <div className={styles.gBar}>
          <div className={styles.gLegend} aria-label="Keterangan warna">
            <span>
              <i className={styles.gBaru} /> Baru, disimpan
            </span>
            <span>
              <i className={styles.gUbah} /> Berubah, perlu dicentang
            </span>
            <span>
              <i className={styles.gSwSama} /> Sama atau kosong, dilewati
            </span>
            <span>
              <i className={styles.gTolak} /> Ditolak
            </span>
          </div>
          <div className={styles.gFilter} role="group" aria-label="Saring baris">
            {FILTERS.filter(
              (item) => item.key !== 'totalBeda' || totalBeda > 0,
            ).map((item) => (
              <button
                key={item.key}
                type="button"
                className={filter === item.key ? styles.gFilterOn : ''}
                aria-pressed={filter === item.key}
                onClick={() => setFilter(item.key)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
        {sheetDibaca.length > 0 && (
          <p className={styles.gNote}>
            Sheet dibaca: <b>{sheetDibaca.map((item) => item.nama).join(', ')}</b>{' '}
            ({sheetDibaca.reduce((jumlah, item) => jumlah + item.baris, 0)}{' '}
            baris). Sheet lain di file tidak dibaca; untuk mengimpornya, buka
            sheet tersebut di Excel, simpan, lalu unggah lagi.
          </p>
        )}
        {preview.ada_komponen && (
          <p className={styles.gNote}>
            Kolom Listening dan Reading terbaca: untuk Mapping, TOEIC
            Pembelajaran, dan Public Test Non-FSIP, Total dihitung sistem (L +
            R) dan komponennya ikut disimpan.
            {lengkapi > 0 &&
              ` ${lengkapi} nilai lama dengan total sama akan dilengkapi Listening/Reading otomatis.`}
          </p>
        )}
        {(ringkasan.tidak_hadir ?? 0) > 0 && (
          <p className={styles.gNote}>
            {ringkasan.tidak_hadir} mahasiswa tidak hadir (Total 0): tidak
            disimpan, nilainya tetap kosong.
          </p>
        )}
        {preview.kolom_diabaikan.length > 0 && (
          <p className={styles.gNote}>
            Kolom yang tidak dibaca: {preview.kolom_diabaikan.join(', ')}
          </p>
        )}

        <div className={styles.nimBar} role="status">
          <span>
            {jumlahDraft > 0
              ? `${jumlahDraft} koreksi NIM belum diterapkan.`
              : (ringkasan.nim_dikoreksi ?? 0) > 0
                ? `${ringkasan.nim_dikoreksi} NIM sudah dibetulkan (file Excel tidak diubah).`
                : 'NIM salah ketik (mis. NIM ganda)? Klik "Ubah" di kolom NIM; bandingkan Prodi di File dengan Prodi menurut NIM.'}
          </span>
          {jumlahDraft > 0 && (
            <span className={styles.nimBarActions}>
              <button
                type="button"
                className={styles.secondary}
                disabled={isKoreksi}
                onClick={() => setDraft({})}
              >
                Batal Semua
              </button>
              <button
                type="button"
                className={styles.save}
                disabled={isKoreksi || isSaving}
                onClick={() => void terapkanKoreksi(draft)}
              >
                {isKoreksi ? 'Mengecek...' : `Terapkan ${jumlahDraft} Koreksi NIM`}
              </button>
            </span>
          )}
        </div>

        <div className={styles.tw}>
          <table className={`${styles.imp} ${styles.gTable}`}>
            <thead>
              <tr>
                <th>Baris</th>
                <th>NIM</th>
                <th>Nama</th>
                <th title="Prodi yang tertulis di file (hanya informasi)">
                  Prodi di File
                </th>
                <th title="Prodi menurut kode prodi di NIM">
                  Prodi menurut NIM
                </th>
                {preview.kolom.map((kolom) => (
                  <th key={kolom.kolom} className={styles.n} title={kolom.judul}>
                    {kolom.kolom}
                  </th>
                ))}
                <th>Keterangan</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={`${row.sheet ?? ''}-${row.baris}-${row.nim}`}
                  className={row.valid ? undefined : styles.err}
                >
                  <td>
                    {row.baris}
                  </td>
                  <td className={styles.nimCell}>
                    {row.kunci_baris && draft[row.kunci_baris] !== undefined ? (
                      <span className={styles.nimEdit}>
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={12}
                          aria-label={`NIM baris ${row.baris}`}
                          value={draft[row.kunci_baris]}
                          onChange={(event) => {
                            const kunci = row.kunci_baris as string
                            const nilai = event.target.value.replace(/\D/g, '')
                            setDraft((current) => ({ ...current, [kunci]: nilai }))
                          }}
                        />
                        <button
                          type="button"
                          className={styles.nimLink}
                          onClick={() => batalUbah(row.kunci_baris as string)}
                        >
                          Batal
                        </button>
                      </span>
                    ) : (
                      <>
                        {row.nim || '—'}
                        {row.kunci_baris && (
                          <button
                            type="button"
                            className={styles.nimLink}
                            disabled={isKoreksi || isSaving}
                            onClick={() => mulaiUbah(row)}
                          >
                            Ubah
                          </button>
                        )}
                        {row.nim_file && (
                          <small className={styles.nimFile}>
                            Di file: {row.nim_file}{' '}
                            <button
                              type="button"
                              className={styles.nimLink}
                              disabled={isKoreksi || isSaving}
                              onClick={() =>
                                void terapkanKoreksi({
                                  [row.kunci_baris as string]: '',
                                })
                              }
                            >
                              Kembalikan
                            </button>
                          </small>
                        )}
                      </>
                    )}
                  </td>
                  <td>
                    {row.nama || '—'}
                    {row.mahasiswa_baru && (
                      <span className={styles.baruTag}>Baru</span>
                    )}
                  </td>
                  <td className={styles.gDim}>{row.prodi_file || '—'}</td>
                  <td>{row.prodi_nim || '—'}</td>
                  {row.sel.map((sel) => (
                    <Sel
                      key={sel.kolom}
                      row={row}
                      sel={sel}
                      approved={sel.kunci !== null && approved.has(sel.kunci)}
                      onToggle={toggle}
                    />
                  ))}
                  <td className={styles.reason}>{keterangan(row)}</td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={preview.kolom.length + 6} className={styles.gDim}>
                    Tidak ada baris untuk saringan ini.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className={styles.foot}>
          <span className={styles.fl}>
            <ScoreIcon name="info" />
            Sel kosong tidak menghapus nilai lama. Perubahan bisa dibatalkan
            lewat Riwayat Impor.
          </span>
          <div className={styles.footActions}>
            <button
              type="button"
              className={styles.secondary}
              disabled={isCancelling || isSaving}
              onClick={onCancel}
            >
              {isCancelling ? 'Membatalkan...' : 'Batalkan Pratinjau'}
            </button>
            <button
              type="button"
              className={styles.save}
              disabled={!bisaSimpan}
              onClick={() => onSave([...approved])}
            >
              <ScoreIcon name="save" />
              {isSaving
                ? 'Menyimpan...'
                : saveLabel
                  ? `Simpan ${saveLabel}`
                  : 'Tidak ada yang disimpan'}
            </button>
          </div>
        </div>
      </section>
    </>
  )
}

export default ImporGabunganPreview
