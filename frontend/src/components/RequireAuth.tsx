import { Navigate, Outlet } from 'react-router-dom'

import { useAuth } from '../auth/auth-context'
import styles from './RequireAuth.module.css'

function RequireAuth() {
  const { admin, isReady } = useAuth()

  if (!isReady) {
    return (
      <div className={styles.page} role="status" aria-live="polite">
        <span className={styles.spinner} aria-hidden="true" />
        Memeriksa sesi admin...
      </div>
    )
  }

  if (!admin) {
    return <Navigate to="/" replace />
  }

  return <Outlet />
}

export default RequireAuth
