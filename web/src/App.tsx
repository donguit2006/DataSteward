import { Navigate, NavLink, Route, Routes } from 'react-router'
import { IncidentDetailPage } from './pages/IncidentDetailPage'
import { IncidentsPage } from './pages/IncidentsPage'

export default function App() {
  return (
    <div className="layout">
      <nav className="sidebar" aria-label="Điều hướng chính">
        <p className="brand">DataSteward</p>
        <NavLink to="/incidents">Sự cố</NavLink>
      </nav>
      <main>
        <Routes>
          <Route path="/" element={<Navigate to="/incidents" replace />} />
          <Route path="/incidents" element={<IncidentsPage />} />
          <Route path="/incidents/:id" element={<IncidentDetailPage />} />
          <Route path="*" element={<h1>Không có trang này</h1>} />
        </Routes>
      </main>
    </div>
  )
}
