// Guides plan, M3 Task 12: stored legend and colour-bar positions. A dragged guide floats at its page position,
// written in paper coordinates with compose's final margins and size, and gives its strip room back.
// (Task 13 ruling: container coordinates would keep a guide put, but Plotly's auto-margin pushes the plotting area
// clear of a container-referenced guide, so one dropped over the plot would squeeze it.)
import { describe, expect, it } from 'vitest'
import { composeRecipe, composeRecipeDrawn } from '../../src/recipe/compose-recipe'
import { createRecipe } from '../../src/recipe/create'
import { setColourBarPosition, setLegendPosition, setTraceVisibility } from '../../src/recipe/edits'
import { parseRecipe } from '../../src/recipe/parse'
import { ownerKey } from '../../src/recipe/sources'
import { findPanel } from '../../src/recipe/tree'
import type { Recipe } from '../../src/recipe/types'
import type { ComposeMeta, Figure, GuidePosition, Layout, Trace } from '../../src/types'
import { allFinite, deepFreeze } from '../helpers'

const metaOf = (layout: Layout) => (layout.meta as { compose: ComposeMeta }).compose
const named = (name: string, y: number): Trace => ({ type: 'scatter', mode: 'markers', name, x: [1, 2], y: [y, y + 1], marker: { color: name === 'a' ? '#111' : '#222' } })
const heat = (extra: Partial<Trace> = {}): Trace => ({ type: 'heatmap', z: [[0, 1], [2, 3]], ...extra })
/** a: two listed scatters (a legend of its own); b: a heatmap with its bar; c: one plain scatter. */
const sources = (): Record<string, Figure> => ({
  a: { data: [named('a', 1), named('b', 2)] },
  b: { data: [heat()] },
  c: { data: [{ type: 'scatter', x: [1, 2], y: [1, 2] }] },
})
const size = { width: 960, height: 640 }
/** A page position in the paper coordinates of a 960 × 640 figure with the default margins (l 60, r 20, t 40, b 50). */
const paper = (x: number, y: number) => ({ x: expect.closeTo((x * 960 - 60) / 880, 9), y: expect.closeTo((y * 640 - 50) / 550, 9), xref: 'paper', yref: 'paper' })
const at = (x: number, y: number, xanchor: GuidePosition['xanchor'] = 'left', yanchor: GuidePosition['yanchor'] = 'top'): GuidePosition => ({ x, y, xanchor, yanchor })
const barKey = (s: Record<string, Figure>, source: string, index = 0) => ownerKey('trace', s[source]!.data, index, source)
const panelOf = (layout: Layout, id: string) => metaOf(layout).panels.find(p => p.id === id)!
const strip = (layout: Layout, id: string) => { const p = panelOf(layout, id); return p.cell.x1 - p.rect.x1 }

