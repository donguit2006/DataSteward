import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { api, unwrap, type Investigation, type Step } from './client'

/**
 * Tải một lần điều tra, rồi nghe SSE để nhận từng bước khi nó đang chạy.
 *
 * Server phát lại từ bước 1 ở lần kết nối đầu, nên bước đến giữa lúc tải và lúc nghe không bị sót;
 * phía này bỏ các bước đã có theo `step_no`.
 */
export function useInvestigation(investigationId: number) {
  const queryClient = useQueryClient()
  const [streamLost, setStreamLost] = useState(false)
  const query = useQuery({
    queryKey: ['investigation', investigationId],
    queryFn: () =>
      unwrap(
        api.GET('/api/investigations/{investigation_id}', {
          params: { path: { investigation_id: investigationId } },
        }),
      ),
    refetchInterval: ({ state }) => (streamLost && state.data?.status === 'running' ? 2000 : false),
  })

  const incidentId = query.data?.incident_id
  const running = query.data?.status === 'running'
  useEffect(() => {
    if (!running) return
    const key = ['investigation', investigationId]
    const source = new EventSource(`/api/investigations/${investigationId}/events`)

    source.addEventListener('step', (event) => {
      const step: Step = JSON.parse(event.data)
      queryClient.setQueryData<Investigation>(key, (old) =>
        old && !old.steps.some((item) => item.step_no === step.step_no)
          ? { ...old, steps: [...old.steps, step] }
          : old,
      )
    })
    const finish = () => {
      source.close() // nếu không đóng, trình duyệt sẽ tự kết nối lại mãi
      void queryClient.invalidateQueries({ queryKey: key })
    }
    source.addEventListener('done', finish)
    source.addEventListener('failed', finish)
    // Mất mạng thì trình duyệt tự nối lại. Chỉ khi nó bỏ cuộc (CLOSED) mới chuyển sang hỏi định kỳ.
    source.onerror = () => setStreamLost(source.readyState === EventSource.CLOSED)

    return () => {
      source.close()
      // Vừa chạy xong: trạng thái sự cố cũng đã đổi theo.
      void queryClient.invalidateQueries({ queryKey: ['incident', incidentId] })
    }
  }, [running, investigationId, incidentId, queryClient])

  return query
}
