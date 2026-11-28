import { describe, expect, it } from 'vitest'
import { axisIdFromKey, keyFromAxisId } from '../src/axes'
import { composeTree } from '../src/compose'
import { DEFAULT_GAP, DEFAULT_MARGIN, annotate, column, compose, plot, row, spacer, wrap } from '../src/index'
import type { Layout } from '../src/types'
import { deepFreeze, fig } from './helpers'

const dom = (layout: Layout, key: string) => (layout[key] as { domain: [number, number] }).domain
it('composes an array of figures side by side', () => {
  const { data, layout } = compose([fig(), fig()])
  expect(data.map(t => [t.xaxis, t.yaxis])).toEqual([['x', 'y'], ['x2', 'y2']])
  expect(dom(layout, 'xaxis')[0]).toBe(0); expect(dom(layout, 'xaxis')[1]).toBeCloseTo(0.46)
  expect(dom(layout, 'xaxis2')[0]).toBeCloseTo(0.54)
})
it('nests two stacked panels beside one tall panel', () => {
  const { layout } = compose(row(column(fig(), fig()), fig()))
  expect(dom(layout, 'yaxis')[0]).toBeCloseTo(0.55); expect(dom(layout, 'yaxis2')[1]).toBeCloseTo(0.45)
  expect(dom(layout, 'yaxis3')[0]).toBeCloseTo(0); expect(dom(layout, 'yaxis3')[1]).toBeCloseTo(1)
  expect(dom(layout, 'xaxis3')[0]).toBeCloseTo(0.54)
})
it('keeps label room constant inside nested rows', () => {
  const { layout } = compose(row(row(fig(), fig()), fig()))
  expect(dom(layout, 'xaxis2')[0] - dom(layout, 'xaxis')[1]).toBeCloseTo(0.08)
  expect(dom(layout, 'xaxis3')[0] - dom(layout, 'xaxis2')[1]).toBeCloseTo(0.08)
})
it('lets a design span the full bottom row and reports dropped panels', () => {
  const { layout } = compose(wrap([fig(), fig(), fig()], { design: 'AB\nCC' }))
  expect(dom(layout, 'xaxis3')[0]).toBeCloseTo(0); expect(dom(layout, 'xaxis3')[1]).toBeCloseTo(1)
  expect(compose(wrap([fig(), fig()], { design: 'A' })).warnings.map(w => w.code)).toEqual(['dropped-panels'])
})
it('collects duplicate legend entries when the root collects guides', () => {
  const treated = () => fig({ type: 'bar', name: 'Treated', marker: { color: 'red' } })
  const { data } = compose(wrap([treated(), treated()], { guides: 'collect' }))
  expect(data.map(t => t.showlegend)).toEqual([undefined, false])
})
it('only writes axis ids, and every trace axis exists', () => {
  const { data, layout } = compose(wrap(Array.from({ length: 5 }, () => fig())))
  for (const t of data) for (const id of [t.xaxis!, t.yaxis!]) expect(layout).toHaveProperty(keyFromAxisId(id))
  for (const [k, v] of Object.entries(layout)) if (axisIdFromKey(k)) expect((v as { anchor: string }).anchor).toMatch(/^([xy]\d*|free)$/)
})
it('keeps a bracket shape attached to its panel', () => {
  const bracket = { type: 'path', xref: 'x', yref: 'y', path: 'M 0 5 L 1 5' }
  const titled = fig({}, { shapes: [bracket], annotations: [{ xref: 'paper', yref: 'paper', x: 0, y: 1, text: '_title_' }] })
  const { layout } = compose([fig(), titled])
  expect((layout.shapes as Layout[])[0]).toMatchObject({ xref: 'x2', yref: 'y2', path: 'M 0 5 L 1 5' })
  expect((layout.annotations as Layout[]).find(a => a.text === '_title_')!.x).toBeCloseTo(0.54)
})
it('adds the title, subtitle, caption, tags and panel titles', () => {
  const { layout } = compose(annotate(row(fig({}, { title: 'Plot 1' }), fig()), { title: 'T', subtitle: 'S', caption: 'C', tagLevels: 'A' }))
  expect(layout.title).toMatchObject({ text: 'T', x: 0, xanchor: 'left' })
  const notes = layout.annotations as Layout[]
  expect(notes.map(a => a.text)).toEqual(expect.arrayContaining(['A', 'B', 'S', 'C', 'Plot 1']))
  expect(notes.find(a => a.text === 'Plot 1')).toMatchObject({ x: 0, xanchor: 'left', yanchor: 'bottom' })
  expect(notes.find(a => a.text === 'A')).toMatchObject({ x: 0, xanchor: 'right', yanchor: 'bottom' })
  expect(layout.margin).toEqual({ t: 90, r: 20, b: 80, l: 60 })
})
it('ignores nested annotations with a warning, and refuses or warns on modes', () => {
  const nested = annotate(row(fig(), fig()), { title: 'inner' })
  expect(compose(column(nested, fig())).warnings.map(w => w.code)).toContain('nested-annotation-ignored')
  const stacked = fig({ type: 'bar' }, { barmode: 'stack' })
  expect(() => compose([stacked, fig({ type: 'bar' })])).toThrow(expect.objectContaining({ code: 'mode-conflict' }))
  expect(compose([stacked, fig({ type: 'bar' })], { onModeConflict: 'first' }).layout.barmode).toBe('stack')
})
it('records panel ids, rects and axes in meta', () => {
  const { layout } = compose([plot(fig(), { id: 'left' }), fig()])
  expect((layout.meta as { compose: unknown }).compose).toMatchObject({ version: '0.2',
    panels: [{ id: 'left', axes: { x: ['x'], y: ['y'] } }, { id: 'panel-2', axes: { x: ['x2'], y: ['y2'] } }] })
})
it('shares the data arrays of nine dense panels', () => {
  const big = Array.from({ length: 9 }, () => deepFreeze(fig({ type: 'scattergl', x: new Array(100_000).fill(1), y: new Array(100_000).fill(2) })))
  const { data } = compose(big)
  data.forEach((t, i) => { expect(t.x).toBe(big[i]!.data[0]!.x); expect(t.y).toBe(big[i]!.data[0]!.y) })
})