describe('stored guide positions in the recipe', () => {
  it('parses stored legend and bar positions and rejects non-finite ones with a path', () => {
    const s = sources()
    const r: Recipe = { ...createRecipe(['a', 'b']) }
    const good = { ...r, root: { ...r.root, legend: at(0.9, 0.5), children: [{ ...r.root.children[0]!, legend: at(0.1, 0.9, 'center', 'middle') }, { ...r.root.children[1]!, colorbars: { [barKey(s, 'b')]: at(0.5, 0.1, 'right', 'bottom') } }] } }
    expect(parseRecipe(JSON.parse(JSON.stringify(good)))).toEqual(good)
    const bad = (patch: Record<string, unknown>, path: string) =>
      expect(() => parseRecipe({ ...r, root: { ...r.root, children: [{ ...r.root.children[0]!, ...patch }, r.root.children[1]!] } })).toThrow(expect.objectContaining({ code: 'bad-value', path }))
    bad({ legend: { ...at(0, 0), x: Number.NaN } }, 'root.children[0].legend.x')
    bad({ legend: { ...at(0, 0), y: Infinity } }, 'root.children[0].legend.y')
    bad({ legend: { ...at(0, 0), xanchor: 'auto' } }, 'root.children[0].legend.xanchor')
    bad({ legend: { x: 0, y: 0, xanchor: 'left' } }, 'root.children[0].legend.yanchor')
    bad({ legend: { ...at(0, 0), xref: 'paper' } }, 'root.children[0].legend.xref')
    bad({ colorbars: { k: { ...at(0, 0), yanchor: 'center' } } }, 'root.children[0].colorbars.k.yanchor')
    expect(() => parseRecipe({ ...r, root: { ...r.root, legend: 'here' } })).toThrow(expect.objectContaining({ code: 'bad-value', path: 'root.legend' }))
  })

  it('setLegendPosition and setColourBarPosition store and clear without touching anything else', () => {
    const r = deepFreeze(createRecipe(['a', 'b']))
    expect(findPanel(setLegendPosition(r, 'p2', at(0.2, 0.8)), 'p2').legend).toEqual(at(0.2, 0.8))
    expect(setLegendPosition(r, 'g1', at(0.9, 0.5)).root.legend).toEqual(at(0.9, 0.5))
    expect(setLegendPosition(setLegendPosition(r, 'p2', at(0.2, 0.8)), 'p2', undefined)).toStrictEqual(r)
    expect(setLegendPosition(setLegendPosition(r, 'g1', at(0.9, 0.5)), 'g1', undefined)).toStrictEqual(r)
    const stored = setColourBarPosition(r, 'p3', 'uid:z', at(0.5, 0.1))
    expect(findPanel(stored, 'p3').colorbars).toEqual({ 'uid:z': at(0.5, 0.1) })
    expect(setColourBarPosition(setColourBarPosition(stored, 'p3', 'uid:w', at(0, 0)), 'p3', 'uid:w', undefined)).toStrictEqual(stored)
    expect(setColourBarPosition(stored, 'p3', 'uid:z', undefined)).toStrictEqual(r)
    expect(() => setLegendPosition(r, 'p9', at(0, 0))).toThrow(expect.objectContaining({ code: 'unknown-id' }))
    expect(() => setLegendPosition(r, 'p2', { ...at(0, 0), x: Number.NaN })).toThrow(expect.objectContaining({ code: 'bad-value' }))
    expect(() => setColourBarPosition(r, 'g1', 'uid:z', at(0, 0))).toThrow(expect.objectContaining({ code: 'unknown-id' }))
    expect(() => setColourBarPosition(r, 'p3', '', at(0, 0))).toThrow(expect.objectContaining({ code: 'bad-value' }))
    expect(() => setColourBarPosition(r, 'p3', 'uid:z', { ...at(0, 0), yanchor: 'auto' } as unknown as GuidePosition)).toThrow(expect.objectContaining({ code: 'bad-value' }))
  })

  it('a dragged legend floats and its panel takes back the room', () => {
    const s = sources(), r = createRecipe(['a', 'c'])
    expect(strip(composeRecipe(r, s, size).layout, 'p2')).toBeGreaterThan(0.05)
    const out = composeRecipe(setLegendPosition(r, 'p2', at(0.42, 0.95, 'center', 'top')), s, size)
    expect(out.layout.legend).toMatchObject({ ...paper(0.42, 0.95), xanchor: 'center', yanchor: 'top' })
    expect(strip(out.layout, 'p2')).toBeCloseTo(0, 9)
    expect(out.warnings).toEqual([])
  })

  it("a dragged collect scope's legend floats and the scope takes back the room", () => {
    const s = sources(), r = createRecipe(['a', 'c'], { guides: 'collect' })
    const before = composeRecipe(r, s, size).layout
    const out = composeRecipe(setLegendPosition(r, 'g1', at(0.5, 0.02, 'center', 'bottom')), s, size)
    expect(out.layout.legend).toMatchObject({ ...paper(0.5, 0.02), xanchor: 'center', yanchor: 'bottom' })
    expect(Math.max(...metaOf(out.layout).panels.map(p => p.rect.x1))).toBeGreaterThan(Math.max(...metaOf(before).panels.map(p => p.rect.x1)) + 0.05)
    expect(out.warnings).toEqual([])
  })

  it('a dragged bar floats and its track loses the strip', () => {
    const s = sources(), r = createRecipe(['b', 'c'])
    expect(strip(composeRecipe(r, s, size).layout, 'p2')).toBeGreaterThan(0.05)
    const out = composeRecipe(setColourBarPosition(r, 'p2', barKey(s, 'b'), at(0.02, 0.5, 'left', 'middle')), s, size)
    const p = panelOf(out.layout, 'p2'), bar = out.data[0]!.colorbar as Layout
    expect(bar).toMatchObject({ ...paper(0.02, 0.5), xanchor: 'left', yanchor: 'middle', lenmode: 'fraction' })
    expect(bar.len).toBeCloseTo(p.rect.y1 - p.rect.y0, 9) // the automatic length along its plot
    expect(strip(out.layout, 'p2')).toBeCloseTo(0, 9)
  })

  it("gives a panel's other bar the whole strip when one of its bars is dragged", () => {
    const coloured: Trace = { type: 'scatter', mode: 'markers', x: [1, 2], y: [1, 2], showlegend: false, marker: { color: [1, 2], colorbar: { title: { text: 'other' } } } }
    const s = { ...sources(), d: { data: [heat(), coloured] } }
    const out = composeRecipe(setColourBarPosition(createRecipe(['d']), 'p2', barKey(s, 'd'), at(0.5, 0.5)), s, size)
    const p = panelOf(out.layout, 'p2'), other = (out.data[1]!.marker as Layout).colorbar as Layout
    expect(other).toMatchObject({ xref: 'paper', yref: 'paper' })
    expect(other.len).toBeCloseTo(p.rect.y1 - p.rect.y0, 9)
  })

  it('clamps an out-of-figure stored position', () => {
    const s = sources()
    const r = setColourBarPosition(setLegendPosition(createRecipe(['a', 'b']), 'p2', at(1e9, -5)), 'p3', barKey(s, 'b'), at(-0.5, 7))
    const out = composeRecipe(r, s, size)
    expect(out.layout.legend).toMatchObject(paper(1, 0))
    expect(out.data[2]!.colorbar).toMatchObject(paper(0, 1))
  })

  it('skips a stored guide whose owner no longer resolves, or no longer draws', () => {
    const s = sources()
    let r = createRecipe(['c', 'b'])
    r = setLegendPosition(r, 'p2', at(0.5, 0.5)) // c is a single trace: it draws no legend
    r = setLegendPosition(r, 'g1', at(0.5, 0.5)) // the root does not collect
    r = setColourBarPosition(r, 'p3', 'uid:gone', at(0.5, 0.5))
    const out = composeRecipe(r, s, size)
    const stale = (o: typeof out) => o.warnings.filter(w => w.code === 'stale-override').map(w => [w.message, w.panels])
    expect(stale(out)).toEqual([
      ['Panel "p3": colour bar uid:gone no longer resolves; the edit is skipped.', ['p3']],
      ['Group "g1": its dragged legend no longer draws; the edit is skipped.', ['p2', 'p3']],
      ['Panel "p2": its dragged legend no longer draws; the edit is skipped.', ['p2']],
    ])
    expect(out.layout.legend).toBeUndefined()
    expect(out.data[1]!.colorbar).toMatchObject({ xref: 'paper' })

    // A group names the panels placed under it (T23); a panel the design dropped names none.
    const nested = parseRecipe({ ...createRecipe([]), nextId: 6, root: { kind: 'composition', id: 'g1', layout: {}, children: [
      { kind: 'panel', id: 'p2', source: 'a' },
      { kind: 'composition', id: 'g3', layout: { guides: 'collect' }, legend: at(0.5, 0.5), children: [{ kind: 'panel', id: 'p4', source: 'b' }, { kind: 'panel', id: 'p5', source: 'b' }] },
    ] } })
    expect(stale(composeRecipe(nested, s, size))).toEqual([['Group "g3": its dragged legend no longer draws; the edit is skipped.', ['p4', 'p5']]])
    const dropped = setColourBarPosition({ ...createRecipe(['a', 'b']), root: { ...createRecipe(['a', 'b']).root, layout: { design: 'A' } } }, 'p3', barKey(s, 'b'), at(0.5, 0.5))
    expect(stale(composeRecipe(dropped, s, size))).toEqual([[`Panel "p3": its dragged colour bar ${barKey(s, 'b')} no longer draws; the edit is skipped.`, []]])
  })

  it('a dragged collected bar goes stale when its trace is hidden, and the next representative returns to the strip', () => {
    const s = { a: { data: [heat()] }, b: { data: [heat()] } }
    const r = setColourBarPosition(createRecipe(['a', 'b'], { guides: 'collect' }), 'p2', barKey(s, 'a'), at(0.5, 0.95, 'center', 'top'))
    const floating = composeRecipe(r, s, size)
    expect(floating.data[0]!.colorbar).toMatchObject(paper(0.5, 0.95))
    expect(floating.data[1]!.showscale).toBe(false)
    expect(Math.max(...metaOf(floating.layout).panels.map(p => p.rect.x1))).toBeCloseTo(1, 9) // no scope strip
    const hidden = composeRecipe(setTraceVisibility(r, 'p2', barKey(s, 'a'), 'legendonly'), s, size)
    expect(hidden.warnings).toContainEqual(expect.objectContaining({ code: 'stale-override', panels: ['p2'] }))
    expect(hidden.data[1]!.colorbar).toMatchObject({ xref: 'paper', yref: 'paper' })
    expect(hidden.data[1]!.showscale).not.toBe(false)
    expect(Math.max(...metaOf(hidden.layout).panels.map(p => p.rect.x1))).toBeLessThan(0.95) // the strip is back
  })
})

