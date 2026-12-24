import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { api, unwrap, type Investigation, type Verdict } from '../api/client'
import { useReplayMode } from '../api/useReplayMode'
import { formatTime } from '../lib/labels'

const VERDICTS: Record<Verdict, string> = { confirmed: 'Đã xác nhận', rejected: 'Đã bác bỏ' }

export function ReviewCard({ investigation }: { investigation: Investigation }) {
  const review = investigation.review
  const [note, setNote] = useState(review?.note ?? '')
  const [editing, setEditing] = useState(!review)
  const readOnly = useReplayMode()
  const queryClient = useQueryClient()
  const mutation = useMutation({
    mutationFn: (verdict: Verdict) =>
      unwrap(
        api.PUT('/api/investigations/{investigation_id}/review', {
          params: { path: { investigation_id: investigation.investigation_id } },
          body: { verdict, note: note.trim() || null },
        }),
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries()
      setEditing(false)
    },
  })

  if (review && !editing) {
    return (
      <section className="card" aria-label="Ý kiến duyệt">
        <p className="card-label">Ý kiến duyệt</p>
        <p>
          <strong>{VERDICTS[review.verdict]}</strong> lúc {formatTime(review.reviewed_at)}
        </p>
        {review.note && <p>{review.note}</p>}
        {!readOnly && <button onClick={() => setEditing(true)}>Sửa ý kiến</button>}
      </section>
    )
  }
  if (readOnly) return null
  return (
    <section className="card" aria-label="Duyệt kết luận">
      <p className="card-label">Duyệt kết luận</p>
      <label>
        Ghi chú (không bắt buộc)
        <textarea value={note} maxLength={2000} rows={3} onChange={(event) => setNote(event.target.value)} />
      </label>
      <div className="actions">
        <button className="primary" disabled={mutation.isPending} onClick={() => mutation.mutate('confirmed')}>
          Xác nhận
        </button>
        <button disabled={mutation.isPending} onClick={() => mutation.mutate('rejected')}>
          Bác bỏ
        </button>
      </div>
      <p className="muted">Hệ thống chỉ ghi lại ý kiến, không tự sửa dữ liệu.</p>
      {mutation.isError && (
        <p className="step-message" role="alert">
          ✕ {mutation.error.message}
        </p>
      )}
    </section>
  )
}
