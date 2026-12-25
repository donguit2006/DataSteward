import { useMutation } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { api, unwrap } from '../api/client'

export const CODE_LENGTH = 6

type Props = { value: string; onChange: (value: string) => void; error?: string }

/**
 * Sáu khối cho sáu số. Bên dưới là một ô nhập duy nhất chứ không phải sáu ô, để dán được cả mã, và để
 * điện thoại tự điền được mã vừa nhận.
 */
export function CodeField({ value, onChange, error }: Props) {
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => input.current!.focus(), [])
  const place = Math.min(value.length, CODE_LENGTH - 1)
  return (
    <div className="field">
      <label htmlFor="code">Mã 6 số</label>
      <div className={`code ${error ? 'code-wrong' : ''}`}>
        <input
          id="code"
          ref={input}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          value={value}
          required
          aria-invalid={Boolean(error)}
          aria-describedby="code-note"
          onChange={(event) => onChange(event.target.value.replace(/\D/g, '').slice(0, CODE_LENGTH))}
        />
        <span className="code-blocks" aria-hidden="true">
          {Array.from({ length: CODE_LENGTH }, (_, index) => (
            <i key={index} className={`${index < value.length ? 'code-on' : ''} ${index === place ? 'code-here' : ''}`}>
              {value[index]}
            </i>
          ))}
        </span>
      </div>
      <small id="code-note" className="account-wrong" role="alert">
        {error}
      </small>
    </div>
  )
}

const WAIT_SECONDS = 60

/** Gửi lại mã, và chỉ cho bấm sau một phút vì thư thường tới chậm vài chục giây. */
export function Resend({ ticket, onSent }: { ticket: string; onSent: () => void }) {
  const [wait, setWait] = useState(WAIT_SECONDS)
  useEffect(() => {
    if (wait === 0) return
    const timer = setTimeout(() => setWait(wait - 1), 1000)
    return () => clearTimeout(timer)
  }, [wait])
  const resend = useMutation({
    mutationFn: () => unwrap(api.POST('/api/auth/resend', { body: { ticket } })),
    onSuccess: () => {
      setWait(WAIT_SECONDS)
      onSent()
    },
  })
  return (
    <>
      <button
        type="button"
        className="account-link"
        disabled={wait > 0 || resend.isPending}
        onClick={() => resend.mutate()}
      >
        {resend.isPending ? 'Đang gửi…' : wait > 0 ? `Gửi lại mã sau ${wait} giây` : 'Gửi lại mã'}
      </button>
      {resend.isSuccess && <span role="status">Đã gửi mã mới, mã cũ không dùng được nữa.</span>}
      {resend.isError && (
        <span className="account-wrong" role="alert">
          {resend.error.message}
        </span>
      )}
    </>
  )
}