describe('M3 gate', () => {
  it('keeps strip room for a listed bar that stands beside its dragged twin (reviewer A I1)', () => {
    // Two listed coloured scatters: a legend click could hide either alone, so both bars stand (M2 review F4).
    const listed = (): Figure => ({ data: [{ type: 'scatter', mode: 'markers', name: 'p', x: [1, 2], y: [1, 2], marker: { color: [1, 2], colorbar: {} } }] })
    const s = { a: listed(), b: listed() }
    // The scope's legend is dragged too, so only the bars ask for strip room.
    const r = setLegendPosition(setColourBarPosition(createRecipe(['a', 'b'], { guides: 'collect' }), 'p2', barKey(s, 'a'), at(0.5, 0.95, 'center', 'top')), 'g1', at(0.1, 0.1))
    const out = composeRecipe(r, s, size), right = Math.max(...metaOf(out.layout).panels.map(p => p.rect.x1))
    expect(right).toBeLessThan(0.95) // the scope keeps a strip for the bar that stands
    const standing = (out.data[1]!.marker as Layout).colorbar as Layout
    expect(standing).toMatchObject({ xref: 'paper' })
    expect(standing.x as number).toBeGreaterThanOrEqual(right - 1e-9)
    expect(standing.x as number).toBeLessThan(1)
  })
})

