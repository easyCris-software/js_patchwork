// Guides plan, M1 gate fixes (reviewers A and B, 2026-11-24): each test reproduces a finding first.
import { describe, expect, it } from 'vitest'
import { barIdentity } from '../src/guides'
import { compose, plot, wrap, type Figure } from '../src/index'

describe('M1 gate: bars that look different never merge', () => {
  const z = [[1, 2], [3, 4]], scale = [[0, '#132B43'], [1, '#56B1F7']]
  const id = (trace: Record<string, unknown>, host: '' | 'marker' = '') => barIdentity(trace, host)
  it('keeps a banded contour bar apart from a gradient heatmap bar with the same scale and range', () => {
    expect(id({ type: 'heatmap', z, colorscale: scale })).not.toBe(id({ type: 'contour', z, colorscale: scale }))
  })
  it('keeps contours with different levels or colouring apart', () => {
    const contour = (extra: Record<string, unknown>) => id({ type: 'contour', z, ...extra })
    expect(contour({ contours: { size: 0.5 } })).not.toBe(contour({ contours: { size: 1 } }))
    expect(contour({ ncontours: 5 })).not.toBe(contour({ ncontours: 10 }))
    expect(contour({ contours: { coloring: 'lines' } })).not.toBe(contour({}))
  })
  it('keeps bars with different tick fonts, padding, outline or background apart', () => {
    const bar = (colorbar: Record<string, unknown>) => id({ type: 'scatter', mode: 'markers', x: [1, 2], y: [1, 2], marker: { color: [1, 2], colorbar } }, 'marker')
    for (const style of [{ tickfont: { size: 20 } }, { xpad: 30 }, { outlinewidth: 3 }, { bgcolor: 'red' }, { ticklen: 9 }]) {
      expect(bar(style), JSON.stringify(style)).not.toBe(bar({}))
    }
  })
  it('still merges gradient bars that draw the same guide from different trace types', () => {
    const marker = { color: [1, 4], colorscale: scale, colorbar: { title: { text: 'v' } } }
    expect(id({ type: 'scatter', mode: 'markers', x: [1, 2], y: [1, 2], marker }, 'marker')).toBe(id({ type: 'bar', x: [1, 2], y: [1, 2], marker }, 'marker'))
  })
  it('collects a heatmap and a contour of the same scale as two bars', () => {
    const out = compose(wrap([plot({ data: [{ type: 'heatmap', z, colorscale: scale }] }), plot({ data: [{ type: 'contour', z, colorscale: scale }] })], { guides: 'collect' }), { width: 960, height: 640 })
    expect(out.data.filter(t => t.showscale !== false)).toHaveLength(2)
  })
})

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
