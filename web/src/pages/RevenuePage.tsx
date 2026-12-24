import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { api, unwrap, type Revenue, type RevenueDay, type RevenueShare } from '../api/client'
import { RevenueChart } from '../components/charts'
import { TrustMark } from '../components/DayStrip'
import { Empty, QueryState } from '../components/QueryState'
import { StatusBadge } from '../components/StatusBadge'
import {
  formatDate,
  formatMoney,
  formatNumber,
  formatPercent,
  incidentStatusLabels,
  trustLabels,
} from '../lib/labels'

const TRUST_STATUS: Record<RevenueDay['trust'], string> = { ok: 'done', suspect: 'failed', unchecked: 'none' }

export default function RevenuePage() {
  const query = useQuery({ queryKey: ['revenue'], queryFn: () => unwrap(api.GET('/api/revenue')) })
  return (
    <>
      <h1>Doanh thu</h1>
      <QueryState query={query}>
        {(revenue) =>
          revenue.days.length === 0 ? (
            <Empty>
              Chưa có doanh thu. Chạy pipeline trong Dagster, hoặc <code>datasteward demo</code> để nạp dữ liệu
              mẫu.
            </Empty>
          ) : (
            <RevenueView revenue={revenue} />
          )
        }
      </QueryState>
    </>
  )
}

function RevenueView({ revenue: { days, by_city, by_category } }: { revenue: Revenue }) {
  const latest = days[days.length - 1]
  const trusted = days.filter((day) => day.trust === 'ok')
  const suspect = days.filter((day) => day.trust === 'suspect')
  const total = trusted.reduce((sum, day) => sum + day.revenue, 0)

  return (
    <>
      <div className="figures">
        <section className="figure-main">
          <p className="card-label">Tổng của các ngày tin được</p>
          <p className="figure-value">{formatMoney(total)}</p>
        </section>
        <section>
          <p className="card-label">Số ngày tin được</p>
          <p className="figure-value">
            {trusted.length}/{days.length}
          </p>
        </section>
        <section>
          <p className="card-label">Doanh thu ngày {formatDate(latest.order_date)}</p>
          <p className="figure-value">
            {formatMoney(latest.revenue)}
            <TrustBadge day={latest} />
          </p>
        </section>
      </div>

      <h2>Doanh thu theo ngày</h2>
      <p className="muted">
        Cột là tiền theo đơn hàng, đường là tiền đã thu. Cột gạch chéo là ngày còn sự cố chưa xử lý xong, đừng
        dùng số đó để báo cáo, kể cả khi cột và đường bằng nhau: hai file cùng thiếu thì hai số cùng thấp.
      </p>
      <RevenueChart data={days} />

      {by_city.length > 0 && (
        <>
          <div className="columns">
            <section aria-label="Theo thành phố">
              <h2>Theo thành phố</h2>
              <Shares shares={by_city} />
            </section>
            <section aria-label="Theo nhóm hàng">
              <h2>Theo nhóm hàng</h2>
              <Shares shares={by_category} />
            </section>
          </div>
          <p className="muted" style={{ marginTop: '1rem' }}>
            Chỉ cộng các ngày tin được. Mỗi đơn tính theo nơi ở của khách lúc mua: khách chuyển nhà thì đơn cũ
            vẫn thuộc thành phố cũ.
          </p>
        </>
      )}

      <ChangesView />

      <h2>Ngày chưa tin được</h2>
      {suspect.length === 0 ? <Empty>Không có ngày nào.</Empty> : <DaysTable days={suspect} />}

      <details>
        <summary>Xem mọi ngày dạng bảng</summary>
        <DaysTable days={days} />
      </details>
    </>
  )
}

/** Thanh ngang so với mục lớn nhất, kèm số tiền và tỉ lệ nên không cần rê chuột mới đọc được. */
function Shares({ shares }: { shares: RevenueShare[] }) {
  const total = shares.reduce((sum, share) => sum + share.revenue, 0)
  const largest = Math.max(...shares.map((share) => share.revenue))
  return (
    <dl className="shares">
      {shares.map(({ name, revenue }) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd aria-hidden="true">
            <div className="share-bar" style={{ width: `${(100 * revenue) / largest}%` }} />
          </dd>
          <dd className="number">{formatMoney(revenue)}</dd>
          <dd className="number muted">{formatPercent(revenue / total)}</dd>
        </div>
      ))}
    </dl>
  )
}

function ChangesView() {
  const query = useQuery({
    queryKey: ['changes'],
    queryFn: () => unwrap(api.GET('/api/changes', { params: { query: { limit: 6 } } })),
  })
  return (
    <QueryState query={query}>
      {({ prices, cities }) => (
        <div className="columns">
          <section aria-label="Sản phẩm vừa đổi giá">
            <h2>Sản phẩm vừa đổi giá</h2>
            {prices.length === 0 ? (
              <Empty>Chưa có sản phẩm nào đổi giá.</Empty>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>Từ ngày</th>
                    <th>Sản phẩm</th>
                    <th className="number">Giá cũ</th>
                    <th className="number">Giá mới</th>
                  </tr>
                </thead>
                <tbody>
                  {prices.map((change) => (
                    <tr key={`${change.product_id}-${change.changed_on}`}>
                      <td>{formatDate(change.changed_on)}</td>
                      <td>{change.product_name ?? `#${change.product_id}`}</td>
                      <td className="number">{formatNumber(change.old_price)}</td>
                      <td className="number">{formatNumber(change.new_price)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
          <section aria-label="Khách vừa chuyển nơi ở">
            <h2>Khách vừa chuyển nơi ở</h2>
            {cities.length === 0 ? (
              <Empty>Chưa có khách nào chuyển nơi ở.</Empty>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>Từ ngày</th>
                    <th>Khách</th>
                    <th>Nơi cũ</th>
                    <th>Nơi mới</th>
                  </tr>
                </thead>
                <tbody>
                  {cities.map((change) => (
                    <tr key={`${change.customer_id}-${change.changed_on}`}>
                      <td>{formatDate(change.changed_on)}</td>
                      <td>{change.full_name ?? `#${change.customer_id}`}</td>
                      <td>{change.old_city}</td>
                      <td>{change.new_city}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>
      )}
    </QueryState>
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
            <td>
              <TrustMark trust={day.trust} />
              {formatDate(day.order_date)}
            </td>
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
