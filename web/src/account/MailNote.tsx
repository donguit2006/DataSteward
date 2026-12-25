import type { CodeSent } from '../api/client'
import { useSession } from '../api/useSession'
import { docUrl } from '../lib/links'

/** Mã đang ở đâu. Người vừa tải dự án về chưa có hộp thư gửi, nên với họ mã nằm trong log. */
export function MailNote({ sent }: { sent: CodeSent }) {
  const session = useSession()
  const lifetime = `Mã dùng được trong ${sent.minutes} phút.`
  if (session && !session.mail)
    return (
      <p className="message">
        Máy chủ này chưa khai báo hộp thư gửi, nên thư cho <strong>{sent.email}</strong> nằm trong log của API: ở cửa sổ
        đang chạy API, hoặc chạy <code>docker compose logs api</code>. {lifetime}{' '}
        <a href={docUrl('docs/tai-khoan.md')}>Cách khai báo hộp thư</a>
      </p>
    )
  return (
    <p>
      Thư vừa gửi tới <strong>{sent.email}</strong>. Không thấy thì tìm trong mục thư rác. {lifetime}
    </p>
  )
}
