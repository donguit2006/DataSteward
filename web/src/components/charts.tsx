import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from 'recharts'
import type { RevenueDay } from '../api/client'
import { formatDate, formatDay, formatMoney, formatNumber, trustLabels } from '../lib/labels'
import './charts.css'

/** Mỗi khối đại diện cho bao nhiêu tiền: số tròn nhỏ nhất để cột cao nhất không quá 25 khối. */
function moneyPerBlock(most: number) {
  for (let power = 1; ; power *= 10) {
    for (const step of [1, 2.5, 5]) if (step * power * 25 >= most) return step * power
  }
}

/**
 * Mỗi ngày một cột khối, vạch đậm là tiền khách đã trả. Ngày nào hai số lệch nhau thì thấy ngay:
 * cột vượt qua vạch là thừa, khung trống nằm giữa cột và vạch là thiếu.
 */
export function RevenueChart({ data }: { data: RevenueDay[] }) {
  const most = Math.max(1, ...data.flatMap((day) => [day.revenue, day.paid_amount]))
  const block = moneyPerBlock(most)
  const top = Math.ceil(most / block + 1) * block
  return (
    <>
      <div className="revenue-chart">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 0, left: 0, bottom: 0 }} barCategoryGap="22%">
            <CartesianGrid vertical={false} stroke="rgb(255 255 255 / 0.4)" />
            <XAxis
              dataKey="order_date"
              tickFormatter={(date: string) => formatDay(date).slice(0, 2)}
              interval="equidistantPreserveStart"
              minTickGap={6}
              tick={{ fill: 'var(--soft-sky)', fontSize: 15 }}
              axisLine={{ stroke: 'var(--ink)', strokeWidth: 1.5 }}
              tickLine={false}
            />
            <YAxis
              domain={[0, top]}
              ticks={Array.from({ length: Math.floor(top / (10 * block)) + 1 }, (_, k) => k * 10 * block)}
              tickFormatter={formatMoney}
              width={78}
              tick={{ fill: 'var(--soft-sky)', fontSize: 15 }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip content={DayTip} cursor={{ fill: 'rgb(255 255 255 / 0.25)' }} isAnimationActive={false} />
            <Bar
              dataKey="revenue"
              isAnimationActive={false}
              shape={(props: unknown) => <BlockColumn {...(props as ColumnProps)} block={block} top={top} />}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <ul className="revenue-legend">
        <li>Mỗi khối là {formatMoney(block)} doanh thu</li>
        <li className="legend-suspect">Ngày chưa tin được, đừng dùng để báo cáo</li>
        <li className="legend-paid">Tiền khách đã trả</li>
      </ul>
    </>
  )
}

type ColumnProps = {
  x: number
  width: number
  background: { y: number; height: number }
  payload: RevenueDay
  index: number
}

function BlockColumn({
  x,
  width,
  background,
  payload,
  index,
  block,
  top,
}: ColumnProps & { block: number; top: number }) {
  const ground = background.y + background.height
  const step = (block / top) * background.height
  const gap = Math.min(2, step * 0.2)
  const radius = Math.min(4, width / 4, step / 4)
  const overhang = Math.min(5, width * 0.25)
  /** Các khối từ mức tiền này tới mức tiền kia; khối trên cùng có thể bị cắt dở. */
  const stack = (from: number, to: number, className: string, part = 1) => {
    const blocks = []
    for (let level = Math.floor(from / block); level * block < to; level++) {
      const low = Math.max(from / block, level)
      const high = Math.min(to / block, level + 1)
      blocks.push(
        <rect
          key={level}
          x={x}
          y={ground - high * step + gap / 2}
          width={width * part}
          height={Math.max(1, (high - low) * step - gap)}
          rx={radius}
        />,
      )
    }
    return <g className={className}>{blocks}</g>
  }
  return (
    <g className={`column column-${payload.trust}`} style={{ animationDelay: `${index * 14}ms` }}>
      {stack(0, payload.revenue, 'column-side')}
      {stack(0, payload.revenue, 'column-front', 0.74)}
      {payload.trust === 'suspect' && stack(payload.revenue, payload.paid_amount, 'column-missing')}
      <rect
        className="paid-mark"
        x={x - overhang}
        y={ground - (payload.paid_amount / block) * step - 2}
        width={width + 2 * overhang}
        height={4}
        rx={2}
      />
    </g>
  )
}

function DayTip({ active, payload }: TooltipContentProps) {
  const day = payload?.[0]?.payload as RevenueDay | undefined
  if (!active || !day) return null
  const gap = day.revenue - day.paid_amount
  return (
    <div className="chart-tip">
      <b>Ngày {formatDate(day.order_date)}</b>
      <dl>
        <dt>Doanh thu</dt>
        <dd>{formatNumber(day.revenue)} đ</dd>
        <dt>Khách đã trả</dt>
        <dd>{formatNumber(day.paid_amount)} đ</dd>
        {gap !== 0 && (
          <>
            <dt>{gap > 0 ? 'Thừa' : 'Thiếu'}</dt>
            <dd>{formatNumber(Math.abs(gap))} đ</dd>
          </>
        )}
      </dl>
      <p className={day.trust === 'suspect' ? 'status status-wrong' : 'status'}>{trustLabels[day.trust]}</p>
    </div>
  )
}
