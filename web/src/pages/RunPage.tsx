import { Link, useNavigate, useParams } from 'react-router'
import { SignInLink } from '../account/SignInLink'
import type { RunDetail } from '../api/client'
import { useReplayMode } from '../api/useReplayMode'
import { useSession } from '../api/useSession'
import { Empty, QueryState } from '../components/QueryState'
import { StatusBadge } from '../components/StatusBadge'
import { formatDate, formatNumber, formatTime, tableLabel } from '../lib/labels'
import { RunStages } from '../runs/RunBlocks'
import { useRun, useStartRun } from '../runs/useRun'
import { duration, runDays, runResult, runSourceLabels, stepLabels } from '../runs/words'
import './RunPage.css'

export default function RunPage() {
  const runId = useParams().id!
  const query = useRun(runId)
  if (query.data) return <RunView run={query.data} key={runId} />
  return (
    <div className="sky page-alone">
      <div className="wrap">
        <h1>Lần chạy</h1>
        <QueryState query={query}>{() => null}</QueryState>
      </div>
    </div>
  )
}

function RunView({ run }: { run: RunDetail }) {
  const navigate = useNavigate()
  const readOnly = useReplayMode()
  const session = useSession()
  const again = useStartRun((runId) => void navigate(`/runs/${runId}`))
  const broken = run.steps.find((step) => step.error)
  const checked = run.steps.find((step) => step.step === 'check')?.details
  const result = runResult(run)

  return (
    <>
      <div className="sky">
        <div className="wrap">
          <h1>{result[0].toUpperCase() + result.slice(1)}</h1>
          <div className="run-lead">
            <p>
              Dữ liệu {runDays(run)}. {runSourceLabels[run.source]} lúc {formatTime(run.started_at)}
              {run.started_by && `, người bấm là ${run.started_by}`}
              {run.finished_at && `. Mất ${duration(run.started_at, run.finished_at)}`}.
            </p>
            <Link to="/runs">Mọi lần chạy</Link>
            {!readOnly && session?.account && run.status !== 'running' && (
              <button
                className="btn"
                disabled={again.isPending}
                onClick={() =>
                  again.mutate({ start_date: run.start_date, end_date: run.end_date, refetch: false })
                }
              >
                Chạy lại
              </button>
            )}
            {!readOnly && session?.account === null && <SignInLink to="chạy lại" className="btn" />}
          </div>
          {again.isError && (
            <p className="message message-wrong" role="alert">
              Không chạy được: {again.error.message}
            </p>
          )}
          <RunStages run={run} />
        </div>
      </div>

      <div className="sheet">
        <div className="wrap">
          {broken && (
            <section aria-labelledby="run-error">
              <div className="section-head">
                <h2 id="run-error">Lỗi ở bước {stepLabels[broken.step].toLowerCase()}</h2>
                <p className="note">
                  Các ngày này chưa được kiểm tra với dữ liệu mới. Sửa xong lỗi thì chạy lại từ đầu, không sợ nạp trùng.
                </p>
              </div>
              <pre className="message run-log">{broken.error}</pre>
            </section>
          )}
          {checked && checked.open_incidents.length + checked.resolved_incidents.length > 0 && (
            <section aria-labelledby="run-incidents">
              <div className="section-head">
                <h2 id="run-incidents">Sự cố</h2>
              </div>
              <ul className="run-incidents">
                {checked.open_incidents.map(({ incident_id: id, business_date: day }) => (
                  <li key={id}>
                    <StatusBadge status="failed" label="Có luật không đạt" />
                    <Link to={`/incidents/${id}`}>Sự cố ngày {formatDate(day)}</Link>
                  </li>
                ))}
                {checked.resolved_incidents.map(({ incident_id: id, business_date: day }) => (
                  <li key={id}>
                    <StatusBadge status="done" label="Vừa tự đóng" />
                    <Link to={`/incidents/${id}`}>Sự cố ngày {formatDate(day)}</Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <Files loads={run.loads} />
        </div>
      </div>
    </>
  )
}

const LOAD_LABELS: Record<RunDetail['loads'][number]['status'], string> = {
  success: 'Đã nạp',
  skipped: 'Giống lần trước',
  failed: 'Không nạp được',
  replaced: 'Đã nạp, sau đó bị bản khác thay',
}

function Files({ loads }: { loads: RunDetail['loads'] }) {
  // Chạy lại cả tháng là 150 file mà phần lớn không đổi, nên chỉ kể ngay những file có việc để làm.
  const skipped = loads.filter((load) => load.status === 'skipped')
  const touched = loads.filter((load) => load.status !== 'skipped')
  return (
    <section aria-labelledby="run-files">
      <div className="section-head">
        <h2 id="run-files">Các file của lần chạy này</h2>
      </div>
      {touched.length > 0 && <LoadTable loads={touched} />}
      {touched.length === 0 && (
        <Empty>{skipped.length === 0 ? 'Lần chạy này không đọc file nào.' : 'Không có file nào mới để nạp.'}</Empty>
      )}
      {skipped.length > 0 && (
        <details className="more">
          <summary>{skipped.length} file giống lần trước nên bỏ qua</summary>
          <LoadTable loads={skipped} />
        </details>
      )}
    </section>
  )
}

function LoadTable({ loads }: { loads: RunDetail['loads'] }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Ngày</th>
            <th>File</th>
            <th>Kết quả</th>
            <th className="number">Số dòng</th>
          </tr>
        </thead>
        <tbody>
          {loads.map((load) => (
            <tr key={load.load_id}>
              <td>{formatDate(load.business_date)}</td>
              <td>{tableLabel(load.source_table)}</td>
              <td>
                <span className={load.status === 'failed' ? 'status status-wrong' : undefined}>
                  {LOAD_LABELS[load.status]}
                </span>
                {load.error && `: ${load.error}`}
              </td>
              <td className="number">{load.status === 'success' ? formatNumber(load.row_count) : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
