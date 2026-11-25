// Guides plan, M2 Task 9: which plots show a legend, and one Plotly legend per plot or collect scope.
import { describe, expect, it } from 'vitest'
import { legendEntries, legendSize, placeLegend, showsLegend } from '../src/guides'
import { compose, plot, row, wrap } from '../src/index'
import { isCollectedGroup } from '../src/legend'
import { composeRecipe } from '../src/recipe/compose-recipe'
import { createRecipe } from '../src/recipe/create'
import { setTraceVisibility } from '../src/recipe/edits'
import { ownerKey } from '../src/recipe/sources'
import { setMergeLegends } from '../src/recipe/structure'
import type { Recipe } from '../src/recipe/types'
import type { ComposeMeta, ComposeWarning, Figure, Layout, Trace } from '../src/types'
import { textWidth } from '../src/text'
import { LEGEND_TABLE } from './legends.cases'
import { deepFreeze } from './helpers'

const two = (prefix: string, layout?: Layout): Figure => ({
  data: [1, 2].map(k => ({ type: 'scatter', mode: 'markers', name: `${prefix}${k}`, x: [1, 2], y: [k, k + 1], marker: { color: k === 1 ? '#111' : '#222' } })),
  ...(layout && { layout }),
})
const one = (name: string, extra: Partial<Trace> = {}): Figure => ({ data: [{ type: 'scatter', mode: 'markers', name, x: [1, 2], y: [1, 2], ...extra }] })
const metaOf = (layout: Layout) => (layout.meta as { compose: ComposeMeta }).compose
/** Each drawn legend's id and owner. */
const owners = (layout: Layout) => metaOf(layout).legends.map(l => ({ id: l.id, owner: l.owner }))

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
    expect(owners(layout)).toEqual([{ id: 'legend', owner: { kind: 'scope', composition: null, panels: ['panel-1', 'panel-2', 'panel-3'] } }])
  })
  it("leaves a collect scope without a legend when none of its plots lists an entry", () => {
    const hidden = wrap([one('k', { showlegend: false }), { data: [{ type: 'heatmap', z: [[1]] }] }], { guides: 'collect' })
    const { layout } = compose(row(hidden, two('a')))
    expect(owners(layout)).toEqual([{ id: 'legend', owner: { kind: 'panel', panel: 'panel-3' } }])
  })
  it("keeps a keep child's legend inside a collect scope", () => {
    const { data, layout } = compose(wrap([one('k'), wrap([two('b')], { guides: 'keep' }), one('m')], { guides: 'collect' }))
    expect(data.map(t => t.legend)).toEqual([undefined, 'legend2', 'legend2', undefined])
    expect(owners(layout)).toEqual([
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
    expect(owners(layout)).toEqual([
      { id: 'legend', owner: { kind: 'panel', panel: 'panel-1' } },
      { id: 'legend2', owner: { kind: 'scope', composition: null, panels: ['panel-2', 'panel-3'] } },
    ])
    const named = compose({ kind: 'composition', id: 'g', layout: { guides: 'collect' }, children: [plot(two('b'))] })
    expect(owners(named.layout)).toEqual([{ id: 'legend', owner: { kind: 'scope', composition: 'g', panels: ['panel-1'] } }])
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
    // a title row adds 19 px at 12 px. Text widths come from the measured character table (v0.3 Task 15).
    const widest = 46 + Math.max(textWidth('a', 12), textWidth('b', 12))
    expect(legendSize(['a', 'b'], {}, 1000)).toEqual({ width: widest, height: 48 })
    expect(widest).toBeGreaterThanOrEqual(53)
    expect(legendSize(['a', 'b', 'c', 'd'], { font: { size: 16 } }, 1000).height).toBe(10 + 4 * 24)
    expect(legendSize(['a', 'b'], { title: { text: 'Group' } }, 1000)).toEqual({ width: widest, height: 67 })
    expect(legendSize(['a', 'b'], { title: { text: 'A much longer legend title' } }, 1000).width).toBeCloseTo(12 + textWidth('A much longer legend title', 12), 9)
    expect(legendSize([], {}, 1000)).toEqual({ width: 46, height: 10 })
  })
  it('lays a horizontal legend out in rows no wider than the given width', () => {
    const texts = ['MMMMMMM1', 'MMMMMMM2', 'MMMMMMM3'], entry = 46 + textWidth('MMMMMMM1', 12)
    const wide = legendSize(texts, { orientation: 'h' }, 1000), narrow = legendSize(texts, { orientation: 'h' }, 2.5 * entry)
    expect(wide.width).toBeCloseTo(3 * entry, 9); expect(wide.height).toBe(29)
    expect(narrow.width).toBeCloseTo(2 * entry, 9); expect(narrow.height).toBe(48)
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
    expect(crowded?.message).toBe('Legends and colour bars need more room than 35% of their composition; their strips were narrowed and may overlap.')
    expect(crowded?.panels).toEqual(['panel-1'])
  })
})

