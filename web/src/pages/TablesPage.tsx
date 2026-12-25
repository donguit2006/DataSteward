import { Link, useSearchParams } from 'react-router'
import type { TableInfo } from '../api/client'
import { guardState, searchTables, useTables, type Found } from '../catalog/catalog'
import { TableStack } from '../catalog/TableStack'
import { Empty, QueryState } from '../components/QueryState'
import { TableName } from '../components/TableName'
import { formatNumber } from '../lib/labels'
import { LAYERS } from '../lineage/tables'
import './TablesPage.css'

export default function TablesPage() {
  // Chữ đang tìm nằm trên URL để gửi link hoặc bấm quay lại vẫn còn.
  const [params, setParams] = useSearchParams()
  const text = params.get('q') ?? ''
  const query = useTables()
  const tables = query.data ?? []
  const found = searchTables(tables, text)
  const searching = text.trim() !== ''
  const columns = tables.reduce((sum, table) => sum + table.columns.length, 0)

  return (
    <>
      <div className="sky">
        <div className="wrap">
          <h1>{tables.length === 0 ? 'Các bảng' : `${tables.length} bảng, ${columns} cột dữ liệu`}</h1>
          <p className="lead">Tìm theo tên hoặc theo nghĩa, gõ không dấu cũng được. Mỗi khối dưới đây là một cột.</p>
          <label className="field table-search">
            Tìm bảng hoặc cột
            <input
              className="input"
              type="search"
              placeholder="doanh thu, order_id, khách hàng"
              value={text}
              onChange={(event) => setParams(event.target.value ? { q: event.target.value } : {}, { replace: true })}
            />
          </label>
          {tables.length > 0 && <Stacks tables={tables} found={searching ? found : null} />}
        </div>
      </div>
      <div className="sheet">
        <div className="wrap">
          <QueryState query={query}>
            {() => (
              <>
                {searching && (
                  <p className="tables-count" role="status">
                    {found.length === 0 ? 'Không bảng hay cột nào khớp' : `${found.length} bảng khớp`} với “{text.trim()}”
                  </p>
                )}
                {found.length === 0 && (
                  <Empty>Thử một từ ngắn hơn, ví dụ tên cột trong file nguồn như order_id hay amount.</Empty>
                )}
                {/* Người đi tìm bảng để dùng thường cần bảng báo cáo, nên đi ngược chiều dữ liệu. */}
                {Object.entries(LAYERS)
                  .toReversed()
                  .map(([layer, { label, note }]) => (
                    <Layer
                      key={layer}
                      name={label}
                      note={note}
                      found={found.filter(({ table }) => table.layer === layer)}
                    />
                  ))}
              </>
            )}
          </QueryState>
        </div>
      </div>
    </>
  )
}

/** Danh sách bên dưới có đủ thông tin này bằng chữ. */
function Stacks({ tables, found }: { tables: TableInfo[]; found: Found[] | null }) {
  const lit = (table: TableInfo) => found?.find((item) => item.table === table)?.columns.map((column) => column.name) ?? []
  return (
    <ul className="table-stacks" aria-hidden="true">
      {Object.entries(LAYERS).map(([layer, { label }]) => (
        <li key={layer}>
          <div>
            {tables
              .filter((table) => table.layer === layer)
              .map((table) => (
                <Link key={table.name} to={`/tables/${table.name}`} tabIndex={-1} title={table.name}>
                  <TableStack table={table} found={found ? lit(table) : undefined} />
                </Link>
              ))}
          </div>
          <p>{label}</p>
        </li>
      ))}
    </ul>
  )
}

function Layer({ name, note, found }: { name: string; note: string; found: Found[] }) {
  if (found.length === 0) return null
  return (
    <section aria-label={name}>
      <div className="section-head">
        <h2>{name}</h2>
        <p className="note">{note}</p>
      </div>
      <ul className="open-list table-list">
        {found.map(({ table, columns }) => {
          const guard = guardState(table)
          return (
            <li key={table.name}>
              <div>
                <Link to={`/tables/${table.name}`}>
                  <TableName name={table.name} />
                </Link>
                <p>{table.description}</p>
                {columns.length > 0 && (
                  <dl>
                    {columns.map((column) => (
                      <div key={column.name}>
                        <dt>
                          <code>{column.name}</code>
                        </dt>
                        <dd>{column.description}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </div>
              <span className="table-size">
                {table.rows === null ? 'Chưa dựng' : `${formatNumber(table.rows)} dòng`}, {table.columns.length} cột
              </span>
              <span className={`status ${guard.look}`}>{guard.words}</span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
