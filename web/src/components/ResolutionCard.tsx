import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { api, unwrap, type Incident } from '../api/client'
import { useReplayMode } from '../api/useReplayMode'
import { formatTime } from '../lib/labels'

/** Sự cố được đóng thế nào, hoặc cách để đóng nó. */
export function ResolutionCard({ incident }: { incident: Incident }) {
  const [note, setNote] = useState('')
  const readOnly = useReplayMode()
  const queryClient = useQueryClient()
  const mutation = useMutation({
    mutationFn: () =>
      unwrap(
        api.PUT('/api/incidents/{incident_id}/resolution', {
          params: { path: { incident_id: incident.incident_id } },
          body: { note: note.trim() },
        }),
      ),
    onSuccess: () => queryClient.invalidateQueries(),
  })

  if (incident.resolved_at) {
    return (
      <section className="card" aria-label="Xử lý">
        <p className="card-label">Đã xử lý lúc {formatTime(incident.resolved_at)}</p>
        <p>
          {incident.resolution_note
            ? `Người dùng tự đóng: ${incident.resolution_note}`
            : 'Đã kiểm tra lại dữ liệu ngày này và mọi luật đều đạt. Bảng trên là các cảnh báo trước khi sửa.'}
        </p>
      </section>
    )
  }
  if (readOnly) return null
  return (
    <section className="card" aria-label="Xử lý">
      <p>
        Dữ liệu hỏng: đặt file đúng vào <code>data/incoming</code> rồi chạy lại ngày này trong Dagster. Sự cố
        tự đóng khi mọi luật đạt.
      </p>
      <details>
        <summary>Dữ liệu đúng, không cần sửa</summary>
        <label>
          Lý do đóng
          <textarea value={note} maxLength={2000} rows={2} onChange={(event) => setNote(event.target.value)} />
        </label>
        <div className="actions">
          <button
            disabled={!note.trim() || mutation.isPending || incident.status === 'investigating'}
            onClick={() => mutation.mutate()}
          >
            Đóng sự cố
          </button>
        </div>
        {mutation.isError && (
          <p className="step-message" role="alert">
            ✕ {mutation.error.message}
          </p>
        )}
      </details>
    </section>
  )
}
