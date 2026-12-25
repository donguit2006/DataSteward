import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { api, unwrap, type Lineage, type LineageNode } from '../api/client'
import { Empty, QueryState } from '../components/QueryState'
import { SqlBlock } from '../components/SqlBlock'
import { formatDate, ruleLabels } from '../lib/labels'
import { inFlowOrder } from '../lib/layout'
import { LineageMap } from '../lineage/LineageMap'
import { isOnlyAffected, LAYERS, tableState } from '../lineage/tables'
import './LineagePage.css'

export default function LineagePage() {
  const query = useQuery({ queryKey: ['lineage'], queryFn: () => unwrap(api.GET('/api/lineage')) })
  if (query.data && query.data.nodes.length > 0) return <LineageView lineage={query.data} />
  return (
    <div className="sky page-alone">
      <div className="wrap">
        <h1>Đường đi dữ liệu</h1>
        <QueryState query={query}>{() => <Empty>Chưa có bảng nào.</Empty>}</QueryState>
      </div>
    </div>
  )
}

function LineageView({ lineage }: { lineage: Lineage }) {
  const [params, setParams] = useSearchParams()
  const selected = lineage.nodes.find((table) => table.name === params.get('table'))
  const tables = inFlowOrder(lineage.nodes)
  const failing = tables.filter((table) => table.failing_checks.length > 0)
  const affected = tables.filter(isOnlyAffected)

  return (
    <>
      <div className="sky">
        <div className="wrap">
          <h1>{headline(failing)}</h1>
          <p className="lead lineage-lead">
            {lineage.business_date
              ? `Kiểm tra gần nhất là dữ liệu ngày ${formatDate(lineage.business_date)}: ${failing.length} bảng có luật không đạt${affected.length > 0 ? `, kéo theo ${affected.length} bảng phía sau` : ''}.`
              : 'Chưa có lần kiểm tra nào, nên chưa có bảng nào được đánh dấu.'}{' '}
            Bấm vào một khối để xem bảng đó.
          </p>
          <div className="lineage">
            <LineageMap lineage={lineage} selected={selected?.name} onSelect={(table) => setParams({ table })} />
            <Side selected={selected?.name}>
              {selected ? (
                <TableDetail
                  table={selected}
                  readers={lineage.edges.filter((edge) => edge.source === selected.name).map((edge) => edge.target)}
                  onClose={() => setParams({})}
                />
              ) : (
                <Troubles tables={[...failing, ...affected]} />
              )}
            </Side>
          </div>
        </div>
      </div>

      <div className="sheet">
        <div className="wrap">
          {selected?.sql && (
            <section aria-labelledby="table-sql">
              <div className="section-head">
                <h2 id="table-sql">
                  SQL tạo ra <span className="table-title">{breakable(selected.name)}</span>
                </h2>
                <p className="note">Đây là model dbt, viết sẵn trong mã nguồn và chạy lại mỗi khi có file mới.</p>
              </div>
              <div className="message">
                <SqlBlock sql={selected.sql} />
              </div>
            </section>
          )}
          <Layers tables={tables} />
        </div>
      </div>
    </>
  )
}

/** Luật không đạt ở đâu trước thì nói ở đó. Chỉ là nơi thấy dấu hiệu, nguyên nhân có thể nằm trước nữa. */
function headline(failing: LineageNode[]) {
  const first = failing.filter((table) => table.affected_by.length === 0).map((table) => table.name)
  if (first.length === 0) return 'Đường đi dữ liệu'
  return `Dấu hiệu lỗi đầu tiên ở ${first.length > 2 ? `${first.length} bảng` : first.join(' và ')}`
}

