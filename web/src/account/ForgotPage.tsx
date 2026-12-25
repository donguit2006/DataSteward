import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useLocation } from 'react-router'
import { api, ApiError, unwrap } from '../api/client'
import { CodeField, CODE_LENGTH, Resend } from './CodeField'
import { Field } from './Field'
import { MailNote } from './MailNote'
import { usePendingCode } from './pendingCode'
import { floorFor } from './rules'
import { Done, SplitPage } from './SplitPage'
import { useFields } from './useFields'

/** Đặt mật khẩu mới bằng mã gửi qua email. Tài khoản chỉ dùng Google cũng có thêm mật khẩu bằng cách này. */
export default function ForgotPage() {
  const { state } = useLocation() as { state: { email?: string; firstPassword?: boolean } | null }
  const queryClient = useQueryClient()
  const [pending, setPending] = usePendingCode('reset')
  const email = useFields(['email'], { email: state?.email })
  const password = useFields(['new_password'])
  const [code, setCode] = useState('')

  const ask = useMutation({
    mutationFn: () => unwrap(api.POST('/api/auth/password/forgot', { body: email.values })),
    onSuccess: setPending,
  })
  const reset = useMutation({
    mutationFn: () =>
      unwrap(
        api.POST('/api/auth/password/reset', {
          body: { ticket: pending!.ticket, code, password: password.values.new_password },
        }),
      ),
    onSuccess: () => {
      setPending(null)
      return queryClient.invalidateQueries({ queryKey: ['session'] }) // máy này cũng vừa bị đăng xuất
    },
    onError: (error) => {
      if (!isEasyPassword(error)) setCode('')
    },
  })

  const easyPassword = isEasyPassword(reset.error)
  const done = reset.isSuccess
  const floors = [
    floorFor('Email', pending || done ? 1 : email.right.length, 1, email.wrong.length > 0),
    floorFor('Mã trong thư', done ? 7 : code.length, 7, reset.isError && !easyPassword),
    floorFor('Mật khẩu mới', password.right.length, 1, password.wrong.length > 0 || easyPassword),
  ]

  return (
    <SplitPage
      title={state?.firstPassword ? 'Đặt mật khẩu' : 'Quên mật khẩu'}
      lead="Đọc được thư gửi tới email của bạn là đủ để đặt mật khẩu mới."
      floors={floors}
      done={done}
    >
      {done ? (
        <Done title="Đã đổi mật khẩu">
          <p>Mọi thiết bị đã bị đăng xuất, kể cả thiết bị này. Hãy đăng nhập lại bằng mật khẩu mới.</p>
          <Link className="btn" to="/login">
            Đăng nhập
          </Link>
        </Done>
      ) : pending ? (
        <form
          ref={password.form}
          noValidate
          aria-label="Đặt mật khẩu mới"
          onSubmit={(event) => {
            event.preventDefault()
            if (code.length < CODE_LENGTH) event.currentTarget.querySelector<HTMLInputElement>('#code')!.focus()
            else if (password.checkAll()) reset.mutate()
          }}
        >
          <h2>Nhập mã và mật khẩu mới</h2>
          <MailNote sent={pending} />
          <CodeField
            value={code}
            error={easyPassword ? undefined : reset.error?.message}
            onChange={(value) => {
              setCode(value)
              if (value) reset.reset()
            }}
          />
          <Field
            {...password.bind('new_password')}
            error={easyPassword ? reset.error?.message : undefined}
            onChange={(value) => {
              password.bind('new_password').onChange(value)
              if (easyPassword) reset.reset()
            }}
          >
            Ít nhất 8 ký tự.
          </Field>
          <button className="btn" disabled={reset.isPending}>
            {reset.isPending ? 'Đang đổi…' : 'Đổi mật khẩu'}
          </button>
          <div className="account-links">
            <Resend
              ticket={pending.ticket}
              onSent={() => {
                setCode('')
                reset.reset()
              }}
            />
            <button type="button" className="account-link" onClick={() => setPending(null)}>
              Dùng email khác
            </button>
          </div>
        </form>
      ) : (
        <form
          ref={email.form}
          noValidate
          aria-label="Quên mật khẩu"
          onSubmit={(event) => {
            event.preventDefault()
            if (email.checkAll()) ask.mutate()
          }}
        >
          <h2>Gửi mã tới email của bạn</h2>
          <Field {...email.bind('email')} />
          {ask.isError && (
            <p className="message message-wrong" role="alert">
              {ask.error.message}
            </p>
          )}
          <button className="btn" disabled={ask.isPending}>
            {ask.isPending ? 'Đang gửi mã…' : 'Gửi mã'}
          </button>
          <p className="account-other">
            {state?.firstPassword ? (
              <Link to="/account">Quay lại trang Tài khoản</Link>
            ) : (
              <>
                Nhớ ra rồi? <Link to="/login">Đăng nhập</Link>
              </>
            )}
          </p>
        </form>
      )}
    </SplitPage>
  )
}

const isEasyPassword = (error: Error | null) => error instanceof ApiError && error.code === 'easy_password'
