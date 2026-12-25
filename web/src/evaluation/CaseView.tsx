import type { EvalResult, EvalRunDetail, Step } from '../api/client'
import { TowerGround } from '../blocks/Tower'
import { CodeText } from '../components/CodeText'
import { CheckFigure } from '../incident/CheckFigure'
import { checkSentence, type CheckFacts } from '../incident/checks'
import { Conclusion, type Finding } from '../incident/Conclusion'
import { Steps } from '../incident/Steps'
import { isRight, type Case } from '../lib/evaluation'
import { causeLabels, confidenceLabels, formatNumber, methodLabels, scenarioLabels } from '../lib/labels'
import './CaseView.css'

/** Phần được lưu lại ở ca sai. Phương pháp không dùng agent thì không có các bước. */
type Trace = {
  steps?: Step[]
  conclusion?: Finding | null
  prediction?: { reason?: string | null }
  failed_checks?: CheckFacts[]
}

const traceOf = (result: EvalResult) => (result.trace ?? {}) as Trace

/** Một ca: chuyện thật đã xảy ra, cảnh báo hôm đó, mỗi phương pháp trả lời gì, và agent đã làm từng bước ra sao. */
export function CaseView({ item, details }: { item: Case; details: EvalRunDetail[] }) {
  const answers = details.flatMap((run) =>
    run.results.filter((result) => result.scenario_id === item.scenario_id).map((result) => ({ run, result })),
  )
  const checks = answers.flatMap(({ result }) => traceOf(result).failed_checks ?? [])
  const alerts = [...new Map(checks.map((check) => [`${check.check_name} ${check.table_name}`, check])).values()]

  return (
    <article className="case" aria-labelledby="case-title">
      <div className="case-truth">
        {item.story && <p>Ca {item.scenario_id}, chuyện thật đã xảy ra</p>}
        <h3 id="case-title">{item.story ? <CodeText text={item.story} /> : `Ca ${item.scenario_id}`}</h3>
        <p>
          Đáp án là <b>{scenarioLabels[item.fault_type] ?? item.fault_type}</b>
          {item.root_cause_table && (
            <>
              , bảng gốc <code>{item.root_cause_table}</code>
            </>
          )}
        </p>
      </div>

      {alerts.length > 0 && (
        <div className="case-alerts on-paper">
          <TowerGround />
          <h4>Cảnh báo hôm đó</h4>
          <ul>
            {alerts.map((check) => (
              <li key={`${check.check_name} ${check.table_name}`}>
                <CheckFigure check={check} />
                <p>
                  <CodeText text={checkSentence(check)} />
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="case-answers">
        <h4>Mỗi phương pháp trả lời thế nào</h4>
        <dl>
          {answers.map(({ run, result }) => (
            <div key={`${run.run_id}-${result.attempt}`}>
              <dt>
                {methodLabels[run.method]}
                {run.attempts > run.scenarios && `, lần ${result.attempt}`}
              </dt>
              <dd className={`status ${isRight(result) ? '' : 'status-wrong'}`}>
                {isRight(result) ? 'Đúng' : 'Sai'}
              </dd>
              <dd>
                {answerOf(result)}
                {traceOf(result).prediction?.reason && !traceOf(result).conclusion && (
                  <span className="case-reason">
                    <CodeText text={traceOf(result).prediction!.reason!} />
                  </span>
                )}
              </dd>
            </div>
          ))}
        </dl>
      </div>

      {answers.map(({ run, result }) => {
        const { steps, conclusion } = traceOf(result)
        if (!steps) return null
        const name = `${result.scenario_id}-${result.attempt}`
        return (
          <section key={name} aria-label="Agent đã làm gì" className="case-steps">
            <h4>
              Agent đã làm gì trước khi trả lời sai
              {run.attempts > run.scenarios && `, lần ${result.attempt}`}
            </h4>
            <Steps
              steps={steps}
              name={name}
              conclusion={conclusion ? <Conclusion finding={conclusion} name={name} /> : undefined}
              foot={
                <p>
                  {formatNumber(result.steps)} bước, {formatNumber(result.tokens)} token,{' '}
                  {formatNumber(Math.round((result.duration_ms ?? 0) / 1000))} giây
                </p>
              }
            />
          </section>
        )
      })}
    </article>
  )
}

function answerOf({ predicted_type: type, predicted_table: table, confidence }: EvalResult) {
  if (!type) return 'Không trả lời được'
  return (
    <>
      {causeLabels[type] ?? type}
      {table && (
        <>
          {' '}
          ở <code>{table}</code>
        </>
      )}
      {confidence && `, độ tin cậy ${confidenceLabels[confidence] ?? confidence}`}
    </>
  )
}