describe('compose() setup and bookkeeping', () => {
  type Meta = { compose: { panels: Array<{ id: string; shapeStart: number; shapeCount: number }> } }
  const panels = (layout: Layout) => (layout.meta as Meta).compose.panels
  it('accepts a single panel, figure or spacer as the root', () => {
    expect(compose(plot(fig())).data).toHaveLength(1)
    expect(compose(fig()).data).toHaveLength(1)
    expect(compose(spacer()).data).toEqual([])
  })
  it('gives each occurrence of a reused figure its own id and axes', () => {
    const shared = fig()
    const { data, layout } = compose([shared, shared])
    expect(panels(layout).map(p => p.id)).toEqual(['panel-1', 'panel-2'])
    expect(data.map(t => t.xaxis)).toEqual(['x', 'x2'])
  })
  it('reserves explicit ids and skips them when numbering the rest', () => {
    const { layout } = compose([fig(), fig(), plot(fig(), { id: 'panel-2' })])
    const ids = panels(layout).map(p => p.id)
    expect(ids[2]).toBe('panel-2'); expect(new Set(ids).size).toBe(3)
  })
  it('refuses duplicate explicit ids', () => {
    expect(() => compose([plot(fig(), { id: 'a' }), plot(fig(), { id: 'a' })]))
      .toThrow(expect.objectContaining({ code: 'duplicate-panel-id', panels: ['a'] }))
  })
  it("records each panel's shape offset so an edit maps back to its source", () => {
    const named = () => fig({}, { shapes: [{ type: 'line', xref: 'x', yref: 'y', name: 'sig_bracket_0' }] })
    const { layout } = compose([named(), named()])
    const second = panels(layout)[1]!
    expect([second.shapeStart, second.shapeCount]).toEqual([1, 1])
    const dragged = 1 // global index of the dragged shape
    expect(dragged - second.shapeStart).toBe(0)
    expect((layout.shapes as Layout[])[dragged]).toMatchObject({ name: 'sig_bracket_0', xref: 'x2' })
  })
  it('hides only the legend entries of a panel whose layout hides its legend', () => {
    // Both plots have two traces, so each alone would show a legend; only A's layout hides it (guides plan, M2 gate B-I3).
    const pair = (p: string, layout?: Layout) => ({ data: [1, 2].map(k => ({ type: 'scatter', x: [1, 2], y: [k, 3], name: `${p}${k}` })), ...(layout && { layout }) })
    const { data, layout } = compose([pair('A', { showlegend: false }), pair('B')])
    expect(data.map(t => t.showlegend)).toEqual([false, false, undefined, undefined])
    expect(layout.showlegend).toBe(true)
    expect((layout.meta as { compose: { legends: Array<{ id: string; owner: unknown }> } }).compose.legends.map(l => ({ id: l.id, owner: l.owner }))).toEqual([{ id: 'legend', owner: { kind: 'panel', panel: 'panel-2' } }])
  })
  it('switches the legend on when collection leaves one visible entry', () => {
    const treated = () => fig({ type: 'bar', name: 'Treated', marker: { color: 'red' } })
    expect(compose(wrap([treated(), treated()], { guides: 'collect' })).layout.showlegend).toBe(true)
    // Two single-trace plots: each alone would show no legend, so none is drawn (guides plan, M2).
    expect(compose([fig(), fig()]).layout.showlegend).toBe(false)
  })
  it('does not collect across sibling collecting compositions', () => {
    const treated = () => fig({ type: 'bar', name: 'Treated', marker: { color: 'red' } })
    const tree = column(wrap([treated(), treated()], { guides: 'collect' }), wrap([treated()], { guides: 'collect' }))
    expect(compose(tree).data.map(t => t.showlegend)).toEqual([undefined, false, undefined])
  })
  it("keeps a panel's selections and bin groups on that panel", () => {
    const selected = fig({ type: 'histogram', x: [1, 2], bingroup: 'a' }, { selections: [{ type: 'rect', xref: 'x', yref: 'y', x0: 0, x1: 1, y0: 0, y1: 1 }] })
    const { data, layout } = compose([fig({ type: 'histogram', x: [1000], bingroup: 'a' }), selected])
    expect((layout.selections as Layout[])[0]).toMatchObject({ xref: 'x2', yref: 'y2' })
    expect(data[0]!.bingroup).not.toBe(data[1]!.bingroup)
  })
  it('keeps numeric legend and scale groups apart across panels', () => {
    const { data } = compose([fig({ name: 'A', legendgroup: 1 }), fig({ name: 'B', legendgroup: 1 })])
    expect(data[0]!.legendgroup).not.toBe(data[1]!.legendgroup)
    const pie = (values: number[]) => ({ data: [{ type: 'pie', values, scalegroup: 1 }] })
    const pies = compose([pie([1]), pie([100])]).data
    expect(pies[0]!.scalegroup).not.toBe(pies[1]!.scalegroup)
  })
  it('reserves room above the top row for large panel-title fonts', () => {
    const big = fig({}, { title: { text: 'Growth', font: { size: 20 } } })
    const { layout } = compose(annotate(row(big, fig()), { title: 'T', subtitle: 'S' }))
    const subtitle = (layout.annotations as Layout[]).find(a => a.text === 'S')!
    expect(subtitle.yshift).toBe(30)
    expect((layout.margin as { t: number }).t).toBe(96)
    const plain = compose(annotate(row(fig({}, { title: 'Plot 1' }), fig()), { title: 'T', subtitle: 'S' })).layout
    expect((plain.annotations as Layout[]).find(a => a.text === 'S')!.yshift).toBe(24)
    expect((plain.margin as { t: number }).t).toBe(90)
    const lower = compose(annotate(column(fig(), fig({}, { title: { text: 'Low', font: { size: 30 } } })), { subtitle: 'S' })).layout
    expect((lower.margin as { t: number }).t).toBe(60)
  })
  it('applies explicit gaps and margins', () => {
    const { layout } = compose([fig(), fig()], { gap: { x: 0.2 }, margin: { l: 10 }, width: 800, height: 600 })
    expect(dom(layout, 'xaxis2')[0] - dom(layout, 'xaxis')[1]).toBeCloseTo(0.2)
    expect(layout).toMatchObject({ margin: { t: 40, r: 20, b: 50, l: 10 }, width: 800, height: 600 })
  })
})

