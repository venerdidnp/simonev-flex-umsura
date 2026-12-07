import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'

import { api } from '../services/api'
import type { Admin } from '../services/api'
import { AuthContext } from './auth-context'

type AuthProviderProps = {
  children: ReactNode
}

function AuthProvider({ children }: AuthProviderProps) {
  const [admin, setAdmin] = useState<Admin | null>(null)
  const [isReady, setIsReady] = useState(false)

  useEffect(() => {
    let active = true

    api
      .me()
      .then((response) => {
        if (active) {
          setAdmin(response.admin)
        }
      })
      .catch(() => {
        if (active) {
          setAdmin(null)
        }
      })
      .finally(() => {
        if (active) {
          setIsReady(true)
        }
      })

    return () => {
      active = false
    }
  }, [])

  const login = async (username: string, password: string) => {
    const response = await api.login(username, password)
    setAdmin(response.admin)
    setIsReady(true)
  }

  const logout = async () => {
    try {
      await api.logout()
    } finally {
      setAdmin(null)
      setIsReady(true)
    }
  }

  return (
    <AuthContext.Provider value={{ admin, isReady, login, logout }}>
      {children}
    </AuthContext.Provider>
  )
}

export default AuthProvider
