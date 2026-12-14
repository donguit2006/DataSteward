import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { formatDate, formatNumber } from '../lib/labels'

const axis = { stroke: 'var(--border)', tick: { fill: 'var(--muted)', fontSize: 12 }, tickLine: false }
const tooltip = {
  contentStyle: { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 6 },
  itemStyle: { color: 'var(--text)' },
  labelStyle: { color: 'var(--muted)' },
}
const legendText = (value: string) => <span style={{ color: 'var(--text)' }}>{value}</span>
const shortDate = (value: string) => formatDate(value).slice(0, 5)

/** Một đường, trục riêng: các bảng chênh nhau nhiều lần nên không vẽ chung một trục. */
export function RowsChart({ data }: { data: { business_date: string; rows: number | null }[] }) {
  return (
    <ResponsiveContainer width="100%" height={130}>
      <LineChart data={data} syncId="rows" margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--border)" />
        <XAxis dataKey="business_date" tickFormatter={shortDate} minTickGap={30} {...axis} />
        <YAxis width={48} tickFormatter={formatNumber} tickCount={4} axisLine={false} {...axis} />
        <Tooltip
          {...tooltip}
          labelFormatter={(label) => formatDate(String(label))}
          formatter={(value) => [formatNumber(Number(value)), 'Số dòng']}
        />
        <Line
          dataKey="rows"
          stroke="var(--series-1)"
          strokeWidth={2}
          dot={false}
          activeDot={{ r: 4 }}
          isAnimationActive={false}
        />
      </LineChart>
    </ResponsiveContainer>
  )
}

/** Luật đạt dùng màu trung tính để luật không đạt nổi lên; đỏ cạnh xanh lá khó phân biệt với người mù màu. */
export function ChecksChart({ data }: { data: { business_date: string; passed: number; failed: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={220}>
      <BarChart data={data} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--border)" />
        <XAxis dataKey="business_date" tickFormatter={shortDate} minTickGap={30} {...axis} />
        <YAxis width={32} allowDecimals={false} axisLine={false} {...axis} />
        <Tooltip
          {...tooltip}
          cursor={{ fill: 'var(--code)' }}
          labelFormatter={(label) => formatDate(String(label))}
        />
        <Legend formatter={legendText} iconType="square" />
        <Bar
          dataKey="failed"
          name="Không đạt"
          stackId="checks"
          fill="var(--critical)"
          stroke="var(--surface)"
          maxBarSize={24}
          isAnimationActive={false}
        />
        <Bar
          dataKey="passed"
          name="Đạt"
          stackId="checks"
          fill="var(--neutral)"
          stroke="var(--surface)"
          maxBarSize={24}
          isAnimationActive={false}
        />
      </BarChart>
    </ResponsiveContainer>
  )
}

export type Series = { key: string; name: string; color: string }

export function AccuracyChart({ data, series }: { data: Record<string, unknown>[]; series: Series[] }) {
  return (
    <ResponsiveContainer width="100%" height={280}>
      <BarChart data={data} margin={{ top: 6, right: 8, left: 0, bottom: 0 }} barGap={2}>
        <CartesianGrid vertical={false} stroke="var(--border)" />
        <XAxis dataKey="label" {...axis} />
        <YAxis width={48} domain={[0, 100]} unit="%" axisLine={false} {...axis} />
        <Tooltip
          {...tooltip}
          cursor={{ fill: 'var(--code)' }}
          formatter={(value, name) => [`${formatNumber(Number(value))}%`, name]}
        />
        <Legend formatter={legendText} iconType="square" />
        {series.map(({ key, name, color }) => (
          <Bar
            key={key}
            dataKey={key}
            name={name}
            fill={color}
            radius={[4, 4, 0, 0]}
            maxBarSize={28}
            isAnimationActive={false}
          />
        ))}
      </BarChart>
    </ResponsiveContainer>
  )
}
