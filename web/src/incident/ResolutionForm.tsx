import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { SignInLink } from '../account/SignInLink'
import { api, unwrap, type Incident } from '../api/client'
import { useReplayMode } from '../api/useReplayMode'
import { useSession } from '../api/useSession'
import { formatTime } from '../lib/labels'

/** Sự cố được đóng thế nào, hoặc cách để đóng nó. */
export function ResolutionForm({ incident }: { incident: Incident }) {
  const [note, setNote] = useState('')
  const readOnly = useReplayMode()
  const signedIn = Boolean(useSession()?.account)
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
      <section className="task" aria-label="Xử lý">
        <h3>Đã đóng lúc {formatTime(incident.resolved_at)}</h3>
        <p>
          {incident.resolution_note
            ? `${incident.resolved_by ?? 'Người dùng'} tự đóng: ${incident.resolution_note}`
            : 'Đã kiểm tra lại dữ liệu ngày này và mọi luật đều đạt. Hình ở đầu trang là các cảnh báo trước khi sửa.'}
        </p>
      </section>
    )
  }
  if (readOnly) return null
  return (
    <section className="task" aria-label="Xử lý">
      <h3>Xử lý</h3>
      <p className="note">
        Dữ liệu hỏng: đặt file đúng vào <code>data/incoming</code> rồi chạy lại ngày này trong Dagster. Sự cố tự đóng
        khi mọi luật đạt.
      </p>
      <details>
        <summary>Dữ liệu đúng, không cần sửa</summary>
        <div className="task-more">
          {signedIn ? (
            <>
              <label className="field">
                Lý do đóng
                <textarea
                  className="input"
                  value={note}
                  maxLength={2000}
                  rows={2}
                  onChange={(event) => setNote(event.target.value)}
                />
              </label>
              <button
                className="btn btn-small"
                disabled={!note.trim() || mutation.isPending || incident.status === 'investigating'}
                onClick={() => mutation.mutate()}
              >
                Đóng sự cố
              </button>
            </>
          ) : (
            <SignInLink to="đóng sự cố" />
          )}
          {mutation.isError && (
            <p className="message message-wrong" role="alert">
              {mutation.error.message}
            </p>
          )}
        </div>
      </details>
    </section>
  )
}
