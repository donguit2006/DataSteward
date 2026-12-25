import { useLocation, useSearchParams } from 'react-router'

/** Đăng nhập xong thì về đâu. Chỉ nhận đường dẫn trong trang này, cùng luật với máy chủ. */
export const localPath = (path: string | null) => (path && /^\/(?![/\\])[^\\\s]*$/.test(path) ? path : '/overview')

export const useNext = () => localPath(useSearchParams()[0].get('next'))

/** Link tới trang đăng nhập, nhớ trang đang mở để đăng nhập xong thì quay lại đúng đó. */
export function useLoginUrl() {
  const { pathname, search } = useLocation()
  return `/login?next=${encodeURIComponent(pathname + search)}`
}
