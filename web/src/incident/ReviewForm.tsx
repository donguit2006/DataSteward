import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { SignInLink } from '../account/SignInLink'
import { api, unwrap, type Investigation, type Verdict } from '../api/client'
import { useReplayMode } from '../api/useReplayMode'
import { useSession } from '../api/useSession'
import { formatTime } from '../lib/labels'

const VERDICTS: Record<Verdict, string> = { confirmed: 'Đã xác nhận', rejected: 'Đã bác bỏ' }

/** Người phụ trách đồng ý hoặc không đồng ý với kết luận của agent. */
export function ReviewForm({ investigation }: { investigation: Investigation }) {
  const review = investigation.review
  const [note, setNote] = useState(review?.note ?? '')
  const [editing, setEditing] = useState(!review)
  const readOnly = useReplayMode()
  const signedIn = Boolean(useSession()?.account)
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
      <section className="task" aria-label="Ý kiến duyệt">
        <h3>Ý kiến duyệt</h3>
        <p>
          <strong>{VERDICTS[review.verdict]}</strong> lúc {formatTime(review.reviewed_at)}
          {review.reviewed_by && `, người duyệt là ${review.reviewed_by}`}
        </p>
        {review.note && <p>{review.note}</p>}
        {signedIn && (
          <button className="btn btn-line btn-small" onClick={() => setEditing(true)}>
            Sửa ý kiến
          </button>
        )}
      </section>
    )
  }
  if (readOnly) return null
  return (
    <section className="task" aria-label="Duyệt kết luận">
      <h3>Duyệt kết luận</h3>
      <p className="note">Kết luận có đúng không? Hệ thống chỉ ghi lại ý kiến, không tự sửa dữ liệu.</p>
      {signedIn ? (
        <>
          <label className="field">
            Ghi chú (không bắt buộc)
            <textarea
              className="input"
              value={note}
              maxLength={2000}
              rows={2}
              onChange={(event) => setNote(event.target.value)}
            />
          </label>
          <div className="row">
            <button
              className="btn btn-small"
              disabled={mutation.isPending}
              onClick={() => mutation.mutate('confirmed')}
            >
              Xác nhận
            </button>
            <button
              className="btn btn-line btn-small"
              disabled={mutation.isPending}
              onClick={() => mutation.mutate('rejected')}
            >
              Bác bỏ
            </button>
          </div>
        </>
      ) : (
        <SignInLink to="duyệt" />
      )}
      {mutation.isError && (
        <p className="message message-wrong" role="alert">
          {mutation.error.message}
        </p>
      )}
    </section>
  )
}
