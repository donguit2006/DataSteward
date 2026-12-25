import { useState, type CSSProperties, type PointerEvent } from 'react'
import { Link } from 'react-router'
import type { Quality, QualityCell, QualityRule } from '../api/client'
import { formatDate, ruleLabels, tableLabel } from '../lib/labels'
import { cellLabels, cellWords } from './words'
import './Wall.css'

type Spot = { rule: number; x: number; y: number }

/** Từng không đạt nhưng nay đã xong thì vẫn là khối trắng, có thêm một chấm cam. */
const LOOKS: Record<QualityCell['state'], string> = {
  passed: '',
  failing: 'wall-wrong',
  fixed: 'wall-past',
  accepted: 'wall-past',
}

/** Chỉ ngày đầu và ngày mùng một mới kèm tháng. Cột rất hẹp nên bỏ số 0 ở đầu: 1/10, không phải 01/10. */
function dayLabel(date: string, first: boolean) {
  const [, month, day] = date.split('-')
  return first || day === '01' ? `${Number(day)}/${Number(month)}` : day
}

/** Mỗi cột là một ngày, mỗi hàng là một luật trên một bảng, mỗi khối là một lần kiểm tra. */
export function Wall({ quality: { days, rules, incidents } }: { quality: Quality }) {
  const [day, setDay] = useState(days.length - 1)
  const [spot, setSpot] = useState<Spot | null>(null)
  const incidentOf = (index: number) => incidents.find((item) => item.business_date === days[index])?.incident_id
  const checks = [...new Set(rules.map((rule) => rule.check_name))]

  function point(event: PointerEvent<HTMLElement>) {
    const cell = (event.target as Element).closest('td')
    const rule = Number(cell?.closest('tr')?.dataset.rule)
    if (!cell || Number.isNaN(rule)) return
    setDay(cell.cellIndex - 1)
    // Chạm tay thì nhãn sẽ nằm dưới ngón tay, phần chữ bên dưới đã nói đủ về ngày đó.
    setSpot(event.pointerType === 'mouse' ? { rule, x: cell.offsetLeft + cell.offsetWidth / 2, y: cell.offsetTop } : null)
  }

  return (
    <>
      <div className="wall-box" style={{ '--count': days.length } as CSSProperties}>
        <div className="wall-grid" onPointerOver={point} onPointerLeave={() => setSpot(null)}>
          <table className="wall">
            <caption className="sr-only">Kết quả của từng luật theo ngày</caption>
            <thead>
              <tr>
                <td />
                {days.map((date, index) => (
                  <th key={date} scope="col" className={index === day ? 'wall-on' : ''}>
                    <span>{dayLabel(date, index === 0)}</span>
                  </th>
                ))}
              </tr>
            </thead>
            {checks.map((name) => (
              <tbody key={name}>
                <tr className="wall-rule">
                  <th scope="rowgroup" colSpan={days.length + 1}>
                    <span>{ruleLabels[name] ?? name}</span>
                  </th>
                </tr>
                {rules.map(
                  (rule, number) =>
                    rule.check_name === name && (
                      <tr key={rule.table_name} data-rule={number}>
                        <th scope="row">{tableLabel(rule.table_name)}</th>
                        {rule.cells.map((cell, index) => (
                          <td key={days[index]} className={index === day ? 'wall-on' : ''}>
                            <Cell
                              cell={cell}
                              incidentId={incidentOf(index)}
                              label={`${formatDate(days[index])}, ${tableLabel(rule.table_name)}: ${ruleLabels[name] ?? name}`}
                            />
                          </td>
                        ))}
                      </tr>
                    ),
                )}
              </tbody>
            ))}
          </table>
          {spot && <Tip day={days[day]} rule={rules[spot.rule]} cell={rules[spot.rule].cells[day]} spot={spot} />}
        </div>
        <input
          className="wall-range"
          type="range"
          min={0}
          max={days.length - 1}
          value={day}
          onChange={(event) => setDay(Number(event.target.value))}
          aria-label="Chọn ngày"
          aria-valuetext={formatDate(days[day])}
        />
      </div>
      <Legend rules={rules} />
      <Day date={days[day]} index={day} rules={rules} incidentId={incidentOf(day)} />
    </>
  )
}

