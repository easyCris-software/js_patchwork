import { describe, expect, it } from 'vitest'
import { area } from '../src/design'
import { checkFree, freeSlots, placeChildren, trackSizes, type Placement } from '../src/placement'
import type { LayoutSpec } from '../src/types'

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

// ---- Layout picker, Task 3: `layout.free`, the design slots whose guides stay in their own cell (spec §7).
describe('free slots', () => {
  it('reads the isolated slots of a design, vacancies included, without changing the input', () => {
    expect(freeSlots({})).toEqual(new Set())
    expect(freeSlots({ design: 'AABB\n#CC#', free: [2] })).toEqual(new Set([2]))
    const free = Object.freeze([3, 0])
    expect(freeSlots({ design: 'AB\nCD', free: free as number[] })).toEqual(new Set([0, 3]))
    expect(free).toEqual([3, 0])
    expect(freeSlots({ design: 'AB', free: [] })).toEqual(new Set())
    expect(freeSlots({ design: [area(1, 1), area(1, 2)], free: [1] })).toEqual(new Set([1]))
  })
  it.each([
    ['no design', { free: [0] }, { why: 'free needs a design' }],
    ['a slot past the design', { design: 'AB', free: [2] }, { at: 0, why: 'expected a slot index from 0 to 1' }],
    ['a negative slot', { design: 'AB', free: [-1] }, { at: 0, why: 'expected a slot index from 0 to 1' }],
    ['a repeated slot', { design: 'AB', free: [0, 0] }, { at: 1, why: 'slot 0 is listed twice' }],
    ['a fractional slot', { design: 'AB', free: [0.5] }, { at: 0, why: 'expected a slot index from 0 to 1' }],
    ['a string slot', { design: 'AB', free: ['1'] }, { at: 0, why: 'expected a slot index from 0 to 1' }],
    ['a number for the list', { design: 'AB', free: 1 }, { why: 'expected an array of design slot indices' }],
  ])('refuses %s', (_label, layout, problem) => {
    expect(checkFree(layout as LayoutSpec)).toEqual(problem)
    expect(() => freeSlots(layout as LayoutSpec)).toThrow(expect.objectContaining({ code: 'invalid-area', message: `layout.free${'at' in problem ? `[${problem.at}]` : ''}: ${problem.why}` }))
  })
  it('accepts a layout without free, and a design without it, as nothing isolated', () => {
    expect(checkFree({ ncol: 2 })).toBeUndefined()
    expect(checkFree({ design: 'AB' })).toBeUndefined()
  })
})
