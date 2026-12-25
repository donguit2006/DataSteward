import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { FloorTower, type Floor } from './FloorTower'
import { FIELDS, filledBlocks, FLOOR, type FieldName } from './rules'
import './AccountPage.css'

const EMPTY: Record<FieldName, string> = { name: '', email: '', password: '' }

const PAGES = {
  login: {
    title: 'Đăng nhập',
    fields: ['email', 'password'] as FieldName[],
    passwordHint: 'current-password',
    other: { ask: 'Chưa có tài khoản?', to: '/signup', label: 'Tạo tài khoản' },
  },
  signup: {
    title: 'Tạo tài khoản',
    fields: ['name', 'email', 'password'] as FieldName[],
    passwordHint: 'new-password',
    other: { ask: 'Đã có tài khoản?', to: '/login', label: 'Đăng nhập' },
  },
}

/**
 * Đăng nhập và đăng ký. Bản này mới có giao diện: chưa có máy chủ nào nhận tài khoản,
 * nên trang không gửi gì đi và phải nói rõ điều đó.
 */
export default function AccountPage({ mode }: { mode: 'login' | 'signup' }) {
  const { title, fields, passwordHint, other } = PAGES[mode]
  const [values, setValues] = useState(EMPTY)
  const [visited, setVisited] = useState<FieldName[]>([]) // chỉ báo sai sau khi người dùng đã rời ô đó
  const [shown, setShown] = useState(false)
  const [done, setDone] = useState(false)
  const form = useRef<HTMLFormElement>(null)

  const isRight = (name: FieldName) => FIELDS[name].check(values[name])
  const isWrong = (name: FieldName) => visited.includes(name) && !isRight(name)
  const floors = fields.map(
    (name): Floor => ({
      name,
      label: FIELDS[name].label,
      filled: done ? FLOOR : filledBlocks(name, values[name]),
      state: done || isRight(name) ? 'right' : isWrong(name) ? 'wrong' : 'waiting',
    }),
  )

  function submit(event: FormEvent) {
    event.preventDefault()
    const wrong = fields.find((name) => !isRight(name))
    if (wrong) {
      setVisited(fields)
      form.current!.querySelector<HTMLInputElement>(`#${wrong}`)!.focus()
      return
    }
    setDone(true)
    setValues(EMPTY) // không giữ lại mật khẩu trong trang
    setVisited([])
  }

  return (
    <div className="account">
      <div className="account-sky">
        <h1>{title}</h1>
        <p className="lead">Ô nào điền đúng luật thì tháp cao thêm một tầng. Dữ liệu trong hệ thống cũng bị kiểm tra như vậy.</p>
        <FloorTower floors={floors} done={done} />
      </div>
      <div className="account-paper">
        {done ? (
          <Done again={() => setDone(false)} />
        ) : (
          <form onSubmit={submit} ref={form} noValidate aria-label={title}>
            <p className="message account-notice">
              Phần tài khoản mới có giao diện. Bạn gõ gì cũng không gửi đi đâu, nhưng đừng dùng mật khẩu thật.
            </p>
            {fields.map((name) => {
              const { label, type, rule } = FIELDS[name]
              const secret = type === 'password'
              return (
                <div className="field" key={name}>
                  <label htmlFor={name}>{label}</label>
                  <div className="account-input">
                    <input
                      id={name}
                      className="input"
                      type={secret && shown ? 'text' : type}
                      value={values[name]}
                      autoComplete={secret ? passwordHint : name}
                      required
                      aria-invalid={isWrong(name)}
                      aria-describedby={`${name}-rule`}
                      onChange={(event) => setValues({ ...values, [name]: event.target.value })}
                      onBlur={() => values[name] && setVisited([...visited, name])}
                    />
                    {secret && (
                      <button type="button" aria-pressed={shown} onClick={() => setShown(!shown)}>
                        {shown ? 'Ẩn' : 'Hiện'} <span className="sr-only">mật khẩu</span>
                      </button>
                    )}
                  </div>
                  <small id={`${name}-rule`} className={isWrong(name) ? 'account-wrong' : ''}>
                    {isWrong(name) ? `Chưa đúng: ${rule.toLowerCase()}` : rule}
                  </small>
                </div>
              )
            })}
            <button className="btn">{title}</button>
            <p className="account-other">
              {other.ask} <Link to={other.to}>{other.label}</Link>
            </p>
          </form>
        )}
      </div>
    </div>
  )
}

function Done({ again }: { again: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current!.focus(), []) // ô nhập vừa biến mất, đưa trình đọc màn hình tới lời nhắn
  return (
    <div className="account-done">
      <h2 ref={heading} tabIndex={-1}>
        Đúng hết, nhưng chưa có tài khoản thật
      </h2>
      <p>
        Bản này chưa có máy chủ nhận đăng ký. Những gì bạn gõ đã bị xóa khỏi trang và chưa từng gửi đi. Mọi trang đều xem
        được mà không cần đăng nhập.
      </p>
      <div className="row">
        <Link className="btn" to="/overview">
          Mở trang Tổng quan
        </Link>
        <button className="btn btn-line" onClick={again}>
          Điền lại
        </button>
      </div>
    </div>
  )
}
