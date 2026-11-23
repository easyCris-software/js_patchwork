import { expect, it } from 'vitest'
import { area } from '../src/design'
import { placeChildren, trackSizes, type Placement } from '../src/placement'

const cells = (p: Placement) => p.areas.map(a => [a.t, a.l])
it('fills a square-ish grid by row', () => {
  const p = placeChildren({}, 4)
  expect([p.nrow, p.ncol]).toEqual([2, 2]); expect(cells(p)).toEqual([[1, 1], [1, 2], [2, 1], [2, 2]])
})
it('puts three plots in one row', () => expect(cells(placeChildren({}, 3))).toEqual([[1, 1], [1, 2], [1, 3]]))
it('fills by column when byrow is false', () => {
  const p = placeChildren({ nrow: 3, byrow: false }, 4)
  expect([p.nrow, p.ncol]).toEqual([3, 2]); expect(cells(p)).toEqual([[1, 1], [2, 1], [3, 1], [1, 2]])
})
it('lets widths and heights imply the grid', () => {
  expect(placeChildren({ widths: [2, 1] }, 4).ncol).toBe(2)
  expect(placeChildren({ heights: [1, 1, 1] }, 3).nrow).toBe(3)
})
it('uses a design and reports dropped children', () => {
  const p = placeChildren({ design: 'AB' }, 3)
  expect(p.dropped).toBe(1); expect(p.areas).toHaveLength(2); expect([p.nrow, p.ncol]).toEqual([1, 2])
})
it('uses an Area[] design as given, sizing the grid from it', () => {
  const p = placeChildren({ design: [area(1, 1, 2, 1), area(1, 2)] }, 2)
  expect([p.nrow, p.ncol]).toEqual([2, 2]); expect(p.areas[0]).toEqual({ t: 1, l: 1, b: 2, r: 1 })
})
it('validates every raw area before measuring the grid, including unplaced areas', () => {
  const box = { t: 1, l: 1, b: 2, r: 2 }
  for (const bad of [{ ...box, t: 0 }, { ...box, l: 3 }, { ...box, b: NaN },
    { ...box, r: Infinity }, { ...box, b: 1.5 }]) {
    expect(() => placeChildren({ design: [box, bad] }, 1)).toThrow(expect.objectContaining({ code: 'invalid-area' }))
  }
  for (const bad of [null, [null], [{ t: 1, l: 1 }]]) {
    // @ts-expect-error These can arrive as JSON from untyped consumers.
    expect(() => placeChildren({ design: bad }, 1)).toThrow(expect.objectContaining({ code: 'invalid-area' }))
  }
})

it('recycles track sizes and rejects non-positive ones', () => {
  expect(trackSizes([2, 1], 3)).toEqual([2, 1, 2]); expect(trackSizes(undefined, 2)).toEqual([1, 1])
  expect(() => trackSizes([0], 1)).toThrow(expect.objectContaining({ code: 'invalid-size' }))
})
it('rejects non-finite track weights', () => {
  for (const bad of [NaN, Infinity, -1]) {
    expect(() => trackSizes([1, bad], 2)).toThrow(expect.objectContaining({ code: 'invalid-size' }))
  }
})
