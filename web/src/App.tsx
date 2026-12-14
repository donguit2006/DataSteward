import { lazy, Suspense } from 'react'
import { Navigate, NavLink, Route, Routes } from 'react-router'
import { IncidentDetailPage } from './pages/IncidentDetailPage'
import { IncidentsPage } from './pages/IncidentsPage'

// Thư viện đồ thị khá nặng, chỉ tải khi mở trang cần nó.
const LineagePage = lazy(() => import('./pages/LineagePage'))

export default function App() {
  return (
    <div className="layout">
      <nav className="sidebar" aria-label="Điều hướng chính">
        <p className="brand">DataSteward</p>
        <NavLink to="/incidents">Sự cố</NavLink>
        <NavLink to="/lineage">Lineage</NavLink>
      </nav>
      <main>
        <Suspense fallback={<p className="notice">Đang tải…</p>}>
        <Routes>
          <Route path="/" element={<Navigate to="/incidents" replace />} />
          <Route path="/incidents" element={<IncidentsPage />} />
          <Route path="/incidents/:id" element={<IncidentDetailPage />} />
          <Route path="/lineage" element={<LineagePage />} />
          <Route path="*" element={<h1>Không có trang này</h1>} />
        </Routes>
        </Suspense>
      </main>
    </div>
  )
}
