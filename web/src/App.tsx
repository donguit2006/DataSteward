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
      <div className="sidebar">
        <nav className="sidebar-content" aria-label="Điều hướng chính">
          <p className="brand">
            <BrandMark />
            DataSteward
          </p>
          <NavLink to="/" end>
            Tổng quan
          </NavLink>
          <NavLink to="/revenue">Doanh thu</NavLink>
          <NavLink to="/incidents">Sự cố</NavLink>
          <NavLink to="/lineage">Lineage</NavLink>
          <NavLink to="/evaluation">Đánh giá</NavLink>
          {replayMode && (
            <p className="replay-note">
              Bản phát lại, chỉ xem được
              <a href="https://github.com/donguit2006/DataSteward">Mã nguồn và giải thích</a>
            </p>
          )}
        </nav>
      </div>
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

/** Nửa đặc, nửa gạch chéo: phần tin được và phần chưa tin được của dữ liệu. */
function BrandMark() {
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
      <rect width="10" height="22" rx="2" fill="#5cc8b8" />
      <path d="M12 7l7-7h3v1L12 11zM12 15l10-10v4L12 19zM13 22l9-9v4l-5 5z" fill="#ff8a66" />
    </svg>
  )
}
