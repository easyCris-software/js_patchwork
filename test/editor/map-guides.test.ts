// Guides plan, M3 Task 13: legend and colour-bar drags become stored page positions. Plotly reports both in paper
// fractions of the plotting area the drag was measured against (measured on both bundles, probes/probe-drag.mjs),
// which is the area of the render that emitted the event (the editor records it per view).
import { describe, expect, it } from 'vitest'
import { mapEvent, resolveAnchors, type MapContext, type PlotlyEvent } from '../../src/editor/map-events'
import { composeRecipe, createRecipe, findPanel, parseRecipe, setColourBarPosition, swapNodes, type Recipe, type SourceMap } from '../../src/index'
import { ownerKey } from '../../src/recipe/sources'
import type { ComposeMeta, Figure, Layout, Trace } from '../../src/types'

const bounds = { l: 60, t: 90, w: 540, h: 380, width: 800, height: 500 }
const pageX = (paper: number) => (bounds.l + paper * bounds.w) / bounds.width
const pageY = (paper: number) => 1 - (bounds.t + (1 - paper) * bounds.h) / bounds.height
const two = (prefix: string): Figure => ({ data: [1, 2].map(k => ({ type: 'scatter', mode: 'markers', name: `${prefix}${k}`, x: [1, 2], y: [k, k + 1] })) })
const coloured: Trace = { type: 'scatter', mode: 'markers', x: [1, 2], y: [1, 2], showlegend: false, marker: { color: [1, 2], colorbar: {} } }
const sources = (): SourceMap => ({ a: two('a'), b: two('b'), c: { data: [coloured] }, d: { data: [{ type: 'scatter', x: [1], y: [1] }] } })
const context = (recipe: Recipe, s: SourceMap = sources()): MapContext => ({
  recipe, figure: composeRecipe(recipe, s, { width: 800, height: 500 }), sources: s, facts: () => undefined, pageBounds: () => bounds,
})
const metaOf = (ctx: MapContext) => (ctx.figure.layout.meta as { compose: ComposeMeta }).compose
const relayout = (data: Record<string, unknown>): PlotlyEvent => ({ type: 'relayout', data })
const restyle = (data: Record<string, unknown>, traces: number[]): PlotlyEvent => ({ type: 'restyle', data: [data, traces] })

