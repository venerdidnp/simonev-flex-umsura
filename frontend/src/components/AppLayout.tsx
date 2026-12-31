import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'

import Ikon from './Ikon'
import type { IkonName } from './Ikon'
import { useAuth } from '../auth/auth-context'
import ChatAssistant from './ChatAssistant'
import { clearChatSession } from './chatSession'
import { TAMPILKAN_DOSEN_TENDIK } from '../fitur'
import styles from './AppLayout.module.css'

export type NavKey =
  | 'dashboard'
  | 'search'
  | 'input'
  | 'dosen'
  | 'tendik'
  | 'candidates'
  | 'audit'
  | 'rules'

type NavItem = {
  key: NavKey
  icon: IkonName
  label: string
  to: string
}

/** Menu dikelompokkan per jenis peserta; judul null = tanpa judul. */
const navGroups: { title: string | null; items: NavItem[] }[] = [
  {
    title: null,
    items: [
      { key: 'dashboard', icon: 'home', label: 'Dashboard Analitik', to: '/dashboard' },
    ],
  },
  {
    title: 'Mahasiswa',
    items: [
      {
        key: 'search',
        icon: 'user-search',
        label: 'Cari Mahasiswa',
        to: '/cari-mahasiswa',
      },
      {
        key: 'input',
        icon: 'file-upload',
        label: 'Input & Impor Skor',
        to: '/input-skor',
      },
      {
        key: 'candidates',
        icon: 'award',
        label: 'Kandidat Rekomendasi',
        to: '/kandidat-rekomendasi',
      },
    ],
  },
  {
    title: 'Dosen',
    items: [
      { key: 'dosen', icon: 'id-card', label: 'Skor TOEFL', to: '/dosen' },
    ],
  },
  {
    title: 'Tendik',
    items: [
      {
        key: 'tendik',
        icon: 'headset',
        label: 'Office Communication',
        to: '/tendik',
      },
    ],
  },
  {
    title: 'Sistem',
    items: [
      { key: 'rules', icon: 'sliders', label: 'Aturan Kelulusan', to: '/aturan' },
      { key: 'audit', icon: 'history', label: 'Log Audit', to: '/log-audit' },
    ],
  },
]

/** Sama dengan breakpoint di AppLayout.module.css. */
const MOBILE_QUERY = '(max-width: 1024px)'

type AppLayoutProps = {
  activeNav: NavKey
  label: string
  labelIcon: ReactNode
  actions?: ReactNode
  /**
   * Kontrol yang menempel di sebelah label (kiri), mis. pilihan
   * Mahasiswa/Dosen/Tendik, agar posisinya tidak bergeser saat isi
   * `actions` berubah.
   */
  labelExtra?: ReactNode
  /**
   * Label halaman dijadikan judul tingkat 1 (a11y). Matikan bila halaman
   * sudah punya <h1> sendiri, agar tidak ada dua h1 dalam satu halaman.
   */
  labelSebagaiH1?: boolean
  children: ReactNode
}

