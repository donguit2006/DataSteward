import { NavLink, Outlet } from 'react-router'
import './shell.css'

/** Mục "Dữ liệu" gồm ba trang, chuyển qua lại bằng hàng thẻ nằm trên tên trang. */
export function DataLayout() {
  return (
    <div className="data-pages">
      <nav className="wrap" aria-label="Mục Dữ liệu">
        <div className="data-tabs">
          <NavLink to="/tables">Các bảng</NavLink>
          <NavLink to="/lineage">Đường đi</NavLink>
          <NavLink to="/runs">Lần chạy</NavLink>
        </div>
      </nav>
      <Outlet />
    </div>
  )
}