describe('guide drags', () => {
  it('maps a legend2 drag to setLegendPosition for its owner', () => {
    const r = createRecipe(['a', 'b']), ctx = context(r)
    expect(metaOf(ctx).legends.map(l => l.id)).toEqual(['legend', 'legend2'])
    const shown = ctx.figure.layout.legend2 as Layout
    const mapped = mapEvent(relayout({ 'legend2.x': 1.1, 'legend2.y': 0.4 }), ctx)
    expect(mapped).toMatchObject({ cause: 'move-legend', revert: true })
    const stored = findPanel(mapped.apply!(r), 'p3').legend!
    expect(stored).toMatchObject({ xanchor: shown.xanchor, yanchor: shown.yanchor })
    expect(stored.x).toBeCloseTo(pageX(1.1), 12)
    expect(stored.y).toBeCloseTo(pageY(0.4), 12)
    expect(findPanel(mapped.apply!(r), 'p2').legend).toBeUndefined()
  })

  it("maps a collect scope's legend drag to the composition that starts the scope", () => {
    const r = createRecipe(['a', 'b'], { guides: 'collect' }), ctx = context(r)
    const stored = mapEvent(relayout({ 'legend.x': 0.5, 'legend.y': 1.05 }), ctx).apply!(r).root.legend!
    expect(stored.x).toBeCloseTo(pageX(0.5), 12)
    expect(stored.y).toBeCloseTo(pageY(1.05), 12)
  })

  it('maps a marker colour bar drag through meta.traces', () => {
    const r = createRecipe(['d', 'c']), ctx = context(r), s = sources()
    const index = metaOf(ctx).traces.findIndex(t => t.panel === 'p3' && t.index === 0)
    const shown = ((ctx.figure.data[index]!.marker as Layout).colorbar as Layout)
    const mapped = mapEvent(restyle({ 'marker.colorbar.x': 0.8, 'marker.colorbar.y': 0.3 }, [index]), ctx)
    expect(mapped).toMatchObject({ cause: 'move-colour-bar', revert: true })
    const key = ownerKey('trace', (s.c as Figure).data, 0, 'c')
    const stored = findPanel(mapped.apply!(r), 'p3').colorbars![key]!
    expect(stored).toMatchObject({ xanchor: shown.xanchor, yanchor: shown.yanchor })
    expect(stored.x).toBeCloseTo(pageX(0.8), 12)
    expect(stored.y).toBeCloseTo(pageY(0.3), 12)
  })

  it('maps a drag of a bar that already floats from where Plotly reports it, with the anchors it was stored with', () => {
    const s = sources(), key = ownerKey('trace', (s.c as Figure).data, 0, 'c')
    const r = setColourBarPosition(createRecipe(['c']), 'p2', key, { x: 0.9, y: 0.4, xanchor: 'right', yanchor: 'bottom' }), ctx = context(r, s)
    expect((ctx.figure.data[0]!.marker as Layout).colorbar).toMatchObject({ xref: 'paper', yref: 'paper' })
    const stored = findPanel(mapEvent(restyle({ 'marker.colorbar.x': 0.7, 'marker.colorbar.y': 0.6 }, [0]), ctx).apply!(r), 'p2').colorbars![key]!
    expect(stored).toMatchObject({ xanchor: 'right', yanchor: 'bottom' })
    expect(stored.x).toBeCloseTo(pageX(0.7), 12)
    expect(stored.y).toBeCloseTo(pageY(0.6), 12)
  })

  it('maps a colour-axis bar drag through meta.colorAxes', () => {
    const axis = (): Figure => ({ data: [{ type: 'heatmap', z: [[0, 1]], coloraxis: 'coloraxis2' }], layout: { coloraxis2: { colorscale: 'Viridis' } } })
    const s = { ...sources(), v: axis() }, r = createRecipe(['a', 'v']), ctx = context(r, s)
    expect(metaOf(ctx).panels.find(p => p.id === 'p3')!.colorAxes).toEqual({ coloraxis2: 'coloraxis' })
    const shown = (ctx.figure.layout.coloraxis as Layout).colorbar as Layout
    const mapped = mapEvent(relayout({ 'coloraxis.colorbar.x': 0.8, 'coloraxis.colorbar.y': 0.3 }), ctx)
    expect(mapped).toMatchObject({ cause: 'move-colour-bar', revert: true })
    const stored = findPanel(mapped.apply!(r), 'p3').colorbars!['coloraxis:coloraxis2']!
    expect(stored).toMatchObject({ xanchor: shown.xanchor, yanchor: shown.yanchor })
    expect(stored.x).toBeCloseTo(pageX(0.8), 12)
    expect(stored.y).toBeCloseTo(pageY(0.3), 12)
  })

  it('stores a merged colour bar drag on the axis that stands, recorded in meta (review P2)', () => {
    // A hidden trace names coloraxis3 first, so it is allocated first; coloraxis stands (its trace draws first) and
    // coloraxis3 merges into it. The drag must be stored on coloraxis, or it goes stale and snaps back.
    const heat = (coloraxis: string, extra: Record<string, unknown> = {}): Trace => ({ type: 'heatmap', z: [[0, 1]], coloraxis, ...extra })
    const s = { ...sources(), m: { data: [heat('coloraxis3', { visible: false }), heat('coloraxis'), heat('coloraxis3')], layout: { coloraxis: { colorscale: 'Viridis' }, coloraxis3: { colorscale: 'Viridis' } } } }
    const r = createRecipe(['m'], { guides: 'collect' }), ctx = context(r, s)
    const shown = metaOf(ctx).colorAxes!
    expect(shown).toEqual([{ id: shown[0]!.id, panel: 'p2', axis: 'coloraxis' }])
    const out = mapEvent(relayout({ [`${shown[0]!.id}.colorbar.x`]: 0.8, [`${shown[0]!.id}.colorbar.y`]: 0.3 }), ctx).apply!(r)
    expect(Object.keys(findPanel(out, 'p2').colorbars!)).toEqual(['coloraxis:coloraxis'])
    expect(composeRecipe(out, s, { width: 800, height: 500 }).warnings).toEqual([])
  })

  it('stores a merged colour-axis bar drag on its owner in another panel, through save and reopen', () => {
    // Two plots in a collect scope draw the same axis. After a swap, the second plot in the tree was created first,
    // so its axis stands and meta names it the owner; the drag must be stored there, not on the first mapping panel.
    const axis = (): Figure => ({ data: [{ type: 'heatmap', z: [[0, 1]], coloraxis: 'coloraxis' }], layout: { coloraxis: { colorscale: 'Viridis' } } })
    const s = { ...sources(), v: axis(), w: axis() }
    const r = swapNodes(createRecipe(['v', 'w'], { guides: 'collect' }), 'p2', 'p3'), ctx = context(r, s)
    expect(r.root.children.map(c => c.id)).toEqual(['p3', 'p2'])
    const shown = metaOf(ctx).colorAxes!
    expect(shown).toEqual([{ id: shown[0]!.id, panel: 'p2', axis: 'coloraxis' }])
    const out = mapEvent(relayout({ [`${shown[0]!.id}.colorbar.x`]: 0.8, [`${shown[0]!.id}.colorbar.y`]: 0.3 }), ctx).apply!(r)
    const reopened = parseRecipe(JSON.parse(JSON.stringify(out)))
    expect(Object.keys(findPanel(reopened, 'p2').colorbars ?? {})).toEqual(['coloraxis:coloraxis'])
    expect(findPanel(reopened, 'p3').colorbars).toBeUndefined()
    const again = composeRecipe(reopened, s, { width: 800, height: 500 })
    expect(again.warnings).toEqual([])
    const bar = (again.layout[shown[0]!.id] as Layout).colorbar as Layout
    expect(bar).toMatchObject({ xref: 'paper', yref: 'paper' })
    const margin = again.layout.margin as { l: number; r: number }
    expect(bar.x).toBeCloseTo((pageX(0.8) * 800 - margin.l) / (800 - margin.l - margin.r), 9)
  })

  it('clamps a drop outside the figure', () => {
    const r = createRecipe(['a']), ctx = context(r)
    const stored = findPanel(mapEvent(relayout({ 'legend.x': 5, 'legend.y': -3 }), ctx).apply!(r), 'p2').legend!
    expect([stored.x, stored.y]).toEqual([1, 0])
  })

  it("uses the event's own view", () => {
    // In the view that emitted the event, `legend` was p3's; in the current recipe p3 draws none and `legend` is p4's.
    const before = createRecipe(['d', 'a', 'b']), view = context(before)
    expect(metaOf(view).legends.map(l => l.owner)).toEqual([{ kind: 'panel', panel: 'p3' }, { kind: 'panel', panel: 'p4' }])
    const now = { ...before, root: { ...before.root, children: before.root.children.map(c => (c.id === 'p3' ? { ...c, source: 'd' } : c)) } } as Recipe
    const out = mapEvent(relayout({ 'legend.x': 0.5, 'legend.y': 0.5 }), { ...view, recipe: now }).apply!(now)
    expect(findPanel(out, 'p3').legend).toBeDefined()
    expect(findPanel(out, 'p4').legend).toBeUndefined()
  })

  it('reverts a guide drag it cannot place', () => {
    const r = createRecipe(['a']), ctx = context(r)
    expect(mapEvent(relayout({ 'legend.x': 0.5, 'legend.y': 0.5 }), { ...ctx, pageBounds: () => undefined })).toMatchObject({ apply: null, revert: true })
  })
})

