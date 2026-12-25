import { useEffect } from 'react'
import { useLocation } from 'react-router'

/** Cuộn tới phần có id nằm sau dấu #. Trình duyệt không tự làm được, vì lúc mở link thì trang chưa vẽ xong. */
export function useScrollToHash() {
  const { hash, key } = useLocation()
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView()
  }, [hash, key])
}
