import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'

import CandidatesPage from './pages/CandidatesPage'
import DashboardPage from './pages/DashboardPage'
import InputScorePage from './pages/InputScorePage'
import LogAuditPage from './pages/LogAuditPage'
import LoginPage from './pages/LoginPage'
import RulesPage from './pages/RulesPage'
import SearchPage from './pages/SearchPage'

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<LoginPage />} />
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/cari-mahasiswa" element={<SearchPage />} />
        <Route path="/input-skor" element={<InputScorePage />} />
        <Route
          path="/kandidat-rekomendasi"
          element={<CandidatesPage />}
        />
        <Route path="/log-audit" element={<LogAuditPage />} />
        <Route path="/aturan" element={<RulesPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  )
}

export default App
