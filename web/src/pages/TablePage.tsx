import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { api, unwrap, type TableInfo } from '../api/client'
import { guardState, testLabels, typeLabels, useTables } from '../catalog/catalog'
import { TableStack } from '../catalog/TableStack'
import { Empty, QueryState } from '../components/QueryState'
import { SqlBlock } from '../components/SqlBlock'
import { TableName } from '../components/TableName'
import { formatExpected, formatNumber, ruleLabels } from '../lib/labels'
import { isCompared, measuredWords } from '../quality/words'
import './TablePage.css'

export default function TablePage() {
  const name = useParams().name!
  const query = useTables()
  const table = query.data?.find((item) => item.name === name)
  if (table) return <TableView table={table} />
  return (
    <div className="sky page-alone">
      <div className="wrap">
        <h1>
          <TableName name={name} />
        </h1>
        <QueryState query={query}>
          {() => (
            <Empty>
              Không có bảng nào tên như vậy. <Link to="/tables">Xem mọi bảng</Link>
            </Empty>
          )}
        </QueryState>
      </div>
    </div>
  )
}

function TableView({ table }: { table: TableInfo }) {
  // Đường đi và câu SQL lấy ở API của trang Đường đi. Tải lỗi thì chỉ thiếu hai phần đó.
  const { data: lineage } = useQuery({ queryKey: ['lineage'], queryFn: () => unwrap(api.GET('/api/lineage')) })
  const node = lineage?.nodes.find((item) => item.name === table.name)
  const readers = lineage?.edges.filter((edge) => edge.source === table.name).map((edge) => edge.target)
  const guard = guardState(table)

  return (
    <>
      <div className="sky">
        <div className="wrap table-head">
          <div>
            <h1>
              <TableName name={table.name} />
            </h1>
            <p className="lead">{table.description}</p>
            <p className="table-facts">
              <b>{table.rows === null ? 'Chưa dựng lần nào' : `${formatNumber(table.rows)} dòng`}</b>
              <b>{table.columns.length} cột</b>
              <span className={`status ${guard.look}`}>{guard.words}</span>
            </p>
          </div>
          <div className="table-flow">
            <Neighbours title="Lấy dữ liệu từ" names={node?.depends_on} none="File nguồn gửi mỗi ngày" />
            <TableStack table={table} />
            <Neighbours title="Đi tiếp tới" names={readers} none="Người làm báo cáo đọc trực tiếp" />
          </div>
        </div>
      </div>
      <div className="sheet">
        <div className="wrap">
          <Columns table={table} />
          <Guards table={table} />
          {node?.sql && (
            <section aria-labelledby="table-sql">
              <div className="section-head">
                <h2 id="table-sql">Câu SQL tạo ra bảng này</h2>
                <p className="note">Đây là model dbt, viết sẵn trong mã nguồn và chạy lại mỗi khi có file mới.</p>
              </div>
              <div className="message">
                <SqlBlock sql={node.sql} />
              </div>
            </section>
          )}
        </div>
      </div>
    </>
  )
}

function Neighbours({ title, names, none }: { title: string; names: string[] | undefined; none: string }) {
  if (!names) return <div />
  return (
    <div className="neighbours">
      <h2>{title}</h2>
      {names.length === 0 ? (
        <p>{none}</p>
      ) : (
        <ul>
          {names.map((name) => (
            <li key={name}>
              <Link to={`/tables/${name}`}>
                <TableName name={name} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Columns({ table }: { table: TableInfo }) {
  const tested = table.columns.some((column) => column.tests.length > 0)
  return (
    <section aria-labelledby="columns-title">
      <div className="section-head table-section">
        <h2 id="columns-title">Các cột</h2>
        <Link to={`/lineage?table=${table.name}`}>Xem bảng này trên sơ đồ đường đi</Link>
      </div>
      <div className="table-wrap">
        <table className="columns">
          <thead>
            <tr>
              <th>Tên cột</th>
              <th>Kiểu</th>
              <th>Nghĩa</th>
              {tested && <th>dbt test canh</th>}
            </tr>
          </thead>
          <tbody>
            {table.columns.map(({ name, type, description, tests }) => (
              <tr key={name}>
                <th scope="row">
                  <code>{name}</code>
                </th>
                <td>
                  {type === null ? (
                    <Wrong>File mới nhất không có cột này</Wrong>
                  ) : (
                    <>
                      {typeLabels[type] ?? 'kiểu'} <code>{type}</code>
                    </>
                  )}
                </td>
                <td>{description || <Wrong>Cột lạ, chưa ai mô tả</Wrong>}</td>
                {tested && <td className="tests">{tests.map((test) => testLabels[test] ?? test).join(', ')}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

const Wrong = ({ children }: { children: ReactNode }) => <span className="status status-wrong">{children}</span>

function Guards({ table }: { table: TableInfo }) {
  return (
    <section aria-labelledby="guards-title">
      <div className="section-head table-section">
        <h2 id="guards-title">Luật đang canh bảng này</h2>
        {table.checks.length > 0 && <Link to="/quality">Xem kết quả từng ngày</Link>}
      </div>
      {table.checks.length === 0 ? (
        <p className="note">
          Bảng này được tính ra từ các bảng khác. Các luật đặt ở bảng trước nó, để lỗi lộ ra ngay từ chỗ mới xuất hiện.
        </p>
      ) : (
        <ul className="guards">
          {table.checks.map((check) => (
            <li key={check.check_name}>
              <b>{ruleLabels[check.check_name] ?? check.check_name}</b>
              <span>
                {measuredWords(check.check_name, check.observed_value)}
                {check.expected && isCompared(check.check_name) && `, cần ${formatExpected(check.expected)}`}
              </span>
              <span className={`status ${check.passed ? '' : 'status-wrong'}`}>{check.passed ? 'Đạt' : 'Không đạt'}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
