import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { api, unwrap, type Account } from '../api/client'
import { Avatar } from './Avatar'

/** Góc phải của đầu trang khi đã đăng nhập: tên người dùng, mở ra thì có trang tài khoản và đăng xuất. */
export function AccountMenu({ account }: { account: Account }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const queryClient = useQueryClient()
  const logout = useMutation({
    mutationFn: () => unwrap(api.POST('/api/auth/logout')),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['session'] }),
  })

  useEffect(() => {
    if (!open) return
    const closeOutside = (event: Event) => {
      if (!box.current!.contains(event.target as Node)) setOpen(false)
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      button.current!.focus()
    }
    // focusin: đi tiếp bằng phím Tab ra khỏi menu thì menu cũng đóng.
    for (const name of ['pointerdown', 'focusin']) document.addEventListener(name, closeOutside)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      for (const name of ['pointerdown', 'focusin']) document.removeEventListener(name, closeOutside)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [open])

  return (
    <div className="me" ref={box}>
      <button className="me-button" aria-expanded={open} aria-controls="me" ref={button} onClick={() => setOpen(!open)}>
        <Avatar name={account.full_name} />
        <span className="me-name">{account.full_name}</span>
      </button>
      {open && (
        <div className="me-menu" id="me">
          <p>
            <strong>{account.full_name}</strong>
            {account.email}
          </p>
          <Link to="/account" onClick={() => setOpen(false)}>
            Tài khoản
          </Link>
          <button disabled={logout.isPending} onClick={() => logout.mutate()}>
            {logout.isPending ? 'Đang đăng xuất…' : 'Đăng xuất'}
          </button>
          {logout.isError && (
            <p className="account-wrong" role="alert">
              {logout.error.message}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
