import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { api, unwrap } from '../api/client'

/**
 * Một lần chạy. Đang chạy thì hỏi lại mỗi giây, vì cả ba bước chỉ mất vài giây tới vài chục giây.
 * `justStarted`: vừa bấm chạy ở chính trang này, nên lần hỏi đầu tiên có thể đã thấy nó chạy xong.
 */
export function useRun(runId: string | null, justStarted = false) {
  const queryClient = useQueryClient()
  const settled = useRef(justStarted ? null : runId) // lần chạy đã xong và các trang đã có số mới
  const query = useQuery({
    queryKey: ['run', runId],
    queryFn: () => unwrap(api.GET('/api/runs/{run_id}', { params: { path: { run_id: runId! } } })),
    enabled: runId !== null,
    refetchInterval: ({ state }) => (state.data?.status === 'running' ? 1000 : false),
  })
  const status = query.data?.status
  useEffect(() => {
    if (status === 'running') settled.current = null
    else if (status && settled.current !== runId) {
      settled.current = runId
      void queryClient.invalidateQueries() // dữ liệu vừa đổi, nên số ở mọi trang đều phải hỏi lại
    }
  }, [status, runId, queryClient])
  return query
}

type RunRequest = { start_date: string; end_date: string; refetch: boolean }

/** Bấm chạy pipeline. Máy chủ trả lời ngay mã lần chạy, còn việc chạy thì diễn ra ở phía sau. */
export function useStartRun(onStarted: (runId: string) => void) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: RunRequest) => unwrap(api.POST('/api/runs', { body })),
    onSuccess: ({ run_id }) => {
      void queryClient.invalidateQueries({ queryKey: ['runs'] })
      onStarted(run_id)
    },
  })
}
