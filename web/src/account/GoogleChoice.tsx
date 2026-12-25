import { useSession } from '../api/useSession'
import { docUrl } from '../lib/links'
import { GoogleButton } from './GoogleButton'

/** Phần "hoặc" dưới mẫu đăng nhập và đăng ký. */
export function GoogleChoice({ next }: { next: string }) {
  const session = useSession()
  if (!session) return null
  return (
    <div className="account-choice">
      <p className="account-or">hoặc</p>
      {session.google ? (
        <>
          <GoogleButton next={next} />
          <p className="note">Lần đầu vào bằng Google thì tài khoản được tạo luôn, với tên và email Google đưa.</p>
        </>
      ) : (
        <p className="note">
          Đăng nhập bằng Google chưa bật vì máy chủ chưa có khóa.{' '}
          <a href={docUrl('docs/tai-khoan.md')}>Cách lấy khóa</a>
        </p>
      )}
    </div>
  )
}
