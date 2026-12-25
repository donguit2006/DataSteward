import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Link } from 'react-router'
import { api, unwrap, type Overview } from '../api/client'
import { Tower, TowerGround } from '../blocks/Tower'
import { Empty, QueryState } from '../components/QueryState'
import { StatusBadge } from '../components/StatusBadge'
import { formatDate, formatDay, formatNumber, formatTime, incidentStatusLabels, tableLabels, trustLabels } from '../lib/labels'
import { runDays, runResult } from '../runs/words'
import './OverviewPage.css'

type Day = Overview['days'][number]
type Table = keyof typeof tableLabels
const TABLES = Object.keys(tableLabels) as Table[]

/** Ngày còn sự cố chưa xử lý xong thì chưa tin được. */
const openIncident = (day: Day) =>
  day.incident && day.incident.status !== 'resolved' ? day.incident.incident_id : null
const rowsOf = (day: Day, table: Table) => day.tables.find((item) => item.table === table)?.rows ?? null

export default function OverviewPage() {
  const query = useQuery({ queryKey: ['overview'], queryFn: () => unwrap(api.GET('/api/overview')) })
  if (query.data && query.data.days.length > 0) return <OverviewView overview={query.data} />
  return (
    <div className="sky page-alone">
      <div className="wrap">
        <QueryState query={query}>
          {() => (
            <>
              <h1>Tổng quan</h1>
              <Empty>
                Chưa có lần kiểm tra nào. Chạy pipeline trong Dagster, hoặc <code>datasteward demo</code> để nạp dữ liệu
                mẫu.
              </Empty>
            </>
          )}
        </QueryState>
      </div>
    </div>
  )
}

function OverviewView({ overview: { days, open_incidents: incidents } }: { overview: Overview }) {
  const latest = days[days.length - 1]
  const incidentId = openIncident(latest)
  const total = latest.passed + latest.failed

  return (
    <>
      <div className="sky overview-sky">
        <div className="wrap">
          <h1>
            Dữ liệu ngày {formatDate(latest.business_date)} {incidentId === null ? 'tin được' : 'chưa tin được'}
          </h1>
          <div className="overview-lead">
            <p className="lead">
              {latest.failed === 0
                ? `Cả ${total} luật kiểm tra đều đạt.`
                : `${latest.failed} trong ${total} luật kiểm tra không đạt.`}{' '}
              {incidentId === null && latest.incident && latest.failed > 0 && (
                <Link to={`/incidents/${latest.incident.incident_id}`}>Đã xem xét và đóng: dữ liệu đúng</Link>
              )}
            </p>
            <LatestRun />
            {incidentId !== null && (
              <Link className="btn" to={`/incidents/${incidentId}`}>
                Xem sự cố của ngày này
              </Link>
            )}
          </div>
          <Skyline days={days} />
        </div>
      </div>

      <div className="sheet">
        <div className="wrap">
          <section aria-labelledby="open-incidents">
            <div className="section-head">
              <h2 id="open-incidents">Sự cố đang mở</h2>
            </div>
            {incidents.length === 0 ? (
              <Empty>Không có sự cố nào đang mở.</Empty>
            ) : (
              <ul className="open-list">
                {incidents.map((incident) => (
                  <li key={incident.incident_id}>
                    <span className="open-date">{formatDay(incident.business_date)}</span>
                    <Link to={`/incidents/${incident.incident_id}`}>{incident.title}</Link>
                    <StatusBadge status={incident.status} label={incidentStatusLabels[incident.status]} />
                  </li>
                ))}
              </ul>
            )}
          </section>
          <Loads days={days} />
        </div>
      </div>
    </>
  )
}

/** Số trên trang mới tới đâu. Chưa ghi lần chạy nào, hoặc tải lỗi, thì không có dòng này. */
function LatestRun() {
  const query = useQuery({
    queryKey: ['runs', 'latest'],
    queryFn: () => unwrap(api.GET('/api/runs', { params: { query: { limit: 1 } } })),
  })
  const run = query.data?.items[0]
  if (!run) return null
  return (
    <p className="overview-run">
      Lần chạy gần nhất lúc {formatTime(run.started_at)} xử lý {runDays(run)}:{' '}
      <Link to={`/runs/${run.run_id}`}>{runResult(run)}</Link>
    </p>
  )
}

