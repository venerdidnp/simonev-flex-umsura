import { useEffect, useState } from 'react'

import { TUJUAN_PESERTA, api, getErrorMessage } from '../services/api'
import type { PesertaAturan, Rule, RuleParameter } from '../services/api'
import styles from '../pages/RulesPage.module.css'
import KonfirmasiAturanDialog from './KonfirmasiAturanDialog'
import type { PerubahanAturan } from './KonfirmasiAturanDialog'
import RuleIcon from './RuleIcons'
import ScoreIcon from './ScoreIcons'

type Config = {
  title: string
  /** Cadangan saat referensi belum dimuat; skala resmi dari backend. */
  skala: [number, number]
  batasLabel: string
  satuan: string
  /** Penyebut persentase kelulusan, ditampilkan agar tidak salah baca. */
  penyebut: string
  withYear: boolean
}

const CONFIG: Record<PesertaAturan, Config> = {
  DOSEN: {
    title: 'TOEFL Dosen',
    skala: [310, 677],
    batasLabel: 'Skor Final TOEFL minimal',
    satuan: 'dosen',
    penyebut: 'seluruh dosen terdaftar',
    withYear: true,
  },
  TENDIK: {
    title: 'Office Communication Tendik',
    skala: [0, 100],
    batasLabel: 'Nilai akhir minimal',
    satuan: 'tendik',
    penyebut: 'tendik yang sudah mengikuti pelatihan',
    withYear: false,
  },
}

function currentYear(): number {
  return new Date().getFullYear()
}

function formatDate(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
}

function describe(parameter: RuleParameter, config: Config): string {
  const target = `target ${parameter.target_persen ?? '—'}% ${config.satuan} lulus`
  return `Lulus bila ≥ ${parameter.batas_lulus ?? '—'} • ${target}${
    config.withYear ? ` pada ${parameter.target_tahun ?? '—'}` : ''
  }`
}

type Props = {
  peserta: PesertaAturan
  onSaved: (message: string) => void
}