function AppLayout({
  activeNav,
  label,
  labelIcon,
  actions,
  labelExtra,
  labelSebagaiH1 = true,
  children,
}: AppLayoutProps) {
  const { admin, logout } = useAuth()
  const navigate = useNavigate()
  const [isLoggingOut, setIsLoggingOut] = useState(false)
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)

  // Laci menu (layar sempit): kunci scroll halaman, Esc menutup, fokus
  // pindah ke tombol tutup, dan laci tertutup sendiri bila layar melebar.
  useEffect(() => {
    if (!isMenuOpen) return
    const media = window.matchMedia(MOBILE_QUERY)
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeButtonRef.current?.focus()

    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsMenuOpen(false)
        menuButtonRef.current?.focus()
      }
    }
    const handleMedia = (event: MediaQueryListEvent) => {
      if (!event.matches) setIsMenuOpen(false)
    }
    document.addEventListener('keydown', handleKey)
    media.addEventListener('change', handleMedia)
    return () => {
      document.body.style.overflow = previousOverflow
      document.removeEventListener('keydown', handleKey)
      media.removeEventListener('change', handleMedia)
    }
  }, [isMenuOpen])

  const closeMenu = (returnFocus = false) => {
    setIsMenuOpen(false)
    if (returnFocus) menuButtonRef.current?.focus()
  }
  // Username email: inisial dari bagian sebelum "@" (venerdi.dinarsa -> VD).
  const initials = (admin?.username ?? 'AP')
    .split('@')[0]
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
      <header className={styles.mobileBar}>
        <button
          ref={menuButtonRef}
          type="button"
          className={styles.burger}
          aria-label="Buka menu"
          aria-expanded={isMenuOpen}
          aria-controls="app-sidebar"
          onClick={() => setIsMenuOpen(true)}
        >
          <Ikon name="menu" className={styles.ms} />
        </button>
        <Link
          to="/dashboard"
          className={styles.mobileLogo}
          aria-label="UMSURA Pusat Bahasa"
        >
          <img alt="UMSURA Pusat Bahasa" src="/logo-umsura-pusba.png" />
        </Link>
        <div className={styles.av} aria-hidden="true">
          {initials || 'AP'}
        </div>
      </header>

      <div
        className={`${styles.backdrop} ${isMenuOpen ? styles.show : ''}`}
        aria-hidden="true"
        onClick={() => closeMenu()}
      />

      <aside
        id="app-sidebar"
        className={`${styles.side} ${isMenuOpen ? styles.open : ''}`}
        aria-label="Navigasi"
      >
        <div className={styles.navArea}>
          <div className={styles.sideHead}>
            <Link
              to="/dashboard"
              className={styles.logo}
              aria-label="UMSURA Pusat Bahasa"
              onClick={() => closeMenu()}
            >
              <img alt="UMSURA Pusat Bahasa" src="/logo-umsura-pusba.png" />
            </Link>
            <button
              ref={closeButtonRef}
              type="button"
              className={styles.closeMenu}
              aria-label="Tutup menu"
              onClick={() => closeMenu(true)}
            >
              <Ikon name="close" className={styles.ms} />
            </button>
          </div>
          <nav className={styles.menu} aria-label="Menu utama">
            {navGroups
              .filter(
                (group) =>
                  TAMPILKAN_DOSEN_TENDIK ||
                  (group.title !== 'Dosen' && group.title !== 'Tendik'),
              )
              .map((group) => {
              const headingId = group.title
                ? `nav-group-${group.title.toLowerCase()}`
                : undefined
              return (
                <div
                  key={group.title ?? 'utama'}
                  className={styles.group}
                  role={group.title ? 'group' : undefined}
                  aria-labelledby={headingId}
                >
                  {group.title && (
                    <span id={headingId} className={styles.groupTitle}>
                      {group.title}
                    </span>
                  )}
                  {group.items.map((item) => (
                    <Link
                      key={item.key}
                      to={item.to}
                      className={`${styles.nav} ${
                        activeNav === item.key ? styles.on : ''
                      }`}
                      aria-current={
                        activeNav === item.key ? 'page' : undefined
                      }
                      onClick={() => closeMenu()}
                    >
                      <Ikon name={item.icon} className={styles.ms} />
                      <span>{item.label}</span>
                    </Link>
                  ))}
                </div>
              )
            })}
          </nav>
        </div>
        <div className={styles.me}>
          <div className={styles.prof}>
            <div className={styles.av}>{initials || 'AP'}</div>
            <div>
              <b>{admin?.username ?? 'Admin Pusat Bahasa'}</b>
              <span className={styles.cap}>
                {admin?.peran ?? 'Staf Internal'}
              </span>
            </div>
          </div>
          <button
            type="button"
            className={styles.out}
            disabled={isLoggingOut}
            onClick={handleLogout}
          >
            <Ikon name="logout" className={styles.ms} />
            {isLoggingOut ? 'Keluar...' : 'Keluar'}
          </button>
        </div>
      </aside>

      <main className={styles.main}>
        <header className={styles.top}>
          <div className={styles.lead}>
            <div
              className={styles.label}
              role={labelSebagaiH1 ? 'heading' : undefined}
              aria-level={labelSebagaiH1 ? 1 : undefined}
            >
              {typeof labelIcon === 'string' ? (
                <img src={labelIcon} alt="" aria-hidden="true" />
              ) : (
                labelIcon
              )}
              {label}
            </div>
            {labelExtra}
          </div>
          {actions && <div className={styles.ctrl}>{actions}</div>}
        </header>
        {children}
      </main>
      <ChatAssistant />
    </div>
  )
}

export default AppLayout
