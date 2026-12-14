import { useQuery } from '@tanstack/react-query'
import { api, unwrap } from './client'

/** Bản demo online chạy ở chế độ chỉ đọc. Server chặn thật, phía web chỉ ẩn các nút ghi. */
export function useReplayMode(): boolean {
  const query = useQuery({
    queryKey: ['health'],
    queryFn: () => unwrap(api.GET('/api/health')),
    staleTime: Infinity,
  })
  return query.data?.replay_mode ?? false
}