describe('dragged colour-axis bars (guides plan, M4 Task 16)', () => {
  const axisSource = (): Figure => ({ data: [heat({ coloraxis: 'coloraxis' })], layout: { coloraxis: { colorscale: 'Viridis' } } })
  it('a dragged colour-axis bar floats and its strip is given back', () => {
    const s = { ...sources(), v: axisSource() }, r = createRecipe(['v', 'c'])
    expect(strip(composeRecipe(r, s, size).layout, 'p2')).toBeGreaterThan(0.02)
    const out = composeRecipe(setColourBarPosition(r, 'p2', 'coloraxis:coloraxis', at(0.3, 0.6, 'left', 'middle')), s, size)
    const p = panelOf(out.layout, 'p2'), bar = (out.layout.coloraxis as Layout).colorbar as Layout
    expect(bar).toMatchObject({ ...paper(0.3, 0.6), xanchor: 'left', yanchor: 'middle', lenmode: 'fraction' })
    expect(bar.len).toBeCloseTo(p.rect.y1 - p.rect.y0, 9)
    expect(strip(out.layout, 'p2')).toBeCloseTo(0, 9)
    expect(out.warnings).toEqual([])
  })
  it('skips a stored colour-axis bar whose axis no longer draws', () => {
    const s = { ...sources(), v: axisSource() }
    const hidden = { v: { ...axisSource(), layout: { coloraxis: { colorscale: 'Viridis', showscale: false } } } }
    let r = setColourBarPosition(createRecipe(['v']), 'p2', 'coloraxis:coloraxis', at(0.3, 0.6))
    expect(composeRecipe(r, hidden, size).warnings).toEqual([expect.objectContaining({ code: 'stale-override', panels: ['p2'], message: expect.stringContaining('no longer draws') })])
    r = setColourBarPosition(createRecipe(['v']), 'p2', 'coloraxis:coloraxis2', at(0.3, 0.6)) // the source has no coloraxis2
    expect(composeRecipe(r, s, size).warnings).toEqual([expect.objectContaining({ code: 'stale-override', panels: ['p2'], message: expect.stringContaining('no longer resolves') })])
  })
  it('floats a collected axis with the axes merged into it', () => {
    const s = { v: axisSource(), w: axisSource() }
    const r = setColourBarPosition(createRecipe(['v', 'w'], { guides: 'collect' }), 'p2', 'coloraxis:coloraxis', at(0.5, 0.95, 'center', 'top'))
    const out = composeRecipe(r, s, size)
    expect(out.data.map(t => t.coloraxis)).toEqual(['coloraxis', 'coloraxis'])
    expect((out.layout.coloraxis as Layout).colorbar).toMatchObject(paper(0.5, 0.95))
    expect(Math.max(...metaOf(out.layout).panels.map(p => p.rect.x1))).toBeCloseTo(1, 9)
    expect(out.warnings).toEqual([])
  })
})