function Cell({ cell, incidentId, label }: { cell: QualityCell | null; incidentId: number | undefined; label: string }) {
  if (!cell) {
    return (
      <i className="wall-none">
        <span className="sr-only">không chạy</span>
      </i>
    )
  }
  if (cell.state === 'failing' && incidentId !== undefined) {
    return <Link className="wall-wrong" to={`/incidents/${incidentId}`} aria-label={`${label}. Không đạt, xem sự cố`} />
  }
  return (
    <i className={LOOKS[cell.state]}>
      <span className="sr-only">{cellLabels[cell.state]}</span>
    </i>
  )
}

function Tip({ day, rule, cell, spot }: { day: string; rule: QualityRule; cell: QualityCell | null; spot: Spot }) {
  return (
    <div className="wall-tip chart-tip" style={{ '--x': `${spot.x}px`, '--y': `${spot.y}px` } as CSSProperties}>
      <b>
        {tableLabel(rule.table_name)}, ngày {formatDate(day)}
      </b>
      <p>{ruleLabels[rule.check_name] ?? rule.check_name}</p>
      <p>{cellWords(rule, cell)}</p>
      {cell && <p className={`status ${cell.state === 'failing' ? 'status-wrong' : ''}`}>{cellLabels[cell.state]}</p>}
    </div>
  )
}

function Legend({ rules }: { rules: QualityRule[] }) {
  const cells = rules.flatMap((rule) => rule.cells)
  return (
    <ul className="wall-legend">
      <li>
        <i /> Đạt
      </li>
      <li>
        <i className="wall-wrong" /> <span>Không đạt<span className="wall-hint">, bấm vào để xem sự cố</span></span>
      </li>
      {cells.some((cell) => cell && LOOKS[cell.state] === 'wall-past') && (
        <li>
          <i className="wall-past" /> Từng không đạt, đã xử lý
        </li>
      )}
      {cells.includes(null) && (
        <li>
          <i className="wall-none" /> Không chạy luật này
        </li>
      )}
    </ul>
  )
}

/** Ngày đang chọn, viết bằng chữ. Trên điện thoại các khối quá nhỏ để bấm, nên đây là chỗ đọc chính. */
function Day({
  date,
  index,
  rules,
  incidentId,
}: {
  date: string
  index: number
  rules: QualityRule[]
  incidentId: number | undefined
}) {
  const checked = rules.filter((rule) => rule.cells[index] !== null)
  const notable = checked.filter((rule) => rule.cells[index].state !== 'passed')
  const failing = notable.filter((rule) => rule.cells[index].state === 'failing').length
  return (
    <section className="wall-day" aria-label="Ngày đang chọn">
      <h2>
        Ngày {formatDate(date)}:{' '}
        {failing === 0 ? `cả ${checked.length} luật đều ổn` : `${failing} trong ${checked.length} luật không đạt`}
      </h2>
      {notable.length > 0 && (
        <ul>
          {notable.map((rule) => {
            const cell = rule.cells[index]
            const failed = cell.state === 'failing'
            return (
              <li key={`${rule.check_name} ${rule.table_name}`}>
                <b className={`status ${failed ? 'status-wrong' : ''}`}>
                  {ruleLabels[rule.check_name] ?? rule.check_name}
                </b>
                <span>
                  {tableLabel(rule.table_name)}. {cellWords(rule, cell)}
                  {!failed && `. ${cellLabels[cell.state]}`}
                </span>
              </li>
            )
          })}
        </ul>
      )}
      {incidentId !== undefined && (
        <Link className="btn" to={`/incidents/${incidentId}`}>
          Xem sự cố của ngày này
        </Link>
      )}
    </section>
  )
}
