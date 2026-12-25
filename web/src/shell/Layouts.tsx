import { Suspense, useEffect, useRef } from 'react'
import { Link, Outlet, useLocation } from 'react-router'
import { Loading } from '../components/QueryState'
import { SOURCE_URL } from '../lib/links'
import { AppHeader, SiteHeader } from './Header'
import './shell.css'

/** Landing, giới thiệu, và các trang chưa đăng nhập. */
export function SiteLayout() {
  usePageChange()
  return (
    <>
      <SiteHeader />
      <main>
        <Suspense fallback={<div className="page-loading" />}>
          <Outlet />
        </Suspense>
      </main>
    </>
  )
}

/** Các trang làm việc: hình nằm trên nền trời, chữ và bảng nằm trên tờ giấy bên dưới. */
export function AppLayout() {
  usePageChange()
  return (
    <div className="app">
      <AppHeader />
      <main>
        <Suspense
          fallback={
            <div className="sky page-loading">
              <div className="wrap">
                <Loading />
              </div>
            </div>
          }
        >
          <Outlet />
        </Suspense>
      </main>
      <footer className="app-footer">
        <div className="wrap">
          <p>DataSteward là đồ án cá nhân. Dữ liệu trong bản demo là dữ liệu tổng hợp.</p>
          <p className="row">
            <Link to="/about">Giới thiệu</Link>
            <a href={SOURCE_URL}>Mã nguồn</a>
          </p>
        </div>
      </footer>
    </div>
  )
}

const TITLES: Record<string, string> = {
  overview: 'Tổng quan',
  quality: 'Chất lượng',
  revenue: 'Doanh thu',
  incidents: 'Sự cố',
  tables: 'Các bảng',
  lineage: 'Đường đi dữ liệu',
  runs: 'Lần chạy',
  evaluation: 'Đánh giá',
  about: 'Giới thiệu',
  login: 'Đăng nhập',
  signup: 'Tạo tài khoản',
  forgot: 'Quên mật khẩu',
  welcome: 'Về bạn',
  account: 'Tài khoản',
}

/** Đổi trang thì đổi tên trên thẻ trình duyệt và về đầu trang, vì trình duyệt không tự làm hộ. */
function usePageChange() {
  const { pathname, hash } = useLocation()
  const last = useRef('')
  useEffect(() => {
    if (last.current === pathname) return // chỉ đổi phần sau dấu # thì trang tự cuộn tới đúng chỗ
    last.current = pathname
    const title = TITLES[pathname.split('/')[1]]
    document.title = title ? `${title} | DataSteward` : 'DataSteward: tìm ra vì sao dữ liệu bán hàng bị sai'
    if (!hash) document.documentElement.scrollTop = 0
  }, [pathname, hash])
}
