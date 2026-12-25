import { Link } from 'react-router'
import { docUrl, SOURCE_URL } from '../lib/links'
import './shell.css'

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="wrap">
        <p>Đồ án cá nhân về kỹ thuật dữ liệu. Đơn hàng, khách hàng và lỗi đều do chương trình sinh ra.</p>
        <nav aria-label="Trong trang web">
          <Link to="/overview">Tổng quan</Link>
          <Link to="/quality">Chất lượng</Link>
          <Link to="/incidents">Sự cố</Link>
          <Link to="/tables">Các bảng</Link>
          <Link to="/lineage">Đường đi dữ liệu</Link>
          <Link to="/runs">Lần chạy</Link>
          <Link to="/revenue">Doanh thu</Link>
          <Link to="/evaluation">Đánh giá</Link>
        </nav>
        <nav aria-label="Đọc thêm">
          <Link to="/about">Giới thiệu</Link>
          <a href={SOURCE_URL}>Mã nguồn</a>
          <a href={docUrl('docs/quyet-dinh.md')}>Các quyết định</a>
          <a href={docUrl('docs/danh-gia.md')}>Cách chấm điểm</a>
        </nav>
      </div>
    </footer>
  )
}
