import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router'
import { api, unwrap, type IncidentStatus } from '../api/client'
import { Empty, QueryState } from '../components/QueryState'
import { StatusBadge } from '../components/StatusBadge'
import { Board } from '../incident/Board'
import { formatDate, formatTime, incidentStatusLabels } from '../lib/labels'
import './IncidentsPage.css'

const PAGE_SIZE = 20
const BOARD_SIZE = 100

const incidentPage = (query: { status?: IncidentStatus; date?: string; limit: number; offset?: number }) =>
  unwrap(api.GET('/api/incidents', { params: { query } }))

export default function IncidentsPage() {
  // Hình ở đầu trang không theo bộ lọc. Tải lỗi thì chỉ thiếu hình, danh sách bên dưới tự báo lỗi.
  const board = useQuery({ queryKey: ['incidents', 'board'], queryFn: () => incidentPage({ limit: BOARD_SIZE }) })
  const recent = board.data?.items ?? []
  const waiting = recent.filter((incident) => incident.status !== 'resolved').length

  return (
    <>
      <div className="sky">
        <div className="wrap">
          <h1>{recent.length === 0 ? 'Sự cố' : waiting === 0 ? 'Mọi sự cố đã xử lý xong' : `${waiting} sự cố chưa xong`}</h1>
          <p className="lead">
            Mỗi sự cố gom mọi cảnh báo của một ngày dữ liệu. Nó đi từ trái sang phải: điều tra, duyệt, sửa dữ liệu.
          </p>
          {recent.length > 0 && <Board incidents={recent} />}
        </div>
      </div>
      <div className="sheet">
        <div className="wrap">
          <IncidentList />
        </div>
      </div>
    </>
  )
}

function IncidentList() {
  // Bộ lọc nằm trên URL để tải lại trang hoặc gửi link vẫn giữ nguyên.
  const [params, setParams] = useSearchParams()
  const status = (params.get('status') || undefined) as IncidentStatus | undefined
  const date = params.get('date') || undefined
  const page = Math.max(Number(params.get('page')) || 1, 1)

  const query = useQuery({
    queryKey: ['incidents', status, date, page],
    queryFn: () => incidentPage({ status, date, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE }),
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
    <section aria-labelledby="incident-list">
      <div className="incident-filters">
        <h2 id="incident-list">Danh sách</h2>
        <label className="field">
          Trạng thái
          <select className="input" value={status ?? ''} onChange={(event) => update('status', event.target.value)}>
            <option value="">Tất cả</option>
            {Object.entries(incidentStatusLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Ngày dữ liệu
          <input
            className="input"
            type="date"
            value={date ?? ''}
            onChange={(event) => update('date', event.target.value)}
          />
        </label>
        {(status || date) && (
          <button className="btn btn-line btn-small" onClick={() => setParams({})}>
            Bỏ lọc
          </button>
        )}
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
              <ul className="open-list incident-list">
                {items.map((incident) => (
                  <li key={incident.incident_id}>
                    <span className="open-date">{formatDate(incident.business_date)}</span>
                    <Link to={`/incidents/${incident.incident_id}`}>{incident.title}</Link>
                    <StatusBadge status={incident.status} label={incidentStatusLabels[incident.status]} />
                    <span className="incident-time">Phát hiện {formatTime(incident.created_at)}</span>
                  </li>
                ))}
              </ul>
              {total > PAGE_SIZE && (
                <nav className="row incident-pages" aria-label="Phân trang">
                  <button
                    className="btn btn-line btn-small"
                    disabled={page === 1}
                    onClick={() => update('page', String(page - 1))}
                  >
                    Trước
                  </button>
                  <span>
                    Trang {page}/{Math.ceil(total / PAGE_SIZE)}, {total} sự cố
                  </span>
                  <button
                    className="btn btn-line btn-small"
                    disabled={page * PAGE_SIZE >= total}
                    onClick={() => update('page', String(page + 1))}
                  >
                    Sau
                  </button>
                </nav>
              )}
            </>
          )
        }
      </QueryState>
    </section>
  )
}
