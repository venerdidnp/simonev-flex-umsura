import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'

import AuthProvider from './auth/AuthProvider'
import RequireAuth from './components/RequireAuth'
import CandidatesPage from './pages/CandidatesPage'
import DashboardPage from './pages/DashboardPage'
import DosenPage from './pages/DosenPage'
import InputScorePage from './pages/InputScorePage'
import LogAuditPage from './pages/LogAuditPage'
import LoginPage from './pages/LoginPage'
import RulesPage from './pages/RulesPage'
import SearchPage from './pages/SearchPage'
import TendikPage from './pages/TendikPage'
import { TAMPILKAN_DOSEN_TENDIK } from './fitur'

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/" element={<LoginPage />} />
          <Route element={<RequireAuth />}>
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/cari-mahasiswa" element={<SearchPage />} />
            <Route path="/input-skor" element={<InputScorePage />} />
            <Route
              path="/dosen"
              element={
                TAMPILKAN_DOSEN_TENDIK ? <DosenPage /> : <Navigate to="/dashboard" replace />
              }
            />
            <Route
              path="/tendik"
              element={
                TAMPILKAN_DOSEN_TENDIK ? <TendikPage /> : <Navigate to="/dashboard" replace />
              }
            />
            <Route
              path="/kandidat-rekomendasi"
              element={<CandidatesPage />}
            />
            <Route path="/log-audit" element={<LogAuditPage />} />
            <Route path="/aturan" element={<RulesPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  )
}

export default App
