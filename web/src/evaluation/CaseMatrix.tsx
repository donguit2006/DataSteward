import { Fragment, useEffect, useRef } from 'react'
import { Link, useSearchParams } from 'react-router'
import type { EvalRunDetail } from '../api/client'
import { countRight, groupCases, isRight } from '../lib/evaluation'
import { methodLabels, scenarioLabels } from '../lib/labels'
import { centerInside } from '../lib/scroll'
import './CaseMatrix.css'

type Props = { details: EvalRunDetail[]; selected: string }

/** Mỗi cột là một ca, mỗi hàng là một phương pháp. Chọn một ca để xem ca đó bên dưới. */
export function CaseMatrix({ details, selected }: Props) {
  const [params, setParams] = useSearchParams()
  const wrap = useRef<HTMLDivElement>(null)
  useEffect(() => centerInside(wrap.current!, wrap.current!.querySelector('.matrix-on')), [selected])
  const groups = groupCases(details)
  const cases = groups.flatMap((group) => group.cases)
  const agent = details.find((run) => run.method === 'agent')
  const resultsOf = (run: EvalRunDetail, id: string) => run.results.filter((result) => result.scenario_id === id)
  const agentWrong = cases.filter(({ scenario_id: id }) => agent && !resultsOf(agent, id).every(isRight))
  const others = cases.filter((item) => !agentWrong.includes(item))

  function withCase(id: string) {
    const next = new URLSearchParams(params)
    next.set('case', id)
    return next
  }
  const pick = (id: string) => setParams(withCase(id), { replace: true })
  const options = (items: typeof cases) =>
    items.map(({ scenario_id: id, story }) => (
      <option key={id} value={id}>
        {id}
        {story && `: ${story.replaceAll('`', '')}`}
      </option>
    ))

  return (
    <>
      <div className="table-wrap matrix-wrap" ref={wrap}>
        <table className="matrix">
          <caption className="sr-only">Mỗi cột là một ca, mỗi hàng là một phương pháp</caption>
          <thead>
            <tr>
              <td />
              {groups.map(({ answer, cases: { length } }) => (
                <Fragment key={answer}>
                  <td className="matrix-gap" />
                  <th scope="colgroup" colSpan={length}>
                    {scenarioLabels[answer] ?? answer}
                  </th>
                </Fragment>
              ))}
            </tr>
            <tr>
              <th scope="col">
                <span className="sr-only">Phương pháp</span>
              </th>
              {groups.map((group) => (
                <Fragment key={group.answer}>
                  <td className="matrix-gap" />
                  {group.cases.map(({ scenario_id: id }) => (
                    <th key={id} scope="col" className={id === selected ? 'matrix-on' : ''}>
                      {/* Dùng bàn phím thì chọn ca bằng ô chọn bên dưới, khỏi phải đi qua vài chục đường dẫn. */}
                      <Link to={{ search: withCase(id).toString() }} replace tabIndex={-1}>
                        {id}
                      </Link>
                    </th>
                  ))}
                </Fragment>
              ))}
            </tr>
          </thead>
          <tbody
            onClick={(event) => {
              const id = (event.target as Element).closest('td')?.dataset.case
              if (id) pick(id)
            }}
          >
            {details.map((run) => (
              <tr key={run.run_id}>
                <th scope="row">{methodLabels[run.method]}</th>
                {groups.map((group) => (
                  <Fragment key={group.answer}>
                    <td className="matrix-gap" />
                    {group.cases.map(({ scenario_id: id }) => (
                      <td key={id} data-case={id} className={id === selected ? 'matrix-on' : ''}>
                        <Cell results={resultsOf(run, id)} />
                      </td>
                    ))}
                  </Fragment>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <label className="field matrix-pick">
        Chọn ca để xem
        <select className="input" value={selected} onChange={(event) => pick(event.target.value)}>
          {agentWrong.length > 0 && <optgroup label="Ca agent sai">{options(agentWrong)}</optgroup>}
          <optgroup label={agentWrong.length > 0 ? 'Các ca còn lại' : 'Mọi ca'}>{options(others)}</optgroup>
        </select>
      </label>
    </>
  )
}

/** Chạy lặp thì ca có thể lúc đúng lúc sai: ghi số lần đúng và tô cam đúng phần sai. */
function Cell({ results }: { results: EvalRunDetail['results'] }) {
  if (results.length === 0) return <i className="matrix-none" title="chưa chạy" />
  const right = countRight(results)
  if (results.length === 1) {
    return (
      <i className={right ? '' : 'matrix-wrong'}>
        <span className="sr-only">{right ? 'đúng' : 'sai'}</span>
      </i>
    )
  }
  return (
    <i style={{ '--right': `${(100 * right) / results.length}%` } as React.CSSProperties} className="matrix-many">
      {right}/{results.length}
    </i>
  )
}
