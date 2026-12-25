import { useQuery } from '@tanstack/react-query'
import type { CSSProperties } from 'react'
import { Link } from 'react-router'
import { api, unwrap, type Revenue, type RevenueDay, type RevenueShare } from '../api/client'
import { RevenueChart } from '../components/charts'
import { Empty, QueryState } from '../components/QueryState'
import { StatusBadge } from '../components/StatusBadge'
import {
  formatDate,
  formatDay,
  formatMoney,
  formatNumber,
  formatPercent,
  incidentStatusLabels,
  trustLabels,
} from '../lib/labels'
import './RevenuePage.css'

const TRUST_STATUS: Record<RevenueDay['trust'], string> = { ok: 'done', suspect: 'failed', unchecked: 'none' }

export default function RevenuePage() {
  const query = useQuery({ queryKey: ['revenue'], queryFn: () => unwrap(api.GET('/api/revenue')) })
  if (query.data && query.data.days.length > 0) return <RevenueView revenue={query.data} />
  return (
    <div className="sky page-alone">
      <div className="wrap">
        <h1>Doanh thu</h1>
        <QueryState query={query}>
          {() => (
            <Empty>
              Chưa có doanh thu. Chạy pipeline trong Dagster, hoặc <code>datasteward demo</code> để nạp dữ liệu mẫu.
            </Empty>
          )}
        </QueryState>
      </div>
    </div>
  )
}

function RevenueView({ revenue: { days, by_city, by_category } }: { revenue: Revenue }) {
  const latest = days[days.length - 1]
  const trusted = days.filter((day) => day.trust === 'ok')
  const suspect = days.filter((day) => day.trust === 'suspect')
  const total = trusted.reduce((sum, day) => sum + day.revenue, 0)

  return (
    <>
      <div className="sky">
        <div className="wrap">
          <h1>
            {formatMoney(total)} từ {trusted.length} ngày tin được
          </h1>
          <p className="lead">
            {trusted.length === days.length
              ? `Cả ${days.length} ngày đều đã kiểm tra và không còn sự cố.`
              : `Tổng này bỏ qua ${days.length - trusted.length} trong ${days.length} ngày.`}{' '}
            Ngày mới nhất, {formatDate(latest.order_date)}, ghi {formatMoney(latest.revenue)},{' '}
            {trustLabels[latest.trust].toLowerCase()}.
          </p>
          <RevenueChart data={days} />
        </div>
      </div>

      <div className="sheet">
        <div className="wrap">
          <section aria-labelledby="suspect-title">
            <div className="section-head">
              <h2 id="suspect-title">Ngày chưa tin được</h2>
            </div>
            {suspect.length === 0 ? (
              <Empty>Không có ngày nào.</Empty>
            ) : (
              <ul className="suspect-days" aria-labelledby="suspect-title">
                {suspect.toReversed().map((day) => (
                  <SuspectDay key={day.order_date} day={day} />
                ))}
              </ul>
            )}
          </section>

          {by_city.length > 0 && (
            <section>
              <div className="pair">
                <section aria-labelledby="by-city">
                  <h2 id="by-city">Theo thành phố</h2>
                  <Shares shares={by_city} />
                </section>
                <section aria-labelledby="by-category">
                  <h2 id="by-category">Theo nhóm hàng</h2>
                  <Shares shares={by_category} />
                </section>
              </div>
              <p className="note">
                Chỉ cộng các ngày tin được. Mỗi đơn tính theo nơi ở của khách lúc mua: khách chuyển nhà thì đơn cũ vẫn
                thuộc thành phố cũ.
              </p>
            </section>
          )}

          <ChangesView />

          <section>
            <details className="more">
              <summary>Xem mọi ngày dạng bảng</summary>
              <DaysTable days={days} />
            </details>
          </section>
        </div>
      </div>
    </>
  )
}

/** Nói bằng lời ngày đó sai lệch ra sao. Hai số bằng nhau vẫn có thể sai: hai file cùng thiếu thì cùng thấp. */
function SuspectDay({ day }: { day: RevenueDay }) {
  const gap = day.revenue - day.paid_amount
  return (
    <li>
      <span className="open-date">{formatDay(day.order_date)}</span>
      <p>
        Báo cáo ghi <b>{formatMoney(day.revenue)}</b>, khách đã trả <b>{formatMoney(day.paid_amount)}</b>.{' '}
        {gap === 0
          ? 'Hai số bằng nhau, nhưng ngày này vẫn còn kiểm tra không đạt.'
          : `${gap > 0 ? 'Thừa' : 'Thiếu'} ${formatMoney(Math.abs(gap))}.`}
      </p>
      {day.incident && (
        <Link to={`/incidents/${day.incident.incident_id}`}>
          Xem sự cố, {incidentStatusLabels[day.incident.status].toLowerCase()}
        </Link>
      )}
    </li>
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
          <dd className="share-bar" aria-hidden="true" style={{ '--part': revenue / largest } as CSSProperties} />
          <dd className="number">{formatMoney(revenue)}</dd>
          <dd className="number share-part">{formatPercent(revenue / total)}</dd>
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
        <section>
          <div className="pair">
            <section aria-labelledby="price-changes">
              <h2 id="price-changes">Sản phẩm vừa đổi giá</h2>
              {prices.length === 0 ? (
                <Empty>Chưa có sản phẩm nào đổi giá.</Empty>
              ) : (
                <div className="table-wrap">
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
                </div>
              )}
            </section>
            <section aria-labelledby="city-changes">
              <h2 id="city-changes">Khách vừa chuyển nơi ở</h2>
              {cities.length === 0 ? (
                <Empty>Chưa có khách nào chuyển nơi ở.</Empty>
              ) : (
                <div className="table-wrap">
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
                </div>
              )}
            </section>
          </div>
        </section>
      )}
    </QueryState>
  )
}

function DaysTable({ days }: { days: RevenueDay[] }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Ngày</th>
            <th className="number">Đơn hoàn thành</th>
            <th className="number">Doanh thu (đ)</th>
            <th className="number">Tiền đã thu (đ)</th>
            <th className="number">Chênh lệch (đ)</th>
            <th>Độ tin cậy</th>
            <th>Sự cố</th>
          </tr>
        </thead>
        <tbody>
          {days.toReversed().map((day) => (
            <tr key={day.order_date}>
              <td>{formatDate(day.order_date)}</td>
              <td className="number">{formatNumber(day.completed_orders)}</td>
              <td className="number">{formatNumber(day.revenue)}</td>
              <td className="number">{formatNumber(day.paid_amount)}</td>
              <td className="number">{formatNumber(day.revenue - day.paid_amount)}</td>
              <td>
                <StatusBadge status={TRUST_STATUS[day.trust]} label={trustLabels[day.trust]} />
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
    </div>
  )
}
