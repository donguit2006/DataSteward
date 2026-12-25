import { useQuery } from '@tanstack/react-query'
import { api, unwrap, type Session } from './client'

const SIGNED_OUT: Session = { account: null, google: false, mail: true }

/**
 * Ai đang đăng nhập ở trình duyệt này. Trả về undefined khi chưa hỏi xong máy chủ, để đầu trang
 * không nháy từ "Đăng nhập" sang tên người dùng. Ẩn nút chỉ là cho tiện, chặn thật nằm ở máy chủ.
 */
export function useSession(): Session | undefined {
  const query = useQuery({
    queryKey: ['session'],
    queryFn: () => unwrap(api.GET('/api/auth/session')),
    staleTime: 60_000,
    retry: false,
  })
  return query.isPending ? undefined : (query.data ?? SIGNED_OUT)
}
