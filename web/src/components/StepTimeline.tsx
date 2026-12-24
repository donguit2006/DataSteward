import type { Step } from '../api/client'
import { formatNumber, formatTime, toolLabels } from '../lib/labels'
import { SqlBlock } from './SqlBlock'

export function StepTimeline({ steps, running }: { steps: Step[]; running: boolean }) {
  return (
    <ol className="timeline">
      {steps.map((step) => (
        <StepItem key={step.step_no} step={step} />
      ))}
      {running && (
        <li className="step step-pending" role="status">
          <span className="step-number" aria-hidden="true">
            …
          </span>
          <p>Agent đang suy nghĩ bước {steps.length + 1}</p>
        </li>
      )}
    </ol>
  )
}

function StepItem({ step }: { step: Step }) {
  return (
    <li id={`step-${step.step_no}`} className={step.error ? 'step step-error' : 'step'}>
      <span className="step-number">{step.step_no}</span>
      <div className="step-body">
        <header>
          <strong>{toolLabels[step.tool_name] ?? step.tool_name}</strong>
          <code>{step.tool_name}</code>
          {step.duration_ms !== null && <span className="muted">{formatNumber(step.duration_ms)} ms</span>}
        </header>
        {step.hypothesis && <p className="hypothesis">Giả thuyết: {step.hypothesis}</p>}
        <StepArguments step={step} />
        {step.error ? (
          <p className="step-message">✕ {step.error}</p>
        ) : (
          step.tool_name !== 'submit_conclusion' && <StepResult result={step.tool_result ?? {}} />
        )}
      </div>
    </li>
  )
}

function StepArguments({ step }: { step: Step }) {
  if (typeof step.tool_args.query === 'string') return <SqlBlock sql={step.tool_args.query} />
  if (step.tool_name === 'submit_conclusion') return null
  return (
    <p className="arguments">
      {Object.entries(step.tool_args).map(([name, value]) => (
        <span key={name}>
          {name}: <code>{cellText(value)}</code>
        </span>
      ))}
    </p>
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
    const suffix = result.truncated ? ' (còn nữa, chỉ lấy 100 dòng đầu)' : ''
    return (
      <details open={rows.length <= 10}>
        <summary>
          {rows.length} dòng{suffix}
        </summary>
        <ResultTable columns={result.columns as string[]} rows={rows} />
      </details>
    )
  }
  if (Array.isArray(result.loads)) {
    // Mới nhất lên trước: đó là ngày xảy ra sự cố, còn các ngày trước chỉ để so sánh.
    const loads = [...(result.loads as Record<string, unknown>[])].reverse()
    // Cột lý do lỗi thường trống, chỉ hiện khi có lần nạp bị lỗi.
    const columns = LOAD_COLUMNS.filter((column) => loads.some((load) => (load[column] ?? null) !== null))
    const cell = (load: Record<string, unknown>, column: string) =>
      column === 'loaded_at' ? formatTime(String(load[column])) : load[column]
    return (
      <details open={loads.length <= 10}>
        <summary>{loads.length} lần nạp</summary>
        <ResultTable columns={columns} rows={loads.map((load) => columns.map((column) => cell(load, column)))} />
      </details>
    )
  }
  if (Array.isArray(result.added) && Array.isArray(result.removed) && Array.isArray(result.type_changed)) {
    return <SchemaDiff {...(result as SchemaChanges)} />
  }
  if (typeof result.sql === 'string') {
    return (
      <details>
        <summary>SQL của {String(result.model)}</summary>
        <SqlBlock sql={result.sql} />
      </details>
    )
  }
  return (
    <details>
      <summary>Kết quả</summary>
      <pre className="json">{JSON.stringify(result, null, 2)}</pre>
    </details>
  )
}

type SchemaChanges = {
  added: string[]
  removed: string[]
  type_changed: { column: string; from: string; to: string }[]
}

function SchemaDiff({ added, removed, type_changed }: SchemaChanges) {
  const changes = [
    { label: 'Cột mới', columns: added },
    { label: 'Cột bị mất', columns: removed },
    { label: 'Đổi kiểu', columns: type_changed.map(({ column, from, to }) => `${column} (${from} → ${to})`) },
  ].filter((change) => change.columns.length > 0)
  if (changes.length === 0) return <p>Cột và kiểu dữ liệu giống lần nạp trước.</p>
  return (
    <p className="arguments">
      {changes.map(({ label, columns }) => (
        <span key={label}>
          {label}: <code>{columns.join(', ')}</code>
        </span>
      ))}
    </p>
  )
}

function ResultTable({ columns, rows }: { columns: string[]; rows: unknown[][] }) {
  return (
    <div className="table-scroll">
      <table className="compact">
        <thead>
          <tr>
            {columns.map((column, index) => (
              <th key={index}>{column}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index}>
              {row.map((cell, cellIndex) => (
                <td key={cellIndex}>{cellText(cell)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function cellText(value: unknown): string {
  if (value === null || value === undefined) return 'NULL'
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}
