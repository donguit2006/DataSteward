import { useQueries, useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { api, unwrap, type EvalResult, type EvalRun, type EvalRunDetail } from '../api/client'
import { Empty, Loading, QueryState } from '../components/QueryState'
import { CaseMatrix } from '../evaluation/CaseMatrix'
import { CaseView } from '../evaluation/CaseView'
import { Marks } from '../evaluation/Marks'
import { MethodTowers } from '../evaluation/MethodTowers'
import { bestRuns, countRight, formatShare, groupCases, isRight, METHODS } from '../lib/evaluation'
import { confidenceLabels, familyLabels, formatNumber, formatTime, methodLabels, scenarioLabels } from '../lib/labels'
import './EvaluationPage.css'

type Suite = EvalRun['suite']
const SUITES: Record<Suite, { name: string; about: string }> = {
  hard: {
    name: 'Bộ khó',
    about:
      'Cùng một cảnh báo có thể do dữ liệu hỏng, cũng có thể chỉ là một ngày bán hàng khác thường. Đúng là phải nói đúng cả loại lỗi lẫn bảng gây lỗi.',
  },
  main: {
    name: 'Bộ chính',
    about:
      'Mỗi ca có một lỗi, mỗi loại lỗi để lại dấu vết riêng trong cảnh báo. Đúng là phải nói đúng cả loại lỗi lẫn bảng gây lỗi.',
  },
}

export default function EvaluationPage() {
  const query = useQuery({ queryKey: ['eval-runs'], queryFn: () => unwrap(api.GET('/api/eval/runs')) })
  if (query.data && query.data.length > 0) return <EvaluationView runs={query.data} />
  return (
    <>
      <div className="sky">
        <div className="wrap">
          <h1>Chấm điểm agent</h1>
          <p className="lead">Dựng sẵn những ngày dữ liệu đã biết đáp án, rồi xem mỗi cách tìm đúng được bao nhiêu.</p>
          <QueryState query={query}>
            {() => (
              <Empty>
                <p>
                  Chưa có lượt đánh giá nào. Chạy <code>datasteward eval run --method rules --split all</code>.
                </p>
                <p>
                  Lệnh này xóa dữ liệu trong <code>raw</code> và <code>ops</code> trước mỗi ca, nên hãy chạy trên một
                  database riêng.
                </p>
              </Empty>
            )}
          </QueryState>
        </div>
      </div>
      <div className="sheet">
        <div className="wrap">
          <ReviewTotals />
        </div>
      </div>
    </>
  )
}

function EvaluationView({ runs }: { runs: EvalRun[] }) {
  const [params] = useSearchParams()
  const asked = params.get('suite')
  const suite: Suite =
    asked === 'main' || asked === 'hard' ? asked : runs.some((run) => run.suite === 'hard') ? 'hard' : 'main'

  const compared = bestRuns(runs.filter((run) => run.suite === suite))
  const queries = useQueries({
    queries: compared.map(({ run_id }) => ({
      queryKey: ['eval-run', run_id],
      queryFn: () => unwrap(api.GET('/api/eval/runs/{run_id}', { params: { path: { run_id } } })),
    })),
  })
  const failed = queries.find((query) => query.isError)
  const details = queries.flatMap((query) => query.data ?? [])
  const ready = details.length === compared.length && details.length > 0

  return (
    <>
      <div className="sky">
        <div className="wrap">
          <h1>{headline(suite, compared)}</h1>
          <div className="eval-lead">
            <p className="lead">{SUITES[suite].about}</p>
            <nav className="eval-suites" aria-label="Bộ ca">
              {(Object.keys(SUITES) as Suite[]).map((key) => (
                <Link key={key} to={`/evaluation?suite=${key}`} replace aria-current={key === suite ? 'true' : undefined}>
                  {SUITES[key].name}
                </Link>
              ))}
            </nav>
          </div>
          {failed ? (
            <div className="message message-wrong" role="alert">
              Không tải được kết quả: {failed.error?.message}
            </div>
          ) : ready ? (
            <MethodTowers key={suite} details={details} />
          ) : (
            compared.length > 0 && <Loading />
          )}
          <Warnings compared={compared} />
        </div>
      </div>
      <div className="sheet">
        <div className="wrap">
          {ready && (
            <>
              <Cases details={details} />
              <Pairs details={details} />
              <Confidence details={details} />
              <Numbers details={details} />
            </>
          )}
          <ReviewTotals />
          <Runs runs={runs} />
        </div>
      </div>
    </>
  )
}

function headline(suite: Suite, compared: EvalRun[]) {
  const agent = compared.find((run) => run.method === 'agent')
  if (!agent) return `Chấm điểm ${SUITES[suite].name.toLowerCase()}`
  const unit = agent.attempts > agent.scenarios ? 'lần' : suite === 'hard' ? 'ca khó' : 'ca của bộ chính'
  return `Agent đúng ${agent.both_correct} trên ${agent.attempts} ${unit}`
}

/** Những điều làm cho các con số chưa so sánh được với nhau. */
function Warnings({ compared }: { compared: EvalRun[] }) {
  const missing = METHODS.filter(({ key }) => !compared.some((run) => run.method === key))
  const uneven = new Set(compared.map((run) => run.scenarios)).size > 1
  if (missing.length === 0 && !uneven) return null
  return (
    <div className="message eval-warnings">
      {missing.length > 0 && (
        <p>
          Chưa có kết quả của: {missing.map(({ key }) => methodLabels[key]).join(', ')}.
          {missing.some(({ key }) => key === 'agent' || key === 'llm_single') &&
            ' Phương pháp dùng LLM chỉ có số liệu sau khi chạy với LLM thật.'}
        </p>
      )}
      {uneven && <p>Các phương pháp ở đây không chạy cùng số ca, nên chưa so sánh trực tiếp được.</p>}
    </div>
  )
}

function Cases({ details }: { details: EvalRunDetail[] }) {
  const [params] = useSearchParams()
  const cases = groupCases(details).flatMap((group) => group.cases)
  const wrong = details.flatMap((run) => run.results.filter((result) => !isRight(result)))
  // Phương pháp đầu tiên là agent, nên mở sẵn ca đầu tiên mà agent sai.
  const chosen =
    cases.find((item) => item.scenario_id === params.get('case')) ??
    cases.find((item) => item.scenario_id === wrong[0]?.scenario_id) ??
    cases[0]
  if (!chosen) return null
  return (
    <section aria-labelledby="cases-title">
      <div className="section-head">
        <h2 id="cases-title">Từng ca một</h2>
        <p className="note">Ô xanh là trả lời đúng, ô cam là sai. Bấm vào một ca để xem hôm đó đã xảy ra chuyện gì.</p>
      </div>
      <CaseMatrix details={details} selected={chosen.scenario_id} />
      <CaseView item={chosen} details={details} />
    </section>
  )
}

type PairCount = 'both_correct' | 'only_fault_correct' | 'only_normal_correct' | 'none_correct'

/** Chỉ bộ khó có cặp. Đúng một vế thì chưa chứng tỏ phân biệt được hai nguyên nhân. */
function Pairs({ details }: { details: EvalRunDetail[] }) {
  const families = [...new Set(details.flatMap((run) => run.pairs.map((pair) => pair.family)))]
  if (families.length === 0) return null
  const count = (pairs: EvalRunDetail['pairs'], key: PairCount | 'pairs') =>
    pairs.reduce((sum, pair) => sum + pair[key], 0)
  const share = (pairs: EvalRunDetail['pairs'], key: PairCount) => formatShare(count(pairs, key), count(pairs, 'pairs'))
  return (
    <section aria-labelledby="pairs-title">
      <div className="section-head">
        <h2 id="pairs-title">Hai ngày cùng một cảnh báo, chỉ một ngày có lỗi</h2>
        <p className="note">
          Mỗi cặp ô là hai ngày như vậy: ô trái là ngày lỗi thật, ô phải là ngày bán hàng khác thường. Đúng cả hai mới là
          phân biệt được.
        </p>
      </div>
      <ul className="eval-rows">
        {details.map((run) => (
          <li key={run.run_id}>
            <h3>{methodLabels[run.method]}</h3>
            <div className="pair-marks">
              {run.pairs.flatMap((pair, row) =>
                pairMarks(pair).map((marks, index) => <Marks key={`${row}-${index}`} marks={marks} />),
              )}
            </div>
            <p>
              Đúng cả hai: <b>{count(run.pairs, 'both_correct')}</b> trên {count(run.pairs, 'pairs')} cặp
            </p>
          </li>
        ))}
      </ul>
      <details className="more">
        <summary>Xem theo từng loại cảnh báo</summary>
        <CompareTable details={details} title="Cảnh báo chung">
          {families.map((family) => (
            <Row
              key={family}
              label={familyLabels[family] ?? family}
              details={details}
              value={(run) => share(run.pairs.filter((pair) => pair.family === family), 'both_correct')}
            />
          ))}
          <Row strong label="Đúng cả hai ca" details={details} value={(run) => share(run.pairs, 'both_correct')} />
          <Row
            label="Riêng nhóm giữ lại (holdout)"
            details={details}
            value={(run) => share(run.pairs.filter((pair) => pair.is_holdout), 'both_correct')}
          />
          <Row
            label="Chỉ đúng ca lỗi thật (đổ lỗi nhầm)"
            details={details}
            value={(run) => share(run.pairs, 'only_fault_correct')}
          />
          <Row
            label="Chỉ đúng ca không phải lỗi (bỏ sót lỗi)"
            details={details}
            value={(run) => share(run.pairs, 'only_normal_correct')}
          />
          <Row label="Sai cả hai ca" details={details} value={(run) => share(run.pairs, 'none_correct')} />
        </CompareTable>
      </details>
    </section>
  )
}

/** Mỗi cặp là [ngày lỗi thật, ngày không phải lỗi]. */
function pairMarks(pair: EvalRunDetail['pairs'][number]): [boolean, boolean][] {
  const repeat = (times: number, marks: [boolean, boolean]) => Array.from({ length: times }, () => marks)
  return [
    ...repeat(pair.both_correct, [true, true]),
    ...repeat(pair.only_fault_correct, [true, false]),
    ...repeat(pair.only_normal_correct, [false, true]),
    ...repeat(pair.none_correct, [false, false]),
  ]
}

/** Agent nói "độ tin cậy cao" thì có đáng tin hơn không? Chỉ agent mới tự khai độ tin cậy. */
function Confidence({ details }: { details: EvalRunDetail[] }) {
  const results = details.find((run) => run.method === 'agent')?.results ?? []
  const rows = Object.keys(confidenceLabels)
    .toReversed()
    .map((level) => ({ level, group: results.filter((result) => result.confidence === level) }))
    .filter(({ group }) => group.length > 0)
  if (rows.length === 0) return null
  return (
    <section aria-labelledby="confidence-title">
      <div className="section-head">
        <h2 id="confidence-title">Agent nói chắc thì có đáng tin không</h2>
        <p className="note">Mỗi lần kết luận, agent tự khai độ tin cậy. Đây là số lần nó đúng ở từng mức.</p>
      </div>
      <ul className="eval-rows">
        {rows.map(({ level, group }) => (
          <li key={level}>
            <h3>Độ tin cậy {confidenceLabels[level]}</h3>
            <Marks marks={group.map(isRight).toSorted((a, b) => Number(b) - Number(a))} />
            <p>
              Đúng <b>{countRight(group)}</b> trên {group.length} lần
            </p>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Numbers({ details }: { details: EvalRunDetail[] }) {
  const answers = groupCases(details).map((group) => group.answer)
  const holdout = (run: EvalRunDetail) => run.results.filter((result) => result.is_holdout)
  const share = (results: EvalResult[]) => formatShare(countRight(results), results.length)
  return (
    <section aria-labelledby="numbers-title">
      <div className="section-head">
        <h2 id="numbers-title">Số liệu đầy đủ</h2>
        <p className="note">
          Nhóm giữ lại (holdout) là các ca không dùng trong lúc chỉnh agent.
          {answers.includes('compound') && ' Ca có hai lỗi cùng lúc thì nêu đúng một lỗi là đạt.'}
        </p>
      </div>
      <CompareTable details={details} title="Đáp án">
        {answers.map((answer) => (
          <Row
            key={answer}
            label={scenarioLabels[answer] ?? answer}
            details={details}
            value={(run) => share(run.results.filter((result) => result.fault_type === answer))}
          />
        ))}
        <Row strong label="Tổng" details={details} value={(run) => formatShare(run.both_correct, run.attempts)} />
        {details.some((run) => holdout(run).length > 0) && (
          <Row label="Riêng nhóm giữ lại (holdout)" details={details} value={(run) => share(holdout(run))} />
        )}
        {details.some((run) => run.attempts > run.scenarios) && (
          <>
            <Row
              label="Số lần chạy mỗi ca"
              details={details}
              value={(run) => formatNumber(run.attempts / run.scenarios)}
            />
            <Row
              label="Ca đúng ở mọi lần chạy"
              details={details}
              value={(run) => formatShare(run.always_correct, run.scenarios)}
            />
            <Row
              label="Ca lúc đúng lúc sai"
              details={details}
              value={(run) => formatShare(run.sometimes_correct, run.scenarios)}
            />
          </>
        )}
        <Row label="Số bước trung bình" details={details} value={(run) => formatNumber(run.avg_steps)} />
        <Row label="Token trung bình" details={details} value={(run) => formatNumber(run.avg_tokens)} />
        <Row
          label="Trong đó đọc từ cache"
          details={details}
          value={(run) => formatNumber(run.avg_cache_read_tokens)}
        />
        <Row
          label="Thời gian trung bình"
          details={details}
          value={(run) => `${formatNumber((run.avg_duration_ms ?? 0) / 1000)} giây`}
        />
      </CompareTable>
    </section>
  )
}

/** Mỗi cột là một phương pháp. */
function CompareTable({ details, title, children }: { details: EvalRunDetail[]; title: string; children: ReactNode }) {
  return (
    <div className="table-wrap">
      <table className="compare">
        <thead>
          <tr>
            <th scope="col">{title}</th>
            {details.map((run) => (
              <th scope="col" className="number" key={run.run_id}>
                {methodLabels[run.method]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}

function Row({
  label,
  details,
  value,
  strong = false,
}: {
  label: string
  details: EvalRunDetail[]
  value: (run: EvalRunDetail) => string
  strong?: boolean
}) {
  return (
    <tr className={strong ? 'compare-total' : ''}>
      <th scope="row">{label}</th>
      {details.map((run) => (
        <td className="number" key={run.run_id}>
          {value(run)}
        </td>
      ))}
    </tr>
  )
}

/** Các ca ở trên do người viết dựng ra. Ý kiến duyệt cho biết agent làm được gì trên sự cố thật. */
function ReviewTotals() {
  const query = useQuery({ queryKey: ['review-totals'], queryFn: () => unwrap(api.GET('/api/reviews/totals')) })
  return (
    <section aria-labelledby="reviews-title">
      <div className="section-head">
        <h2 id="reviews-title">Người duyệt đồng ý với agent bao nhiêu lần</h2>
        <p className="note">Tính trên các sự cố của hệ thống này, không phải ca dựng sẵn.</p>
      </div>
      <QueryState query={query}>
        {(totals) =>
          totals.length === 0 ? (
            <Empty>Chưa có lần điều tra nào có kết luận.</Empty>
          ) : (
            <div className="table-wrap">
              <table className="compare">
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
            </div>
          )
        }
      </QueryState>
    </section>
  )
}

function Runs({ runs }: { runs: EvalRun[] }) {
  return (
    <details className="more">
      <summary>Xem các lượt đã chạy</summary>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Lượt</th>
              <th>Phương pháp</th>
              <th>Bộ ca</th>
              <th>Model</th>
              <th>Prompt</th>
              <th>Bắt đầu</th>
              <th className="number">Đúng cả hai</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((run) => (
              <tr key={run.run_id}>
                <td>{run.run_id}</td>
                <td>{methodLabels[run.method]}</td>
                <td>{run.suite === 'main' ? 'chính' : 'khó'}</td>
                <td>{run.model ?? 'không dùng LLM'}</td>
                <td>{run.prompt_version ?? 'không có'}</td>
                <td>{formatTime(run.created_at)}</td>
                <td className="number">{formatShare(run.both_correct, run.attempts)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  )
}
