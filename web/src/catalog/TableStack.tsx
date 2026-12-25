import type { TableInfo } from '../api/client'
import { Block } from '../blocks/Blocks'
import { iso } from '../blocks/iso'
import './TableStack.css'

const [HALF] = iso(1, 0, 0)

/** Một bảng là một chồng khối, mỗi khối là một cột. `found`: chỉ các cột này sáng, phần còn lại mờ đi. */
export function TableStack({ table, found }: { table: TableInfo; found?: string[] }) {
  const height = table.columns.length
  const failing = table.checks.some((check) => !check.passed)
  return (
    <svg
      className="table-stack"
      viewBox={`${-HALF - 0.1} ${-height - 0.1} ${2 * HALF + 0.2} ${height + 1.2}`}
      style={{ aspectRatio: (2 * HALF + 0.2) / (height + 1.2) }}
      aria-hidden="true"
    >
      {table.columns.map((column, level) => (
        <Block
          key={column.name}
          at={[0, level, 0]}
          className={`${failing ? 'block-wrong' : ''} ${found && !found.includes(column.name) ? 'stack-dim' : ''}`}
        />
      ))}
    </svg>
  )
}
