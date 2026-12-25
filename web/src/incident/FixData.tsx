import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router'
import { SignInLink } from '../account/SignInLink'
import { api, unwrap, type DayFile, type Incident } from '../api/client'
import { useReplayMode } from '../api/useReplayMode'
import { useSession } from '../api/useSession'
import { QueryState } from '../components/QueryState'
import { formatDate, formatTime, tableLabels } from '../lib/labels'
import { RunStages } from '../runs/RunBlocks'
import { useRun, useStartRun } from '../runs/useRun'
import { fileState } from './files'
import './FixData.css'

/** Bước cuối của một sự cố: thay file sai rồi chạy lại ngày đó, hoặc đóng khi dữ liệu vốn đã đúng. */
export function FixData({ incident }: { incident: Incident }) {
  const [runId, setRunId] = useState<string | null>(null)
  const run = useRun(runId, true)
  const running = runId !== null && !run.isError && (run.data?.status ?? 'running') === 'running'
  const readOnly = useReplayMode()
  const closedAt = incident.resolved_at
  if (readOnly && !closedAt) return null
  return (
    <section className="fix" aria-labelledby="fix-title">
      <div className="section-head">
        <h2 id="fix-title">
          {closedAt ? `Đã đóng lúc ${formatTime(closedAt)}` : `Sửa dữ liệu ngày ${formatDate(incident.business_date)}`}
        </h2>
        <p className="note">
          {!closedAt
            ? 'So file pipeline đang giữ với bản ở nguồn. Thay file nào sai rồi chạy lại ngày này: mọi luật đạt thì sự cố tự đóng.'
            : incident.resolution_note
              ? `${incident.resolved_by ?? 'Người dùng'} tự đóng: ${incident.resolution_note}`
              : 'Đã kiểm tra lại dữ liệu ngày này và mọi luật đều đạt. Hình ở đầu trang là các cảnh báo trước khi sửa.'}
        </p>
      </div>
      {!closedAt && <Files incident={incident} running={running} onRun={setRunId} />}
      {runId && <Progress query={run} />}
      {!closedAt && <CloseByHand incident={incident} />}
    </section>
  )
}

function Files({
  incident,
  running,
  onRun,
}: {
  incident: Incident
  running: boolean
  onRun: (runId: string) => void
}) {
  const day = incident.business_date
  const query = useQuery({
    queryKey: ['files', day],
    queryFn: () => unwrap(api.GET('/api/files/{business_date}', { params: { path: { business_date: day } } })),
  })
  const signedIn = Boolean(useSession()?.account)
  const start = useStartRun(onRun)
  const run = (refetch: boolean) => start.mutate({ start_date: day, end_date: day, refetch })
  return (
    <QueryState query={query}>
      {(files) => {
        const differs = files.some((file) => file.in_source && !file.same_as_source)
        // File người dùng vừa tải lên: đọc được, và chưa lần nào bị từ chối.
        const uploaded = files.some(
          (file) => file.received_rows !== null && !file.same_as_source && !file.is_loaded && !file.load_error,
        )
        const nothing = !files.some((file) => file.in_source || file.received)
        const busy = start.isPending || running || nothing || incident.status === 'investigating'
        return (
          <>
            <ul className="fix-files">
              {files.map((file) => (
                <li key={file.table}>
                  <h3>{tableLabels[file.table]}</h3>
                  <FileState file={file} />
                  {signedIn && <Upload day={day} table={file.table} disabled={running} />}
                </li>
              ))}
            </ul>
            {signedIn ? (
              <div className="row fix-actions">
                {differs && !uploaded ? (
                  <button className="btn" disabled={busy} onClick={() => run(true)}>
                    Lấy lại file ở nguồn và chạy lại
                  </button>
                ) : (
                  <button className="btn" disabled={busy} onClick={() => run(false)}>
                    Chạy lại ngày này
                  </button>
                )}
                {differs && uploaded && (
                  <button className="btn btn-line" disabled={busy} onClick={() => run(true)}>
                    Bỏ file vừa tải, lấy lại bản ở nguồn
                  </button>
                )}
              </div>
            ) : (
              <SignInLink to="sửa dữ liệu" className="btn" />
            )}
            {nothing && <p className="note">Chưa có file nào của ngày này để chạy.</p>}
            {incident.status === 'investigating' && (
              <p className="note">Agent đang đọc dữ liệu của ngày này. Đợi điều tra xong rồi mới chạy lại.</p>
            )}
            {start.isError && (
              <p className="message message-wrong" role="alert">
                Không chạy được: {start.error.message}
              </p>
            )}
          </>
        )
      }}
    </QueryState>
  )
}

function FileState({ file }: { file: DayFile }) {
  const { look, words } = fileState(file)
  return <p className={`status ${look}`}>{words}</p>
}

function Upload({ day, table, disabled }: { day: string; table: DayFile['table']; disabled: boolean }) {
  const queryClient = useQueryClient()
  const upload = useMutation({
    mutationFn: async (file: File) =>
      unwrap(
        api.PUT('/api/files/{business_date}/{table}', {
          params: { path: { business_date: day, table } },
          // Gửi đúng từng byte của file, không đổi bảng mã và không gói vào JSON.
          body: (await file.arrayBuffer()) as unknown as string,
          bodySerializer: (content) => content,
          headers: { 'Content-Type': 'text/csv' },
        }),
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['files', day] }),
  })
  return (
    <div className="fix-upload">
      <label className="btn btn-line btn-small">
        {upload.isPending ? 'Đang tải lên' : 'Tải file khác lên'}
        <input
          className="sr-only"
          type="file"
          accept=".csv,text/csv"
          aria-label={`Tải file khác lên cho ${tableLabels[table].toLowerCase()}`}
          disabled={disabled || upload.isPending}
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) upload.mutate(file)
            event.target.value = '' // chọn lại đúng file đó vẫn phải gửi lại
          }}
        />
      </label>
      {upload.data?.changed === false && <p role="status">File này giống hệt file đang giữ.</p>}
      {upload.isError && (
        <p className="message message-wrong" role="alert">
          {upload.error.message}
        </p>
      )}
    </div>
  )
}

/** Các bước hiện dần trong lúc pipeline chạy lại ngày này. */
function Progress({ query }: { query: ReturnType<typeof useRun> }) {
  return (
    <div className="fix-progress on-paper" aria-live="polite">
      <QueryState query={query}>
        {(run) => {
          const failed = run.steps.find((step) => step.step === 'check')?.details.failed
          return (
            <>
              <RunStages run={run} />
              {run.status === 'done' && Boolean(failed) && (
                <p>
                  Đã chạy xong nhưng vẫn còn {failed} luật không đạt. Các cảnh báo ở đầu trang là của lần kiểm tra này.
                </p>
              )}
              {run.status === 'failed' && (
                <p>
                  Pipeline bị lỗi nên dữ liệu ngày này chưa đổi hết.{' '}
                  <Link to={`/runs/${run.run_id}`}>Xem lỗi của lần chạy này</Link>
                </p>
              )}
            </>
          )
        }}
      </QueryState>
    </div>
  )
}

function CloseByHand({ incident }: { incident: Incident }) {
  const [note, setNote] = useState('')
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
  return (
    <details className="more fix-close">
      <summary>Dữ liệu đúng, không cần sửa</summary>
      <div className="task-more">
        <p className="note">
          Ví dụ ngày có khuyến mãi nên đơn tăng vọt. Ghi lý do rồi đóng, ngày này sẽ được coi là tin được.
        </p>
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
  )
}
