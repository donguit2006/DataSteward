import { lazy } from 'react'
import { Route, Routes } from 'react-router'
import { DataLayout } from './shell/DataLayout'
import { AppLayout, SiteLayout } from './shell/Layouts'

// Mỗi trang là một gói riêng, chỉ tải khi mở: cảnh 3D, biểu đồ và sơ đồ đều khá nặng.
const LandingPage = lazy(() => import('./landing/LandingPage'))
const AboutPage = lazy(() => import('./about/AboutPage'))
const AccountsOnly = lazy(() => import('./account/AccountsOnly'))
const LoginPage = lazy(() => import('./account/LoginPage'))
const SignupPage = lazy(() => import('./account/SignupPage'))
const ForgotPage = lazy(() => import('./account/ForgotPage'))
const WelcomePage = lazy(() => import('./account/WelcomePage'))
const AccountPage = lazy(() => import('./account/AccountPage'))
const OverviewPage = lazy(() => import('./pages/OverviewPage'))
const QualityPage = lazy(() => import('./pages/QualityPage'))
const RevenuePage = lazy(() => import('./pages/RevenuePage'))
const IncidentsPage = lazy(() => import('./pages/IncidentsPage'))
const IncidentDetailPage = lazy(() => import('./pages/IncidentDetailPage'))
const TablesPage = lazy(() => import('./pages/TablesPage'))
const TablePage = lazy(() => import('./pages/TablePage'))
const LineagePage = lazy(() => import('./pages/LineagePage'))
const RunsPage = lazy(() => import('./pages/RunsPage'))
const RunPage = lazy(() => import('./pages/RunPage'))
const EvaluationPage = lazy(() => import('./pages/EvaluationPage'))
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'))

export default function App() {
  return (
    <Routes>
      <Route element={<SiteLayout />}>
        <Route path="/" element={<LandingPage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route element={<AccountsOnly />}>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/signup" element={<SignupPage />} />
          <Route path="/forgot" element={<ForgotPage />} />
          <Route path="/welcome" element={<WelcomePage />} />
        </Route>
        <Route path="*" element={<NotFoundPage />} />
      </Route>
      <Route element={<AppLayout />}>
        <Route path="/overview" element={<OverviewPage />} />
        <Route path="/quality" element={<QualityPage />} />
        <Route path="/revenue" element={<RevenuePage />} />
        <Route path="/incidents" element={<IncidentsPage />} />
        <Route path="/incidents/:id" element={<IncidentDetailPage />} />
        <Route element={<DataLayout />}>
          <Route path="/tables" element={<TablesPage />} />
          <Route path="/tables/:name" element={<TablePage />} />
          <Route path="/lineage" element={<LineagePage />} />
          <Route path="/runs" element={<RunsPage />} />
          <Route path="/runs/:id" element={<RunPage />} />
        </Route>
        <Route path="/evaluation" element={<EvaluationPage />} />
        <Route path="/account" element={<AccountPage />} />
      </Route>
    </Routes>
  )
}
