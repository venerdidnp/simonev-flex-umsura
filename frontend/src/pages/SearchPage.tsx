import { useState } from 'react'
import type { FormEvent } from 'react'

import cariMahasiswaIcon from '../assets/icons/cari-mahasiswa.svg'
import downloadReportIcon from '../assets/icons/download-report.svg'
import recommendedIcon from '../assets/icons/recommended.svg'
import AppLayout from '../components/AppLayout'
import styles from './SearchPage.module.css'

const students = [
  { nim: '00000000001', name: 'Nama Contoh A', initials: 'CA' },
  { nim: '00000000002', name: 'Nama Contoh B', initials: 'CB' },
  { nim: '00000000003', name: 'Nama Contoh C', initials: 'CC' },
]

function SearchPage() {
  const [query, setQuery] = useState(students[0].nim)
  const [selectedNim, setSelectedNim] = useState(students[0].nim)

  const selectedStudent =
    students.find((student) => student.nim === selectedNim) ?? students[0]

  const handleQuickSelect = (nim: string) => {
    setQuery(nim)
    setSelectedNim(nim)
  }

  const handleSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const keyword = query.trim().toLowerCase()
    const match = students.find(
      (student) =>
        student.nim === keyword || student.name.toLowerCase() === keyword,
    )

    if (match) {
      setSelectedNim(match.nim)
    }
  }

  return (
    <AppLayout
      activeNav="search"
      label="Cari Mahasiswa"
      labelIcon={cariMahasiswaIcon}
    >
      <section className={`${styles.card} ${styles.search}`}>
        <form className={styles.sbox} role="search" onSubmit={handleSearch}>
          <span className={styles.ms}>search</span>
          <input
            type="search"
            value={query}
            placeholder="Cari berdasarkan NIM atau nama mahasiswa"
            aria-label="Cari mahasiswa"
            onChange={(event) => setQuery(event.target.value)}
          />
        </form>
        <div className={styles.quick}>
          <span className={styles.cap}>Contoh cepat:</span>
          {students.map((student) => (
            <button
              key={student.nim}
              type="button"
              className={`${styles.qc} ${
                selectedNim === student.nim ? styles.on : ''
              }`}
              onClick={() => handleQuickSelect(student.nim)}
            >
              {student.nim} • {student.name}
            </button>
          ))}
        </div>
      </section>

      <section className={`${styles.card} ${styles.prow}`}>
        <div className={styles.pav}>{selectedStudent.initials}</div>
        <div className={styles.pinfo}>
          <div className={styles.pname}>
            <h2>{selectedStudent.name}</h2>
            <span className={styles.cap}>NIM {selectedStudent.nim}</span>
          </div>
          <div className={styles.tg}>
            <span>S1 Teknik Informatika</span>
            <span>Fakultas Teknik</span>
            <span>Angkatan 2024</span>
          </div>
        </div>
        <div className={styles.acts}>
          <span className={styles.rec}>
            <img src={recommendedIcon} alt="" aria-hidden="true" />
            Recommended
          </span>
          <span className={styles.sb}>Sangat Bagus</span>
          <button type="button" className={styles.dl}>
            <img src={downloadReportIcon} alt="" aria-hidden="true" />
            Unduh Laporan Individu (PDF)
          </button>
        </div>
      </section>

      <div className={styles.stats}>
        <div className={styles.st}>
          <span className={styles.cap}>Mapping S1 (Pre-test)</span>
          <div className={styles.sv}>
            <span className={styles.big}>540</span>
            <span className={styles.cap}>skala 10–990</span>
          </div>
        </div>
        <div className={styles.st}>
          <span className={styles.cap}>TOEIC Asli S5</span>
          <div className={styles.sv}>
            <span className={`${styles.big} ${styles.g}`}>815</span>
            <span className={styles.cap}>skala 10–990</span>
          </div>
        </div>
        <div className={`${styles.st} ${styles.gn}`}>
          <span className={styles.cap}>Peningkatan</span>
          <span className={styles.gp}>+275 poin</span>
        </div>
        <div className={styles.st}>
          <span className={styles.cap}>Rata-rata Nilai Kelas S2–S3</span>
          <div className={styles.sv}>
            <span className={styles.big}>88.5</span>
            <span className={styles.cap}>skala 0–100</span>
          </div>
        </div>
      </div>

      <div className={styles.tgrid}>
        <section className={`${styles.card} ${styles.tcard}`}>
          <div className={styles.row}>
            <h3 className={styles.h3}>Rincian Skor 5 Semester</h3>
            <span className={styles.chip}>5 Evaluasi</span>
          </div>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Semester</th>
                  <th>Komponen Evaluasi</th>
                  <th>Skor / Nilai</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Semester 1</td>
                  <td>Skor Mapping (Pre-test)</td>
                  <td>540 / 990</td>
                </tr>
                <tr>
                  <td>Semester 2</td>
                  <td>Nilai MKU Bahasa Inggris</td>
                  <td>86 / 100</td>
                </tr>
                <tr>
                  <td>Semester 3</td>
                  <td>Nilai English Conversation</td>
                  <td>91 / 100</td>
                </tr>
                <tr>
                  <td>Semester 4</td>
                  <td>Skor TOEIC Pembelajaran</td>
                  <td>720 / 990</td>
                </tr>
                <tr className={styles.last}>
                  <td>Semester 5</td>
                  <td>Skor TOEIC Internasional Asli</td>
                  <td>815 / 990</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section className={`${styles.card} ${styles.tcard}`}>
          <div>
            <h3 className={styles.h3}>
              Tren Perkembangan Skor (Semester 1–5)
            </h3>
            <p className={styles.sub2}>
              Progresi gabungan Skala TOEIC (10–990) &amp; Skala Nilai (0–100)
            </p>
          </div>
          <div className={styles.legend}>
            <span className={styles.cap}>
              <i style={{ background: '#2e7d32' }} />
              Skala TOEIC (10–990)
            </span>
            <span className={styles.cap}>
              <i style={{ background: '#66bb6a' }} />
              Skala Nilai Kelas (0–100)
            </span>
          </div>
          <svg
            className={styles.chart}
            viewBox="0 0 430 190"
            role="img"
            aria-label="Grafik tren skor semester 1 sampai 5"
          >
            <defs>
              <linearGradient id="trenArea" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#2e7d32" stopOpacity=".18" />
                <stop offset="1" stopColor="#2e7d32" stopOpacity="0" />
              </linearGradient>
            </defs>
            <text
              x="30"
              y="30"
              style={{ fill: '#2e7d32', fontWeight: 600 }}
            >
              TOEIC (10–990)
            </text>
            <text x="400" y="30" textAnchor="end">
              Nilai (0–100)
            </text>
            <line
              x1="30"
              x2="400"
              y1="167"
              y2="167"
              stroke="#dcece0"
              strokeDasharray="3 3"
            />
            <text x="26" y="170" textAnchor="end">
              0
            </text>
            <text x="404" y="170">
              0
            </text>
            <line
              x1="30"
              x2="400"
              y1="128.5"
              y2="128.5"
              stroke="#dcece0"
              strokeDasharray="3 3"
            />
            <text x="26" y="131.5" textAnchor="end">
              330
            </text>
            <text x="404" y="131.5">
              33
            </text>
            <line
              x1="30"
              x2="400"
              y1="90"
              y2="90"
              stroke="#dcece0"
              strokeDasharray="3 3"
            />
            <text x="26" y="93" textAnchor="end">
              660
            </text>
            <text x="404" y="93">
              66
            </text>
            <line
              x1="30"
              x2="400"
              y1="51.9"
              y2="51.9"
              stroke="#dcece0"
              strokeDasharray="3 3"
            />
            <text x="26" y="54.9" textAnchor="end">
              990
            </text>
            <text x="404" y="54.9">
              100
            </text>
            <path
              d="M61,105 C93.64,105 109.96,68 142.6,68 C175.16,68 191.44,62.3 224,62.3 C256.6,62.3 272.9,83.2 305.5,83.2 C334.9,83.2 349.6,72.1 379,72.1 L379,167 L61,167 Z"
              fill="url(#trenArea)"
            />
            <path
              d="M61,105 C93.64,105 109.96,68 142.6,68 C175.16,68 191.44,62.3 224,62.3 C256.6,62.3 272.9,83.2 305.5,83.2 C334.9,83.2 349.6,72.1 379,72.1"
              fill="none"
              stroke="#2e7d32"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            <rect
              x="46"
              y="82"
              width="30"
              height="13"
              rx="6.5"
              fill="#f1f8f2"
              stroke="#dcece0"
            />
            <text className={styles.vl} x="61" y="91.5" textAnchor="middle">
              540
            </text>
            <circle
              cx="61"
              cy="105"
              r="4"
              fill="#fff"
              stroke="#2e7d32"
              strokeWidth="2"
            />
            <text x="61" y="181" textAnchor="middle">
              S1 (Map)
            </text>
            <rect
              x="130.6"
              y="45"
              width="24"
              height="13"
              rx="6.5"
              fill="#f1f8f2"
              stroke="#dcece0"
            />
            <text
              className={styles.vl}
              x="142.6"
              y="54.5"
              textAnchor="middle"
            >
              86
            </text>
            <circle
              cx="142.6"
              cy="68"
              r="4"
              fill="#fff"
              stroke="#2e7d32"
              strokeWidth="2"
            />
            <text x="142.6" y="181" textAnchor="middle">
              S2 (MKU)
            </text>
            <rect
              x="212"
              y="39.3"
              width="24"
              height="13"
              rx="6.5"
              fill="#f1f8f2"
              stroke="#dcece0"
            />
            <text className={styles.vl} x="224" y="48.8" textAnchor="middle">
              91
            </text>
            <circle
              cx="224"
              cy="62.3"
              r="4"
              fill="#fff"
              stroke="#2e7d32"
              strokeWidth="2"
            />
            <text x="224" y="181" textAnchor="middle">
              S3 (Conv)
            </text>
            <rect
              x="290.5"
              y="60.2"
              width="30"
              height="13"
              rx="6.5"
              fill="#f1f8f2"
              stroke="#dcece0"
            />
            <text
              className={styles.vl}
              x="305.5"
              y="69.7"
              textAnchor="middle"
            >
              720
            </text>
            <circle
              cx="305.5"
              cy="83.2"
              r="4"
              fill="#fff"
              stroke="#2e7d32"
              strokeWidth="2"
            />
            <text x="305.5" y="181" textAnchor="middle">
              S4 (Sim)
            </text>
            <rect
              x="367"
              y="49.1"
              width="24"
              height="13"
              rx="6.5"
              fill="#2e7d32"
            />
            <text
              x="379"
              y="58.6"
              textAnchor="middle"
              style={{ fill: '#fff', fontWeight: 600 }}
            >
              815
            </text>
            <circle
              cx="379"
              cy="72.1"
              r="4"
              fill="#2e7d32"
              stroke="#fff"
              strokeWidth="2"
            />
            <text
              x="379"
              y="181"
              textAnchor="middle"
              style={{ fill: '#2e7d32', fontWeight: 600 }}
            >
              S5 (Asli)
            </text>
          </svg>
        </section>
      </div>
    </AppLayout>
  )
}

export default SearchPage
