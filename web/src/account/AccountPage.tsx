import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { Link, Navigate } from 'react-router'
import { api, ApiError, unwrap, type Account, type Profile } from '../api/client'
import { useSession } from '../api/useSession'
import { QueryState } from '../components/QueryState'
import { formatTime } from '../lib/labels'
import { Avatar } from './Avatar'
import { deviceName } from './device'
import { Field } from './Field'
import { PERSON } from './rules'
import { useFields } from './useFields'
import './account.css'

export default function AccountPage() {
  const session = useSession()
  if (!session) return <div className="sky page-alone" />
  if (!session.account) return <Navigate to="/login?next=/account" replace />
  const { account } = session
  return (
    <>
      <div className="sky">
        <div className="wrap account-head">
          <Avatar name={account.full_name} big />
          <div>
            <h1>{account.full_name}</h1>
            <p className="lead">
              {account.email}, có tài khoản từ ngày{' '}
              {new Date(account.created_at).toLocaleDateString('vi-VN')}
            </p>
          </div>
        </div>
      </div>
      <div className="sheet">
        <div className="wrap settings">
          <Section title="Thông tin của bạn" note="Họ tên hiện ở sự cố bạn xử lý. Phần còn lại không hiện cho người khác.">
            <ProfileForm account={account} />
          </Section>
          <Section
            title="Thư báo sự cố"
            note="Mỗi sự cố mới một thư, kèm link để mở. Pipeline chạy theo lịch mà bị hỏng cũng có thư."
          >
            <AlertSwitch account={account} mail={session.mail} />
          </Section>
          <Section title="Mật khẩu" note="Đổi mật khẩu thì các thiết bị khác bị đăng xuất.">
            {account.has_password ? <PasswordForm /> : <NoPassword email={account.email} />}
          </Section>
          <Section
            title="Thiết bị đang đăng nhập"
            note="Thấy thiết bị lạ thì đăng xuất nó, rồi đổi mật khẩu. Bảy ngày không dùng thì thiết bị tự bị đăng xuất."
          >
            <Devices email={account.email} />
          </Section>
          <Section title="Xóa tài khoản" note="Xóa hẳn ngay lập tức, không lấy lại được.">
            <DeleteForm account={account} />
          </Section>
        </div>
      </div>
    </>
  )
}

function Section({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <div>
        <h2>{title}</h2>
        <p className="note">{note}</p>
      </div>
      <div className="settings-body">{children}</div>
    </section>
  )
}

function ProfileForm({ account }: { account: Account }) {
  const queryClient = useQueryClient()
  const person = useFields(PERSON, {
    full_name: account.full_name,
    workplace: account.workplace ?? '',
    job: account.job ?? '',
    phone: account.phone ?? '',
  })
  const save = useMutation({
    mutationFn: () => unwrap(api.PATCH('/api/auth/me', { body: person.values as Profile })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['session'] }),
  })
  const changed = PERSON.some((name) => person.values[name] !== (account[name] ?? ''))
  return (
    <form
      ref={person.form}
      noValidate
      aria-label="Thông tin của bạn"
      onSubmit={(event) => {
        event.preventDefault()
        if (person.checkAll()) save.mutate()
      }}
    >
      <Field {...person.bind('full_name')} />
      <Field {...person.bind('workplace')} />
      <div className="account-pair">
        <Field {...person.bind('job')} />
        <Field {...person.bind('phone')} />
      </div>
      <Result of={save} done={changed ? null : 'Đã lưu'}>
        <button className="btn btn-small" disabled={save.isPending || !changed}>
          Lưu thay đổi
        </button>
      </Result>
    </form>
  )
}

