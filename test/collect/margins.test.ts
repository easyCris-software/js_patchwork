// Sizing the left and right margins together from measured outer-label requests (auto-margins plan, Task 3).
import { describe, expect, it } from 'vitest'
import { sizeMargins, type MarginRequest } from '../../src/collect/margins'

const W = 960, floors = { l: 60, r: 20 }
const size = (requests: MarginRequest[], set: { l?: number; r?: number } = {}, width = W) => sizeMargins(requests, { width, set, floors })
const left = (id: string, need: number, inset = 0): MarginRequest => ({ id, side: 'left', need, inset })
const right = (id: string, need: number, inset = 0): MarginRequest => ({ id, side: 'right', need, inset })
/** The room each request has at the returned margins: its margin plus its inset share of the final plotting width. */
const residuals = (requests: MarginRequest[], out: { l: number; r: number }, width = W) =>
  requests.map(q => (q.side === 'left' ? out.l : out.r) + q.inset * (width - out.l - out.r) - q.need)

describe('sizeMargins: independent oracles at W = 960, floors 60/20', () => {
  it('a flush need sets its side; a small one leaves the floor', () => {
    expect(size([left('a', 210)])).toEqual({ l: 210, r: 20, capped: [] })
    expect(size([left('a', 40)])).toEqual({ l: 60, r: 20, capped: [] })
  })
  it('one inset side against a fixed opposite margin', () => {
    const out = size([left('a', 210, 0.1)], { r: 20 })
    expect(out).toEqual({ l: 129, r: 20, capped: [] })
    expect(Math.min(...residuals([left('a', 210, 0.1)], out))).toBeGreaterThanOrEqual(0)
  })
  it('two inset sides are solved together, in either order: 143 each, where one at a time gives 129 and 133 and clips both', () => {
    const requests = [left('a', 210, 0.1), right('b', 210, 0.1)]
    for (const order of [requests, [...requests].reverse()]) {
      const out = size(order)
      expect(out).toEqual({ l: 143, r: 143, capped: [] })
      for (const v of residuals(order, out)) expect(v).toBeGreaterThanOrEqual(0)
    }
    expect(Math.max(...residuals(requests, { l: 129, r: 133 }))).toBeLessThan(0) // the one-sided answers both clip
  })
  it('no requests (unknown edges and number guesses never make one) keep the floors', () => {
    expect(size([])).toEqual({ l: 60, r: 20, capped: [] })
  })
})

describe('sizeMargins: limits, fixed sides and the cap', () => {
  it('caps a side at a third of the width, naming the contributors and both the applied and the requested room', () => {
    const out = size([left('a', 500), left('b', 100)])
    expect(out.l).toBe(320)
    expect(out.capped).toEqual([{ side: 'left', applied: 320, requested: 500, panels: ['a'] }])
  })
  it('the floor wins over a fractional cap below it (W = 150)', () => {
    const out = size([left('a', 100)], {}, 150)
    expect(out.l).toBe(60)
    expect(out.capped).toEqual([{ side: 'left', applied: 60, requested: 100, panels: ['a'] }])
  })
  it('a side the caller set is kept, 0 and values below the floor included, and never warns', () => {
    expect(size([left('a', 300)], { l: 0 })).toEqual({ l: 0, r: 20, capped: [] })
    expect(size([left('a', 300), right('b', 90)], { l: 12 })).toEqual({ l: 12, r: 90, capped: [] })
    // An invalid caller value is left for compose to refuse as before.
    expect(size([left('a', 300)], { l: -5 }).l).toBe(-5)
  })
  it('growth keeps the plotting space a fixed opposite margin leaves (a drawable baseline stays drawable)', () => {
    // Fixed right 700: the floors leave 200 px to plot; the left may not take it.
    const out = size([left('a', 260)], { r: 700 })
    expect(out.l).toBe(60)
    expect(out.capped).toEqual([{ side: 'left', applied: 60, requested: 260, panels: ['a'] }])
  })
  it('both sides at their caps warn once each', () => {
    const out = size([left('a', 600), left('c', 700), right('b', 500)])
    expect(out).toMatchObject({ l: 320, r: 320 })
    expect(out.capped).toEqual([
      { side: 'left', applied: 320, requested: 700, panels: ['a', 'c'] },
      { side: 'right', applied: 320, requested: 500, panels: ['b'] },
    ])
  })
  it('an inset of 1 or more is no request a margin can meet', () => {
    expect(size([left('a', 210, 1)])).toEqual({ l: 60, r: 20, capped: [] })
  })
})
