import { useState } from 'react'
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from 'recharts'
import type { Quality, QualityCell, QualityRule } from '../api/client'
import { formatDate, formatDay, formatMoney, formatNumber, tableLabel } from '../lib/labels'
import { roundStep } from '../lib/scale'
import { isCompared } from './words'
import './Measures.css'

type Point = {
  day: string
  cell: QualityCell | null
  value: number | null
  range: [number, number] | null
  outside: boolean
}

/** Mỗi luật so số đo một biểu đồ: đường là số đo từng ngày, dải nhạt là khoảng cho phép của ngày đó. */
export function Measures({ quality: { days, rules } }: { quality: Quality }) {
  const measured = rules.filter((rule) => isCompared(rule.check_name))
  if (measured.length === 0) return null
  return (
    <section aria-labelledby="measures-title">
      <div className="section-head">
        <h2 id="measures-title">Số đo mỗi ngày so với khoảng cho phép</h2>
        <p className="note">
          Dải nhạt là khoảng cho phép, tính từ các ngày liền trước nên mỗi ngày một khác. Số đo ra ngoài dải thì hệ thống
          mở sự cố. Vài ngày đầu chưa có dải vì chưa đủ ngày để so.
        </p>
      </div>
      <div className="measures">
        {measured.map((rule) => (
          <Measure key={`${rule.check_name} ${rule.table_name}`} rule={rule} days={days} />
        ))}
      </div>
      <details className="more">
        <summary>Xem dạng bảng</summary>
        <div className="table-wrap">
          <table className="measures-table">
            <thead>
              <tr>
                <th>Ngày</th>
                {measured.map((rule) => (
                  <th className="number" key={`${rule.check_name} ${rule.table_name}`}>
                    {titleOf(rule)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {days
                .map((day, index) => (
                  <tr key={day}>
                    <td>{formatDate(day)}</td>
                    {measured.map((rule) => (
                      <td className="number" key={`${rule.check_name} ${rule.table_name}`}>
                        <NumberWithRange cell={rule.cells[index]} />
                      </td>
                    ))}
                  </tr>
                ))
                .toReversed()}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  )
}

/** Ra ngoài khoảng cho phép, kể cả khi đã có người xem và nói là dữ liệu đúng. */
const isOutside = (cell: QualityCell | null) => cell?.state === 'failing' || cell?.state === 'accepted'

const isMoney = (rule: QualityRule) => rule.check_name === 'avg_amount_daily'

const titleOf = (rule: QualityRule) =>
  `${isMoney(rule) ? 'Tiền trung bình mỗi dòng' : 'Số dòng'} ${tableLabel(rule.table_name).toLowerCase()}`

const numberOf = ({ observed_value: value }: QualityCell) =>
  value === null ? 'không đo được' : formatNumber(Math.round(value))

function NumberWithRange({ cell }: { cell: QualityCell | null }) {
  if (!cell) return 'không chạy'
  if (cell.low === null || cell.high === null) return numberOf(cell)
  return (
    <>
      <span className={isOutside(cell) ? 'status status-wrong' : ''}>{numberOf(cell)}</span>
      <small>
        {isOutside(cell) && 'ngoài khoảng '}
        {formatNumber(cell.low)} đến {formatNumber(cell.high)}
      </small>
    </>
  )
}

function Measure({ rule, days }: { rule: QualityRule; days: string[] }) {
  // Chỗ ghi số của ngày đang chỉ vào. Để nhãn nổi trên biểu đồ nhỏ thế này thì nó che mất đường.
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const points: Point[] = days.map((day, index) => {
    const cell = rule.cells[index]
    return {
      day,
      cell,
      value: cell?.observed_value ?? null,
      range: cell && cell.low !== null && cell.high !== null ? [cell.low, cell.high] : null,
      outside: isOutside(cell),
    }
  })
  const outside = points.filter((point) => point.outside).length
  const most = Math.max(1, ...points.flatMap(({ value, range }) => [value ?? 0, range?.[1] ?? 0]))
  const step = roundStep(most, 4)
  const ticks = Array.from({ length: Math.ceil(most / step) + 1 }, (_, k) => k * step)
  return (
    <figure className="measure">
      <figcaption>
        <h3>{titleOf(rule)}</h3>
        <div className="measure-words" ref={setSlot}>
          <p className={`status ${outside > 0 ? 'status-wrong' : ''}`}>
            {outside > 0 ? `${outside} ngày ra ngoài khoảng cho phép` : 'Ngày nào cũng trong khoảng cho phép'}
          </p>
        </div>
      </figcaption>
      <div className="measure-chart">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={points} syncId="measures" margin={{ top: 22, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--line)" />
            <XAxis
              dataKey="day"
              tickFormatter={(day: string) => day.slice(8)}
              interval="equidistantPreserveStart"
              minTickGap={14}
              tick={{ fill: 'var(--soft)', fontSize: 14 }}
              axisLine={{ stroke: 'var(--field)' }}
              tickLine={false}
            />
            <YAxis
              domain={[0, ticks.at(-1)!]}
              ticks={ticks}
              tickFormatter={isMoney(rule) ? formatMoney : formatNumber}
              width={isMoney(rule) ? 66 : 48}
              tick={{ fill: 'var(--soft)', fontSize: 14 }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip content={PointWords} portal={slot} cursor={{ stroke: 'var(--ink)', strokeWidth: 1.5 }} />
            <Area
              dataKey="range"
              stroke="none"
              fill="var(--fill)"
              fillOpacity={0.2}
              activeDot={false}
              isAnimationActive={false}
            />
            <Line
              dataKey="value"
              stroke="#5667cb"
              strokeWidth={2.5}
              dot={(props: DotProps) => <Mark key={props.index} {...props} total={points.length} top={ticks.at(-1)!} />}
              activeDot={{ r: 5, fill: 'var(--ink)', stroke: 'var(--paper)', strokeWidth: 2 }}
              isAnimationActive={false}
            />
            {/* Không đo được thì đường bị đứt ở ngày đó: đặt một khung rỗng ở đáy để không ai bỏ sót. */}
            <Line
              dataKey={(point: Point) => (point.outside && point.value === null ? 0 : null)}
              stroke="none"
              dot={(props: DotProps) => (
                <Mark key={props.index} {...props} total={points.length} top={ticks.at(-1)!} hollow />
              )}
              activeDot={false}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </figure>
  )
}

type DotProps = { cx?: number; cy?: number | null; index: number; payload: Point }
type MarkProps = DotProps & { total: number; top: number; hollow?: boolean }

/**
 * Chỉ đánh dấu ngày ra ngoài khoảng: một khối cam có số bên cạnh. Vượt lên trên thì đường đi xuống
 * hai phía nên số nằm trên khối; tụt xuống dưới thì đường đi lên, số nằm ngang hàng với khối.
 */
function Mark({ cx, cy, index, payload, total, top, hollow = false }: MarkProps) {
  if (cx === undefined || cy === undefined || cy === null || !payload.outside) return <g />
  const above = !hollow && payload.range !== null && payload.value! > payload.range[1]
  const nearEnd = index > total * 0.7
  const beside = (payload.value ?? 0) < top * 0.1 ? cy - 4 : cy + 5 // sát đáy thì nhích lên, không đè lên trục
  return (
    <g className={hollow ? 'measure-mark measure-hollow' : 'measure-mark'}>
      <rect x={cx - 7} y={cy - 7} width={14} height={14} rx={4} />
      <text
        x={above ? cx : cx + (nearEnd ? -13 : 13)}
        y={above ? cy - 13 : beside}
        textAnchor={above ? 'middle' : nearEnd ? 'end' : 'start'}
      >
        {hollow ? 'không đo được' : formatNumber(Math.round(payload.value!))}
      </text>
    </g>
  )
}

/** Số của ngày đang chỉ vào, hiện thay cho câu tóm tắt. Năm biểu đồ cùng chỉ vào một ngày. */
function PointWords({ active, payload }: TooltipContentProps) {
  const point = payload?.[0]?.payload as Point | undefined
  if (!active || !point) return null
  const { cell, day, outside } = point
  return (
    <p className={`status measure-day ${outside ? 'status-wrong' : ''}`}>
      Ngày {formatDay(day)}: {cell ? numberOf(cell) : 'không chạy luật này'}
      {cell && cell.low !== null && cell.high !== null
        ? `, cho phép ${formatNumber(cell.low)} đến ${formatNumber(cell.high)}`
        : cell && ', chưa đủ ngày trước để so'}
    </p>
  )
}