// v0.3 Task 19 (T22): the anchors a dragged guide is stored with, when the drawn guide names none, as Plotly
// resolves them (measured on both bundles, 2026-11-25).
describe('resolveAnchors', () => {
  it("resolves an anchorless legend's anchors by Plotly's thirds rule", () => {
    expect(resolveAnchors('legend', { x: 0.9, y: 0.1, xanchor: 'auto', yanchor: 'auto' })).toEqual({ xanchor: 'right', yanchor: 'bottom' })
    expect(resolveAnchors('legend', { x: 0.5, y: 0.5, xanchor: 'auto', yanchor: 'auto' })).toEqual({ xanchor: 'center', yanchor: 'middle' })
    expect(resolveAnchors('legend', { x: 0.2, y: 0.9, xanchor: 'auto', yanchor: 'auto' })).toEqual({ xanchor: 'left', yanchor: 'top' })
    expect(resolveAnchors('legend', { x: 2 / 3, y: 1 / 3, xanchor: 'auto', yanchor: 'auto' })).toEqual({ xanchor: 'right', yanchor: 'bottom' })
    // Unset: Plotly's xanchor default is left; a vertical legend's yanchor is auto, a horizontal one's top.
    expect(resolveAnchors('legend', { x: 0.9, y: 0.1 })).toEqual({ xanchor: 'left', yanchor: 'bottom' })
    expect(resolveAnchors('legend', { x: 0.9, y: 0.1, orientation: 'h' })).toEqual({ xanchor: 'left', yanchor: 'top' })
    expect(resolveAnchors('legend', { x: 0.9, y: 0.1, xanchor: 'center', yanchor: 'top' })).toEqual({ xanchor: 'center', yanchor: 'top' })
  })

  it('resolves an anchorless bar by its orientation and reference', () => {
    expect(resolveAnchors('bar', {})).toEqual({ xanchor: 'left', yanchor: 'middle' })
    expect(resolveAnchors('bar', { xref: 'container', yref: 'container' })).toEqual({ xanchor: 'right', yanchor: 'middle' })
    expect(resolveAnchors('bar', { orientation: 'h' })).toEqual({ xanchor: 'center', yanchor: 'bottom' })
    expect(resolveAnchors('bar', { orientation: 'h', xref: 'container', yref: 'container' })).toEqual({ xanchor: 'center', yanchor: 'top' })
    expect(resolveAnchors('bar', { orientation: 'h', xanchor: 'right', yanchor: 'middle' })).toEqual({ xanchor: 'right', yanchor: 'middle' })
  })

  it('stores a dragged auto-anchored legend with the anchors Plotly drew it with', () => {
    const s = sources(), r = createRecipe(['a'])
    const ctx = context(r, s)
    const shown = { ...(ctx.figure.layout.legend as Layout), x: 0.9, y: 0.1, xanchor: 'auto', yanchor: 'auto' }
    const auto = { ...ctx, figure: { ...ctx.figure, layout: { ...ctx.figure.layout, legend: shown } } }
    const stored = findPanel(mapEvent(relayout({ 'legend.x': 0.9, 'legend.y': 0.1 }), auto).apply!(r), 'p2').legend!
    expect([stored.xanchor, stored.yanchor]).toEqual(['right', 'bottom'])
  })
})