/** Cột bên phải sơ đồ. Trên màn hình hẹp nó nằm dưới, nên chọn bảng xong thì cuộn tới. */
function Side({ selected, children }: { selected: string | undefined; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const shown = useRef(selected)
  useEffect(() => {
    if (shown.current === selected) return
    shown.current = selected
    ref.current!.scrollTo?.(0, 0)
    if (selected) ref.current!.scrollIntoView({ block: 'nearest' })
  }, [selected])
  return (
    <div className="lineage-side" ref={ref}>
      {children}
    </div>
  )
}

function Troubles({ tables }: { tables: LineageNode[] }) {
  return (
    <aside aria-label="Bảng cần chú ý">
      <h2>{tables.length === 0 ? 'Không bảng nào có dấu hiệu lỗi' : 'Bảng cần chú ý'}</h2>
      <p>
        {tables.length === 0
          ? 'Mỗi khối là một bảng, mỗi đường ống là một chỗ bảng này đọc bảng kia.'
          : 'Dữ liệu chảy theo đường ống, nên bảng đọc từ bảng hỏng cũng khó tin.'}
      </p>
      <ul className="lineage-links">
        {tables.map((table) => (
          <TableLink key={table.name} name={table.name} wrong={!isOnlyAffected(table)}>
            {tableState(table)}
          </TableLink>
        ))}
      </ul>
    </aside>
  )
}

function TableDetail({ table, readers, onClose }: { table: LineageNode; readers: string[]; onClose: () => void }) {
  const layer = LAYERS[table.layer]
  const incidents = new Set(table.failing_checks.map((check) => check.incident_id).filter((id) => id !== null))
  return (
    <aside aria-label={`Chi tiết ${table.name}`}>
      <p className="lineage-layer">
        {layer?.label ?? table.layer}
        <button onClick={onClose}>Bỏ chọn</button>
      </p>
      <h2 className="table-title">{breakable(table.name)}</h2>
      <p>{table.description || layer?.note || 'Chưa có mô tả.'}</p>

      {table.failing_checks.length > 0 && (
        <div className="lineage-wrong">
          <h3>Luật không đạt</h3>
          <ul>
            {table.failing_checks.map((check) => (
              <li key={check.check_name}>
                {ruleLabels[check.check_name] ?? check.check_name}
                <code>{check.check_name}</code>
              </li>
            ))}
          </ul>
          {[...incidents].map((id) => (
            <Link key={id} className="btn btn-small" to={`/incidents/${id}`}>
              Sự cố #{id}
            </Link>
          ))}
        </div>
      )}

      {isOnlyAffected(table) && (
        <div className="lineage-wrong">
          <h3>Vì sao bị ảnh hưởng</h3>
          <p>
            Bảng này lấy dữ liệu từ {table.affected_by.length} bảng đang có luật không đạt:{' '}
            {table.affected_by.map((parent, index) => (
              <span key={parent}>
                {index > 0 && ', '}
                <Link to={`/lineage?table=${parent}`}>{parent}</Link>
              </span>
            ))}
            .
          </p>
        </div>
      )}

      <TableLinks title="Lấy dữ liệu từ" names={table.depends_on} />
      <TableLinks title="Đi tiếp tới" names={readers} />
      {table.sql && <a href="#table-sql">Xem câu SQL tạo ra bảng</a>}
    </aside>
  )
}

function TableLinks({ title, names }: { title: string; names: string[] }) {
  if (names.length === 0) return null
  return (
    <>
      <h3>{title}</h3>
      <ul className="lineage-links">
        {names.map((name) => (
          <TableLink key={name} name={name} />
        ))}
      </ul>
    </>
  )
}

function TableLink({ name, wrong = false, children }: { name: string; wrong?: boolean; children?: ReactNode }) {
  return (
    <li>
      <Link to={`/lineage?table=${name}`}>{name}</Link>
      {children && <span className={`status ${wrong ? 'status-wrong' : 'status-waiting'}`}>{children}</span>}
    </li>
  )
}

function Layers({ tables }: { tables: LineageNode[] }) {
  return (
    <section aria-labelledby="layers-title">
      <div className="section-head">
        <h2 id="layers-title">Dữ liệu đi qua ba tầng</h2>
      </div>
      <dl className="lineage-layers">
        {Object.entries(LAYERS).map(([schema, { label, note }]) => (
          <div key={schema}>
            <dt>{label}</dt>
            <dd>{note}</dd>
            <dd>
              {tables.filter((table) => table.layer === schema).length} bảng, nằm trong schema <code>{schema}</code>
            </dd>
          </div>
        ))}
      </dl>
      <details className="more">
        <summary>Xem mọi bảng dạng danh sách</summary>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Bảng</th>
                <th>Nội dung</th>
                <th>Lấy dữ liệu từ</th>
                <th>Tình trạng</th>
              </tr>
            </thead>
            <tbody>
              {tables.map((table) => (
                <tr key={table.name}>
                  <th scope="row">
                    <Link to={`/lineage?table=${table.name}`}>{table.name}</Link>
                  </th>
                  <td>{table.description || LAYERS[table.layer]?.note}</td>
                  <td>{table.depends_on.join(', ') || 'File nguồn'}</td>
                  <td>{tableState(table) ?? 'Không có dấu hiệu lỗi'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  )
}

/** Tên bảng dài chỉ được xuống dòng sau dấu chấm hoặc dấu gạch dưới. */
const breakable = (name: string) =>
  name.split(/(?<=[._])/).map((part, index) => (
    <span key={index}>
      {part}
      <wbr />
    </span>
  ))
