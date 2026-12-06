import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

import styles from './AppLayout.module.css'

export type NavKey =
  | 'dashboard'
  | 'search'
  | 'input'
  | 'candidates'
  | 'audit'
  | 'rules'

const navItems: {
  key: NavKey
  icon: string
  label: string
  to?: string
}[] = [
  { key: 'dashboard', icon: 'home', label: 'Dashboard Analitik', to: '/dashboard' },
  {
    key: 'search',
    icon: 'person_search',
    label: 'Cari Mahasiswa',
    to: '/cari-mahasiswa',
  },
  {
    key: 'input',
    icon: 'upload_file',
    label: 'Input & Impor Skor',
    to: '/input-skor',
  },
  {
    key: 'candidates',
    icon: 'workspace_premium',
    label: 'Kandidat Rekomendasi',
    to: '/kandidat-rekomendasi',
  },
  { key: 'audit', icon: 'history', label: 'Log Audit', to: '/log-audit' },
  { key: 'rules', icon: 'tune', label: 'Aturan', to: '/aturan' },
]

type AppLayoutProps = {
  activeNav: NavKey
  label: string
  labelIcon: ReactNode
  actions?: ReactNode
  children: ReactNode
}

function AppLayout({
  activeNav,
  label,
  labelIcon,
  actions,
  children,
}: AppLayoutProps) {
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
            {navItems.map((item) => {
              const className = `${styles.nav} ${
                activeNav === item.key ? styles.on : ''
              }`
              const content = (
                <>
                  <span className={styles.ms}>{item.icon}</span>
                  <span>{item.label}</span>
                </>
              )

              if (item.to) {
                return (
                  <Link
                    key={item.key}
                    to={item.to}
                    className={className}
                    aria-current={
                      activeNav === item.key ? 'page' : undefined
                    }
                  >
                    {content}
                  </Link>
                )
              }

              return (
                <a
                  key={item.key}
                  href="#"
                  className={className}
                  onClick={(event) => event.preventDefault()}
                >
                  {content}
                </a>
              )
            })}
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
          <div className={styles.label}>
            {typeof labelIcon === 'string' ? (
              <img src={labelIcon} alt="" aria-hidden="true" />
            ) : (
              labelIcon
            )}
            {label}
          </div>
          {actions && <div className={styles.ctrl}>{actions}</div>}
        </header>
        {children}
      </div>
    </div>
  )
}

export default AppLayout