it('keeps partial margins finite and exported defaults stable', () => {
  expect(compose(fig(), { margin: { t: undefined, r: 0 } }).layout.margin).toEqual({ t: 40, r: 0, b: 50, l: 60 })
  expect(Object.isFrozen(DEFAULT_MARGIN)).toBe(true)
  expect(Object.isFrozen(DEFAULT_GAP)).toBe(true)
})
it('rejects non-finite and negative margins', () => {
  for (const b of [NaN, Infinity, -1]) {
    expect(() => compose(fig(), { margin: { b } })).toThrow(expect.objectContaining({ code: 'invalid-size' }))
  }
})
it('keeps a requested single-entry legend and links shape groups only within their own panel', () => {
  const panel = fig({ legendgroup: 'data' }, { showlegend: true, shapes: [{ type: 'line', legendgroup: 'data', showlegend: true }] })
  expect(compose(panel).layout.showlegend).toBe(true)
  const { data, layout } = compose([panel, panel])
  const groups = (layout.shapes as Layout[]).map(shape => shape.legendgroup)
  expect(groups).toEqual(data.map(t => t.legendgroup))
  expect(groups[0]).not.toBe(groups[1])
})
it('keeps the source title font and skips empty panel titles', () => {
  const font = { size: 18, color: 'red' }
  const result = compose([fig({}, { title: { text: 'Source', font } }), fig({}, { title: '   ' })])
  expect(result.layout.annotations).toEqual([expect.objectContaining({ text: 'Source', font })])
})
it('lists nested dropped panel occurrences and skips spacers in diagnostics', () => {
  const { warnings } = compose(wrap([fig(), row(plot(fig(), { id: 'unused' }), spacer(), fig())], { design: 'A' }))
  expect(warnings).toEqual([expect.objectContaining({ code: 'dropped-panels', panels: ['unused', 'panel-3'] })])
})

