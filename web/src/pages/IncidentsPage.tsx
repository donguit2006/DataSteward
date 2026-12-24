import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router'
import { api, unwrap, type IncidentStatus } from '../api/client'
import { TrustMark } from '../components/DayStrip'
import { Empty, QueryState } from '../components/QueryState'
import { StatusBadge } from '../components/StatusBadge'
import { formatDate, formatTime, incidentStatusLabels } from '../lib/labels'

const PAGE_SIZE = 20

export function IncidentsPage() {
  // Bộ lọc nằm trên URL để tải lại trang hoặc gửi link vẫn giữ nguyên.
  const [params, setParams] = useSearchParams()
  const status = (params.get('status') || undefined) as IncidentStatus | undefined
  const date = params.get('date') || undefined
  const page = Math.max(Number(params.get('page')) || 1, 1)

  const query = useQuery({
    queryKey: ['incidents', status, date, page],
    queryFn: () =>
      unwrap(
        api.GET('/api/incidents', {
          params: { query: { status, date, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE } },
        }),
      ),
    placeholderData: keepPreviousData,
  })

  function update(name: string, value: string) {
    const next = new URLSearchParams(params)
    if (value) next.set(name, value)
    else next.delete(name)
    if (name !== 'page') next.delete('page')
    setParams(next)
  }

  return (
    <>
      <h1>Sự cố</h1>
      <div className="filters">
        <label>
          Trạng thái
          <select value={status ?? ''} onChange={(event) => update('status', event.target.value)}>
            <option value="">Tất cả</option>
            {Object.entries(incidentStatusLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Ngày dữ liệu
          <input type="date" value={date ?? ''} onChange={(event) => update('date', event.target.value)} />
        </label>
        {(status || date) && <button onClick={() => setParams({})}>Bỏ lọc</button>}
      </div>
      <QueryState query={query}>
        {({ items, total }) =>
          items.length === 0 ? (
            <Empty>
              {status || date
                ? 'Không có sự cố nào khớp bộ lọc.'
                : 'Chưa có sự cố nào. Mọi luật kiểm tra đều đạt, hoặc pipeline chưa chạy.'}
            </Empty>
          ) : (
            <>
              <table>
                <thead>
                  <tr>
                    <th>Ngày dữ liệu</th>
                    <th>Sự cố</th>
                    <th>Trạng thái</th>
                    <th>Phát hiện lúc</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((incident) => (
                    <tr key={incident.incident_id}>
                      <td>
                        <TrustMark trust={incident.status === 'resolved' ? 'ok' : 'suspect'} />
                        {formatDate(incident.business_date)}
                      </td>
                      <td>
                        <Link to={`/incidents/${incident.incident_id}`}>{incident.title}</Link>
                      </td>
                      <td>
                        <StatusBadge status={incident.status} label={incidentStatusLabels[incident.status]} />
                      </td>
                      <td>{formatTime(incident.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <nav className="pager" aria-label="Phân trang">
                <button disabled={page === 1} onClick={() => update('page', String(page - 1))}>
                  Trước
                </button>
                <span>
                  Trang {page}/{Math.max(Math.ceil(total / PAGE_SIZE), 1)}, {total} sự cố
                </span>
                <button disabled={page * PAGE_SIZE >= total} onClick={() => update('page', String(page + 1))}>
                  Sau
                </button>
              </nav>
            </>
          )
        }
      </QueryState>
    </>
  )
}
