import { expect, it } from 'vitest'
import { areaRect, FULL_RECT, resolveGap } from '../src/geometry'
import type { Rect } from '../src/types'

const near = (r: Rect, e: Rect) => (['x0', 'x1', 'y0', 'y1'] as const).forEach(k => expect(r[k]).toBeCloseTo(e[k], 10))
const even2 = { widths: [1, 1], heights: [1, 1] }
it('splits a 2x2 grid around the gaps, rows top-down', () => {
  near(areaRect({ t: 1, l: 1, b: 1, r: 1 }, even2, FULL_RECT, { x: 0.1, y: 0.1 }), { x0: 0, x1: 0.45, y0: 0.55, y1: 1 })
  near(areaRect({ t: 2, l: 2, b: 2, r: 2 }, even2, FULL_RECT, { x: 0.1, y: 0.1 }), { x0: 0.55, x1: 1, y0: 0, y1: 0.45 })
})
it('applies relative widths', () => {
  const tracks = { widths: [2, 1], heights: [1] }
  near(areaRect({ t: 1, l: 1, b: 1, r: 1 }, tracks, FULL_RECT, { x: 0, y: 0 }), { x0: 0, x1: 2 / 3, y0: 0, y1: 1 })
})
it('keeps the proportions when finite track weights overflow their sum', () => {
  const huge = Number.MAX_VALUE
  const tracks = { widths: [huge, huge], heights: [huge, huge] }
  near(areaRect({ t: 1, l: 2, b: 2, r: 2 }, tracks, FULL_RECT, { x: 0, y: 0 }), { x0: 0.5, x1: 1, y0: 0, y1: 1 })
})

it('lets a spanning area include the gap it crosses', () => {
  near(areaRect({ t: 1, l: 1, b: 1, r: 2 }, even2, FULL_RECT, { x: 0.1, y: 0.1 }), { x0: 0, x1: 1, y0: 0.55, y1: 1 })
})
it('keeps nested gaps at the figure-wide size', () => {
  const inner = { x0: 0.2, x1: 0.6, y0: 0, y1: 1 }
  near(areaRect({ t: 1, l: 2, b: 1, r: 2 }, { widths: [1, 1], heights: [1] }, inner, { x: 0.1, y: 0 }), { x0: 0.45, x1: 0.6, y0: 0, y1: 1 })
})
it('caps only omitted gaps, per container', () => {
  const none = { x: false, y: false }
  expect(resolveGap({ x: 0.08, y: 0.1 }, none, FULL_RECT, 2, 2)).toEqual({ x: 0.08, y: 0.1 })
  const narrow = { x0: 0.2, x1: 0.3, y0: 0, y1: 1 }
  expect(resolveGap({ x: 0.08, y: 0.1 }, none, narrow, 2, 1).x).toBeCloseTo(0.05)
  expect(resolveGap({ x: 0.08, y: 0.1 }, none, FULL_RECT, 20, 1).x).toBeCloseTo(0.5 / 19)
  expect(resolveGap({ x: 0.08, y: 0.1 }, { x: true, y: false }, narrow, 2, 1).x).toBe(0.08)
  expect(resolveGap({ x: 0.08, y: 0.1 }, none, FULL_RECT, 1, 1)).toEqual({ x: 0.08, y: 0.1 })
})
it('refuses gaps that leave no room', () => {
  expect(() => areaRect({ t: 1, l: 1, b: 1, r: 1 }, { widths: [1, 1, 1], heights: [1] }, FULL_RECT, { x: 0.6, y: 0 }))
    .toThrow(expect.objectContaining({ code: 'invalid-size' }))
})
it('refuses gaps that are negative or not finite', () => {
  for (const bad of [-0.1, NaN, Infinity]) {
    expect(() => resolveGap({ x: bad, y: 0.1 }, { x: true, y: false }, FULL_RECT, 2, 1))
      .toThrow(expect.objectContaining({ code: 'invalid-size' }))
  }
})
