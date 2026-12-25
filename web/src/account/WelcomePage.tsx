import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, Navigate, useNavigate } from 'react-router'
import { api, unwrap, type Account, type Profile } from '../api/client'
import { useSession } from '../api/useSession'
import { Field } from './Field'
import { useNext } from './next'
import { floorFor, PERSON } from './rules'
import { SplitPage } from './SplitPage'
import { StoredLink } from './StoredLink'
import { useFields } from './useFields'

/** Lần đầu vào bằng Google. Google chỉ đưa tên và email nên hỏi thêm phần còn lại một lần. */
export default function WelcomePage() {
  const session = useSession()
  if (!session) return null
  return session.account ? <MoreAboutYou account={session.account} /> : <Navigate to="/login" replace />
}

function MoreAboutYou({ account }: { account: Account }) {
  const next = useNext()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const person = useFields(PERSON, { full_name: account.full_name })
  const save = useMutation({
    mutationFn: () => unwrap(api.PATCH('/api/auth/me', { body: person.values as Profile })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['session'] })
      await navigate(next, { replace: true })
    },
  })
  return (
    <SplitPage
      title="Đã vào bằng Google"
      lead="Tài khoản của bạn đã có. Còn vài thông tin Google không đưa."
      floors={[
        floorFor('Tài khoản Google', 1, 1),
        floorFor('Về bạn', person.right.length, PERSON.length, person.wrong.length > 0),
      ]}
      done={save.isSuccess}
    >
      <form
        ref={person.form}
        noValidate
        aria-label="Về bạn"
        onSubmit={(event) => {
          event.preventDefault()
          if (person.checkAll()) save.mutate()
        }}
      >
        <header>
          <p className="account-step">{account.email}</p>
          <h2>Về bạn</h2>
        </header>
        <Field {...person.bind('full_name')} />
        <Field {...person.bind('workplace')} />
        <div className="account-pair">
          <Field {...person.bind('job')} />
          <Field {...person.bind('phone')} />
        </div>
        <p className="note">
          Tên bạn sẽ hiện ở sự cố bạn xử lý, phần còn lại không hiện cho người khác. <StoredLink />
        </p>
        {save.isError && (
          <p className="message message-wrong" role="alert">
            {save.error.message}
          </p>
        )}
        <div className="row">
          <button className="btn" disabled={save.isPending}>
            {save.isPending ? 'Đang lưu…' : 'Lưu và tiếp tục'}
          </button>
          <Link className="btn btn-line" to={next}>
            Để sau
          </Link>
        </div>
      </form>
    </SplitPage>
  )
}
