import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { SignInLink } from '../account/SignInLink'
import { api, unwrap, type Run } from '../api/client'
import { useReplayMode } from '../api/useReplayMode'
import { useSession } from '../api/useSession'
import { Empty, QueryState } from '../components/QueryState'
import { formatTime } from '../lib/labels'
import { RunStack } from '../runs/RunBlocks'
import { useStartRun } from '../runs/useRun'
import { duration, runDays, runDaysShort, runResult, runSourceLabels } from '../runs/words'
import './RunsPage.css'

const PAGE_SIZE = 20
const LOOKS: Record<Run['status'], string> = { running: 'status-wrong status-live', done: '', failed: 'status-wrong' }

export default function RunsPage() {
  const [params, setParams] = useSearchParams()
  const page = Math.max(Number(params.get('page')) || 1, 1)
  const query = useQuery({
    queryKey: ['runs', page],
    queryFn: () =>
      unwrap(api.GET('/api/runs', { params: { query: { limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE } } })),
    placeholderData: keepPreviousData,
    refetchInterval: ({ state }) => (state.data?.items.some((run) => run.status === 'running') ? 2000 : false),
  })
  const items = query.data?.items ?? []
  const total = query.data?.total ?? 0

  return (
    <>
      <div className="sky">
        <div className="wrap">
          <h1>{items.length === 0 ? 'Lần chạy' : headline(items[0], page)}</h1>
          <p className="lead">
            Mỗi lần chạy có ba bước: nạp file, dựng bảng, rồi kiểm tra. Bước dưới hỏng thì bước trên không chạy.
          </p>
          {items.length > 0 && <Stacks runs={items} />}
        </div>
      </div>
      <div className="sheet">
        <div className="wrap">
          <section aria-labelledby="run-list">
            <div className="section-head">
              <h2 id="run-list">Danh sách</h2>
            </div>
            <QueryState query={query}>
              {() =>
                items.length === 0 ? (
                  <Empty>Chưa có lần chạy nào. Hãy chạy pipeline trong Dagster, hoặc chọn ngày rồi bấm chạy ở dưới.</Empty>
                ) : (
                  <RunList runs={items} />
                )
              }
            </QueryState>
            {total > PAGE_SIZE && (
              <nav className="row runs-pages" aria-label="Phân trang">
                <button
                  className="btn btn-line btn-small"
                  disabled={page === 1}
                  onClick={() => setParams({ page: String(page - 1) })}
                >
                  Mới hơn
                </button>
                <span>
                  Trang {page}/{Math.ceil(total / PAGE_SIZE)}, {total} lần chạy
                </span>
                <button
                  className="btn btn-line btn-small"
                  disabled={page * PAGE_SIZE >= total}
                  onClick={() => setParams({ page: String(page + 1) })}
                >
                  Cũ hơn
                </button>
              </nav>
            )}
          </section>
          <StartRun latestDay={items[0]?.end_date} />
        </div>
      </div>
    </>
  )
}

function headline(latest: Run, page: number) {
  if (page > 1) return 'Các lần chạy cũ hơn'
  return latest.status === 'running' ? 'Pipeline đang chạy' : `Lần chạy mới nhất ${runResult(latest)}`
}

/** Mỗi chồng khối là một lần chạy, mới nhất bên phải. Danh sách bên dưới có đủ thông tin này bằng chữ. */
function Stacks({ runs }: { runs: Run[] }) {
  return (
    <ol className="stacks" aria-hidden="true">
      {runs.toReversed().map((run) => (
        <li key={run.run_id}>
          <Link to={`/runs/${run.run_id}`} tabIndex={-1} title={`Dữ liệu ${runDays(run)}: ${runResult(run)}`}>
            <RunStack run={run} />
            {runDaysShort(run)}
          </Link>
        </li>
      ))}
    </ol>
  )
}

function RunList({ runs }: { runs: Run[] }) {
  return (
    <ul className="open-list run-list">
      {runs.map((run) => {
        const result = runResult(run)
        return (
          <li key={run.run_id}>
            <span className="open-date">{runDaysShort(run)}</span>
            <span className={`status ${LOOKS[run.status]}`}>
              <Link to={`/runs/${run.run_id}`}>
                <span className="sr-only">Dữ liệu {runDays(run)}: </span>
                {result[0].toUpperCase() + result.slice(1)}
              </Link>
            </span>
            <span className="run-time">
              {runSourceLabels[run.source]} lúc {formatTime(run.started_at)}
              {run.finished_at && `, mất ${duration(run.started_at, run.finished_at)}`}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

/** Chạy lại một khoảng ngày, dùng khi nguồn gửi lại nhiều file cùng lúc. */
function StartRun({ latestDay }: { latestDay: string | undefined }) {
  const navigate = useNavigate()
  const readOnly = useReplayMode()
  const signedIn = Boolean(useSession()?.account)
  // null là chưa đụng tới, khi đó điền sẵn. Đã xóa trống thì để trống, không tự nhảy về ngày cũ.
  const [start, setStart] = useState<string | null>(null)
  const [end, setEnd] = useState<string | null>(null)
  const [refetch, setRefetch] = useState(false)
  const run = useStartRun((runId) => void navigate(`/runs/${runId}`))
  if (readOnly) return null
  const first = start ?? latestDay ?? ''
  const last = end ?? first
  return (
    <section aria-labelledby="start-run">
      <div className="section-head">
        <h2 id="start-run">Chạy lại một khoảng ngày</h2>
        <p className="note">
          Pipeline lấy file mới ở nguồn, tính lại các ngày này rồi kiểm tra. File không đổi thì bỏ qua, nên chạy lại bao
          nhiêu lần dữ liệu cũng không bị nhân đôi.
        </p>
      </div>
      {signedIn ? (
        <form
          className="run-form"
          onSubmit={(event) => {
            event.preventDefault()
            run.mutate({ start_date: first, end_date: last, refetch })
          }}
        >
          <label className="field">
            Từ ngày
            <input
              className="input"
              type="date"
              required
              value={first}
              onChange={(event) => setStart(event.target.value)}
            />
          </label>
          <label className="field">
            Đến ngày
            <input
              className="input"
              type="date"
              required
              min={first}
              value={last}
              onChange={(event) => setEnd(event.target.value)}
            />
          </label>
          <button className="btn" disabled={run.isPending || !first}>
            Chạy
          </button>
          <label className="run-refetch">
            <input type="checkbox" checked={refetch} onChange={(event) => setRefetch(event.target.checked)} />
            Lấy lại cả file đã nhận nhưng khác bản ở nguồn
          </label>
        </form>
      ) : (
        <SignInLink to="chạy pipeline" />
      )}
      {run.isError && (
        <p className="message message-wrong run-error" role="alert">
          {run.error.message}
        </p>
      )}
    </section>
  )
}
