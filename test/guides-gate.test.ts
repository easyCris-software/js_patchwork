// Guides plan, M1 gate fixes (reviewers A and B, 2026-11-24): each test reproduces a finding first.
import { describe, expect, it } from 'vitest'
import { axisRoom, barIdentity, legendAllowance } from '../src/guides'
import { column, compose, plot, row, wrap, type Figure } from '../src/index'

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

describe('M1 gate: nested groups keep the strip their parent granted', () => {
  // showlegend: false, as the bench fixtures: no legend, so the plot area is the full 620 px at 700 wide.
  const bar = (title: string): Figure => ({ data: [{ type: 'scatter', mode: 'markers', showlegend: false, x: [1, 2], y: [1, 2], marker: { color: [1, 2], showscale: true, colorbar: { title: { text: title } } } }] })
  const plain = (): Figure => ({ data: [{ type: 'scatter', mode: 'markers', showlegend: false, x: [1, 2], y: [1, 2] }] })
  const meta = (r: { layout: Record<string, unknown> }) => (r.layout.meta as { compose: { panels: Array<{ id: string; rect: { x1: number }; cell: { x1: number } }> } }).compose
  it('does not cap again, inside a narrow nested group, a strip the root granted without crowding', () => {
    // 'Miles per gallon': 30 + 2 × 10 + 0.6 × 14 × 16 = 184.4 px of a 620 px plot area (0.297, under the root's 35%).
    const out = compose(row(plot(plain()), plot(plain()), column(plot(bar('Miles per gallon')), plot(plain()))), { width: 700, height: 450 })
    expect(out.warnings.filter(w => w.code === 'guides-crowded')).toEqual([])
    const [, , p3, p4] = meta(out).panels
    expect(p3!.cell.x1 - p3!.rect.x1).toBeCloseTo(184.4 / 620, 9)
    expect(p4!.rect.x1).toBeCloseTo(p3!.rect.x1, 9)
  })
  it('names the panels whose bars crowd a parent through nested groups', () => {
    const nested = () => column(plot(bar('mpg')), plot(plain()))
    const out = compose(row(nested(), nested(), nested(), nested()), { width: 600, height: 400 })
    const crowded = out.warnings.filter(w => w.code === 'guides-crowded')
    expect(crowded.length).toBeGreaterThan(0)
    for (const w of crowded) expect(w.panels?.length, w.message).toBeGreaterThan(0)
  })
})

describe('M1 gate: bars stand clear of their panel axis labels', () => {
  it('estimates the room of a panel bottom x-axis labels and a right-side y axis', () => {
    const fig = (layout: Record<string, unknown>): Figure => ({ data: [{ type: 'scatter', x: [1], y: [1] }], layout })
    expect(axisRoom(fig({}))).toEqual({ right: 0, bottom: 5 + 1.5 * 12 + 6 })
    expect(axisRoom(fig({ xaxis: { title: { text: 'hp' } } })).bottom).toBeCloseTo(5 + 18 + 1.4 * 14 + 4 + 6, 9)
    expect(axisRoom(fig({ yaxis2: { side: 'right', overlaying: 'y', title: { text: 'wt' } } })).right).toBeCloseTo(5 + 0.6 * 12 * 4 + 1.4 * 14 + 4 + 6, 9)
    expect(axisRoom(fig({ xaxis: { side: 'top' } })).bottom).toBe(0)
    expect(axisRoom({ data: [{ type: 'pie', values: [1] }] })).toEqual({ right: 0, bottom: 0 })
  })
  it('puts a horizontal bar below the x-axis labels and sizes its strip for both', () => {
    const fig: Figure = { data: [{ type: 'heatmap', z: [[1, 2]], colorbar: { orientation: 'h' } }], layout: { xaxis: { title: { text: 'hp' } } } }
    const out = compose([plot(fig)], { width: 960, height: 640 })
    const panel = (out.layout.meta as { compose: { panels: Array<{ rect: { y0: number }; cell: { y0: number } }> } }).compose.panels[0]!
    const plotHeight = 640 - 40 - 50, room = 5 + 18 + 1.4 * 14 + 4 + 6, barStrip = 30 + 20 + 1.5 * 12
    expect(panel.rect.y0 - panel.cell.y0).toBeCloseTo((room + barStrip) / plotHeight, 9)
    expect((out.data[0]!.colorbar as { y: number }).y).toBeCloseTo(panel.rect.y0 - room / plotHeight, 9)
  })
})

describe('M1 gate: the legend allowance', () => {
  const trace = (name?: string, extra: Record<string, unknown> = {}) => ({ type: 'scatter', x: [1], y: [1], ...(name && { name }), ...extra })
  it('takes 40 px plus 0.6 em of a 12 px font per character of the longest entry, only when a legend shows', () => {
    expect(legendAllowance([{ data: [trace('first entry'), trace('second entry')] }])).toBeCloseTo(40 + 0.6 * 12 * 12, 9)
    expect(legendAllowance([{ data: [trace('a')], layout: { showlegend: true } }])).toBeCloseTo(40 + 0.6 * 12, 9)
    expect(legendAllowance([{ data: [trace('only one')] }])).toBe(0)
    expect(legendAllowance([{ data: [trace('a'), trace('b')], layout: { showlegend: false } }])).toBe(0)
    expect(legendAllowance([{ data: [trace('a', { showlegend: false }), trace('b', { showlegend: false })] }])).toBe(0)
    expect(legendAllowance([{ data: [trace(), trace()] }])).toBeCloseTo(40 + 0.6 * 12 * 7, 9) // "trace 0"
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