/** Mỗi ngày một tháp, mỗi khối là một đơn hàng. Tháp cam là ngày còn sự cố chưa xử lý, bấm vào được. */
function Skyline({ days }: { days: Day[] }) {
  const [active, setActive] = useState(days.length - 1)
  const scroller = useRef<HTMLDivElement>(null)
  // Màn hình hẹp phải cuộn ngang: bắt đầu ở ngày mới nhất.
  useEffect(() => {
    scroller.current!.scrollLeft = scroller.current!.scrollWidth
  }, [])

  const orders = days.map((day) => rowsOf(day, 'orders') ?? 0)
  const perBlock = Math.max(1, Math.ceil(Math.max(...orders) / 540)) // tháp cao nhất khoảng 60 tầng
  const levels = orders.map((rows) => Math.ceil(rows / perBlock / 9))
  const suspects = days.filter((day) => openIncident(day) !== null).length
  const shown = days[active]

  return (
    <>
      <div className="skyline-scroll" ref={scroller}>
        <TowerGround />
        <div
          className="skyline"
          style={{ '--count': days.length, '--high': Math.max(...levels) + 3, '--at': active } as CSSProperties}
          onPointerLeave={() => setActive(days.length - 1)}
        >
          <ol aria-label="Độ tin cậy từng ngày">
            {days.map((day, index) => {
              const incidentId = openIncident(day)
              const date = formatDate(day.business_date)
              const [number, month] = date.split('/')
              const body = (
                <>
                  <Tower
                    count={Math.ceil(orders[index] / perBlock)}
                    wrong={incidentId !== null}
                    wait={(index * 400) / days.length}
                  />
                  {/* Ghi tháng ở tháp đầu và ngày mùng một, các tháp khác chỉ cần số ngày. */}
                  <span className="skyline-day">{index === 0 || number === '01' ? `${number}/${month}` : number}</span>
                </>
              )
              const show = { onPointerEnter: () => setActive(index), onFocus: () => setActive(index) }
              return (
                <li key={day.business_date} className={index === active ? 'active' : ''}>
                  {incidentId === null ? (
                    <div role="img" aria-label={`${date}: ${trustLabels.ok}`} {...show}>
                      {body}
                    </div>
                  ) : (
                    <Link
                      to={`/incidents/${incidentId}`}
                      aria-label={`${date}: ${trustLabels.suspect}, ${day.failed} luật không đạt`}
                      {...show}
                    >
                      {body}
                    </Link>
                  )}
                </li>
              )
            })}
          </ol>
          <div className="skyline-tag glass" style={{ '--levels': levels[active] } as CSSProperties} aria-hidden="true">
            <b>
              Ngày {formatDay(shown.business_date)}: {formatNumber(orders[active])} đơn
            </b>
            <span>
              {openIncident(shown) !== null
                ? `${shown.failed} luật không đạt`
                : shown.failed > 0
                  ? 'Đã xem xét và đóng'
                  : 'Mọi kiểm tra đạt'}
            </span>
          </div>
        </div>
      </div>
      <p className="skyline-legend">
        <span>
          Mỗi khối là {perBlock === 1 ? 'một' : formatNumber(perBlock)} đơn hàng. {days.length - suspects} ngày tin được
        </span>
        <span className="status status-wrong">{suspects} ngày chưa tin được</span>
      </p>
    </>
  )
}

/** Số dòng của năm bảng, xếp thẳng cột theo ngày để thấy bảng nào lạ vào ngày nào. */
function Loads({ days }: { days: Day[] }) {
  const [active, setActive] = useState(days.length - 1)
  const shown = days[active]
  return (
    <section aria-labelledby="loads-title">
      <div className="section-head">
        <h2 id="loads-title">Mỗi ngày nạp được bao nhiêu dòng</h2>
        <p className="note">
          Rê chuột hoặc kéo thanh ngày để xem từng ngày. Dải cam là ngày còn sự cố, ô trống là file chưa được nạp.
        </p>
      </div>
      <div className="loads" style={{ '--count': days.length } as CSSProperties}>
        <p className="loads-day">
          Ngày {formatDay(shown.business_date)}
          {openIncident(shown) !== null && <span className="status status-wrong">{trustLabels.suspect}</span>}
        </p>
        {TABLES.map((table) => {
          const rows = days.map((day) => rowsOf(day, table))
          const most = Math.max(1, ...rows.map((value) => value ?? 0))
          return (
            <div className="loads-row" key={table}>
              <h3>
                {tableLabels[table]}
                <code>raw.{table}</code>
              </h3>
              <div className="loads-bars" aria-hidden="true">
                {days.map((day, index) => {
                  const value = rows[index]
                  return (
                    <span
                      key={day.business_date}
                      className={`${openIncident(day) !== null ? 'suspect' : ''} ${index === active ? 'active' : ''}`}
                      onPointerEnter={() => setActive(index)}
                    >
                      <i
                        className={value === null ? 'missing' : ''}
                        style={{ height: value === null ? '100%' : `${Math.max(4, (value / most) * 100)}%` }}
                      />
                    </span>
                  )
                })}
              </div>
              <p className="loads-value">{rows[active] === null ? '–' : formatNumber(rows[active])}</p>
            </div>
          )
        })}
        <input
          className="loads-range"
          type="range"
          min={0}
          max={days.length - 1}
          value={active}
          onChange={(event) => setActive(Number(event.target.value))}
          aria-label="Chọn ngày"
          aria-valuetext={formatDate(shown.business_date)}
        />
      </div>

      <details className="more">
        <summary>Xem dạng bảng</summary>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Ngày</th>
                <th className="number">Luật đạt</th>
                <th className="number">Không đạt</th>
                {TABLES.map((table) => (
                  <th className="number" key={table}>
                    {tableLabels[table]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {days.toReversed().map((day) => (
                <tr key={day.business_date}>
                  <td>{formatDate(day.business_date)}</td>
                  <td className="number">{day.passed}</td>
                  <td className="number">{day.failed}</td>
                  {TABLES.map((table) => {
                    const rows = rowsOf(day, table)
                    return (
                      <td className="number" key={table}>
                        {rows === null ? 'chưa nạp' : formatNumber(rows)}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  )
}
