import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { api, unwrap, type Check, type Incident, type Investigation } from '../api/client'
import { useReplayMode } from '../api/useReplayMode'
import { useInvestigation } from '../api/useInvestigation'
import { ConclusionCard } from '../components/ConclusionCard'
import { CopyReport } from '../components/CopyReport'
import { Empty, QueryState } from '../components/QueryState'
import { ResolutionCard } from '../components/ResolutionCard'
import { ReviewCard } from '../components/ReviewCard'
import { StatusBadge } from '../components/StatusBadge'
import { StepTimeline } from '../components/StepTimeline'
import {
  causeLabels,
  formatDate,
  formatExpected,
  formatNumber,
  formatTime,
  incidentStatusLabels,
  investigationStatusLabels,
} from '../lib/labels'

export function IncidentDetailPage() {
  const incidentId = Number(useParams().id)
  const query = useQuery({
    queryKey: ['incident', incidentId],
    queryFn: () =>
      unwrap(api.GET('/api/incidents/{incident_id}', { params: { path: { incident_id: incidentId } } })),
  })
  return (
    <>
      <p className="back-link">
        <Link to="/incidents">← Danh sách sự cố</Link>
      </p>
      <QueryState query={query}>{(incident) => <IncidentView incident={incident} />}</QueryState>
    </>
  )
}

