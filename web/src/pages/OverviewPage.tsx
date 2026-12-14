import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { api, unwrap, type Overview } from '../api/client'
import { ChecksChart, RowsChart } from '../components/charts'
import { Empty, QueryState } from '../components/QueryState'
import { StatusBadge } from '../components/StatusBadge'
import { formatDate, formatNumber, incidentStatusLabels } from '../lib/labels'

const TABLES = ['orders', 'order_items', 'payments', 'customers', 'products']

export default function OverviewPage() {
  const query = useQuery({ queryKey: ['overview'], queryFn: () => unwrap(api.GET('/api/overview')) })
  return (
    <>
      <h1>Tổng quan</h1>
      <QueryState query={query}>
        {(overview) =>
          overview.days.length === 0 ? (
            <Empty>
              Chưa có lần kiểm tra nào. Chạy pipeline trong Dagster, hoặc <code>datasteward demo</code> để nạp
              dữ liệu mẫu.
            </Empty>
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
  const healthy = latest.failed === 0
  const rowsOf = (day: Overview['days'][number], table: string) =>
    day.tables.find((item) => item.table === table)?.rows ?? null

  return (
    <>
      <div className="tiles">
        <section className="card">
          <p className="eyebrow">Dữ liệu ngày {formatDate(latest.business_date)}</p>
          <p className="tile-value">{healthy ? 'Tin được' : 'Có vấn đề'}</p>
          <StatusBadge
            status={healthy ? 'done' : 'failed'}
            label={healthy ? 'Mọi luật đều đạt' : `${latest.failed} luật không đạt`}
          />
        </section>
        <section className="card">
          <p className="eyebrow">Luật đạt ngày mới nhất</p>
          <p className="tile-value">
            {latest.passed}/{latest.passed + latest.failed}
          </p>
        </section>
        <section className="card">
          <p className="eyebrow">Sự cố chưa xử lý xong</p>
          <p className="tile-value">{incidents.length}</p>
        </section>
      </div>

      <h2>Sự cố đang mở</h2>
      {incidents.length === 0 ? (
        <Empty>Không có sự cố nào đang mở.</Empty>
      ) : (
        <table>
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

      <h2>Kết quả kiểm tra theo ngày</h2>
      <div className="card">
        <ChecksChart data={days} />
      </div>

      <h2>Số dòng nạp theo ngày</h2>
      <div className="small-multiples">
        {TABLES.map((table) => (
          <section className="card" key={table}>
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
