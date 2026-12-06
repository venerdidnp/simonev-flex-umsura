import { useState } from 'react'

import chevronDownIcon from '../assets/icons/chevron-down.svg'
import AppLayout from '../components/AppLayout'
import RecommendationIcon from '../components/RecommendationIcons'
import styles from './CandidatesPage.module.css'

type Candidate = {
  nim: string
  nama: string
  prodi: string
  s1: number
  s2: number
  s3: number
  s4: number
  s5: number | null
  kategori: string | null
}

const candidates: Candidate[] = [
  {
    nim: '00000000001',
    nama: 'Nama Contoh A',
    prodi: 'Prodi Contoh',
    s1: 75,
    s2: 80,
    s3: 82,
    s4: 480,
    s5: 520,
    kategori: 'Sangat Bagus',
  },
  {
    nim: '00000000002',
    nama: 'Nama Contoh B',
    prodi: 'Prodi Contoh',
    s1: 65,
    s2: 70,
    s3: 68,
    s4: 360,
    s5: 390,
    kategori: 'Cukup',
  },
  {
    nim: '00000000003',
    nama: 'Nama Contoh C',
    prodi: 'Prodi Contoh',
    s1: 70,
    s2: 72,
    s3: 74,
    s4: 410,
    s5: null,
    kategori: null,
  },
]

function CandidatesPage() {
  const [standard, setStandard] = useState('440')
  const [prodi, setProdi] = useState('')
  const [angkatan, setAngkatan] = useState('2024')
  const [activeThreshold, setActiveThreshold] = useState(440)

  const handleCalculate = () => {
    setActiveThreshold(Number(standard))
  }

  return (
    <AppLayout
      activeNav="candidates"
      label="Kandidat Rekomendasi"
      labelIcon={<RecommendationIcon name="candidate" />}
    >
      <div className={styles.rule}>
        <span className={styles.ms}>rule</span>
        <p>
          <b>Aturan Evaluasi Aktif:</b> Standar kelulusan TOEIC Int. (S5) ≥{' '}
          {activeThreshold} dan kelengkapan skor Semester 1–5.
        </p>
      </div>

      <section className={styles.card}>
        <div className={styles.filt}>
          <div className={`${styles.fl} ${styles.w}`}>
            <label htmlFor="candidate-standard">Standar</label>
            <div className={styles.selw}>
              <select
                id="candidate-standard"
                value={standard}
                onChange={(event) => setStandard(event.target.value)}
              >
                <option value="440">
                  TOEIC Int. (S5) ≥ 440 (Aturan Aktif)
                </option>
                <option value="500">TOEIC Int. (S5) ≥ 500</option>
              </select>
              <img
                className={styles.sel}
                src={chevronDownIcon}
                alt=""
                aria-hidden="true"
              />
            </div>
          </div>

          <div className={styles.fl}>
            <label htmlFor="candidate-prodi">Prodi</label>
            <div className={styles.selw}>
              <select
                id="candidate-prodi"
                value={prodi}
                onChange={(event) => setProdi(event.target.value)}
              >
                <option value="">Semua Prodi</option>
                <option value="prodi-contoh">Prodi Contoh</option>
              </select>
              <img
                className={styles.sel}
                src={chevronDownIcon}
                alt=""
                aria-hidden="true"
              />
            </div>
          </div>

          <div className={styles.fl}>
            <label htmlFor="candidate-angkatan">Angkatan</label>
            <div className={styles.selw}>
              <select
                id="candidate-angkatan"
                value={angkatan}
                onChange={(event) => setAngkatan(event.target.value)}
              >
                <option value="2024">2024</option>
                <option value="2023">2023</option>
              </select>
              <img
                className={styles.sel}
                src={chevronDownIcon}
                alt=""
                aria-hidden="true"
              />
            </div>
          </div>

          <div className={styles.fbtn}>
            <button
              type="button"
              className={styles.hit}
              onClick={handleCalculate}
            >
              <RecommendationIcon name="calculate" />
              Hitung
            </button>
            <button
              type="button"
              className={styles.exp}
              onClick={() => window.print()}
            >
              <RecommendationIcon name="print" />
              Ekspor PDF
            </button>
          </div>
        </div>
      </section>

      <section className={`${styles.card} ${styles.tcard2}`}>
        <div className={styles.tw}>
          <table className={styles.kt}>
            <thead>
              <tr>
                <th>NIM</th>
                <th>Nama</th>
                <th>Prodi</th>
                <th className={styles.n}>Map (S1)</th>
                <th className={styles.n}>MKU (S2)</th>
                <th className={styles.n}>Conv. (S3)</th>
                <th className={styles.n}>TOEIC Bel. (S4)</th>
                <th className={styles.n}>TOEIC Int. (S5)</th>
                <th>Kategori</th>
                <th>Status</th>
                <th>Aturan Terpenuhi / Tidak</th>
              </tr>
            </thead>
            <tbody>
              {candidates.map((candidate) => {
                const incomplete = candidate.s5 === null
                const recommended =
                  candidate.s5 !== null && candidate.s5 >= activeThreshold

                const statusLabel = incomplete
                  ? 'DATA BELUM LENGKAP'
                  : recommended
                    ? 'RECOMMENDED'
                    : 'NOT RECOMMENDED'
                const statusClass = incomplete
                  ? styles.wr
                  : recommended
                    ? styles.ok
                    : styles.no
                const ruleText = incomplete
                  ? 'Skor TOEIC Int. belum ada'
                  : recommended
                    ? `TOEIC ≥ ${activeThreshold} ✓, Skor Lengkap ✓`
                    : `TOEIC < ${activeThreshold} ✗`
                const ruleClass = recommended
                  ? `${styles.ar} ${styles.arOk}`
                  : styles.ar
                const s5Class = `${styles.n} ${styles.s5} ${
                  candidate.s5 === null
                    ? styles.na
                    : candidate.s5 >= activeThreshold
                      ? ''
                      : styles.off
                }`

                return (
                  <tr key={candidate.nim}>
                    <td>{candidate.nim}</td>
                    <td className={styles.nm}>{candidate.nama}</td>
                    <td className={styles.pr}>{candidate.prodi}</td>
                    <td className={styles.n}>{candidate.s1}</td>
                    <td className={styles.n}>{candidate.s2}</td>
                    <td className={styles.n}>{candidate.s3}</td>
                    <td className={styles.n}>{candidate.s4}</td>
                    <td className={s5Class}>
                      {candidate.s5 ?? '–'}
                    </td>
                    <td
                      className={`${styles.kat} ${
                        incomplete ? styles.na : ''
                      }`}
                    >
                      {candidate.kategori ?? '–'}
                    </td>
                    <td>
                      <span className={`${styles.st} ${statusClass}`}>
                        {statusLabel}
                      </span>
                    </td>
                    <td className={ruleClass}>{ruleText}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>
    </AppLayout>
  )
}

export default CandidatesPage
