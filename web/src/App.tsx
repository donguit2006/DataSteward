import { lazy, Suspense } from 'react'
import { NavLink, Route, Routes } from 'react-router'
import { useReplayMode } from './api/useReplayMode'
import { IncidentDetailPage } from './pages/IncidentDetailPage'
import { IncidentsPage } from './pages/IncidentsPage'

// Thư viện đồ thị khá nặng, chỉ tải khi mở trang cần nó.
const OverviewPage = lazy(() => import('./pages/OverviewPage'))
const RevenuePage = lazy(() => import('./pages/RevenuePage'))
const EvaluationPage = lazy(() => import('./pages/EvaluationPage'))
const LineagePage = lazy(() => import('./pages/LineagePage'))

export default function App() {
  const replayMode = useReplayMode()
  return (
    <div className="layout">
      <nav className="sidebar" aria-label="Điều hướng chính">
        <p className="brand">DataSteward</p>
        <NavLink to="/" end>
          Tổng quan
        </NavLink>
        <NavLink to="/revenue">Doanh thu</NavLink>
        <NavLink to="/incidents">Sự cố</NavLink>
        <NavLink to="/lineage">Lineage</NavLink>
        <NavLink to="/evaluation">Đánh giá</NavLink>
        {replayMode && <p className="replay-note">Bản phát lại, chỉ xem được</p>}
      </nav>
      <main>
        <Suspense fallback={<p className="notice">Đang tải…</p>}>
          <Routes>
            <Route path="/" element={<OverviewPage />} />
            <Route path="/revenue" element={<RevenuePage />} />
            <Route path="/incidents" element={<IncidentsPage />} />
            <Route path="/incidents/:id" element={<IncidentDetailPage />} />
            <Route path="/evaluation" element={<EvaluationPage />} />
            <Route path="/lineage" element={<LineagePage />} />
            <Route path="*" element={<h1>Không có trang này</h1>} />
          </Routes>
        </Suspense>
      </main>
    </div>
  )
}
