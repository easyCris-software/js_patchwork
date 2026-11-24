// Guides plan, M2 Task 9: which plots show a legend, and one Plotly legend per plot or collect scope.
import { describe, expect, it } from 'vitest'
import { legendEntries, legendSize, showsLegend } from '../src/guides'
import { compose, plot, row, wrap } from '../src/index'
import type { ComposeMeta, Figure, Layout, Trace } from '../src/types'
import { LEGEND_TABLE } from './legends.cases'
import { deepFreeze } from './helpers'

const two = (prefix: string, layout?: Layout): Figure => ({
  data: [1, 2].map(k => ({ type: 'scatter', mode: 'markers', name: `${prefix}${k}`, x: [1, 2], y: [k, k + 1], marker: { color: k === 1 ? '#111' : '#222' } })),
  ...(layout && { layout }),
})
const one = (name: string, extra: Partial<Trace> = {}): Figure => ({ data: [{ type: 'scatter', mode: 'markers', name, x: [1, 2], y: [1, 2], ...extra }] })
const metaOf = (layout: Layout) => (layout.meta as { compose: ComposeMeta }).compose

describe('the legend truth table', () => {
  it('implements the legend truth table', () => {
    for (const { name, figure, lists } of LEGEND_TABLE) {
      expect(showsLegend(figure), name).toBe(lists.length > 0)
      if (lists.length > 0) expect([...legendEntries(figure).texts].sort(), name).toEqual([...lists].sort())
    }
  })
  it('uses the final visibility a recipe gives', () => {
    const figure = two('t')
    expect(showsLegend(figure, index => (index === 0 ? false : undefined))).toBe(false)
    expect(showsLegend(figure, () => 'legendonly')).toBe(true)
  })
})