describe('M4 gate', () => {
  it('keeps two merged colour axes merged when a legend click hides one plot (reviewer B I1)', () => {
    const axisSource = (): Figure => ({ data: [heat({ coloraxis: 'coloraxis', name: 'h', showlegend: true })], layout: { coloraxis: { colorscale: 'Viridis' } } })
    const s = { v: axisSource(), w: axisSource() }
    const r = createRecipe(['v', 'w'], { guides: 'collect' })
    const hidden = composeRecipe(setTraceVisibility(r, 'p2', barKey(s, 'v'), 'legendonly'), s, size)
    expect(hidden.data.map(t => [t.coloraxis, t.visible])).toEqual([['coloraxis', 'legendonly'], ['coloraxis', undefined]])
    expect(hidden.layout.coloraxis2).toBeUndefined()
  })
})

describe('review P2: margins Plotly drew', () => {
  it('places a dragged guide with the margins Plotly drew, when the editor passes them', () => {
    const s = sources(), r = setColourBarPosition(createRecipe(['b']), 'p2', barKey(s, 'b'), at(0.5, 0.5, 'left', 'middle'))
    // Automargin widened the left margin to 329 px of a 960 px figure.
    const drawn = { t: 40, r: 20, b: 50, l: 329 }
    const bar = composeRecipeDrawn(r, s, size, drawn).data[0]!.colorbar as Layout
    expect(bar.x).toBeCloseTo((0.5 * 960 - 329) / (960 - 329 - 20), 12)
    expect(bar.y).toBeCloseTo((0.5 * 640 - 50) / (640 - 40 - 50), 12)
    expect(composeRecipe(r, s, size).data[0]!.colorbar).toMatchObject(paper(0.5, 0.5))
  })
})

describe('measured legend sizes (Task 18)', () => {
  it('uses a measured legend size when the editor gives one', () => {
    const s = sources(), r = createRecipe(['a', 'c'])
    const plain = composeRecipeDrawn(r, s, size)
    const estimate = metaOf(plain.layout).legends[0]!.estimate
    expect(estimate.width).toBeGreaterThan(0)
    expect(estimate.width).toBeLessThan(250)
    const measured = composeRecipeDrawn(r, s, size, undefined, new Map([['p2', { width: 250, height: 40 }]]))
    expect(metaOf(measured.layout).legends[0]!.estimate).toEqual({ width: 250, height: 40 })
    expect(strip(measured.layout, 'p2') * 880).toBeCloseTo(strip(plain.layout, 'p2') * 880 + (250 - estimate.width), 6)
    expect(composeRecipeDrawn(r, s, size, undefined, new Map([['p9', { width: 250, height: 40 }]])).layout).toEqual(plain.layout)
  })
})

describe('floated and source colour bars side by side (K11)', () => {
  it('converts only the bars compose floated', () => {
    const undrawn = heat({ visible: 'legendonly', colorbar: { xref: 'container' } })
    const s: Record<string, Figure> = { a: { data: [heat(), undrawn] } }
    const r = setColourBarPosition(createRecipe(['a']), 'p2', barKey(s, 'a', 0), at(0.5, 0.5))
    const out = composeRecipe(r, s, size)
    expect(out.data[0]!.colorbar).toMatchObject({ xref: 'paper', yref: 'paper' })
    expect(out.data[1]!.colorbar).toEqual({ xref: 'container' })
    expect(allFinite(out.data)).toBe(true)
    expect(allFinite(out.layout)).toBe(true)
  })

  it('gives an untitled horizontal bar dragged above the plot an empty title (Task 17)', () => {
    // Measured on both bundles: such a bar pushes the top margin to 118 px untitled and 100 px with an empty title.
    const s: Record<string, Figure> = { a: { data: [heat({ colorbar: { orientation: 'h' } }), heat({ colorbar: { orientation: 'h', title: { text: 'Level' } } })] } }
    const r = setColourBarPosition(setColourBarPosition(createRecipe(['a']), 'p2', barKey(s, 'a', 0), at(0.5, 0.97, 'center', 'bottom')), 'p2', barKey(s, 'a', 1), at(0.5, 0.97, 'center', 'bottom'))
    const out = composeRecipe(r, s, size)
    const [untitled, titled] = [0, 1].map(k => out.data[k]!.colorbar as Layout)
    expect(untitled!.y as number).toBeGreaterThanOrEqual(1)
    expect(untitled!.title).toEqual({ text: '' })
    expect((titled!.title as Layout).text).toBe('Level')
    // Inside the plot area the bar pushes nothing, and keeps no title.
    const inside = composeRecipe(setColourBarPosition(createRecipe(['a']), 'p2', barKey(s, 'a', 0), at(0.5, 0.5, 'center', 'bottom')), s, size)
    expect((inside.data[0]!.colorbar as Layout).title).toBeUndefined()
  })
})