// ---- M2 gate fixes (reviewers A and B), each written failing first.

describe('M2 gate', () => {
  const W = 960, H = 640, plotW = W - 60 - 20, plotH = H - 40 - 50
  it('lists nothing from a collected plot whose source hides its legend (A-I1, B-I2)', () => {
    const hidden: Figure = {
      ...two('h', { legend: { visible: false }, shapes: [{ type: 'line', name: 'Limit', showlegend: true, xref: 'x', yref: 'y', x0: 1, x1: 2, y0: 1, y1: 1 }] }),
    }
    const { data, layout } = compose(wrap([two('a'), hidden], { guides: 'collect' }))
    expect(data.map(t => [t.name, t.showlegend])).toEqual([['a1', undefined], ['a2', undefined], ['h1', false], ['h2', false]])
    expect((layout.shapes as Layout[])[0]!.showlegend).toBe(false)
  })

  it("adds Plotly's group gaps to a grouped legend's size (A-I2, measured)", () => {
    // Measured on both bundles: three 1-letter entries are 67 tall; one in a group beside two plain ones, 87;
    // two in one group and one plain, 77; all three in one group, 67. Horizontal: each group is a column.
    const t = ['a', 'b', 'c'], entry = 46 + Math.max(...t.map(s => textWidth(s, 12)))
    expect(legendSize(t, {}, 1000, ['g1', null, null]).height).toBe(87)
    expect(legendSize(t, {}, 1000, ['g1', 'g2', 'g3']).height).toBe(87)
    expect(legendSize(t, {}, 1000, ['g1', 'g1', null]).height).toBe(77)
    expect(legendSize(t, {}, 1000, ['g1', 'g1', 'g1']).height).toBe(67)
    expect(legendSize(t, {}, 1000, [null, null, null]).height).toBe(67)
    expect(legendSize(t, { tracegroupgap: 20 }, 1000, ['g1', null, null]).height).toBe(10 + 3 * 19 + 2 * 20) // three blocks, two gaps
    // Horizontal: each block is as wide as its widest entry, side by side.
    const e = (s: string) => 46 + textWidth(s, 12)
    expect(legendSize(t, { orientation: 'h' }, 1000, ['g1', 'g1', null])).toEqual({ width: Math.max(e('a'), e('b')) + e('c'), height: 48 })
    expect(legendSize(t, { orientation: 'h' }, 1000, ['g1', 'g1', 'g1'])).toEqual({ width: entry, height: 67 })
    expect(legendSize(t, { orientation: 'h' }, 1000, ['g1', null, null]).width).toBeCloseTo(e('a') + e('b') + e('c'), 9)
    expect(legendSize(t, { orientation: 'h' }, 1000, ['g1', null, null]).height).toBe(29)
  })

  it("keeps a grouped legend's bars below the legend as Plotly draws it (A-I2)", () => {
    // a in a source group, b plain, c plain with the colour bar: three groups, so 10 + 3 x 19 + 2 x 10 = 87 px.
    const grouped: Figure = {
      data: [
        { type: 'scatter', mode: 'markers', name: 'a', legendgroup: 'g1', x: [1, 2], y: [1, 2] },
        { type: 'scatter', mode: 'markers', name: 'b', x: [1, 2], y: [2, 1] },
        { type: 'scatter', mode: 'markers', name: 'c', x: [1, 2], y: [1, 1], marker: { color: [1, 2], colorbar: {} } },
      ],
    }
    const { data, layout } = compose([grouped], { width: W, height: H })
    const rect = metaOf(layout).panels[0]!.rect, bar = (data[2]!.marker as { colorbar: Layout }).colorbar
    expect((bar.y as number) + (bar.len as number) / 2).toBeLessThanOrEqual(rect.y1 - (87 + 10) / plotH + 1e-9)
  })

  it('counts collected duplicates and pies as legend groups when sizing a legend (A-I2)', () => {
    // Collected: each of a, b, c is linked to its duplicate by a group, so a scope legend of a, b, c and the bar's
    // trace d has four groups: 10 + 4 x 19 + 3 x 10 = 116 px.
    const colours = ['#111', '#222', '#333']
    const plot = (bar: boolean): Figure => ({
      data: [
        ...['a', 'b', 'c'].map((name, k) => ({ type: 'scatter', mode: 'markers', name, x: [1, 2], y: [k, k], marker: { color: colours[k] } })),
        ...(bar ? [{ type: 'scatter', mode: 'markers', name: 'd', x: [1, 2], y: [3, 3], marker: { color: [1, 2], colorbar: {} } }] : []),
      ],
    })
    const { data, layout } = compose(wrap([plot(true), plot(false)], { guides: 'collect' }), { width: W, height: H })
    const rect = metaOf(layout).panels[0]!.rect, bar = (data[3]!.marker as { colorbar: Layout }).colorbar
    expect((bar.y as number) + (bar.len as number) / 2).toBeLessThanOrEqual(rect.y1 - (116 + 10) / plotH + 1e-9)
  })

  it('keeps the bars a quarter of the panel when a legend leaves them less, and warns (B-I1)', () => {
    const frame = { panel: { x0: 0, x1: 0.8, y0: 0, y1: 1 }, right: { x0: 0.8, x1: 1, y0: 0, y1: 1 }, bottom: { x0: 0, x1: 0.8, y0: 0, y1: 0 } }
    const placed = placeLegend({ width: 100, height: 500 }, frame, { width: plotW, height: plotH }, false, true)
    expect(placed.crowded).toBe(true)
    expect(placed.legend).toMatchObject({ yanchor: 'top', y: 1 })
    expect(placed.bars.right.y1).toBeCloseTo(0.25, 12)
    const roomy = placeLegend({ width: 100, height: 100 }, frame, { width: plotW, height: plotH }, false, true)
    expect(roomy.crowded).toBe(false)
    expect(roomy.bars.right.y1).toBeCloseTo(1 - 110 / plotH, 12)
  })

  it('names the tall-legend warning (B-I1)', () => {
    const many: Figure = { data: Array.from({ length: 30 }, (_, k) => ({ type: 'scatter', x: [1], y: [k], name: `t${k}` })) }
    const crowded = compose([many], { width: 700, height: 300 }).warnings.find(w => w.code === 'guides-crowded')
    expect(crowded?.message).toBe("A legend needs more height than its plot leaves it; it is anchored at the plot's top and may overlap what is below.")
  })
})

