import { expect, it } from 'vitest'
import { points } from '../../bench/data'

it('generates the shared dense dataset from the documented formula', () => {
  const { x, y } = points(2, 10)
  expect(x).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
  expect(y[8]).toBeCloseTo(Math.sin(0.008) + 0.1 + 2, 12)
})
