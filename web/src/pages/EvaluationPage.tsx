import { useQueries, useQuery } from '@tanstack/react-query'
import { api, unwrap, type EvalResult, type EvalRun, type EvalRunDetail, type Step } from '../api/client'
import { AccuracyChart } from '../components/charts'
import { Empty, QueryState } from '../components/QueryState'
import { StepTimeline } from '../components/StepTimeline'
import { bestRuns, formatShare, METHODS } from '../lib/evaluation'
import { causeLabels, confidenceLabels, familyLabels, formatNumber, formatTime, methodLabels, scenarioLabels } from '../lib/labels'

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
      <ReviewTotals />
    </>
  )
}

/** Bộ kịch bản do người viết dựng ra. Ý kiến duyệt cho biết agent làm được gì trên sự cố thật. */
function ReviewTotals() {
  const query = useQuery({ queryKey: ['review-totals'], queryFn: () => unwrap(api.GET('/api/reviews/totals')) })
  return (
    <>
      <h2>Người duyệt đồng ý với agent bao nhiêu lần</h2>
      <p className="muted">Tính trên các sự cố của hệ thống này, không phải kịch bản dựng sẵn.</p>
      <QueryState query={query}>
        {(totals) =>
          totals.length === 0 ? (
            <Empty>Chưa có lần điều tra nào có kết luận.</Empty>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Model</th>
                  <th>Prompt</th>
                  <th className="number">Đã kết luận</th>
                  <th className="number">Chờ duyệt</th>
                  <th className="number">Đồng ý</th>
                </tr>
              </thead>
              <tbody>
                {totals.map((row) => {
                  const reviewed = row.confirmed + row.rejected
                  return (
                    <tr key={`${row.model} ${row.prompt_version}`}>
                      <td>{row.model}</td>
                      <td>{row.prompt_version}</td>
                      <td className="number">{row.concluded}</td>
                      <td className="number">{row.concluded - reviewed}</td>
                      <td className="number">
                        {reviewed === 0 ? 'chưa ai duyệt' : formatShare(row.confirmed, reviewed)}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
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
                {formatShare(run.both_correct, run.attempts)}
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
          {missing.some(({ key }) => key === 'agent' || key === 'llm_single') &&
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
        return totals ? [[run.method, (100 * totals.both_correct) / totals.attempts]] : []
      }),
    ),
  }))
  const wrong = details
    .map((run) => ({ run, results: run.results.filter((result) => !(result.type_correct && result.table_correct)) }))
    .filter(({ results }) => results.length > 0)
  const holdout = (run: EvalRunDetail) => run.results.filter((result) => result.is_holdout)

  return (
    <>
      <h2>Tỉ lệ đúng cả loại lỗi và bảng gốc</h2>
      <AccuracyChart data={chartData} series={series} />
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
                    {formatShare(totals?.both_correct ?? 0, totals?.attempts ?? 0)}
                  </td>
                )
              })}
            </tr>
          ))}
          <SummaryRow label="Tổng" details={details} value={(run) => formatShare(run.both_correct, run.attempts)} />
          {details.some((run) => holdout(run).length > 0) && (
            <SummaryRow
              label="Riêng nhóm giữ lại (holdout)"
              details={details}
              value={(run) => formatShare(correct(holdout(run)), holdout(run).length)}
            />
          )}
          {details.some((run) => run.attempts > run.scenarios) && (
            <>
              <SummaryRow
                label="Số lần chạy mỗi kịch bản"
                details={details}
                value={(run) => formatNumber(run.attempts / run.scenarios)}
              />
              <SummaryRow
                label="Kịch bản đúng ở mọi lần chạy"
                details={details}
                value={(run) => formatShare(run.always_correct, run.scenarios)}
              />
              <SummaryRow
                label="Kịch bản lúc đúng lúc sai"
                details={details}
                value={(run) => formatShare(run.sometimes_correct, run.scenarios)}
              />
            </>
          )}
          <SummaryRow label="Số bước trung bình" details={details} value={(run) => formatNumber(run.avg_steps)} />
          <SummaryRow label="Token trung bình" details={details} value={(run) => formatNumber(run.avg_tokens)} />
          <SummaryRow
            label="Trong đó đọc từ cache"
            details={details}
            value={(run) => formatNumber(run.avg_cache_read_tokens)}
          />
          <SummaryRow
            label="Thời gian trung bình"
            details={details}
            value={(run) => `${formatNumber((run.avg_duration_ms ?? 0) / 1000)} giây`}
          />
        </tbody>
      </table>

      <PairTable details={details} />
      <ConfidenceTable details={details} />

      <h2>Các ca sai</h2>
      {wrong.length === 0 ? (
        <Empty>Không có ca sai trong các lượt đang so sánh.</Empty>
      ) : (
        wrong.map(({ run, results }) => (
          // Chỉ mở sẵn phần của agent: các phương pháp khác có thể sai hàng chục ca.
          <details key={run.run_id} className="wrong-group" open={run.method === 'agent'}>
            <summary>
              {methodLabels[run.method]}: sai {results.length} lần
            </summary>
            {results.map((result) => (
              <WrongCase key={`${result.scenario_id}-${result.attempt}`} run={run} result={result} />
            ))}
          </details>
        ))
      )}
    </>
  )
}

