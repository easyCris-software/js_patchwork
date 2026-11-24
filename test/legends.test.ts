// Guides plan, M2 Task 9: which plots show a legend, and one Plotly legend per plot or collect scope.
import { describe, expect, it } from 'vitest'
import { legendEntries, showsLegend } from '../src/guides'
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
    for (const key of ['x', 'y', 'xref', 'yref', 'xanchor', 'yanchor', 'visible']) expect(layout.legend2, key).not.toHaveProperty(key)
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
