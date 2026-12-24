import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { api, unwrap, type Overview } from '../api/client'
import { RowsChart } from '../components/charts'
import { DayStrip } from '../components/DayStrip'
import { Empty, QueryState } from '../components/QueryState'
import { StatusBadge } from '../components/StatusBadge'
import { formatDate, formatNumber, incidentStatusLabels } from '../lib/labels'

const TABLES = ['orders', 'order_items', 'payments', 'customers', 'products']

export default function OverviewPage() {
  const query = useQuery({ queryKey: ['overview'], queryFn: () => unwrap(api.GET('/api/overview')) })
  return (
    <>
      <QueryState query={query}>
        {(overview) =>
          overview.days.length === 0 ? (
            <>
              <h1>Tổng quan</h1>
              <Empty>
                Chưa có lần kiểm tra nào. Chạy pipeline trong Dagster, hoặc <code>datasteward demo</code> để nạp
                dữ liệu mẫu.
              </Empty>
            </>
          ) : (
            <OverviewView overview={overview} />
          )
        }
      </QueryState>
    </>
  )
}

function OverviewView({ overview: { days, open_incidents: incidents } }: { overview: Overview }) {
  const latest = days[days.length - 1]
  const openIncident = (day: Overview['days'][number]) =>
    day.incident && day.incident.status !== 'resolved' ? day.incident.incident_id : null
  const rowsOf = (day: Overview['days'][number], table: string) =>
    day.tables.find((item) => item.table === table)?.rows ?? null
  const latestIncident = openIncident(latest)
  const total = latest.passed + latest.failed

  return (
    <>
      <h1>
        Dữ liệu ngày {formatDate(latest.business_date)} {latestIncident === null ? 'tin được' : 'chưa tin được'}
      </h1>
      <p>
        {latest.failed === 0
          ? `Cả ${total} luật kiểm tra đều đạt.`
          : `${latest.failed} trong ${total} luật kiểm tra không đạt.`}{' '}
        {latestIncident !== null && <Link to={`/incidents/${latestIncident}`}>Xem sự cố của ngày này</Link>}
        {latestIncident === null && latest.incident && latest.failed > 0 && (
          <Link to={`/incidents/${latest.incident.incident_id}`}>Đã xem xét và đóng: dữ liệu đúng</Link>
        )}
      </p>
      <DayStrip
        days={days.map((day) => ({
          date: day.business_date,
          failed: day.failed,
          incidentId: openIncident(day),
        }))}
      />

      <h2>Sự cố đang mở</h2>
      {incidents.length === 0 ? (
        <Empty>Không có sự cố nào đang mở.</Empty>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Ngày dữ liệu</th>
              <th>Sự cố</th>
              <th>Trạng thái</th>
            </tr>
          </thead>
          <tbody>
            {incidents.map((incident) => (
              <tr key={incident.incident_id}>
                <td>{formatDate(incident.business_date)}</td>
                <td>
                  <Link to={`/incidents/${incident.incident_id}`}>{incident.title}</Link>
                </td>
                <td>
                  <StatusBadge status={incident.status} label={incidentStatusLabels[incident.status]} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h2>Số dòng nạp theo ngày</h2>
      <div className="small-multiples">
        {TABLES.map((table) => (
          <section key={table}>
            <h3>
              <code>raw.{table}</code>
            </h3>
            <RowsChart
              data={days.map((day) => ({ business_date: day.business_date, rows: rowsOf(day, table) }))}
            />
          </section>
        ))}
      </div>

      <details>
        <summary>Xem dạng bảng</summary>
        <table>
          <thead>
            <tr>
              <th>Ngày</th>
              <th className="number">Luật đạt</th>
              <th className="number">Không đạt</th>
              {TABLES.map((table) => (
                <th className="number" key={table}>
                  {table}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...days].reverse().map((day) => (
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
      </details>
    </>
  )
}
