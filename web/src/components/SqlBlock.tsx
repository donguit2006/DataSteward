import { tokenizeSql } from '../lib/sql'

export function SqlBlock({ sql }: { sql: string }) {
  return (
    <pre className="sql">
      <code>
        {tokenizeSql(sql).map((token, index) => (
          <span key={index} className={`sql-${token.kind}`}>
            {token.text}
          </span>
        ))}
      </code>
    </pre>
  )
}
