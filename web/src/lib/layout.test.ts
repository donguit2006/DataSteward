import { expect, it } from 'vitest'
import { layoutByDepth } from './layout'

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
