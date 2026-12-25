import { MutationCache, QueryClient } from '@tanstack/react-query'
import { ApiError } from './client'

/** Bộ nhớ chung của mọi trang cho dữ liệu lấy từ API. */
export function createQueryClient(retry: number) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry } },
    mutationCache: new MutationCache({
      // Phiên đăng nhập hết hạn giữa chừng: hỏi lại máy chủ để đầu trang và các nút đổi theo.
      onError: (error) => {
        if (error instanceof ApiError && error.code === 'sign_in_required') {
          void client.invalidateQueries({ queryKey: ['session'] })
        }
      },
    }),
  })
  return client
}
