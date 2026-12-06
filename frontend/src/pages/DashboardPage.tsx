import { Fragment, useState } from 'react'
import type { MouseEvent } from 'react'
import { Link } from 'react-router-dom'

import chevronDownIcon from '../assets/icons/chevron-down.svg'
import chevronRightIcon from '../assets/icons/chevron-right.svg'
import dashboardIcon from '../assets/icons/dashboard.svg'
import printIcon from '../assets/icons/print.svg'
import styles from './DashboardPage.module.css'

const navItems = [
  { icon: 'home', label: 'Dashboard Analitik' },
  { icon: 'person_search', label: 'Cari Mahasiswa' },
  { icon: 'upload_file', label: 'Input & Impor Skor' },
  { icon: 'workspace_premium', label: 'Kandidat Rekomendasi' },
  { icon: 'history', label: 'Log Audit' },
  { icon: 'tune', label: 'Aturan' },
]

const breadcrumbs = [
  'Tingkat Universitas',
  'Fakultas Teknik',
  'S1 Teknik Informatika',
]

function DashboardPage() {
  const [activeNav, setActiveNav] = useState(0)
  const [activeCrumb, setActiveCrumb] = useState(0)

  const handleDemoLink = (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault()
  }

  return (
    <div className={styles.layout}>
      <aside className={styles.side}>
        <div>
          <Link
            to="/dashboard"
            className={styles.logo}
            aria-label="UMSURA Pusat Bahasa"
          >
            <img alt="UMSURA Pusat Bahasa" src="/logo-umsura-pusba.png" />
          </Link>
          <nav className={styles.menu} aria-label="Menu utama">
            {navItems.map((item, index) => (
              <a
                key={item.label}
                href="#"
                className={`${styles.nav} ${activeNav === index ? styles.on : ''}`}
                aria-current={activeNav === index ? 'page' : undefined}
                onClick={(event) => {
                  event.preventDefault()
                  setActiveNav(index)
                }}
              >
                <span className={styles.ms}>{item.icon}</span>
                <span>{item.label}</span>
              </a>
            ))}
          </nav>
        </div>
        <div className={styles.me}>
          <div className={styles.prof}>
            <div className={styles.av}>AP</div>
            <div>
              <b>Admin Pusat Bahasa</b>
              <span className={styles.cap}>Staf Internal</span>
            </div>
          </div>
          <Link to="/" className={styles.out}>
            <span className={styles.ms}>logout</span>
            Keluar
          </Link>
        </div>
      </aside>

      <div className={styles.main}>
        <header className={styles.top}>
          <div className={styles.pillbtn} style={{ cursor: 'default' }}>
            <img src={dashboardIcon} alt="" aria-hidden="true" />
            Dashboard Analitik
          </div>
          <div className={styles.ctrl}>
            <div className={styles.selw}>
              <select aria-label="Filter angkatan">
                <option>Semua Angkatan</option>
                <option>Angkatan 2024</option>
                <option>Angkatan 2023</option>
              </select>
              <img
                className={styles.sel}
                src={chevronDownIcon}
                alt=""
                aria-hidden="true"
              />
            </div>
            <button
              type="button"
              className={styles.pillbtn}
              onClick={() => window.print()}
            >
              <img src={printIcon} alt="" aria-hidden="true" />
              Ekspor Rekap PDF
            </button>
          </div>
        </header>

        <section className={`${styles.card} ${styles.hero}`}>
          <div className={styles.hd}>
            <div>
              <h1 className={styles.h1}>
                Monitoring &amp; Evaluasi Program FLEX
              </h1>
              <p>
                Pusat Bahasa Universitas • Perbandingan Mapping (S1) dan TOEIC
                Asli (S5)
              </p>
            </div>
            <nav className={styles.crumbs} aria-label="Jalur drill-down">
              {breadcrumbs.map((crumb, index) => (
                <Fragment key={crumb}>
                  {index > 0 && (
                    <img
                      className={styles.crumb}
                      src={chevronRightIcon}
                      alt=""
                      aria-hidden="true"
                    />
                  )}
                  <button
                    type="button"
                    className={`${styles.cb} ${activeCrumb === index ? styles.on : ''}`}
                    onClick={() => setActiveCrumb(index)}
                  >
                    {crumb}
                  </button>
                </Fragment>
              ))}
            </nav>
          </div>

          <div className={styles.kpis}>
            <div className={styles.kpi}>
              <div className={styles.cap}>Total Mahasiswa</div>
              <div className={styles.kv}>
                <span className={styles.big}>60</span>
                <span className={styles.pill}>n = 60</span>
              </div>
              <div className={styles.ksub}>2 Angkatan • 3 Fakultas</div>
            </div>
            <div className={styles.kpi}>
              <div className={styles.cap}>Rata-rata Mapping (S1)</div>
              <div className={styles.kv}>
                <span className={styles.big}>498</span>
                <span className={styles.pill}>n = 60</span>
              </div>
              <div className={styles.ksub}>Pre-test skala 10–990</div>
            </div>
            <div className={styles.kpi}>
              <div className={styles.cap}>Rata-rata TOEIC Asli (S5)</div>
              <div className={styles.kv}>
                <span className={`${styles.big} ${styles.g}`}>712</span>
                <span className={styles.pill}>n = 60</span>
              </div>
              <div className={styles.ksub}>Skala 10–990</div>
            </div>
            <div className={styles.kpi}>
              <div className={styles.cap}>Rata-rata Peningkatan</div>
              <div className={styles.kv}>
                <span className={styles.gain}>+214 poin</span>
                <span className={styles.pill}>n = 60</span>
              </div>
              <div className={styles.ksub}>TOEIC S5 − Mapping S1</div>
            </div>
            <div className={styles.kpi}>
              <div className={styles.cap}>Kategori Sangat Bagus</div>
              <div className={styles.kv}>
                <span className={styles.big}>38.3%</span>
                <span className={styles.pill}>n = 60</span>
              </div>
              <div className={styles.ksub}>23 dari 60 mhs • ≥ 440</div>
            </div>
          </div>

          <div>
            <div className={styles.secH}>
              <h2 className={styles.h2}>Ringkasan Capaian per Fakultas</h2>
              <span className={styles.cap}>
                Klik baris atau grafik fakultas untuk melihat detail prodi
              </span>
            </div>
            <div className={styles.rows}>
              <a
                href="#"
                className={styles.frow}
                onClick={handleDemoLink}
              >
                <div className={styles.ava}>FT</div>
                <div className={styles.fname}>
                  <b>Fakultas Teknik</b>
                  <span className={styles.cap}>n = 22 mahasiswa</span>
                </div>
                <div className={styles.bars}>
                  <span className={styles.b1}>Mapping S1: 512</span>
                  <span className={styles.b2}>
                    TOEIC S5: 734<i>• +222 poin</i>
                  </span>
                </div>
                <div className={styles.fr}>
                  <span className={styles.cap}>
                    3 Cukup • 9 Bagus • 10 SB
                  </span>
                  <span className={styles.lnk}>Lihat Prodi →</span>
                </div>
              </a>
              <a
                href="#"
                className={styles.frow}
                onClick={handleDemoLink}
              >
                <div className={styles.ava}>FEB</div>
                <div className={styles.fname}>
                  <b>Ekonomi &amp; Bisnis</b>
                  <span className={styles.cap}>n = 20 mahasiswa</span>
                </div>
                <div className={styles.bars}>
                  <span className={styles.b1}>Mapping S1: 495</span>
                  <span className={styles.b2}>
                    TOEIC S5: 708<i>• +213 poin</i>
                  </span>
                </div>
                <div className={styles.fr}>
                  <span className={styles.cap}>
                    4 Cukup • 9 Bagus • 7 SB
                  </span>
                  <span className={styles.lnk}>Lihat Prodi →</span>
                </div>
              </a>
              <a
                href="#"
                className={styles.frow}
                onClick={handleDemoLink}
              >
                <div className={`${styles.ava} ${styles.d}`}>FIK</div>
                <div className={styles.fname}>
                  <b>Ilmu Kesehatan</b>
                  <span className={styles.cap}>n = 18 mahasiswa</span>
                </div>
                <div className={styles.bars}>
                  <span className={styles.b1}>Mapping S1: 484</span>
                  <span className={styles.b2}>
                    TOEIC S5: 690<i>• +206 poin</i>
                  </span>
                </div>
                <div className={styles.fr}>
                  <span className={styles.cap}>
                    4 Cukup • 8 Bagus • 6 SB
                  </span>
                  <span className={styles.lnk}>Lihat Prodi →</span>
                </div>
              </a>
            </div>
          </div>
        </section>

        <div className={styles.grid2}>
          <section className={`${styles.card} ${styles.col}`}>
            <div className={styles.row}>
              <h3 className={styles.h3}>Skor per Fakultas</h3>
              <span className={styles.chip}>3 Fakultas</span>
            </div>
            <div className={styles.list}>
              <div className={`${styles.sc} ${styles.top}`}>
                <div className={styles.row}>
                  <b>Fakultas Teknik</b>
                  <span className={styles.npill}>• n = 22</span>
                </div>
                <span className={styles.muted}>
                  Capaian rata-rata tertinggi
                </span>
                <div className={styles.tags}>
                  <span className={styles.t1}>S1: 512</span>
                  <span className={styles.t2}>S5: 734 (+222)</span>
                </div>
              </div>
              <div className={styles.sc}>
                <div className={styles.row}>
                  <b>Ekonomi &amp; Bisnis</b>
                  <span className={`${styles.npill} ${styles.w}`}>n = 20</span>
                </div>
                <div className={styles.tags}>
                  <span className={styles.t3}>S1: 495</span>
                  <span className={styles.t4}>S5: 708 (+213)</span>
                </div>
              </div>
              <div className={styles.sc}>
                <div className={styles.row}>
                  <b>Ilmu Kesehatan</b>
                  <span className={`${styles.npill} ${styles.w}`}>n = 18</span>
                </div>
                <div className={styles.tags}>
                  <span className={styles.t3}>S1: 484</span>
                  <span className={styles.t4}>S5: 690 (+206)</span>
                </div>
              </div>
            </div>
          </section>

          <section className={`${styles.card} ${styles.col} ${styles.y}`}>
            <div className={styles.row}>
              <h2 className={styles.h2}>Angkatan 2024 vs 2023</h2>
              <span className={styles.chip}>n = 30 / angkatan</span>
            </div>
            <div className={styles.yg}>
              <div className={styles.yc}>
                <div className={`${styles.yr} ${styles.hi}`}>2024</div>
                <div className={styles.ylab}>Mapping (S1)</div>
                <div className={styles.yv}>510</div>
                <span className={styles.pill}>n = 30 mhs</span>
              </div>
              <div className={styles.yc}>
                <div className={`${styles.yr} ${styles.hi}`}>2024</div>
                <div className={styles.ylab}>TOEIC Asli (S5)</div>
                <div className={`${styles.yv} ${styles.gr}`}>726</div>
                <span className={`${styles.dpill} ${styles.dk}`}>
                  +216 poin
                </span>
              </div>
              <div className={styles.yc}>
                <div className={styles.yr}>2023</div>
                <div className={styles.ylab}>Mapping (S1)</div>
                <div className={styles.yv}>486</div>
                <span className={styles.pill}>n = 30 mhs</span>
              </div>
              <div className={styles.yc}>
                <div className={styles.yr}>2023</div>
                <div className={styles.ylab}>TOEIC Asli (S5)</div>
                <div className={styles.yv}>698</div>
                <span className={styles.dpill}>+212 poin</span>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}

export default DashboardPage