describe('legends in compose', () => {
  it("routes each plot's traces and shapes to its own legend, in creation order", () => {
    const shaped: Figure = { ...two('c'), layout: { shapes: [{ type: 'line', name: 'Limit', showlegend: true, xref: 'x', yref: 'y', x0: 1, x1: 2, y0: 1, y1: 1 }] } }
    const { data, layout } = compose([two('a'), one('single'), shaped])
    expect(data.map(t => t.legend)).toEqual([undefined, undefined, undefined, 'legend2', 'legend2'])
    expect((layout.shapes as Layout[])[0]!.legend).toBe('legend2')
    expect(layout.showlegend).toBe(true)
    expect(layout).toHaveProperty('legend')
    expect(layout).toHaveProperty('legend2')
    expect(layout).not.toHaveProperty('legend3')
  })
  it('hides the legend of a plot that would show none alone', () => {
    const { data } = compose([two('a'), one('single')])
    expect(data.map(t => t.showlegend)).toEqual([undefined, undefined, false])
  })
  it('always writes layout.showlegend', () => {
    expect(compose([one('a'), one('b')]).layout.showlegend).toBe(false)
    expect(compose([two('a')]).layout.showlegend).toBe(true)
    expect(compose([{ data: [{ type: 'heatmap', z: [[1]] }] }]).layout.showlegend).toBe(false)
  })
  it('gives a collect scope one legend pooling every listed entry', () => {
    const { data, layout } = compose(wrap([one('k'), one('m'), { data: [{ type: 'heatmap', z: [[1]] }] }], { guides: 'collect' }))
    expect(data.map(t => t.legend)).toEqual([undefined, undefined, undefined])
    expect(data.map(t => t.showlegend)).toEqual([undefined, undefined, undefined])
    expect(layout.showlegend).toBe(true)
    expect(metaOf(layout).legends).toEqual([{ id: 'legend', owner: { kind: 'scope', composition: null, panels: ['panel-1', 'panel-2', 'panel-3'] } }])
  })
  it("leaves a collect scope without a legend when none of its plots lists an entry", () => {
    const hidden = wrap([one('k', { showlegend: false }), { data: [{ type: 'heatmap', z: [[1]] }] }], { guides: 'collect' })
    const { layout } = compose(row(hidden, two('a')))
    expect(metaOf(layout).legends).toEqual([{ id: 'legend', owner: { kind: 'panel', panel: 'panel-3' } }])
  })
  it("keeps a keep child's legend inside a collect scope", () => {
    const { data, layout } = compose(wrap([one('k'), wrap([two('b')], { guides: 'keep' }), one('m')], { guides: 'collect' }))
    expect(data.map(t => t.legend)).toEqual([undefined, 'legend2', 'legend2', undefined])
    expect(metaOf(layout).legends).toEqual([
      { id: 'legend', owner: { kind: 'scope', composition: null, panels: ['panel-1', 'panel-3'] } },
      { id: 'legend2', owner: { kind: 'panel', panel: 'panel-2' } },
    ])
  })
  it("carries a source's legend style but not its position or visibility", () => {
    const styled = two('a', { legend: { x: 0.1, y: 0.9, xref: 'container', yref: 'container', xanchor: 'right', yanchor: 'bottom', visible: true, bgcolor: '#eee', font: { size: 14 }, title: { text: 'Dose' } } })
    const { layout } = compose([two('z'), styled])
    expect(layout.legend2).toMatchObject({ bgcolor: '#eee', font: { size: 14 }, title: { text: 'Dose' } })
    // Compose places the legend itself (Task 10): the source's place and `visible` are never carried.
    expect(layout.legend2).toMatchObject({ xref: 'paper', yref: 'paper', xanchor: 'left', yanchor: 'middle' })
    expect((layout.legend2 as Layout).x).not.toBe(0.1)
    expect(layout.legend2).not.toHaveProperty('visible')
  })
  it("keeps a scope legend's title only when its plots agree", () => {
    const titled = (text: string) => two('a', { legend: { title: { text }, bgcolor: '#eee' } })
    expect(compose(wrap([titled('vs'), titled('vs')], { guides: 'collect' })).layout.legend).toMatchObject({ title: { text: 'vs' }, bgcolor: '#eee' })
    const differ = compose(wrap([titled('vs'), titled('gear')], { guides: 'collect' })).layout.legend
    expect(differ).toMatchObject({ bgcolor: '#eee' })
    expect(differ).not.toHaveProperty('title')
  })
  it("gives each legend's pies their own legend group", () => {
    const pie = (): Figure => ({ data: [{ type: 'pie', labels: ['Control', 'Dose'], values: [1, 2] }] })
    const grouped: Figure = { data: [{ type: 'pie', labels: ['a'], values: [1], legendgroup: 'mine' }] }
    const { data } = compose([pie(), pie(), grouped])
    expect(data.map(t => t.legend)).toEqual([undefined, 'legend2', 'legend3'])
    expect(data[0]!.legendgroup).toBe('js-patchwork:legend:legend')
    expect(data[1]!.legendgroup).toBe('js-patchwork:legend:legend2')
    expect(data[2]!.legendgroup).toBe('js-patchwork:panel:2:mine') // a source's own group is kept, per panel
  })
  it("records each legend's owner in meta.legends", () => {
    const { layout } = compose(row(two('a', undefined), wrap([two('b'), two('c')], { guides: 'collect' })))
    expect(metaOf(layout).legends).toEqual([
      { id: 'legend', owner: { kind: 'panel', panel: 'panel-1' } },
      { id: 'legend2', owner: { kind: 'scope', composition: null, panels: ['panel-2', 'panel-3'] } },
    ])
    const named = compose({ kind: 'composition', id: 'g', layout: { guides: 'collect' }, children: [plot(two('b'))] })
    expect(metaOf(named.layout).legends).toEqual([{ id: 'legend', owner: { kind: 'scope', composition: 'g', panels: ['panel-1'] } }])
  })
  it('never mutates its sources', () => {
    const sources = deepFreeze([two('a', { legend: { bgcolor: '#eee' } }), { data: [{ type: 'pie', labels: ['a'], values: [1] }] }]) as Figure[]
    expect(() => compose(sources)).not.toThrow()
  })
})

// ---- Task 10: legend size, placement and room.

describe('legend size', () => {
  it("estimates a legend's size from the measured table", () => {
    // Measured (both bundles): two one-letter entries at 12 px draw 53 x 48; four entries at 16 px are 106 tall;
    // a title row adds 19 px at 12 px.
    expect(legendSize(['a', 'b'], {}, 1000)).toEqual({ width: 46 + 0.6 * 12, height: 48 })
    expect(legendSize(['a', 'b', 'c', 'd'], { font: { size: 16 } }, 1000).height).toBe(10 + 4 * 24)
    expect(legendSize(['a', 'b'], { title: { text: 'Group' } }, 1000)).toEqual({ width: 46 + 0.6 * 12, height: 67 })
    expect(legendSize(['a', 'b'], { title: { text: 'A much longer legend title' } }, 1000).width).toBeCloseTo(12 + 0.6 * 12 * 26, 9)
    expect(legendSize([], {}, 1000)).toEqual({ width: 46, height: 10 })
  })
  it('lays a horizontal legend out in rows no wider than the given width', () => {
    const texts = ['MMMMMMM1', 'MMMMMMM2', 'MMMMMMM3'], entry = 46 + 0.6 * 12 * 8
    expect(legendSize(texts, { orientation: 'h' }, 1000)).toEqual({ width: 3 * entry, height: 29 })
    expect(legendSize(texts, { orientation: 'h' }, 250)).toEqual({ width: 2 * entry, height: 48 })
  })
})