function PesertaRulePanel({ peserta, onSaved }: Props) {
  const config = CONFIG[peserta]
  const tujuan = TUJUAN_PESERTA[peserta]
  const [activeRule, setActiveRule] = useState<Rule | null>(null)
  const [versions, setVersions] = useState<Rule[]>([])
  const [defaults, setDefaults] = useState<RuleParameter>({})
  const [name, setName] = useState('')
  const [batas, setBatas] = useState('')
  const [target, setTarget] = useState('')
  const [tahun, setTahun] = useState('')
  const [selectedVersion, setSelectedVersion] = useState(0)
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState('')
  const [tahunIni] = useState(currentYear)
  // Skala dari backend (sumber yang sama dengan form input dosen/tendik).
  const [skala, setSkala] = useState<[number, number]>(config.skala)

  useEffect(() => {
    let active = true
    api
      .getReferences()
      .then((references) => {
        if (!active) return
        setSkala(
          peserta === 'DOSEN'
            ? [
                references.dosen.skor_final.nilai_min,
                references.dosen.skor_final.nilai_maks,
              ]
            : [
                Number(references.tendik.nilai_min),
                Number(references.tendik.nilai_maks),
              ],
        )
      })
      .catch(() => {
        // Tetap pakai skala cadangan; validasi akhir ada di backend.
      })
    return () => {
      active = false
    }
  }, [peserta])
  // Aturan yang menunggu konfirmasi "Ya, simpan" dari admin.
  const [pending, setPending] = useState<{
    parameter: RuleParameter
    perubahan: PerubahanAturan[]
  } | null>(null)

  const applyParameter = (parameter: RuleParameter) => {
    setName(parameter.nama ?? '')
    setBatas(String(parameter.batas_lulus ?? ''))
    setTarget(String(parameter.target_persen ?? ''))
    setTahun(String(parameter.target_tahun ?? ''))
  }

  const load = async () => {
    const response = await api.getRules(tujuan)
    setActiveRule(response.aktif)
    setVersions(response.versi)
    setDefaults(response.default ?? {})
    applyParameter(response.aktif?.parameter ?? response.default ?? {})
    setSelectedVersion(
      Math.max(0, response.versi.findIndex((item) => item.aktif)),
    )
  }

  useEffect(() => {
    let active = true
    api
      .getRules(tujuan)
      .then((response) => {
        if (!active) return
        setActiveRule(response.aktif)
        setVersions(response.versi)
        setDefaults(response.default ?? {})
        applyParameter(response.aktif?.parameter ?? response.default ?? {})
        setSelectedVersion(
          Math.max(0, response.versi.findIndex((item) => item.aktif)),
        )
      })
      .catch((loadError: unknown) => {
        if (active) setError(getErrorMessage(loadError))
      })
      .finally(() => {
        if (active) setIsLoading(false)
      })
    return () => {
      active = false
    }
  }, [tujuan])

  const [min, max] = skala
  const batasNumber = Number(batas)
  const targetNumber = Number(target)
  const tahunNumber = Number(tahun)

  const handleSave = async () => {
    if (!Number.isInteger(batasNumber) || batasNumber < min || batasNumber > max) {
      setError(`Batas lulus harus bilangan bulat antara ${min} dan ${max}.`)
      return
    }
    if (!Number.isInteger(targetNumber) || targetNumber < 1 || targetNumber > 100) {
      setError('Target persentase harus bilangan bulat antara 1 dan 100.')
      return
    }
    if (
      config.withYear &&
      (!Number.isInteger(tahunNumber) || tahunNumber < tahunIni)
    ) {
      setError(`Tahun target paling awal ${tahunIni}.`)
      return
    }

    const parameter: RuleParameter = {
      nama: name.trim() || undefined,
      batas_lulus: batasNumber,
      target_persen: targetNumber,
      ...(config.withYear ? { target_tahun: tahunNumber } : {}),
    }

    // Pembanding: aturan aktif, atau default bila belum pernah disimpan.
    const lama = activeRule?.parameter ?? defaults
    const tandaDefault = activeRule ? '' : ' (default)'
    const semuaPerubahan: PerubahanAturan[] = [
      {
        label: 'Nama aturan',
        dari: `${lama.nama ?? ''}${tandaDefault}`,
        ke: parameter.nama ?? String(defaults.nama ?? ''),
      },
      {
        label: config.batasLabel,
        dari: `${lama.batas_lulus ?? '—'}${tandaDefault}`,
        ke: String(batasNumber),
      },
      {
        label: `Target ${config.satuan} lulus`,
        dari: `${lama.target_persen ?? '—'}%${tandaDefault}`,
        ke: `${targetNumber}%`,
      },
      ...(config.withYear
        ? [
            {
              label: 'Tahun target',
              dari: `${lama.target_tahun ?? '—'}${tandaDefault}`,
              ke: String(tahunNumber),
            },
          ]
        : []),
    ]
    const perubahan = semuaPerubahan.filter((item) => item.dari !== item.ke)

    // Tanpa perubahan, tidak ada versi baru (mencegah versi dobel).
    if (activeRule && perubahan.length === 0) {
      setError('')
      onSaved('Tidak ada perubahan yang perlu disimpan')
      return
    }

    setError('')
    setPending({ parameter, perubahan })
  }

  const handleConfirmSave = async () => {
    if (!pending) return
    setIsSaving(true)
    setError('')
    try {
      await api.saveRule(tujuan, pending.parameter)
      await load()
      onSaved(`Aturan ${config.title} disimpan`)
    } catch (saveError: unknown) {
      setError(getErrorMessage(saveError))
    } finally {
      setIsSaving(false)
      setPending(null)
    }
  }

  const handleReset = () => {
    applyParameter(defaults)
    setError('')
    onSaved('Form dikembalikan ke nilai default (belum disimpan)')
  }

  const current = activeRule?.parameter ?? defaults
  const bannerText = isLoading
    ? 'Memuat aturan dari server...'
    : `${activeRule ? '' : 'Belum ada aturan tersimpan; memakai nilai default. '}${describe(
        current,
        config,
      )}. Persentase dihitung dari ${config.penyebut}.`

  return (
    <>
      <div className={styles.banner}>
        <RuleIcon name="badge" />
        <div className={styles.bt}>
          <b>Aturan {config.title}</b>
          <span>{bannerText}</span>
          {activeRule && (
            <span className={styles.live}>
              <i />
              Aktif Digunakan
            </span>
          )}
        </div>
      </div>

      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      <div className={styles.cols}>
        <section className={`${styles.card} ${styles.cfg}`}>
          <header>
            <h2>Konfigurasi Aturan {config.title}</h2>
            <p>
              Batas lulus menentukan status Lulus/Remedial setiap{' '}
              {config.satuan}. Target dipakai di dashboard untuk menandai
              apakah capaian sudah memenuhi sasaran. Perubahan langsung
              berlaku di dashboard, daftar, dan rekap PDF.
            </p>
          </header>

          <div className={styles.f}>
            <label htmlFor="peserta-rule-name">Nama Aturan</label>
            <input
              id="peserta-rule-name"
              type="text"
              maxLength={100}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </div>

          <div className={config.withYear ? styles.trio : styles.duo}>
            <div className={styles.f}>
              <label htmlFor="peserta-rule-batas">
                {config.batasLabel} ({min}–{max})
              </label>
              <input
                id="peserta-rule-batas"
                type="number"
                min={min}
                max={max}
                step={1}
                value={batas}
                onChange={(event) => setBatas(event.target.value)}
              />
            </div>
            <div className={styles.f}>
              <label htmlFor="peserta-rule-target">
                Target {config.satuan} lulus (%)
              </label>
              <input
                id="peserta-rule-target"
                type="number"
                min={1}
                max={100}
                step={1}
                value={target}
                onChange={(event) => setTarget(event.target.value)}
              />
            </div>
            {config.withYear && (
              <div className={styles.f}>
                <label htmlFor="peserta-rule-tahun">Tahun target</label>
                <input
                  id="peserta-rule-tahun"
                  type="number"
                  min={tahunIni}
                  step={1}
                  value={tahun}
                  onChange={(event) => setTahun(event.target.value)}
                />
              </div>
            )}
          </div>

          <div className={styles.rg}>
            <div className={`${styles.rc} ${styles.g}`}>
              <small>Lulus</small>
              <strong>≥ {batas || '—'}</strong>
            </div>
            <div className={`${styles.rc} ${styles.y}`}>
              <small>Remedial</small>
              <strong>&lt; {batas || '—'}</strong>
            </div>
            <div className={styles.rc}>
              <small>Target</small>
              <strong>
                {target || '—'}%{config.withYear ? ` • ${tahun || '—'}` : ''}
              </strong>
            </div>
          </div>

          <div className={styles.acts2}>
            <button type="button" className={styles.rst} onClick={handleReset}>
              <RuleIcon name="reset" />
              Reset Default
            </button>
            <button
              type="button"
              className={styles.sv}
              disabled={isSaving || isLoading}
              onClick={() => void handleSave()}
            >
              <ScoreIcon name="save" />
              {isSaving ? 'Menyimpan...' : 'Simpan Perubahan Aturan'}
            </button>
          </div>
        </section>

        <section className={`${styles.card} ${styles.vers}`}>
          <div className={styles.vh}>
            <h2>Daftar Versi Aturan</h2>
            <span className={`${styles.chip} ${styles.vchip}`}>
              {versions.length} Versi
            </span>
          </div>
          <div className={styles.vl}>
            {versions.length === 0 ? (
              <p className={styles.state}>
                {isLoading
                  ? 'Memuat versi...'
                  : 'Belum ada versi tersimpan. Nilai default sedang dipakai.'}
              </p>
            ) : (
              versions.map((version, index) => (
                <button
                  key={version.versi}
                  type="button"
                  className={`${styles.ver} ${
                    selectedVersion === index ? styles.on : ''
                  }`}
                  aria-pressed={selectedVersion === index}
                  onClick={() => setSelectedVersion(index)}
                >
                  <span className={styles.r}>
                    <b>{version.parameter.nama ?? `Versi ${version.versi}`}</b>
                    <span className={styles.bd}>
                      {version.aktif ? 'Aktif' : 'Nonaktif'}
                    </span>
                  </span>
                  <span className={styles.d}>
                    {describe(version.parameter, config)}
                  </span>
                  <span className={styles.m}>
                    Berlaku sejak {formatDate(version.berlaku_sejak)} •{' '}
                    {version.dibuat_oleh.username}
                  </span>
                </button>
              ))
            )}
          </div>
        </section>
      </div>
      {pending && (
        <KonfirmasiAturanDialog
          judul={`Aturan ${config.title}`}
          perubahan={pending.perubahan}
          isSaving={isSaving}
          onCancel={() => setPending(null)}
          onConfirm={() => void handleConfirmSave()}
        />
      )}
    </>
  )
}

export default PesertaRulePanel
