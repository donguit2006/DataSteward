import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { Link, Navigate } from 'react-router'
import { api, ApiError, unwrap, type Profile } from '../api/client'
import { useSession } from '../api/useSession'
import { CodeField, CODE_LENGTH, Resend } from './CodeField'
import { Field } from './Field'
import { GoogleChoice } from './GoogleChoice'
import { MailNote } from './MailNote'
import { useNext } from './next'
import { usePendingCode } from './pendingCode'
import { floorFor, PERSON } from './rules'
import { Done, SplitPage } from './SplitPage'
import { StoredLink } from './StoredLink'
import { useFields } from './useFields'

const ACCESS = ['email', 'new_password'] as const
type Step = 'person' | 'access' | 'code' | 'done'

/** Đăng ký qua ba bước, mỗi bước là một tầng tháp: về bạn, email và mật khẩu, mã trong thư. */
export default function SignupPage() {
  const session = useSession()
  const next = useNext()
  const queryClient = useQueryClient()
  const [pending, setPending] = usePendingCode('signup')
  const [step, setStep] = useState<Step>(pending ? 'code' : 'person')
  const person = useFields(PERSON)
  const access = useFields(ACCESS)
  const [agreed, setAgreed] = useState(false)
  const [code, setCode] = useState('')

  const signup = useMutation({
    mutationFn: () => {
      const { email, new_password: password } = access.values
      const profile = person.values as Profile
      return unwrap(api.POST('/api/auth/signup', { body: { ...profile, email, password, agreed: true } }))
    },
    onSuccess: (sent) => {
      setPending(sent)
      setCode('')
      setStep('code')
    },
  })
  const confirm = useMutation({
    mutationFn: (code: string) =>
      unwrap(api.POST('/api/auth/signup/confirm', { body: { ticket: pending!.ticket, code } })),
    onSuccess: () => {
      setStep('done')
      setPending(null)
      return queryClient.invalidateQueries({ queryKey: ['session'] })
    },
    onError: () => setCode(''),
  })

  if (session?.account && step !== 'done') return <Navigate to={next} replace />

  const past = step === 'code' || step === 'done'
  const accessDone = access.right.length + (agreed ? 1 : 0)
  const floors = [
    floorFor('Về bạn', past ? 4 : person.right.length, 4, person.wrong.length > 0),
    floorFor('Email và mật khẩu', past ? 3 : accessDone, 3, access.wrong.length > 0),
    // Gõ đủ sáu số vẫn chưa xong tầng này, phải đợi máy chủ nói là đúng.
    floorFor('Mã trong thư', step === 'done' ? 7 : code.length, 7, confirm.isError && code === ''),
  ]
  const easyPassword = signup.error instanceof ApiError && signup.error.code === 'easy_password'

  function typeCode(value: string) {
    setCode(value)
    if (value) confirm.reset() // gõ lại thì bỏ lời báo sai cũ
    if (value.length === CODE_LENGTH) confirm.mutate(value)
  }

  return (
    <SplitPage
      title="Tạo tài khoản"
      lead="Xong mỗi phần thì tháp cao thêm một tầng. Đủ ba tầng là có tài khoản."
      floors={floors}
      done={step === 'done'}
    >
      {step === 'person' && (
        <>
          <form
            ref={person.form}
            noValidate
            aria-label="Về bạn"
            onSubmit={(event) => {
              event.preventDefault()
              if (person.checkAll()) setStep('access')
            }}
          >
            <StepHead number={1}>Về bạn</StepHead>
            <Field {...person.bind('full_name')} />
            <Field {...person.bind('workplace')} />
            <div className="account-pair">
              <Field {...person.bind('job')} />
              <Field {...person.bind('phone')} />
            </div>
            <button className="btn">Tiếp tục</button>
          </form>
          <GoogleChoice next={next} />
          <p className="account-other">
            Đã có tài khoản? <Link to={`/login?next=${encodeURIComponent(next)}`}>Đăng nhập</Link>
          </p>
        </>
      )}

      {step === 'access' && (
        <form
          ref={access.form}
          noValidate
          aria-label="Email và mật khẩu"
          onSubmit={(event: FormEvent<HTMLFormElement>) => {
            event.preventDefault()
            if (!access.checkAll()) return
            if (agreed) signup.mutate()
            else event.currentTarget.querySelector<HTMLInputElement>('#agreed')!.focus()
          }}
        >
          <StepHead number={2}>Email và mật khẩu</StepHead>
          <Field {...access.bind('email')} />
          <Field
            {...access.bind('new_password')}
            label="Mật khẩu"
            error={easyPassword ? signup.error?.message : undefined}
            onChange={(value) => {
              access.bind('new_password').onChange(value)
              signup.reset()
            }}
          >
            Ít nhất 8 ký tự. Một câu ngắn dễ nhớ thì khó đoán hơn một từ có thêm số.
          </Field>
          <label className="account-agree">
            <input
              id="agreed"
              type="checkbox"
              checked={agreed}
              required
              onChange={(event) => setAgreed(event.target.checked)}
            />
            <span>
              Tôi đồng ý để DataSteward lưu các thông tin này. Tên tôi sẽ hiện ở sự cố tôi xử lý, phần còn lại không
              hiện cho người khác. <StoredLink />
            </span>
          </label>
          {signup.isError && !easyPassword && (
            <p className="message message-wrong" role="alert">
              {signup.error.message}
            </p>
          )}
          <div className="row">
            <button className="btn" disabled={signup.isPending || !agreed}>
              {signup.isPending ? 'Đang gửi mã…' : 'Gửi mã xác nhận'}
            </button>
            <button type="button" className="btn btn-line" onClick={() => setStep('person')}>
              Quay lại
            </button>
          </div>
        </form>
      )}

      {step === 'code' && pending && (
        <form
          aria-label="Mã trong thư"
          onSubmit={(event) => {
            event.preventDefault() // gõ đủ sáu số là đã gửi đi rồi
          }}
        >
          <StepHead number={3}>Nhập mã trong thư</StepHead>
          <MailNote sent={pending} />
          <CodeField value={code} onChange={typeCode} error={confirm.error?.message} />
          <button className="btn" disabled={code.length < CODE_LENGTH || confirm.isPending}>
            {confirm.isPending ? 'Đang kiểm tra…' : 'Tạo tài khoản'}
          </button>
          <div className="account-links">
            <Resend
              ticket={pending.ticket}
              onSent={() => {
                setCode('')
                confirm.reset()
              }}
            />
            <button
              type="button"
              className="account-link"
              onClick={() => {
                setPending(null)
                confirm.reset()
                setStep(person.right.length === PERSON.length ? 'access' : 'person')
              }}
            >
              Dùng email khác
            </button>
          </div>
        </form>
      )}

      {step === 'done' && (
        <Done title={`Chào ${session?.account?.full_name ?? 'bạn'}, tài khoản đã sẵn sàng`}>
          <p>Từ giờ bạn điều tra, duyệt và đóng được sự cố. Tên bạn sẽ hiện cạnh những việc đó.</p>
          <Link className="btn" to={next}>
            {next === '/overview' ? 'Mở trang Tổng quan' : 'Quay lại trang đang xem'}
          </Link>
        </Done>
      )}
    </SplitPage>
  )
}

function StepHead({ number, children }: { number: number; children: string }) {
  return (
    <header>
      <p className="account-step">Bước {number} trên 3</p>
      <h2>{children}</h2>
    </header>
  )
}
