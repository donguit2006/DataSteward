import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { api, unwrap, type RevenueDay } from '../api/client'
import { RevenueChart } from '../components/charts'
import { Empty, QueryState } from '../components/QueryState'
import { StatusBadge } from '../components/StatusBadge'
import { formatDate, formatMoney, formatNumber, incidentStatusLabels, trustLabels } from '../lib/labels'

const TRUST_STATUS: Record<RevenueDay['trust'], string> = { ok: 'done', suspect: 'failed', unchecked: 'none' }

export default function RevenuePage() {
  const query = useQuery({ queryKey: ['revenue'], queryFn: () => unwrap(api.GET('/api/revenue')) })
  return (
    <>
      <h1>Doanh thu</h1>
      <QueryState query={query}>
        {({ days }) =>
          days.length === 0 ? (
            <Empty>
              Chưa có doanh thu. Chạy pipeline trong Dagster, hoặc <code>datasteward demo</code> để nạp dữ liệu
              mẫu.
            </Empty>
          ) : (
            <RevenueView days={days} />
          )
        }
      </QueryState>
    </>
  )
}

function RevenueView({ days }: { days: RevenueDay[] }) {
  const latest = days[days.length - 1]
  const trusted = days.filter((day) => day.trust === 'ok')
  const suspect = days.filter((day) => day.trust === 'suspect')
  const total = trusted.reduce((sum, day) => sum + day.revenue, 0)

  return (
    <>
      <div className="tiles">
        <section className="card">
          <p className="eyebrow">Doanh thu ngày {formatDate(latest.order_date)}</p>
          <p className="tile-value">{formatMoney(latest.revenue)}</p>
          <TrustBadge day={latest} />
        </section>
        <section className="card">
          <p className="eyebrow">Tổng của các ngày tin được</p>
          <p className="tile-value">{formatMoney(total)}</p>
        </section>
        <section className="card">
          <p className="eyebrow">Số ngày tin được</p>
          <p className="tile-value">
            {trusted.length}/{days.length}
          </p>
        </section>
      </div>

      <h2>Doanh thu theo ngày</h2>
      <p className="muted">
        Doanh thu tính từ đơn hàng, tiền đã thu tính từ thanh toán. Dữ liệu đúng thì hai số bằng nhau. Cột gạch
        chéo là ngày có sự cố chưa xử lý xong, đừng dùng số đó để báo cáo. Hai số bằng nhau chưa chắc đã đúng: cả
        hai file cùng thiếu thì hai số cùng thấp.
      </p>
      <div className="card">
        <RevenueChart data={days} />
      </div>

      <h2>Ngày chưa tin được</h2>
      {suspect.length === 0 ? <Empty>Không có ngày nào.</Empty> : <DaysTable days={suspect} />}

      <details>
        <summary>Xem mọi ngày dạng bảng</summary>
        <DaysTable days={days} />
      </details>
    </>
  )
}

function DaysTable({ days }: { days: RevenueDay[] }) {
  return (
    <table>
      <thead>
        <tr>
          <th>Ngày</th>
          <th className="number">Đơn hoàn thành</th>
          <th className="number">Doanh thu (VND)</th>
          <th className="number">Tiền đã thu (VND)</th>
          <th className="number">Chênh lệch</th>
          <th>Độ tin cậy</th>
          <th>Sự cố</th>
        </tr>
      </thead>
      <tbody>
        {[...days].reverse().map((day) => (
          <tr key={day.order_date}>
            <td>{formatDate(day.order_date)}</td>
            <td className="number">{formatNumber(day.completed_orders)}</td>
            <td className="number">{formatNumber(day.revenue)}</td>
            <td className="number">{formatNumber(day.paid_amount)}</td>
            <td className="number">{formatNumber(day.revenue - day.paid_amount)}</td>
            <td>
              <TrustBadge day={day} />
            </td>
            <td>
              {day.incident && (
                <Link to={`/incidents/${day.incident.incident_id}`}>
                  {incidentStatusLabels[day.incident.status]}
                </Link>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function TrustBadge({ day }: { day: RevenueDay }) {
  return <StatusBadge status={TRUST_STATUS[day.trust]} label={trustLabels[day.trust]} />
}