describe('pooled entries and the visibility a recipe gives (K4)', () => {
  const line = (name: string, visible?: Trace['visible']): Figure =>
    ({ data: [{ type: 'scatter', mode: 'lines', name, x: [1, 2], y: [1, 2], line: { color: '#f00' }, ...(visible === undefined ? {} : { visible }) }] })
  const heat: Figure = { data: [{ type: 'heatmap', z: [[0, 1], [2, 3]] }] }
  const size = { width: 960, height: 640 }
  /** Sources a and b each hold a red line; c a heatmap; the root (g1) collects. `recipeB` sets b's (p3's) visibility. */
  const composed = (b: Figure, recipeB?: true | 'legendonly', edit: (r: Recipe) => Recipe = r => r) => {
    const s = { a: line('T'), b, c: heat }
    let r = edit(createRecipe(['a', 'b', 'c'], { guides: 'collect' }))
    if (recipeB !== undefined) r = setTraceVisibility(r, 'p3', ownerKey('trace', b.data, 0, 'b'), recipeB)
    return composeRecipe(r, s, size)
  }
  const entries = (data: Trace[], name: string) => data.filter(t => t.name === name && t.showlegend !== false).length
  const barLen = (data: Trace[]) => (data.find(t => t.type === 'heatmap')!.colorbar as Layout).len as number
  const mergedWarnings = (out: { warnings: ComposeWarning[] }) => out.warnings.filter(w => w.code === 'legends-merged')

  it('pools a duplicate the same way whichever side hid it (K4)', () => {
    for (const out of [composed(line('T')), composed(line('T', 'legendonly'), true), composed(line('T'), 'legendonly')]) {
      expect(entries(out.data, 'T')).toBe(1)
      expect(barLen(out.data)).toBeCloseTo(0.9291, 4)
    }
  })

  it('warns when a pooled entry merges shown and hidden traces (K4)', () => {
    expect(mergedWarnings(composed(line('T')))).toEqual([])
    expect(mergedWarnings(composed(line('T'), 'legendonly'))).toEqual([{
      code: 'legends-merged',
      message: 'Legend entry "T" stands for traces shown in "p2" and hidden in "p3"; clicking it shows or hides them together. Set mergeLegends: false on group "g1" to list them apart.',
      panels: ['p2', 'p3'],
    }])
    expect(mergedWarnings(composed(line('T', 'legendonly'), true))).toEqual([])
    const hiddenFirst = composeRecipe(createRecipe(['b', 'a'], { guides: 'collect' }), { a: line('T'), b: line('T', 'legendonly') }, size)
    expect(mergedWarnings(hiddenFirst)).toEqual([{
      code: 'legends-merged',
      message: 'Legend entry "T" stands for traces shown in "p3" and hidden in "p2"; clicking it shows or hides them together. Set mergeLegends: false on group "g1" to list them apart.',
      panels: ['p2', 'p3'],
    }])
    // The shown trace represents the entry, so it draws active, not greyed.
    expect(hiddenFirst.data.find(t => t.name === 'T' && t.showlegend !== false)!.visible).toBeUndefined()
  })

  it('names the group that collects them when it has no id (K4)', () => {
    const out = compose(wrap([line('T'), line('T', 'legendonly')], { guides: 'collect' }))
    expect(out.warnings.filter(w => w.code === 'legends-merged').map(w => w.message)).toEqual([
      'Legend entry "T" stands for traces shown in "panel-1" and hidden in "panel-2"; clicking it shows or hides them together. Set mergeLegends: false on the group that collects them to list them apart.',
    ])
  })

  it("keeps a scope's entries apart under mergeLegends: false (K4)", () => {
    const apart = composed(line('T'), 'legendonly', r => setMergeLegends(r, 'g1', false))
    expect(entries(apart.data, 'T')).toBe(2)
    expect(apart.data.some(t => isCollectedGroup(t.legendgroup))).toBe(false)
    expect(mergedWarnings(apart)).toEqual([])
    const distinct = composeRecipe(createRecipe(['a', 'b', 'c'], { guides: 'collect' }), { a: line('T'), b: line('U'), c: heat }, size)
    expect(barLen(apart.data)).toBeCloseTo(barLen(distinct.data), 9)
    expect(barLen(apart.data)).not.toBeCloseTo(0.9291, 4)
    const plain = compose(wrap([line('T'), line('T'), heat], { guides: 'collect', mergeLegends: false }))
    expect(entries(plain.data, 'T')).toBe(2)
  })
})

