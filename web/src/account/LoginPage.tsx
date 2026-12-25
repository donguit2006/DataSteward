import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { FormEvent } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router'
import { api, unwrap } from '../api/client'
import { useSession } from '../api/useSession'
import { Field } from './Field'
import { GoogleChoice } from './GoogleChoice'
import { useNext } from './next'
import { FIELDS, floorFor } from './rules'
import { SplitPage } from './SplitPage'
import { useFields } from './useFields'

/** Vì sao từ Google quay về mà vẫn chưa đăng nhập được. Mã do API đặt trong đường dẫn. */
const GOOGLE_PROBLEMS: Record<string, string> = {
  google_off: 'Máy chủ này chưa bật đăng nhập bằng Google.',
  google_cancelled: 'Bạn đã dừng ở trang của Google nên chưa đăng nhập.',
  google_expired: 'Lần đăng nhập bằng Google đó đã quá 10 phút, hoặc bắt đầu ở một trình duyệt khác. Hãy bấm lại nút Google.',
  google_failed: 'Chưa lấy được thông tin từ Google. Hãy thử lại, hoặc dùng email và mật khẩu.',
  google_no_match:
    'Chưa nối được tài khoản Google này, vì email của nó không do Google cấp hoặc đã gắn với một tài khoản Google khác. Hãy vào bằng email và mật khẩu.',
}

const NAMES = ['email', 'password'] as const

export default function LoginPage() {
  const session = useSession()
  const next = useNext()
  const [params] = useSearchParams()
  const queryClient = useQueryClient()
  const fields = useFields(NAMES)
  const { values, right, wrong } = fields
  const login = useMutation({
    mutationFn: () => unwrap(api.POST('/api/auth/login', { body: values })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['session'] }),
  })
  if (session?.account) return <Navigate to={next} replace />

  const problem = GOOGLE_PROBLEMS[params.get('problem') ?? '']
  // Gõ tới đâu có khối tới đó, nhưng đúng luật thì tầng mới đủ mười phần. Máy chủ không nhận thì cả
  // hai tầng đều hỏng, vì không ai được biết là sai email hay sai mật khẩu.
  const floors = NAMES.map((name) => {
    const isRight = right.includes(name) && !login.isError
    const isWrong = wrong.includes(name) || login.isError
    return floorFor(FIELDS[name].label, isRight ? 10 : Math.min(values[name].length, 9), 10, isWrong)
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    if (fields.checkAll()) login.mutate()
  }

  return (
    <SplitPage
      title="Đăng nhập"
      lead="Xem thì không cần tài khoản. Đăng nhập để điều tra, duyệt kết luận và đóng sự cố."
      floors={floors}
      done={login.isSuccess}
    >
      {problem && (
        <p className="message message-wrong" role="alert">
          {problem}
        </p>
      )}
      <form ref={fields.form} onSubmit={submit} onChange={() => login.reset()} noValidate aria-label="Đăng nhập">
        <Field {...fields.bind('email')} autoComplete="username" />
        <Field {...fields.bind('password')} />
        <Link className="account-link" to="/forgot" state={{ email: values.email }}>
          Quên mật khẩu?
        </Link>
        {login.isError && (
          <p className="message message-wrong" role="alert">
            {login.error.message}
          </p>
        )}
        <button className="btn" disabled={login.isPending}>
          {login.isPending ? 'Đang đăng nhập…' : 'Đăng nhập'}
        </button>
      </form>
      <GoogleChoice next={next} />
      <p className="account-other">
        Chưa có tài khoản? <Link to={`/signup?next=${encodeURIComponent(next)}`}>Tạo tài khoản</Link>
      </p>
    </SplitPage>
  )
}
