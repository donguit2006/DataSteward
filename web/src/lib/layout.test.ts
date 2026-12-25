import { expect, it } from 'vitest'
import { inFlowOrder, layoutByDepth, relatedTables } from './layout'

it('đặt bảng sau mọi bảng mà nó phụ thuộc', () => {
  const positions = layoutByDepth([
    { name: 'mart', depends_on: ['raw_a', 'staging'] },
    { name: 'staging', depends_on: ['raw_b'] },
    { name: 'raw_a', depends_on: [] },
    { name: 'raw_b', depends_on: [] },
  ])
  expect(Object.fromEntries(positions)).toEqual({
    mart: { column: 2, row: 0 },
    staging: { column: 1, row: 0 },
    raw_a: { column: 0, row: 0 },
    raw_b: { column: 0, row: 1 },
  })
})

const tables = [
  { name: 'mart', depends_on: ['staging_a', 'staging_b'] },
  { name: 'staging_b', depends_on: ['raw_b'] },
  { name: 'staging_a', depends_on: ['raw_a'] },
  { name: 'raw_b', depends_on: [] },
  { name: 'raw_a', depends_on: [] },
]

it('xếp bảng nguồn trước, báo cáo sau', () => {
  expect(inFlowOrder(tables).map((table) => table.name)).toEqual(['raw_b', 'raw_a', 'staging_b', 'staging_a', 'mart'])
})

it('tìm mọi bảng đứng trước và đứng sau, bỏ nhánh không liên quan', () => {
  expect(relatedTables(tables, 'staging_a')).toEqual(new Set(['staging_a', 'raw_a', 'mart']))
  expect(relatedTables(tables, 'mart').size).toBe(5)
})
