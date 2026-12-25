import { expect, it } from 'vitest'
import { roundStep } from './scale'

it.each([
  [514, 4, 200], // vạch 0, 200, 400, 600
  [960, 4, 250],
  [12_547_008, 4, 5_000_000],
  [4, 4, 1],
  [0, 4, 1],
])('chia %d thành %d phần thì mỗi phần là %d', (most, parts, step) => {
  expect(roundStep(most, parts)).toBe(step)
})
