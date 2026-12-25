import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { SignInLink } from '../account/SignInLink'
import { api, unwrap, type Check, type Incident, type Investigation } from '../api/client'
import { useInvestigation } from '../api/useInvestigation'
import { useReplayMode } from '../api/useReplayMode'
import { useSession } from '../api/useSession'
import { TowerGround } from '../blocks/Tower'
import { CodeText } from '../components/CodeText'
import { Empty, QueryState } from '../components/QueryState'
import { StatusBadge } from '../components/StatusBadge'
import { CheckFigure } from '../incident/CheckFigure'
import { checkSentence } from '../incident/checks'
import { Conclusion } from '../incident/Conclusion'
import { CopyReport } from '../incident/CopyReport'
import { ResolutionForm } from '../incident/ResolutionForm'
import { ReviewForm } from '../incident/ReviewForm'
import { Steps } from '../incident/Steps'
import {
  causeLabels,
  formatDate,
  formatExpected,
  formatNumber,
  formatTime,
  incidentStatusLabels,
  investigationStatusLabels,
} from '../lib/labels'
import './IncidentDetailPage.css'

export default function IncidentDetailPage() {
  const incidentId = Number(useParams().id)
  const query = useQuery({
    queryKey: ['incident', incidentId],
    queryFn: () =>
      unwrap(api.GET('/api/incidents/{incident_id}', { params: { path: { incident_id: incidentId } } })),
  })
  if (query.data) return <IncidentView incident={query.data} key={incidentId} />
  return (
    <div className="sky page-alone">
      <div className="wrap">
        <h1>Sự cố</h1>
        <QueryState query={query}>{() => null}</QueryState>
      </div>
    </div>
  )
}

function IncidentView({ incident }: { incident: Incident }) {
  const [params, setParams] = useSearchParams()
  const queryClient = useQueryClient()
  const dossier = useRef<HTMLElement>(null)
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
      const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      dossier.current?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth' }) // các bước hiện ở đó
    },
  })

  const { investigations } = incident
  const selected = Number(params.get('investigation')) || investigations[0]?.investigation_id
  const running = investigations.some((item) => item.status === 'running')
  const closed = incident.status === 'confirmed' || incident.status === 'resolved'
  const mayInvestigate = !useReplayMode() && !closed
  const session = useSession()
  const canInvestigate = mayInvestigate && Boolean(session?.account)

  return (
    <>
      <div className="sky">
        <div className="wrap">
          <h1>{incident.title}</h1>
          <div className="incident-lead">
            <StatusBadge status={incident.status} label={incidentStatusLabels[incident.status]} />
            <p>Phát hiện lúc {formatTime(incident.created_at)}</p>
            <Link to="/incidents">Mọi sự cố</Link>
            {canInvestigate && (
              <button className="btn" disabled={running || start.isPending} onClick={() => start.mutate()}>
                {running ? 'Đang điều tra…' : investigations.length > 0 ? 'Điều tra lại' : 'Điều tra'}
              </button>
            )}
            {mayInvestigate && session?.account === null && <SignInLink to="điều tra" className="btn" />}
          </div>
          {start.isError && (
            <p className="message message-wrong" role="alert">
              Không bắt đầu được: {start.error.message}
            </p>
          )}
          <FailedChecks checks={incident.checks} />
          {incident.affected_tables.length > 0 && (
            <p className="affected">
              Đừng dùng số ngày này ở các bảng báo cáo:{' '}
              {incident.affected_tables.map((table) => (
                <Link key={table} to={`/lineage?table=${table}`}>
                  {table}
                </Link>
              ))}
            </p>
          )}
        </div>
      </div>

      <div className="sheet">
        <div className="wrap">
          {incident.similar.length > 0 && <SimilarIncidents similar={incident.similar} />}
          <section aria-labelledby="dossier" ref={dossier} className="dossier">
            {selected === undefined ? (
              <>
                <div className="section-head">
                  <h2 id="dossier">Hồ sơ điều tra</h2>
                </div>
                <Empty>
                  Chưa có lần điều tra nào.{canInvestigate && ' Bấm “Điều tra” để agent bắt đầu tìm nguyên nhân.'}
                </Empty>
              </>
            ) : (
              <InvestigationView
                key={selected}
                incident={incident}
                canInvestigate={canInvestigate}
                investigationId={selected}
                onSwitch={(id) => setParams({ investigation: id })}
              />
            )}
          </section>
          {selected === undefined && (
            <div className="tasks">
              <ResolutionForm incident={incident} />
            </div>
          )}
        </div>
      </div>
    </>
  )
}

