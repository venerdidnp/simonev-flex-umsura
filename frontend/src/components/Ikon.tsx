/**
 * Icon outline FLEX: kanvas 24, garis 2, ujung membulat, warna ikut teks.
 * Icon untuk <img> memakai gaya yang sama di assets/icons.
 */
const gambar = {
  home: <path d="M3 11.2l8.2-6.9a1.2 1.2 0 0 1 1.6 0l8.2 6.9 M5 9.6v8.9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9.6 M10 20.5v-4a2 2 0 0 1 4 0v4" />,
  'user-search': (
    <>
      <circle cx="9" cy="7.5" r="3.5" />
      <path d="M3 20v-1a5 5 0 0 1 5-5h1" />
      <circle cx="15.5" cy="15.5" r="3.5" />
      <path d="M18 18l3 3" />
    </>
  ),
  'file-upload': <path d="M13.5 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8.5z M13.5 3v3.5a2 2 0 0 0 2 2H19 M12 17.5v-5 M9.5 14.5l2.5-2.5 2.5 2.5" />,
  award: (
    <>
      <circle cx="12" cy="9" r="6" />
      <path d="M8.2 13.7L7 21l5-2.7 5 2.7-1.2-7.3" />
      <circle cx="12" cy="9" r="1.6" fill="currentColor" stroke="none" />
    </>
  ),
  'id-card': (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2.5" />
      <circle cx="8.5" cy="10" r="1.8" />
      <path d="M6 15.5a2.6 2.6 0 0 1 5 0 M15 10h2.5 M15 14h2.5" />
    </>
  ),
  headset: (
    <>
      <path d="M4 13.5V12a8 8 0 0 1 16 0v1.5" />
      <rect x="3" y="13" width="4" height="6" rx="1.5" />
      <rect x="17" y="13" width="4" height="6" rx="1.5" />
      <path d="M19 19a2 2 0 0 1-2 2h-4" />
    </>
  ),
  sliders: (
    <>
      <path d="M4 7h8.5 M17.5 7H20" />
      <circle cx="15" cy="7" r="2.5" />
      <path d="M4 17h2.5 M11.5 17H20" />
      <circle cx="9" cy="17" r="2.5" />
    </>
  ),
  history: <path d="M3.5 4.5v5h5 M3.9 9.5A8.5 8.5 0 1 1 4.2 15.4 M12 7.5V12l3 2" />,
  users: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M3 20v-.5A5.5 5.5 0 0 1 8.5 14h1a5.5 5.5 0 0 1 5.5 5.5v.5 M15.5 4.7a3.4 3.4 0 0 1 0 6.6 M18 14.5a5.5 5.5 0 0 1 3 5v.5" />
    </>
  ),
  menu: <path d="M4 6.5h16 M4 12h16 M4 17.5h16" />,
  close: <path d="M6 6l12 12 M18 6L6 18" />,
  logout: <path d="M10 3.5H6a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h4 M9.5 12H20 M16 8l4 4-4 4" />,
  'cloud-upload': <path d="M7 18a4 4 0 0 1-.6-7.95 6 6 0 0 1 11.5 1.2A3.4 3.4 0 0 1 17.3 18 M12 20v-7 M9.2 15.3L12 12.5l2.8 2.8" />,
  download: <path d="M12 4v11 M7.5 10.5L12 15l4.5-4.5 M4.5 19.5h15" />,
  save: <path d="M5.5 3.5h10.6a2 2 0 0 1 1.4.6l2.4 2.4a2 2 0 0 1 .6 1.4v10.6a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2z M8 3.5V8h6.5V3.5 M7.5 20.5v-6h9v6" />,
  print: (
    <>
      <path d="M7 8V3.5h10V8 M7 17H5.5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H17" />
      <rect x="7" y="13.5" width="10" height="7" rx="1" />
    </>
  ),
  trash: <path d="M4 6.5h16 M9 6.5V5a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 5v1.5 M6 6.5l.9 12.1a2 2 0 0 0 2 1.9h6.2a2 2 0 0 0 2-1.9L18 6.5 M10 11v5 M14 11v5" />,
  pencil: <path d="M15.2 4.6a2.4 2.4 0 0 1 3.4 0l.8.8a2.4 2.4 0 0 1 0 3.4L8.8 19.4 4 20l.6-4.8z M13 6.8l4.2 4.2" />,
  table: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <path d="M3 9.5h18 M3 14.7h18 M9.5 9.5V20" />
    </>
  ),
  calendar: (
    <>
      <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
      <path d="M3.5 10.5h17 M8 3v4 M16 3v4" />
    </>
  ),
  calculator: (
    <>
      <rect x="5" y="3" width="14" height="18" rx="2.5" />
      <path d="M9 7.5h6" />
      <circle cx="9" cy="12.5" r="1.25" fill="currentColor" stroke="none" />
      <circle cx="15" cy="12.5" r="1.25" fill="currentColor" stroke="none" />
      <circle cx="9" cy="16.5" r="1.25" fill="currentColor" stroke="none" />
      <circle cx="15" cy="16.5" r="1.25" fill="currentColor" stroke="none" />
    </>
  ),
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="7" />
      <path d="M15.6 15.6l4.9 4.9" />
    </>
  ),
  send: <path d="M4 4.5l16.5 7.5L4 19.5 6.5 12z M6.5 12H12" />,
  reset: <path d="M4 4.5v5h5 M4.4 9.5A8 8 0 1 1 5.1 16" />,
  check: <path d="M5 12.5l4.7 4.7L19 7.5" />,
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11.5V16.5" />
      <circle cx="12" cy="7.8" r="1.25" fill="currentColor" stroke="none" />
    </>
  ),
  alert: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5v5" />
      <circle cx="12" cy="16.2" r="1.25" fill="currentColor" stroke="none" />
    </>
  ),
  warning: (
    <>
      <path d="M10.3 4.5a2 2 0 0 1 3.4 0l7 12a2 2 0 0 1-1.7 3H5a2 2 0 0 1-1.7-3z M12 9v4" />
      <circle cx="12" cy="16.3" r="1.25" fill="currentColor" stroke="none" />
    </>
  ),
  'check-circle': (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M8 12.3l2.8 2.8 5.2-5.4" />
    </>
  ),
  'x-circle': (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9 9l6 6 M15 9l-6 6" />
    </>
  ),
  'seal-check': <path d="M19.02 14.91A3.4 3.4 0 0 1 14.91 19.02A3.4 3.4 0 0 1 9.09 19.02A3.4 3.4 0 0 1 4.98 14.91A3.4 3.4 0 0 1 4.98 9.09A3.4 3.4 0 0 1 9.09 4.98A3.4 3.4 0 0 1 14.91 4.98A3.4 3.4 0 0 1 19.02 9.09A3.4 3.4 0 0 1 19.02 14.91z M8.6 12.2l2.4 2.4 4.4-4.6" />,
  'file-text': <path d="M13.5 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8.5z M13.5 3v3.5a2 2 0 0 0 2 2H19 M9 13h6 M9 17h3.5" />,
  bot: (
    <>
      <rect x="4" y="8" width="16" height="12" rx="3" />
      <path d="M12 8V5.5" />
      <circle cx="12" cy="4.3" r="1.25" fill="currentColor" stroke="none" />
      <circle cx="9" cy="12.8" r="1.25" fill="currentColor" stroke="none" />
      <circle cx="15" cy="12.8" r="1.25" fill="currentColor" stroke="none" />
      <path d="M10 16.5h4" />
    </>
  ),
} as const

export type IkonName = keyof typeof gambar

type IkonProps = {
  name: IkonName
  className?: string
}

function Ikon({ name, className }: IkonProps) {
  return (
    <svg
      className={className}
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {gambar[name]}
    </svg>
  )
}

export default Ikon
