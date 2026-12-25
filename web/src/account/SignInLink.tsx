import { Link } from 'react-router'
import { useLoginUrl } from './next'

/** Đứng thay nút ghi khi chưa đăng nhập. Đăng nhập xong thì quay lại đúng trang này. */
export function SignInLink({ to, className = 'btn btn-line btn-small' }: { to: string; className?: string }) {
  return (
    <Link className={className} to={useLoginUrl()}>
      Đăng nhập để {to}
    </Link>
  )
}