function IncidentView({ incident }: { incident: Incident }) {
  const [params, setParams] = useSearchParams()
  const queryClient = useQueryClient()
  const start = useMutation({
    mutationFn: () =>
      unwrap(
        api.POST('/api/incidents/{incident_id}/investigations', {
          params: { path: { incident_id: incident.incident_id } },
        }),
      ),
    onSuccess: async () => {
      setParams({}) // quay về lần điều tra mới nhất
      await queryClient.invalidateQueries({ queryKey: ['incident', incident.incident_id] })
    },
  })

  const { investigations } = incident
  const selected = Number(params.get('investigation')) || investigations[0]?.investigation_id
  const running = investigations.some((item) => item.status === 'running')
  const closed = incident.status === 'confirmed' || incident.status === 'resolved'
  const canInvestigate = !useReplayMode() && !closed

  return (
    <>
      <header className="page-header">
        <div>
          <h1>{incident.title}</h1>
          <p className="muted">
            Sự cố #{incident.incident_id}, dữ liệu ngày {formatDate(incident.business_date)}
          </p>
        </div>
        <StatusBadge status={incident.status} label={incidentStatusLabels[incident.status]} />
        {canInvestigate && (
          <button className="primary" disabled={running || start.isPending} onClick={() => start.mutate()}>
            {running ? 'Đang điều tra…' : investigations.length > 0 ? 'Điều tra lại' : 'Điều tra'}
          </button>
        )}
      </header>
      {start.isError && (
        <div className="notice notice-error" role="alert">
          Không bắt đầu được: {start.error.message}
        </div>
      )}

      <h2>Luật không đạt</h2>
      <ChecksTable checks={incident.checks} />
      {incident.affected_tables.length > 0 && (
        <p className="affected">
          Đừng dùng số ngày này ở các bảng báo cáo:{' '}
          {incident.affected_tables.map((table, index) => (
            <span key={table}>
              {index > 0 && ', '}
              <Link to={`/lineage?table=${table}`}>{table}</Link>
            </span>
          ))}
          .
        </p>
      )}

      {incident.similar.length > 0 && <SimilarIncidents similar={incident.similar} />}

      <h2>Xử lý</h2>
      <ResolutionCard incident={incident} />

      <h2>Điều tra</h2>
      {selected === undefined ? (
        <Empty>
          Chưa có lần điều tra nào.{canInvestigate && ' Bấm “Điều tra” để agent bắt đầu tìm nguyên nhân.'}
        </Empty>
      ) : (
        <>
          {investigations.length > 1 && (
            <div className="filters">
              <label>
                Lần điều tra
                <select value={selected} onChange={(event) => setParams({ investigation: event.target.value })}>
                  {investigations.map((item) => (
                    <option key={item.investigation_id} value={item.investigation_id}>
                      #{item.investigation_id}, {formatTime(item.started_at)},{' '}
                      {item.root_cause_type
                        ? causeLabels[item.root_cause_type]
                        : investigationStatusLabels[item.status]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
          <InvestigationView key={selected} incident={incident} investigationId={selected} />
        </>
      )}
    </>
  )
}

function SimilarIncidents({ similar }: { similar: Incident['similar'] }) {
  return (
    <section aria-labelledby="similar">
      <h2 id="similar">Cảnh báo giống hệt từng gặp</h2>
      <ul className="similar">
        {similar.map((past) => (
          <li key={past.incident_id}>
            <Link to={`/incidents/${past.incident_id}`}>Ngày {formatDate(past.business_date)}</Link>
            <strong>{causeLabels[past.root_cause_type]}</strong>
            {past.root_cause_table && <code>{past.root_cause_table}</code>}
          </li>
        ))}
      </ul>
      <p className="muted">
        Nguyên nhân do người duyệt đã xác nhận. Lần này vẫn có thể khác, nên hãy xem bằng chứng bên dưới.
      </p>
    </section>
  )
}

function ChecksTable({ checks }: { checks: Check[] }) {
  return (
    <table>
      <thead>
        <tr>
          <th>Luật</th>
          <th>Bảng</th>
          <th className="number">Đo được</th>
          <th>Cần</th>
          <th>Chi tiết</th>
        </tr>
      </thead>
      <tbody>
        {checks.map((check) => (
          <tr key={check.check_id}>
            <td>
              <code>{check.check_name}</code>
            </td>
            <td>
              <code>{check.table_name}</code>
            </td>
            <td className="number">
              {check.observed_value === null ? 'không đo được' : formatNumber(check.observed_value)}
            </td>
            <td>{formatExpected(check.expected)}</td>
            <td>
              {Object.keys(check.details).length > 0 && (
                <details>
                  <summary>{typeof check.details.reason === 'string' ? check.details.reason : 'Xem'}</summary>
                  <pre className="json">{JSON.stringify(check.details, null, 2)}</pre>
                </details>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function InvestigationView({ incident, investigationId }: { incident: Incident; investigationId: number }) {
  const query = useInvestigation(investigationId)
  return (
    <QueryState query={query}>
      {(investigation) => <InvestigationDetail incident={incident} investigation={investigation} />}
    </QueryState>
  )
}

const REPLAY_STEP_MS = 1500

function InvestigationDetail({ incident, investigation }: { incident: Incident; investigation: Investigation }) {
  // Số bước đang hiện khi phát lại; null là không phát lại, hiện tất cả.
  const [shown, setShown] = useState<number | null>(null)
  const replaying = shown !== null
  const total = investigation.steps.length
  useEffect(() => {
    if (shown === null) return
    const timer = setTimeout(() => setShown(shown < total ? shown + 1 : null), REPLAY_STEP_MS)
    return () => clearTimeout(timer)
  }, [shown, total])

  const { status } = investigation
  return (
    <>
      <p className="investigation-meta">
        <StatusBadge status={status} label={investigationStatusLabels[status]} />
        <span>Model {investigation.model}</span>
        <span>
          {formatNumber(investigation.input_tokens + investigation.output_tokens)} token
          {investigation.cache_read_tokens > 0 &&
            ` (${formatNumber(investigation.cache_read_tokens)} đọc từ cache)`}
        </span>
        <span>Bắt đầu {formatTime(investigation.started_at)}</span>
        {status !== 'running' && total > 0 && (
          <button onClick={() => setShown(replaying ? null : 0)}>
            {replaying ? 'Dừng phát lại' : 'Phát lại từng bước'}
          </button>
        )}
      </p>
      {investigation.model === 'scripted-demo' && (
        <div className="notice">
          Lần chạy này dùng kịch bản viết sẵn để xem thử giao diện, không phải kết quả của LLM.
        </div>
      )}
      {status === 'failed' && (
        <div className="notice notice-error" role="alert">
          Điều tra thất bại: {investigation.error}. Có thể bấm “Điều tra lại”.
        </div>
      )}
      <div className="investigation">
        <StepTimeline
          steps={replaying ? investigation.steps.slice(0, shown) : investigation.steps}
          running={status === 'running' || (replaying && shown < total)}
        />
        {status === 'done' && !replaying && (
          <aside>
            <ConclusionCard investigation={investigation} />
            <ReviewCard investigation={investigation} />
            <CopyReport incident={incident} investigation={investigation} />
          </aside>
        )}
      </div>
    </>
  )
}
