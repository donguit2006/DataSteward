import { useState } from 'react'
import type { CodeSent } from '../api/client'

/**
 * Lần xin mã đang dở, giữ trong sessionStorage. Trên điện thoại, chuyển sang ứng dụng mail rồi quay lại
 * thì trình duyệt có thể tải lại trang, và người dùng không nên phải điền lại từ đầu.
 */
export function usePendingCode(name: 'signup' | 'reset') {
  const key = `datasteward-${name}`
  const [pending, setPending] = useState<CodeSent | null>(() => {
    const saved = sessionStorage.getItem(key)
    return saved ? (JSON.parse(saved) as CodeSent) : null
  })
  const save = (sent: CodeSent | null) => {
    if (sent) sessionStorage.setItem(key, JSON.stringify(sent))
    else sessionStorage.removeItem(key)
    setPending(sent)
  }
  return [pending, save] as const
}