/** Mỗi luật không đạt là một hình vẽ theo số đo thật và một câu nói rõ sai ở đâu. */
function FailedChecks({ checks }: { checks: Check[] }) {
  return (
    <>
      <TowerGround />
      <ul className={`checks checks-${Math.min(checks.length, 3)}`} aria-label="Luật không đạt">
        {checks.map((check) => {
          const { reason, ...measured } = check.details
          return (
            <li key={check.check_id}>
              <CheckFigure check={check} />
              <div className="check-words">
                <h2>
                  <CodeText text={checkSentence(check)} />
                </h2>
                {typeof reason === 'string' && <p>{reason}</p>}
                <p>
                  Cần <span>{formatExpected(check.expected)}</span>
                </p>
                <p className="check-name">
                  Luật <code>{check.check_name}</code> trên <code>{check.table_name}</code>
                </p>
                {Object.keys(measured).length > 0 && (
                  <details>
                    <summary>Xem số đo gốc</summary>
                    <pre>{JSON.stringify(measured, null, 2)}</pre>
                  </details>
                )}
              </div>
            </li>
          )
        })}
      </ul>
    </>
  )
}

function SimilarIncidents({ similar }: { similar: Incident['similar'] }) {
  return (
    <section aria-labelledby="similar" className="similar">
      <h2 id="similar">Cảnh báo giống hệt từng gặp</h2>
      <ul>
        {similar.map((past) => (
          <li key={past.incident_id}>
            <Link to={`/incidents/${past.incident_id}`}>Ngày {formatDate(past.business_date)}</Link>
            <strong>{causeLabels[past.root_cause_type]}</strong>
            {past.root_cause_table && <code>{past.root_cause_table}</code>}
          </li>
        ))}
      </ul>
      <p className="note">
        Nguyên nhân do người duyệt đã xác nhận. Lần này vẫn có thể khác, nên hãy xem bằng chứng bên dưới.
      </p>
    </section>
  )
}

type DossierProps = { incident: Incident; canInvestigate: boolean; onSwitch: (investigationId: string) => void }

function InvestigationView({ investigationId, ...props }: DossierProps & { investigationId: number }) {
  const query = useInvestigation(investigationId)
  return (
    <QueryState query={query}>{(investigation) => <Dossier investigation={investigation} {...props} />}</QueryState>
  )
}

const REPLAY_STEP_MS = 1500

function Dossier({ incident, canInvestigate, investigation, onSwitch }: DossierProps & { investigation: Investigation }) {
  const navigate = useNavigate()
  const [params] = useSearchParams()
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
  const { investigations } = incident
  return (
    <>
      <div className="dossier-head">
        <h2 id="dossier">Hồ sơ điều tra</h2>
        {investigations.length > 1 && (
          <label className="field">
            <span className="sr-only">Lần điều tra</span>
            <select
              className="input"
              value={investigation.investigation_id}
              onChange={(event) => onSwitch(event.target.value)}
            >
              {investigations.map((item) => (
                <option key={item.investigation_id} value={item.investigation_id}>
                  Lần #{item.investigation_id}, {formatTime(item.started_at)},{' '}
                  {item.root_cause_type ? causeLabels[item.root_cause_type] : investigationStatusLabels[item.status]}
                </option>
              ))}
            </select>
          </label>
        )}
        {status !== 'running' && total > 0 && (
          <button
            className="btn btn-line btn-small"
            onClick={() => {
              setShown(replaying ? null : 0)
              // Bỏ bước đang chọn để màn hình đi theo bước mới nhất.
              void navigate({ search: params.toString() }, { replace: true, preventScrollReset: true })
            }}
          >
            {replaying ? 'Dừng phát lại' : 'Phát lại từng bước'}
          </button>
        )}
      </div>
      {investigation.model === 'scripted-demo' && (
        <p className="message dossier-message">
          Lần chạy này dùng kịch bản viết sẵn để xem thử giao diện, không phải kết quả của LLM.
        </p>
      )}
      {status === 'failed' && (
        <p className="message message-wrong dossier-message" role="alert">
          Điều tra thất bại: {investigation.error}.{canInvestigate && ' Có thể bấm “Điều tra lại”.'}
        </p>
      )}
      <Steps
        steps={replaying ? investigation.steps.slice(0, shown) : investigation.steps}
        startedAt={investigation.started_at}
        pending={status === 'running' || (replaying && shown < total)}
        conclusion={status === 'done' && !replaying && <Conclusion finding={investigation} />}
        onPick={() => setShown(null)}
        foot={
          <>
            <p>
              {investigationStatusLabels[status]}, bắt đầu {formatTime(investigation.started_at)}
            </p>
            {investigation.started_by && <p>Người bấm điều tra: {investigation.started_by}</p>}
            <p>Model {investigation.model}</p>
            <p>
              {formatNumber(investigation.input_tokens + investigation.output_tokens)} token
              {investigation.cache_read_tokens > 0 && ` (${formatNumber(investigation.cache_read_tokens)} đọc từ cache)`}
            </p>
          </>
        }
      />
      <div className="tasks">
        {status === 'done' && <ReviewForm investigation={investigation} />}
        <ResolutionForm incident={incident} />
        {status === 'done' && <CopyReport incident={incident} investigation={investigation} />}
      </div>
    </>
  )
}
