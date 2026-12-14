import { useQueries, useQuery } from '@tanstack/react-query'
import { api, unwrap, type EvalResult, type EvalRun, type EvalRunDetail, type Method, type Step } from '../api/client'
import { AccuracyChart } from '../components/charts'
import { Empty, QueryState } from '../components/QueryState'
import { StepTimeline } from '../components/StepTimeline'
import { bestRuns, METHODS } from '../lib/evaluation'
import { causeLabels, formatNumber, formatTime, methodLabels, scenarioLabels } from '../lib/labels'

export default function EvaluationPage() {
  const query = useQuery({ queryKey: ['eval-runs'], queryFn: () => unwrap(api.GET('/api/eval/runs')) })
  return (
    <>
      <h1>Đánh giá</h1>
      <QueryState query={query}>
        {(runs) =>
          runs.length === 0 ? (
            <Empty>
              Chưa có lượt đánh giá nào. Chạy <code>datasteward eval run --method rules --split all</code>.
            </Empty>
          ) : (
            <EvaluationView runs={runs} />
          )
        }
      </QueryState>
    </>
  )
}

function EvaluationView({ runs }: { runs: EvalRun[] }) {
  const hardRuns = runs.filter((run) => run.suite === 'hard')
  return (
    <>
      <h2 className="suite-title">Bộ chính</h2>
      <p className="muted">Mỗi kịch bản có một lỗi, mỗi loại lỗi để lại dấu vết riêng trong cảnh báo.</p>
      <SuiteResults runs={runs.filter((run) => run.suite === 'main')} />

      <h2 className="suite-title">Bộ khó</h2>
      <p className="muted">
        Cùng một cảnh báo có thể do lỗi dữ liệu hoặc do kinh doanh thật (đáp án “không phải lỗi”), thêm một ít
        ca có hai lỗi cùng lúc (nêu đúng một lỗi là đạt). Báo cáo riêng, không cộng vào bộ chính.
      </p>
      <SuiteResults runs={hardRuns} />

      <h2>Các lượt đã chạy</h2>
      <table>
        <thead>
          <tr>
            <th>Lượt</th>
            <th>Phương pháp</th>
            <th>Bộ kịch bản</th>
            <th>Model</th>
            <th>Prompt</th>
            <th>Bắt đầu</th>
            <th className="number">Đúng cả hai</th>
          </tr>
        </thead>
        <tbody>
          {runs.map((run) => (
            <tr key={run.run_id}>
              <td>#{run.run_id}</td>
              <td>{methodLabels[run.method]}</td>
              <td>{run.suite === 'main' ? 'chính' : 'khó'}</td>
              <td>{run.model ?? 'không dùng LLM'}</td>
              <td>{run.prompt_version}</td>
              <td>{formatTime(run.created_at)}</td>
              <td className="number">
                {run.both_correct}/{run.scenarios}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}

/** So sánh các phương pháp trên cùng một bộ kịch bản. */
function SuiteResults({ runs }: { runs: EvalRun[] }) {
  const compared = bestRuns(runs)
  const details = useQueries({
    queries: compared.map(({ run_id }) => ({
      queryKey: ['eval-run', run_id],
      queryFn: () => unwrap(api.GET('/api/eval/runs/{run_id}', { params: { path: { run_id } } })),
    })),
  })
  const failed = details.find((query) => query.isError)
  const loaded = details.flatMap((query) => query.data ?? [])
  const missing = METHODS.filter(({ key }) => !compared.some((run) => run.method === key))

  return (
    <>
      {missing.length > 0 && (
        <div className="notice">
          Chưa có kết quả của: {missing.map(({ key }) => methodLabels[key]).join(', ')}.
          {missing.some(({ key }) => key !== 'rules') &&
            ' Phương pháp dùng LLM chỉ có số liệu sau khi chạy với LLM thật.'}
        </div>
      )}
      {new Set(compared.map((run) => run.scenarios)).size > 1 && (
        <div className="notice">
          Các lượt dưới đây không chạy cùng số kịch bản, nên chưa so sánh trực tiếp được.
        </div>
      )}
      {failed ? (
        <div className="notice notice-error" role="alert">
          Không tải được kết quả: {failed.error?.message}
        </div>
      ) : loaded.length < compared.length ? (
        <p className="notice" role="status">
          Đang tải…
        </p>
      ) : (
        loaded.length > 0 && <Comparison details={loaded} />
      )}
    </>
  )
}

function Comparison({ details }: { details: EvalRunDetail[] }) {
  const faultTypes = [...new Set(details.flatMap((run) => run.by_fault_type.map((row) => row.fault_type)))]
  const totalsOf = (run: EvalRunDetail, faultType: string) =>
    run.by_fault_type.find((row) => row.fault_type === faultType)
  const series = METHODS.filter(({ key }) => details.some((run) => run.method === key)).map(
    ({ key, color }) => ({ key, name: methodLabels[key], color }),
  )
  const chartData = faultTypes.map((faultType) => ({
    label: scenarioLabels[faultType] ?? faultType,
    ...Object.fromEntries(
      details.flatMap((run) => {
        const totals = totalsOf(run, faultType)
        return totals ? [[run.method, (100 * totals.both_correct) / totals.scenarios]] : []
      }),
    ),
  }))
  const wrong = details.flatMap((run) =>
    run.results
      .filter((result) => !(result.type_correct && result.table_correct))
      .map((result) => ({ run, result })),
  )
  const holdout = (run: EvalRunDetail) => run.results.filter((result) => result.is_holdout)
  const correct = (results: EvalResult[]) =>
    results.filter((result) => result.type_correct && result.table_correct).length

  return (
    <>
      <h2>Tỉ lệ đúng cả loại lỗi và bảng gốc</h2>
      <div className="card">
        <AccuracyChart data={chartData} series={series} />
      </div>
      <table>
        <thead>
          <tr>
            <th>Đáp án</th>
            {details.map((run) => (
              <th className="number" key={run.run_id}>
                {methodLabels[run.method]} (#{run.run_id})
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {faultTypes.map((faultType) => (
            <tr key={faultType}>
              <td>{scenarioLabels[faultType] ?? faultType}</td>
              {details.map((run) => {
                const totals = totalsOf(run, faultType)
                return (
                  <td className="number" key={run.run_id}>
                    {totals ? `${totals.both_correct}/${totals.scenarios}` : 'chưa chạy'}
                  </td>
                )
              })}
            </tr>
          ))}
          <SummaryRow label="Tổng" details={details} value={(run) => `${run.both_correct}/${run.scenarios}`} />
          {details.some((run) => holdout(run).length > 0) && (
            <SummaryRow
              label="Riêng nhóm giữ lại (holdout)"
              details={details}
              value={(run) => `${correct(holdout(run))}/${holdout(run).length}`}
            />
          )}
          <SummaryRow label="Số bước trung bình" details={details} value={(run) => formatNumber(run.avg_steps)} />
          <SummaryRow label="Token trung bình" details={details} value={(run) => formatNumber(run.avg_tokens)} />
          <SummaryRow
            label="Thời gian trung bình"
            details={details}
            value={(run) => `${formatNumber((run.avg_duration_ms ?? 0) / 1000)} giây`}
          />
        </tbody>
      </table>

      <h2>Các ca sai</h2>
      {wrong.length === 0 ? (
        <Empty>Không có ca sai trong các lượt đang so sánh.</Empty>
      ) : (
        wrong.map(({ run, result }) => (
          <WrongCase key={`${run.run_id}-${result.scenario_id}`} method={run.method} result={result} />
        ))
      )}
    </>
  )
}

function SummaryRow({
  label,
  details,
  value,
}: {
  label: string
  details: EvalRunDetail[]
  value: (run: EvalRunDetail) => string
}) {
  return (
    <tr>
      <th scope="row">{label}</th>
      {details.map((run) => (
        <td className="number" key={run.run_id}>
          {value(run)}
        </td>
      ))}
    </tr>
  )
}

type Trace = { steps?: Step[]; prediction?: { summary?: string | null } }

function WrongCase({ method, result }: { method: Method; result: EvalResult }) {
  const trace = (result.trace ?? {}) as Trace
  const name = (type: string | null) => (type ? (causeLabels[type] ?? type) : 'không trả lời được')
  return (
    <details className="card">
      <summary>
        {result.scenario_id}, {methodLabels[method]}: đoán {name(result.predicted_type)} ở{' '}
        {result.predicted_table ?? 'không rõ bảng'}, đáp án là {scenarioLabels[result.fault_type] ?? result.fault_type}
        {result.root_cause_table && `, bảng gốc ${result.root_cause_table}`}
      </summary>
      {trace.prediction?.summary && <p>{trace.prediction.summary}</p>}
      {trace.steps && <StepTimeline steps={trace.steps} running={false} />}
    </details>
  )
}