function AlertSwitch({ account, mail }: { account: Account; mail: boolean }) {
  const queryClient = useQueryClient()
  const change = useMutation({
    mutationFn: (enabled: boolean) => unwrap(api.PUT('/api/auth/me/alert-email', { body: { enabled } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['session'] }),
  })
  // Đang gửi thì gạt sang ngay theo ý người dùng; bị lỗi thì tự quay về giá trị thật.
  const enabled = change.isPending ? change.variables : account.alert_email
  return (
    <>
      <label className="switch">
        <input
          type="checkbox"
          role="switch"
          checked={enabled}
          onChange={(event) => change.mutate(event.target.checked)}
        />
        Gửi thư tới {account.email} khi có sự cố mới
      </label>
      {!mail && enabled && (
        <p className="message">
          Máy chủ này chưa được nối với hộp thư nào, nên thư chỉ ghi ra log của API chứ chưa tới bạn.
        </p>
      )}
      {change.isError && (
        <p className="message message-wrong" role="alert">
          {change.error.message}
        </p>
      )}
    </>
  )
}

function PasswordForm() {
  const fields = useFields(['password', 'new_password'])
  const queryClient = useQueryClient()
  const change = useMutation({
    mutationFn: () => {
      const { password: current, new_password } = fields.values
      return unwrap(api.PUT('/api/auth/me/password', { body: { current, new: new_password } }))
    },
    onSuccess: () => {
      fields.clear()
      return queryClient.invalidateQueries({ queryKey: ['devices'] })
    },
  })
  const code = change.error instanceof ApiError ? change.error.code : undefined
  return (
    <form
      ref={fields.form}
      noValidate
      aria-label="Đổi mật khẩu"
      onSubmit={(event) => {
        event.preventDefault()
        if (fields.checkAll()) change.mutate()
      }}
    >
      <Field
        {...fields.bind('password')}
        label="Mật khẩu hiện tại"
        error={code === 'wrong_password' ? change.error?.message : undefined}
      />
      <Field {...fields.bind('new_password')} error={code === 'easy_password' ? change.error?.message : undefined}>
        Ít nhất 8 ký tự.
      </Field>
      <Result of={change} done="Đã đổi mật khẩu" silent={code === 'wrong_password' || code === 'easy_password'}>
        <button className="btn btn-small" disabled={change.isPending}>
          Đổi mật khẩu
        </button>
      </Result>
    </form>
  )
}

function NoPassword({ email }: { email: string }) {
  return (
    <>
      <p>Bạn đang vào bằng Google nên không cần mật khẩu. Muốn vào được cả bằng email thì đặt thêm một mật khẩu.</p>
      <Link className="btn btn-line btn-small" to="/forgot" state={{ email, firstPassword: true }}>
        Đặt mật khẩu
      </Link>
    </>
  )
}

function Devices({ email }: { email: string }) {
  const queryClient = useQueryClient()
  // Có email trong khóa để người đăng nhập sau không thấy danh sách của người trước.
  const query = useQuery({ queryKey: ['devices', email], queryFn: () => unwrap(api.GET('/api/auth/sessions')) })
  const signOut = useMutation({
    mutationFn: (session_id: number) =>
      unwrap(api.DELETE('/api/auth/sessions/{session_id}', { params: { path: { session_id } } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['devices'] }),
  })
  return (
    <QueryState query={query}>
      {(devices) => (
        <ul className="devices">
          {devices.map((item) => (
            <li key={item.session_id}>
              <div>
                <strong>{deviceName(item.device)}</strong>
                <p className="note">
                  {item.is_current ? 'Thiết bị này' : `Dùng lần cuối ${formatTime(item.last_used_at)}`}, đăng nhập{' '}
                  {formatTime(item.created_at)}
                </p>
              </div>
              {!item.is_current && (
                <button
                  className="btn btn-line btn-small"
                  disabled={signOut.isPending}
                  onClick={() => signOut.mutate(item.session_id)}
                >
                  Đăng xuất <span className="sr-only">{deviceName(item.device)}</span>
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </QueryState>
  )
}

function DeleteForm({ account }: { account: Account }) {
  const [confirm, setConfirm] = useState('')
  const queryClient = useQueryClient()
  const remove = useMutation({
    mutationFn: () => unwrap(api.POST('/api/auth/me/delete', { body: { confirm } })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['session'] }) // rời trang này trước
      await queryClient.invalidateQueries() // rồi tải lại phần còn lại, vì tên người này đã biến mất khỏi sự cố
    },
  })
  return (
    <details>
      <summary>Tôi muốn xóa tài khoản</summary>
      <form
        aria-label="Xóa tài khoản"
        onSubmit={(event) => {
          event.preventDefault()
          remove.mutate()
        }}
      >
        <p>
          Họ tên, email, số điện thoại, nơi làm việc, công việc và mật khẩu của bạn bị xóa khỏi máy chủ. Những sự cố bạn
          đã điều tra, duyệt hay đóng vẫn còn, chỉ không còn tên bạn.
        </p>
        <label className="field">
          {account.has_password ? 'Gõ mật khẩu để xác nhận' : `Gõ lại ${account.email} để xác nhận`}
          <input
            className="input"
            type={account.has_password ? 'password' : 'email'}
            autoComplete={account.has_password ? 'current-password' : 'off'}
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
          />
        </label>
        <Result of={remove}>
          <button className="btn btn-small" disabled={!confirm || remove.isPending}>
            Xóa hẳn tài khoản
          </button>
        </Result>
      </form>
    </details>
  )
}

type ResultProps = {
  of: { isSuccess: boolean; error: Error | null }
  done?: string | null
  silent?: boolean // lỗi đã hiện ngay dưới ô nhập
  children: ReactNode
}

/** Nút gửi, kèm lời báo đã xong hoặc vì sao chưa được. */
function Result({ of, done, silent = false, children }: ResultProps) {
  return (
    <>
      <div className="row">
        {children}
        <span role="status">{of.isSuccess && done}</span>
      </div>
      {of.error && !silent && (
        <p className="message message-wrong" role="alert">
          {of.error.message}
        </p>
      )}
    </>
  )
}
