import { useState } from 'react'
import type { ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'

import { useAuth } from '../auth/auth-context'
import ChatAssistant from './ChatAssistant'
import { clearChatSession } from './chatSession'
import styles from './AppLayout.module.css'

export type NavKey =
  | 'dashboard'
  | 'search'
  | 'input'
  | 'dosen'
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
    key: 'dosen',
    icon: 'badge',
    label: 'Data TOEFL Dosen',
    to: '/dosen',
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
  const { admin, logout } = useAuth()
  const navigate = useNavigate()
  const [isLoggingOut, setIsLoggingOut] = useState(false)
  const initials = (admin?.username ?? 'AP')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()

  const handleLogout = async () => {
    if (isLoggingOut) return
    setIsLoggingOut(true)
    clearChatSession()
    try {
      await logout()
    } finally {
      navigate('/', { replace: true })
    }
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
            <div className={styles.av}>{initials || 'AP'}</div>
            <div>
              <b>{admin?.username ?? 'Admin Pusat Bahasa'}</b>
              <span className={styles.cap}>Staf Internal</span>
            </div>
          </div>
          <button
            type="button"
            className={styles.out}
            disabled={isLoggingOut}
            onClick={handleLogout}
          >
            <span className={styles.ms}>logout</span>
            {isLoggingOut ? 'Keluar...' : 'Keluar'}
          </button>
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
      <ChatAssistant />
    </div>
  )
}

export default AppLayout
