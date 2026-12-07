import { createContext, useContext } from 'react'

import type { Admin } from '../services/api'

export type AuthContextValue = {
  admin: Admin | null
  isReady: boolean
  login: (username: string, password: string) => Promise<void>
  logout: () => Promise<void>
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext)

  if (!value) {
    throw new Error('useAuth harus digunakan di dalam AuthProvider.')
  }

  return value
}
