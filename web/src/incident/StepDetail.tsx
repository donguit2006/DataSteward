import type { ReactNode } from 'react'
import type { Step } from '../api/client'
import { SqlBlock } from '../components/SqlBlock'
import { formatNumber, formatTime, toolLabels } from '../lib/labels'
import type { SchemaChanges } from './checks'

/** Một bước của agent: nghi ngờ gì, gọi công cụ nào, nhận lại gì. */
export function StepDetail({ step }: { step: Step }) {
  const tool = toolLabels[step.tool_name] ?? step.tool_name
  return (
    <>
      <p className="step-count">Bước {step.step_no}</p>
      <h3>{step.hypothesis ?? tool}</h3>
      <p className="step-tool">
        {tool} bằng <code>{step.tool_name}</code>
        {step.duration_ms !== null && `, chạy ${formatNumber(step.duration_ms)} ms`}
      </p>
      <StepArguments step={step} />
      {step.error ? (
        <p className="step-error">Bị trả lại: {step.error}</p>
      ) : (
        step.tool_name !== 'submit_conclusion' && <StepResult result={step.tool_result ?? {}} />
      )}
    </>
  )
}

function StepArguments({ step }: { step: Step }) {
  if (typeof step.tool_args.query === 'string') return <SqlBlock sql={step.tool_args.query} />
  const given = Object.entries(step.tool_args).filter(([, value]) => value !== null)
  if (step.tool_name === 'submit_conclusion' || given.length === 0) return null
  return <Facts facts={given.map(([name, value]) => [name, cellText(value)])} />
}

/** Vài cặp tên và giá trị, giá trị luôn là mã. */
function Facts({ facts }: { facts: [name: string, value: string][] }) {
  return (
    <dl className="step-facts">
      {facts.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>
            <code>{value}</code>
          </dd>
        </div>
      ))}
    </dl>
  )
}

// JSONB xếp khóa theo độ dài tên, nên cột cần xem trước (ngày, số dòng) lại nằm cuối bảng.
const LOAD_COLUMNS = [
  'business_date',
  'table',
  'load_id',
  'row_count',
  'checksum',
  'status',
  'error',
  'file_name',
  'loaded_at',
]

/** Kết quả dạng bảng thì hiện bảng, SQL của model thì tô màu, còn lại hiện JSON. */
function StepResult({ result }: { result: Record<string, unknown> }) {
  if (Array.isArray(result.rows) && Array.isArray(result.columns)) {
    const rows = result.rows as unknown[][]
    return (
      <Fold open={rows.length <= 10} title={`${rows.length} dòng${result.truncated ? ' (còn nữa, chỉ lấy 100 dòng đầu)' : ''}`}>
        <ResultTable columns={result.columns as string[]} rows={rows} />
      </Fold>
    )
  }
  if (Array.isArray(result.loads)) return <Loads loads={result.loads as Load[]} />
  if (Array.isArray(result.added) && Array.isArray(result.removed) && Array.isArray(result.type_changed)) {
    return <SchemaDiff {...(result as SchemaChanges)} />
  }
  if (typeof result.sql === 'string') {
    return (
      <Fold open title={`SQL của ${String(result.model)}`}>
        <SqlBlock sql={result.sql} />
      </Fold>
    )
  }
  return (
    <Fold title="Kết quả">
      <pre>{JSON.stringify(result, null, 2)}</pre>
    </Fold>
  )
}

function Fold({
  title,
  open = false,
  note,
  children,
}: {
  title: string
  open?: boolean
  note?: string | false
  children: ReactNode
}) {
  return (
    <details className="step-result" open={open}>
      <summary>{title}</summary>
      <div className="step-scroll">{children}</div>
      {note && <p className="step-marked">{note}</p>}
    </details>
  )
}

type Load = Record<string, unknown>

function Loads({ loads }: { loads: Load[] }) {
  // Mới nhất lên trước: đó là ngày xảy ra sự cố, còn các ngày trước chỉ để so sánh.
  const newestFirst = loads.toReversed()
  // Cột lý do lỗi thường trống, chỉ hiện khi có lần nạp bị lỗi.
  const columns = LOAD_COLUMNS.filter((column) => loads.some((load) => (load[column] ?? null) !== null))
  // Cùng mã kiểm tra nghĩa là cùng một file, giống nhau tới từng ký tự.
  const sameFile = (load: Load) =>
    load.checksum !== undefined && loads.filter((other) => other.checksum === load.checksum).length > 1
  return (
    <Fold
      open={loads.length <= 10}
      title={`${loads.length} lần nạp`}
      note={loads.some(sameFile) && 'Dòng cam có cùng checksum: cùng một file được nạp hơn một lần.'}
    >
      <ResultTable
        columns={columns}
        rows={newestFirst.map((load) =>
          columns.map((column) => (column === 'loaded_at' ? formatTime(String(load[column])) : load[column])),
        )}
        marked={newestFirst.map(sameFile)}
      />
    </Fold>
  )
}

function SchemaDiff({ added, removed, type_changed }: SchemaChanges) {
  const facts: [string, string][] = [
    ['Cột mới', added.join(', ')],
    ['Cột bị mất', removed.join(', ')],
    ['Đổi kiểu', type_changed.map(({ column, from, to }) => `${column} (${from} → ${to})`).join(', ')],
  ]
  const changes = facts.filter(([, columns]) => columns !== '')
  if (changes.length === 0) return <p>Cột và kiểu dữ liệu giống lần nạp trước.</p>
  return <Facts facts={changes} />
}

function ResultTable({ columns, rows, marked = [] }: { columns: string[]; rows: unknown[][]; marked?: boolean[] }) {
  return (
    <table>
      <thead>
        <tr>
          {columns.map((column, index) => (
            <th key={index}>{column}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => (
          <tr key={index} className={marked[index] ? 'marked' : undefined}>
            {row.map((cell, cellIndex) => (
              <td key={cellIndex} className={typeof cell === 'number' ? 'number-cell' : undefined}>
                {cellText(cell)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function cellText(value: unknown): string {
  if (value === null || value === undefined) return 'NULL'
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}
