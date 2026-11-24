// Guides plan, M1 gate fixes (reviewers A and B, 2026-11-24): each test reproduces a finding first.
import { describe, expect, it } from 'vitest'
import { barIdentity } from '../src/guides'
import { compose, plot, wrap, type Figure } from '../src/index'

describe('M1 gate: large data', () => {
  it('computes the identity of a bar over 300k values without a stack overflow', () => {
    const n = 300_000
    const color = Float64Array.from({ length: n }, (_, i) => i % 97)
    const trace = { type: 'scattergl', mode: 'markers', x: color, y: color, marker: { color, showscale: true } }
    expect(() => barIdentity(trace, 'marker')).not.toThrow()
    expect(JSON.parse(barIdentity(trace, 'marker')!)).toContainEqual([0, 96, null])
    const z = Array.from({ length: 600 }, (_, r) => Array.from({ length: 600 }, (_, c) => r + c))
    expect(JSON.parse(barIdentity({ type: 'heatmap', z }, '')!)).toContainEqual([0, 1198, null])
  })
  it('composes a collect scope of two large coloured traces', () => {
    const big = (): Figure => {
      const v = Float64Array.from({ length: 200_000 }, (_, i) => i % 50)
      return { data: [{ type: 'scattergl', mode: 'markers', x: v, y: v, marker: { color: v, showscale: true } }] }
    }
    expect(() => compose(wrap([plot(big()), plot(big())], { guides: 'collect' }), { width: 960, height: 640 })).not.toThrow()
  })
})
