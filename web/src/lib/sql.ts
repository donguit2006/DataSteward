type SqlToken = { kind: 'keyword' | 'string' | 'number' | 'comment' | 'text'; text: string }

const KEYWORDS =
  'select|from|where|with|as|join|left|right|inner|full|cross|lateral|on|using|group|order|by|having|limit|offset|' +
  'union|all|distinct|and|or|not|in|is|null|exists|between|like|ilike|case|when|then|else|end|filter|over|partition|' +
  'asc|desc|cast|interval|date|true|false'

// Khối {{ … }} của dbt có thể chứa chuỗi mà bên trong lại có {{ … }}, nên phải coi mỗi chuỗi là một mảnh.
const PATTERN = new RegExp(
  `(?<comment>--[^\\n]*|/\\*[\\s\\S]*?\\*/|\\{[{%#](?:'[^']*'|[\\s\\S])*?[}%#]\\})` +
    `|(?<string>'(?:[^']|'')*')` +
    `|(?<number>\\b\\d+(?:\\.\\d+)?\\b)` +
    `|(?<keyword>\\b(?:${KEYWORDS})\\b)`,
  'gi',
)

/** Tách câu SQL để tô màu. Chỉ phục vụ hiển thị nên không cần phân tích cú pháp đầy đủ. */
export function tokenizeSql(sql: string): SqlToken[] {
  const tokens: SqlToken[] = []
  let position = 0
  for (const match of sql.matchAll(PATTERN)) {
    if (match.index > position) tokens.push({ kind: 'text', text: sql.slice(position, match.index) })
    const [kind] = Object.entries(match.groups!).find(([, text]) => text !== undefined)!
    tokens.push({ kind: kind as SqlToken['kind'], text: match[0] })
    position = match.index + match[0].length
  }
  if (position < sql.length) tokens.push({ kind: 'text', text: sql.slice(position) })
  return tokens
}