describe('horizontal legends wider than their cell (K1)', () => {
  const OVERLAP = "A horizontal legend is wider than its plot's cell and may overlap its neighbour; widen the figure, shorten its labels, or drag it."
  /** Four 12-character entries in a horizontal legend. */
  const horizontal = (): Figure => ({
    data: [1, 2, 3, 4].map(k => ({ type: 'scatter', mode: 'markers', x: [1, 2], y: [k, k + 1], name: `Entry name ${k}` })),
    layout: { legend: { orientation: 'h' } },
  })
  const overlaps = (out: { warnings: ComposeWarning[] }) => out.warnings.filter(w => w.message === OVERLAP)

  it('warns when two adjacent horizontal legends are wider than their cells', () => {
    expect(overlaps(compose(row(horizontal(), horizontal()), { width: 500, height: 400 }))).toEqual([{ code: 'guides-crowded', message: OVERLAP, panels: ['panel-1', 'panel-2'] }])
    expect(overlaps(compose(row(horizontal(), horizontal()), { width: 1600, height: 400 }))).toEqual([])
  })

  it("does not warn for a lone panel's horizontal legend", () => {
    const long: Figure = { ...horizontal(), data: horizontal().data.map(t => ({ ...t, name: `${t.name as string} with a much longer label` })) }
    expect(overlaps(compose([long], { width: 300, height: 400 }))).toEqual([])
  })
})