describe('legend placement', () => {
  const W = 960, H = 640, plotW = W - 60 - 20, plotH = H - 40 - 50
  const opts = { width: W, height: H }
  const rects = (layout: Layout) => metaOf(layout).panels
  it("stacks a legend above its panel's bars in one strip", () => {
    const withBar: Figure = {
      data: [
        { type: 'scatter', mode: 'markers', name: 'a', x: [1, 2], y: [1, 2], marker: { color: [1, 2], colorbar: {} } },
        { type: 'scatter', mode: 'markers', name: 'b', x: [1, 2], y: [2, 1], marker: { color: '#000' } },
      ],
    }
    const { data, layout } = compose([withBar], opts)
    const legend = layout.legend as Layout, bar = (data[0]!.marker as { colorbar: Layout }).colorbar
    const rect = rects(layout)[0]!.rect
    expect(legend).toMatchObject({ xref: 'paper', yref: 'paper', xanchor: 'left', yanchor: 'top', y: rect.y1 })
    expect(legend.x as number).toBeCloseTo((bar.x as number) + 10 / plotW, 9) // one left edge (R: both at 451.8)
    const legendBottom = rect.y1 - legendSize(['a', 'b'], {}, plotW).height / plotH
    expect((bar.y as number) + (bar.len as number) / 2).toBeLessThanOrEqual(legendBottom - 10 / plotH + 1e-9)
  })
  it('centres a legend alone on its panel', () => {
    const { layout } = compose([two('a')], opts)
    const rect = rects(layout)[0]!.rect
    expect(layout.legend).toMatchObject({ xanchor: 'left', yanchor: 'middle', x: rect.x1 + 10 / plotW, y: (rect.y0 + rect.y1) / 2 })
  })
  it('places a horizontal legend in the bottom strip', () => {
    const { layout } = compose([two('a', { legend: { orientation: 'h' } })], opts)
    const panel = rects(layout)[0]!
    const legend = layout.legend as Layout
    expect(legend).toMatchObject({ xanchor: 'center', yanchor: 'top', x: (panel.rect.x0 + panel.rect.x1) / 2, orientation: 'h' })
    expect(legend.y as number).toBeLessThan(panel.rect.y0)
    expect(legend.y as number).toBeGreaterThan(panel.cell.y0)
    expect(panel.cell.x1).toBeCloseTo(panel.rect.x1, 9) // nothing on the right
  })
  it('keeps equal plotting areas when one panel has a legend', () => {
    const { layout } = compose([two('a'), one('b')], opts)
    const [a, b] = rects(layout)
    expect(a!.rect.x1 - a!.rect.x0).toBeCloseTo(b!.rect.x1 - b!.rect.x0, 9)
    expect(a!.cell.x1).toBeGreaterThan(a!.rect.x1)
  })
  it('sizes a collect scope strip from its pooled, merged entries', () => {
    const named = (name: string) => ({ data: [{ type: 'bar', name, x: ['a'], y: [1], marker: { color: '#000' } }] })
    const merged = compose(wrap([named('Ctl'), named('Ctl')], { guides: 'collect' }), opts).layout
    const apart = compose(wrap([named('Ctl'), named('A much longer entry')], { guides: 'collect' }), opts).layout
    const strip = (layout: Layout) => rects(layout)[1]!.rect.x1
    expect(strip(apart)).toBeLessThan(strip(merged)) // the longer entry needs a wider strip
  })
  it('warns when a legend is taller than its panel', () => {
    const many: Figure = { data: Array.from({ length: 30 }, (_, k) => ({ type: 'scatter', x: [1], y: [k], name: `t${k}` })) }
    const { warnings } = compose([many], { width: 700, height: 300 })
    expect(warnings).toContainEqual(expect.objectContaining({ code: 'guides-crowded', panels: ['panel-1'] }))
  })
  it('warns when legends and bars pass the 35% cap', () => {
    const long = two('a'.repeat(60))
    const { warnings } = compose([long, one('b')], { width: 700, height: 450 })
    const crowded = warnings.find(w => w.code === 'guides-crowded')
    expect(crowded?.message).toMatch(/^Legends and colour bars need more room than 35%/)
    expect(crowded?.panels).toEqual(['panel-1'])
  })
})
