import { useState, type ReactNode } from 'react'
import { FIELDS, JOBS, type FieldName } from './rules'

type Props = {
  name: FieldName
  value: string
  wrong: boolean
  onChange: (value: string) => void
  onLeave: () => void
  label?: string
  autoComplete?: string
  error?: string // máy chủ không nhận ô này
  children?: ReactNode // dòng hướng dẫn dưới ô, luôn hiện
}

export function Field({ name, value, wrong, onChange, onLeave, label, autoComplete, error, children }: Props) {
  const [shown, setShown] = useState(false)
  const field: { type?: string; autoComplete?: string; max?: number; label: string; rule: string } = FIELDS[name]
  const secret = field.type === 'password'
  const problem = error ?? (wrong ? field.rule : undefined)
  const shared = {
    id: name,
    className: 'input',
    value,
    required: true,
    'aria-invalid': Boolean(problem),
    'aria-describedby': `${name}-note`,
    onBlur: onLeave,
  }
  return (
    <div className={`field field-${name}`}>
      <label htmlFor={name}>{label ?? field.label}</label>
      <div className="account-input">
        {name === 'job' ? (
          <select {...shared} onChange={(event) => onChange(event.target.value)}>
            <option value="" disabled>
              Chọn một mục
            </option>
            {Object.entries(JOBS).map(([job, text]) => (
              <option key={job} value={job}>
                {text}
              </option>
            ))}
          </select>
        ) : (
          <input
            {...shared}
            type={secret && shown ? 'text' : (field.type ?? 'text')}
            autoComplete={autoComplete ?? field.autoComplete}
            autoCapitalize={field.type ? 'none' : undefined}
            spellCheck={field.type ? false : undefined}
            maxLength={field.max}
            onChange={(event) => onChange(event.target.value)}
          />
        )}
        {secret && (
          <button type="button" aria-pressed={shown} onClick={() => setShown(!shown)}>
            {shown ? 'Ẩn' : 'Hiện'} <span className="sr-only">mật khẩu</span>
          </button>
        )}
      </div>
      <small id={`${name}-note`} className={problem ? 'account-wrong' : ''}>
        {problem ?? children}
      </small>
    </div>
  )
}