describe('pies in a collected legend (K6)', () => {
  it("keeps pies in different groups apart in a collected legend's estimate", () => {
    const pie = (label: string, group?: string): Figure => ({ data: [{ type: 'pie', labels: [label], values: [1], ...(group === undefined ? {} : { legendgroup: group }) }] })
    const heatmap: Figure = { data: [{ type: 'heatmap', z: [[0, 1], [2, 3]] }] }
    const len = (figs: Figure[]) =>
      (compose(wrap(figs.map(f => plot(f)), { guides: 'collect' }), { width: 960, height: 640 }).data.find(t => t.type === 'heatmap')!.colorbar as Layout).len as number
    const grouped = len([pie('A', 'g1'), pie('A', 'g2'), heatmap])
    expect(grouped).toBeCloseTo(len([pie('A', 'g1'), pie('B', 'g2'), heatmap]), 9)
    expect(grouped).not.toBeCloseTo(len([pie('A'), pie('A'), heatmap]), 4)
    // Within one plot too: its two source groups are two legend groups, so a shared label is listed twice.
    const both = (a: string, b: string, ga: string, gb: string): Figure =>
      ({ data: [pie(a, ga).data[0]!, pie(b, gb).data[0]!] })
    const inOne = len([both('A', 'A', 'g1', 'g2'), heatmap])
    expect(inOne).toBeCloseTo(len([both('A', 'B', 'g1', 'g2'), heatmap]), 9)
    expect(inOne).not.toBeCloseTo(len([both('A', 'A', 'g1', 'g1'), heatmap]), 4)
  })
})

describe('a collected legend style', () => {
  const styled = { orientation: 'h', bgcolor: '#f00' }
  const heatmapWithLegendStyle: Figure = { data: [{ type: 'heatmap', z: [[0, 1]] }], layout: { legend: styled } }
  const collected = (children: Figure[]) => compose(wrap(children.map(f => plot(f)), { guides: 'collect' })).layout.legend as Layout

  it("takes a scope legend's style from the first plot that lists entries (K2)", () => {
    for (const legend of [collected([heatmapWithLegendStyle, two('a')]), collected([two('a'), heatmapWithLegendStyle])]) {
      expect(legend.orientation).toBeUndefined()
      expect(legend.bgcolor).toBeUndefined()
    }
    const silent = two('z', { showlegend: false, legend: styled })
    expect(collected([silent, two('a')]).bgcolor).toBeUndefined()
    expect(collected([heatmapWithLegendStyle, two('a', { legend: { bgcolor: '#0f0' } })]).bgcolor).toBe('#0f0')
  })
})