it('keeps automatic ids distinct from explicitly named dropped panels', () => {
  const { layout, warnings } = compose(wrap([fig(), plot(fig(), { id: 'panel-1' })], { design: 'A' }))
  expect(layout.meta).toMatchObject({ compose: { panels: [{ id: 'panel-2' }] } })
  expect(warnings[0]?.panels).toEqual(['panel-1'])
})

describe('v0.2 ownership metadata and panelOrder', () => {
  it('reports owners for every annotation and trace, and each axis map', () => {
    const a = fig({ name: 'a' }, { title: { text: 'A title' }, annotations: [{ text: 'n1', x: 1, y: 3 }] })
    const r = compose(annotate(row(plot(a, { id: 'pa' }), plot({ data: [] }, { id: 'pe' })), { tagLevels: 'A', subtitle: 'S', caption: 'C' }))
    const meta = (r.layout.meta as any).compose
    expect(meta.version).toBe('0.2')
    expect(meta.annotations).toEqual([
      { kind: 'source', panel: 'pa', index: 0 }, { kind: 'internal' }, { kind: 'panel-title', panel: 'pa' },
      { kind: 'tag', panel: 'pa' }, { kind: 'tag', panel: 'pe' }, { kind: 'subtitle' }, { kind: 'caption' },
    ])
    expect(meta.annotations).toHaveLength((r.layout.annotations as unknown[]).length)
    expect(meta.traces).toEqual([{ panel: 'pa', index: 0 }])
    expect(meta.panels.map((p: any) => p.axisMap)).toEqual([{ x: 'x', y: 'y' }, { x: 'x2', y: 'y2' }])
    expect(meta.activeLinkIds).toEqual([])
  })

  it('lists placed panel and spacer slots with their parent and rect', () => {
    const tree = { kind: 'composition', id: 'g1', layout: { ncol: 3 }, children: [
      plot(fig(), { id: 'p2' }), { kind: 'spacer', id: 's3' },
      { kind: 'composition', id: 'g4', layout: {}, children: [plot(fig(), { id: 'p5' })] },
    ] } as const
    const slots = (compose(tree as any).layout.meta as any).compose.slots
    expect(slots.map((s: any) => [s.kind, s.id, s.parent, s.index])).toEqual([
      ['panel', 'p2', 'g1', 0], ['spacer', 's3', 'g1', 1], ['panel', 'p5', 'g4', 0],
    ])
    expect(slots[1].rect.x0).toBeCloseTo((1 - 2 * 0.08) / 3 + 0.08, 9)
  })

  it('records unused declared areas and fixed-grid cells as add-only vacancies, never # holes or flow tails', () => {
    const slots = (node: unknown) => (compose(node as any).layout.meta as any).compose.slots
    const design = slots({ kind: 'composition', id: 'g1', layout: { design: 'A#B' }, children: [plot(fig(), { id: 'p2' })] })
    expect(design.map((s: any) => [s.kind, s.id, s.parent, s.index, s.addTarget])).toEqual([
      ['panel', 'p2', 'g1', 0, undefined], ['vacancy', null, 'g1', 1, { into: 'g1', at: 1 }],
    ])
    expect(design[1].rect.x0).toBeGreaterThan(design[0].rect.x1 + 0.2)
    const grid = slots({ kind: 'composition', id: 'g1', layout: { nrow: 2, ncol: 2 }, children: [fig(), fig(), { kind: 'spacer', id: 's5' }] })
    expect(grid.map((s: any) => [s.kind, s.index, s.addTarget])).toEqual([
      ['panel', 0, undefined], ['panel', 1, undefined], ['spacer', 2, { into: 'g1', at: 2 }], ['vacancy', 3, { into: 'g1', at: 3 }],
    ])
    expect(slots(wrap([fig(), fig(), fig(), fig()], { ncol: 3 })).map((s: any) => s.kind)).toEqual(['panel', 'panel', 'panel', 'panel'])
    expect(slots(wrap([fig(), spacer()], { design: 'AB\nC#' })).map((s: any) => [s.kind, s.parent, s.addTarget])).toEqual([
      ['panel', null, undefined], ['spacer', null, undefined], ['vacancy', null, undefined],
    ])
  })

  it('composes an empty root only when asked, keeping page text and declared vacancies', () => {
    const empty = { kind: 'composition', id: 'g1', layout: {}, children: [], annotation: { title: 'Empty', caption: 'C' } } as const
    expect(() => compose(empty as any)).toThrow(expect.objectContaining({ code: 'grid-too-small' }))
    const out = composeTree(empty as any, {}, true)
    expect(out.data).toEqual([])
    expect((out.layout.meta as any).compose).toMatchObject({ version: '0.2', panels: [], traces: [], slots: [] })
    expect((out.layout.title as any).text).toBe('Empty')
    expect((out.layout.annotations as any[]).map(a => a.text)).toEqual(['C'])
    expect((out.layout.margin as any).t).toBeGreaterThan(DEFAULT_MARGIN.t)
    const fixed = composeTree({ ...empty, layout: { design: 'AB' } } as any, {}, true)
    expect((fixed.layout.meta as any).compose.slots.map((s: any) => [s.kind, s.addTarget])).toEqual([
      ['vacancy', { into: 'g1', at: 0 }], ['vacancy', { into: 'g1', at: 1 }],
    ])
  })

  it('keeps trace order, axis ids and figure settings across a swap when panelOrder pins creation order', () => {
    const a = fig({ name: 'a' }, { font: { size: 10 } }), b = fig({ name: 'b' }, { font: { size: 14 } })
    const before = compose(row(plot(a, { id: 'p1' }), plot(b, { id: 'p2' })), { panelOrder: ['p1', 'p2'] })
    const after = compose(row(plot(b, { id: 'p2' }), plot(a, { id: 'p1' })), { panelOrder: ['p1', 'p2'] })
    for (const r of [before, after]) expect(r.data.map(t => [t.name, t.xaxis])).toEqual([['a', 'x'], ['b', 'x2']])
    expect(after.layout.font).toEqual({ size: 10 })
    expect((after.layout.xaxis as any).domain).toEqual((before.layout.xaxis2 as any).domain)
    expect((after.layout.meta as any).compose.panels.map((p: any) => p.id)).toEqual(['p2', 'p1'])
    expect((after.layout.meta as any).compose.traces).toEqual([{ panel: 'p1', index: 0 }, { panel: 'p2', index: 0 }])
  })

  it('refuses a panelOrder that repeats or misses a placed panel, and ignores ids that were not placed', () => {
    const tree = () => row(plot(fig(), { id: 'p1' }), plot(fig(), { id: 'p2' }))
    for (const panelOrder of [['p1', 'p1', 'p2'], ['p1']]) {
      expect(() => compose(tree(), { panelOrder })).toThrow(expect.objectContaining({ code: 'invalid-panel-order' }))
    }
    expect(() => compose(tree(), { panelOrder: ['p9', 'p2', 'p1'] })).not.toThrow()
  })
})

// ---- Layout picker, Task 3: compose checks `layout.free` (spec §7).
describe('layout.free', () => {
  it('refuses an invalid isolated slot, naming the field', () => {
    expect(() => compose(wrap([fig(), fig()], { design: 'AB', free: [2] }))).toThrow(expect.objectContaining({ code: 'invalid-area', message: 'layout.free[0]: expected a slot index from 0 to 1' }))
    expect(() => compose(wrap([fig(), fig()], { free: [0] }))).toThrow(expect.objectContaining({ code: 'invalid-area', message: 'layout.free: free needs a design' }))
    // An empty nested group is checked too, before its early return.
    expect(() => compose(wrap([fig(), wrap([], { design: 'AB', free: [5] })]))).toThrow(expect.objectContaining({ code: 'invalid-area' }))
  })
  it('accepts a valid isolated slot', () => {
    expect(() => compose(wrap([fig(), fig(), fig()], { design: 'AABB\n#CC#', free: [2] }))).not.toThrow()
    expect(() => compose(wrap([fig()], { design: 'AB', free: [1] }))).not.toThrow() // a vacancy
  })
})
