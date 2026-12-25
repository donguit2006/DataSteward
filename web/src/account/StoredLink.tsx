import { Link } from 'react-router'

/** Mở thẻ mới, để không mất những gì đang điền. */
export function StoredLink() {
  return (
    <Link to="/about#tai-khoan" target="_blank">
      Lưu gì, xóa thế nào<span className="sr-only"> (mở thẻ mới)</span>
    </Link>
  )
}
