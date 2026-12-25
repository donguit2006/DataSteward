import { expect, it } from 'vitest'
import { tokenizeSql } from './sql'

it('tô đúng loại và không làm mất ký tự nào', () => {
  const sql = "SELECT total_amount, 'from ''x''' FROM raw.orders WHERE n > 1.5 -- select"
  const tokens = tokenizeSql(sql)
  expect(tokens.map((token) => token.text).join('')).toBe(sql)
  const ofKind = (kind: string) => tokens.filter((t) => t.kind === kind).map((t) => t.text)
  expect(ofKind('keyword')).toEqual(['SELECT', 'FROM', 'WHERE'])
  expect(ofKind('string')).toEqual(["'from ''x'''"])
  expect(ofKind('number')).toEqual(['1.5'])
  expect(ofKind('comment')).toEqual(['-- select'])
})

it('khối cấu hình của dbt có chuỗi lồng nhau thì phần SQL sau đó vẫn tô đúng', () => {
  const sql = "{{ config(pre_hook='{{ delete_range() }}', indexes=[{'columns': ['day']}]) }}\nselect 'x' from t"
  const tokens = tokenizeSql(sql)
  expect(tokens.map((token) => token.text).join('')).toBe(sql)
  expect(tokens[0].text).toBe("{{ config(pre_hook='{{ delete_range() }}', indexes=[{'columns': ['day']}]) }}")
  expect(tokens.filter((token) => token.kind === 'string').map((token) => token.text)).toEqual(["'x'"])
  expect(tokens.filter((token) => token.kind === 'keyword').map((token) => token.text)).toEqual(['select', 'from'])
})
