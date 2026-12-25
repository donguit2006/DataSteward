import { Link, Outlet } from 'react-router'
import { useReplayMode } from '../api/useReplayMode'
import { SplitPage } from './SplitPage'

/** Bản demo online không có máy chủ nên không có tài khoản nào để đăng nhập. */
export default function AccountsOnly() {
  if (!useReplayMode()) return <Outlet />
  return (
    <SplitPage title="Tài khoản" lead="Bản đang mở là bản phát lại, chỉ để xem." floors={[]}>
      <h2>Bản này không có tài khoản</h2>
      <p>
        Mọi trang đều xem được mà không cần đăng nhập. Muốn thử đăng ký, điều tra và duyệt sự cố thì chạy dự án trên máy
        bạn, cách chạy có trong README.
      </p>
      <Link className="btn" to="/overview">
        Mở trang Tổng quan
      </Link>
    </SplitPage>
  )
}