/** Chỉ bộ khó có cặp. Đúng một vế thì chưa chứng tỏ phân biệt được hai nguyên nhân. */
function PairTable({ details }: { details: EvalRunDetail[] }) {
  const families = [...new Set(details.flatMap((run) => run.pairs.map((pair) => pair.family)))]
  if (families.length === 0) return null
  type Count = 'both_correct' | 'only_fault_correct' | 'only_normal_correct' | 'none_correct'
  const share = (pairs: EvalRunDetail['pairs'], key: Count) =>
    formatShare(
      pairs.reduce((sum, pair) => sum + pair[key], 0),
      pairs.reduce((sum, pair) => sum + pair.pairs, 0),
    )
  return (
    <>
      <h2>Chấm theo cặp</h2>
      <p className="muted">
        Mỗi cặp gồm một ca lỗi thật và một ca không phải lỗi có cùng cảnh báo. Đúng cả hai mới là phân biệt được.
      </p>
      <table>
        <thead>
          <tr>
            <th>Cảnh báo chung</th>
            {details.map((run) => (
              <th className="number" key={run.run_id}>
                {methodLabels[run.method]} (#{run.run_id})
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {families.map((family) => (
            <tr key={family}>
              <td>{familyLabels[family] ?? family}</td>
              {details.map((run) => (
                <td className="number" key={run.run_id}>
                  {share(
                    run.pairs.filter((pair) => pair.family === family),
                    'both_correct',
                  )}
                </td>
              ))}
            </tr>
          ))}
          <SummaryRow label="Đúng cả hai ca" details={details} value={(run) => share(run.pairs, 'both_correct')} />
          <SummaryRow
            label="Riêng nhóm giữ lại (holdout)"
            details={details}
            value={(run) =>
              share(
                run.pairs.filter((pair) => pair.is_holdout),
                'both_correct',
              )
            }
          />
          <SummaryRow
            label="Chỉ đúng ca lỗi thật (đổ lỗi nhầm)"
            details={details}
            value={(run) => share(run.pairs, 'only_fault_correct')}
          />
          <SummaryRow
            label="Chỉ đúng ca không phải lỗi (bỏ sót lỗi)"
            details={details}
            value={(run) => share(run.pairs, 'only_normal_correct')}
          />
          <SummaryRow label="Sai cả hai ca" details={details} value={(run) => share(run.pairs, 'none_correct')} />
        </tbody>
      </table>
    </>
  )
}

/** Agent nói "độ tin cậy cao" thì có đáng tin hơn không? Chỉ agent mới tự khai độ tin cậy. */
function ConfidenceTable({ details }: { details: EvalRunDetail[] }) {
  const results = details.find((run) => run.method === 'agent')?.results ?? []
  const rows = Object.keys(confidenceLabels).flatMap((confidence) => {
    const group = results.filter((result) => result.confidence === confidence)
    return group.length > 0 ? [{ confidence, group }] : []
  })
  if (rows.length === 0) return null
  return (
    <>
      <h2>Độ tin cậy agent tự khai có đáng tin không</h2>
      <table>
        <thead>
          <tr>
            <th>Agent nói độ tin cậy</th>
            <th className="number">Số lần</th>
            <th className="number">Thực tế đúng</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ confidence, group }) => (
            <tr key={confidence}>
              <td>{confidenceLabels[confidence]}</td>
              <td className="number">{group.length}</td>
              <td className="number">{formatShare(correct(group), group.length)}</td>
            </tr>
          ))}
        </tbody>
      </table>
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

const correct = (results: EvalResult[]) =>
  results.filter((result) => result.type_correct && result.table_correct).length

type Trace = {
  steps?: Step[]
  prediction?: { reason?: string | null }
}

function WrongCase({ run, result }: { run: EvalRunDetail; result: EvalResult }) {
  const trace = (result.trace ?? {}) as Trace
  const name = (type: string | null) => (type ? (causeLabels[type] ?? type) : 'không trả lời được')
  return (
    <details className="card">
      <summary>
        {result.scenario_id}
        {run.attempts > run.scenarios && ` lần ${result.attempt}`}: đoán {name(result.predicted_type)}
        {result.predicted_table && ` ở ${result.predicted_table}`}, đáp án là {scenarioLabels[result.fault_type] ?? result.fault_type}
        {result.root_cause_table && `, bảng gốc ${result.root_cause_table}`}
      </summary>
      {trace.prediction?.reason && <p>{trace.prediction.reason}</p>}
      {trace.steps && <StepTimeline steps={trace.steps} running={false} />}
    </details>
  )
}
