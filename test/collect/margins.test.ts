// Sizing the left and right margins together from measured outer-label requests (auto-margins plan, Tasks 3-4).
import { describe, expect, it } from 'vitest'
import { sizeMargins, type MarginRequest } from '../../src/collect/margins'
import { edgeNeed, edgeRoom, titleClearance } from '../../src/collect/room'
import { column, compose, composeRecipe, createRecipe, plot, row, setAxisCollection, spacer, wrap, type ComposeResult } from '../../src/index'
import type { Figure, Layout } from '../../src/types'
import { p1, p5l, p6, size as figureSize } from './fixtures'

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
  it('finds the smallest feasible integer margins even when the two requests strongly couple', () => {
    const requests = [left('a', 479.46, 0.499), right('b', 479.46, 0.499)]
    expect(size(requests)).toEqual({ l: 210, r: 210, capped: [] })
  })
  it('rounding at a fractional plotting-space limit never takes space below it', () => {
    const out = size([left('a', 400)], { r: 520.25 })
    expect(out.l).toBe(119)
    expect(W - out.l - out.r).toBeGreaterThanOrEqual(W / 3)
    expect(out.capped).toEqual([{ side: 'left', applied: 119, requested: 400, panels: ['a'] }])
    expect(size([], { r: W })).toEqual({ l: 60, r: W, capped: [] })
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

// ---- Task 4: compose sizes its automatic side margins from the plots that face them.
const marginOf = (out: ComposeResult) => out.layout.margin as { l: number; r: number; t: number; b: number }
const titled = (out: ComposeResult, text: string) => ((out.layout.annotations ?? []) as Layout[]).filter(a => a.text === text)
const nativeTitles = (out: ComposeResult, text: string) => Object.entries(out.layout)
  .filter(([k, v]) => /^yaxis\d*$/.test(k) && typeof v === 'object' && ((v as Layout).title as Layout | undefined)?.text === text).length
const COLLECT = { axes: 'collect', axisTitles: 'collect' } as const
const longLabels = (options: Record<string, unknown> = {}) => compose(wrap([p5l, p5l, p5l, p6], { ncol: 2, nrow: 2, ...COLLECT }), { ...figureSize, ...options })
const withY = (figure: Figure, extra: Layout): Figure => ({ ...figure, layout: { ...figure.layout, yaxis: { ...(figure.layout!.yaxis as Layout), ...extra } } })
const withX = (figure: Figure, extra: Layout): Figure => ({ ...figure, layout: { ...figure.layout, xaxis: { ...(figure.layout!.xaxis as Layout), ...extra } } })
/** p5l's left need: its tick labels plus its title's clearance, independently of compose. */
const p5lNeed = () => {
  const yaxis = p5l.layout!.yaxis as Layout
  return titleClearance(edgeRoom(p5l, 'left', { labels: false, title: true })!, yaxis.title as Layout, 12)!.need
}
const domainOf = (out: ComposeResult, key: string) => ((out.layout[key] as Layout).domain as number[])

describe('compose sizes the automatic side margins (Task 4)', () => {
  it('long-axis-labels draws one shared y title at the default margin, sized from its labels and title', () => {
    const out = longLabels()
    expect(marginOf(out).l).toBe(Math.ceil(p5lNeed()))
    expect(marginOf(out).r).toBe(20)
    expect(titled(out, 'disp')).toHaveLength(1)
    expect(nativeTitles(out, 'disp')).toBe(0)
    expect(out.warnings.map(w => w.code)).not.toContain('margin-capped')
  })
  it('a margin the caller set is kept: 60 falls back to a native title per row, 260 shares one', () => {
    const sixty = longLabels({ margin: { l: 60 } })
    expect(marginOf(sixty).l).toBe(60)
    expect(titled(sixty, 'disp')).toHaveLength(0)
    expect(nativeTitles(sixty, 'disp')).toBe(2)
    const wide = longLabels({ margin: { l: 260 } })
    expect(marginOf(wide).l).toBe(260)
    expect(titled(wide, 'disp')).toHaveLength(1)
    expect(marginOf(longLabels({ margin: { l: 0 } })).l).toBe(0)
  })
  it('composeRecipe sizes the same margins, and a recipe margin wins per side over the host option', () => {
    const recipe = setAxisCollection(createRecipe(['a', 'a', 'a', 'b'], { ncol: 2, nrow: 2 }), 'g1', 'collect', 'collect')
    expect(marginOf(composeRecipe(recipe, { a: p5l, b: p6 }, figureSize))).toEqual(marginOf(longLabels()))
    const right = withY(p5l, { side: 'right' })
    const own = { ...createRecipe(['a']), options: { margin: { l: 70 } } }
    expect(marginOf(composeRecipe(own, { a: right }, figureSize))).toMatchObject({ l: 70 })
    expect(marginOf(composeRecipe(own, { a: right }, figureSize)).r).toBeGreaterThan(20)
    const both = composeRecipe(own, { a: p5l }, { ...figureSize, margin: { l: 80, r: 30 } })
    expect(marginOf(both)).toMatchObject({ l: 70, r: 30 })
  })
  it('labels that fit keep the floors: plain numbers, short tick text, pies, an empty recipe', () => {
    const short = withY(p1, { tickvals: [100, 200], ticktext: ['a', 'b'] })
    const pie: Figure = { data: [{ type: 'pie', labels: ['a', 'b'], values: [1, 2] }] }
    for (const out of [compose(p1, figureSize), compose(wrap([p1, p1, p1, p6], { ncol: 2, ...COLLECT }), figureSize), compose(short, figureSize), compose(wrap([pie, pie]), figureSize)])
      expect(marginOf(out)).toMatchObject({ l: 60, r: 20 })
    expect(marginOf(composeRecipe(createRecipe([]), {}, figureSize))).toMatchObject({ l: 60, r: 20 })
  })
  it('a lone long-label plot grows to its labels and native title', () => {
    const need = edgeNeed(p5l, 'left', { labels: false, title: false })
    expect(need.kind).toBe('measured')
    expect(marginOf(compose(p5l, figureSize)).l).toBe(Math.ceil((need as { room: number }).room))
  })
})

describe('which plots face a side (Task 4)', () => {
  it('an empty design cell lends its room; a spacer or a plot of the same width blocks', () => {
    const empty = compose(wrap([p5l], { design: '#A', widths: [1, 20] }), figureSize)
    const m = marginOf(empty), inset = domainOf(empty, 'xaxis')[0]!
    expect(m.l).toBeGreaterThan(60)
    expect(m.l).toBeLessThan(Math.ceil(p5lNeed()))
    expect(m.l + inset * (figureSize.width - m.l - m.r)).toBeGreaterThanOrEqual(p5lNeed() - 1e-6)
    expect(marginOf(compose(wrap([spacer(), p5l], { ncol: 2, widths: [1, 20] }), figureSize)).l).toBe(60)
    expect(marginOf(compose(wrap([p1, p5l], { ncol: 2, widths: [1, 20] }), figureSize)).l).toBe(60)
  })
  it('a plot spanning rows is blocked by a neighbour along part of its edge; free along all of it, it grows', () => {
    // Design letters follow the children: A is the long-label plot spanning both rows, B the neighbour in row 1.
    expect(marginOf(compose(wrap([p5l, p1], { design: 'BA\n#A', widths: [1, 20] }), figureSize)).l).toBe(60)
    expect(marginOf(compose(wrap([p5l], { design: '#A\n#A', widths: [1, 20] }), figureSize)).l).toBeGreaterThan(60)
  })
  it('a nested plot at the edge asks; a dropped plot asks nothing', () => {
    expect(marginOf(compose(column(row(p5l, p1), p1), figureSize)).l).toBeGreaterThan(60)
    const dropped = compose(wrap([p1, p5l], { design: 'A' }), figureSize)
    expect(dropped.warnings.map(w => w.code)).toContain('dropped-panels')
    expect(marginOf(dropped).l).toBe(60)
  })
  it('an inset domain lends its room: the margin plus the inset share fits the need', () => {
    // 0.05 of the plotting width: too little alone at the 60 px floor (60 + 44 px), so the margin grows by the rest.
    const out = compose(withX(p5l, { domain: [0.05, 1] }), figureSize)
    const m = marginOf(out), inset = domainOf(out, 'xaxis')[0]!
    expect(m.l).toBeGreaterThan(60)
    expect(m.l).toBeLessThan(Math.ceil(p5lNeed()))
    expect(m.l + inset * (figureSize.width - m.l - m.r)).toBeGreaterThanOrEqual(p5lNeed() - 1e-6)
  })
  it('the right side: a bare right axis grows; its own legend strip or a collected one blocks; a bottom legend does not', () => {
    const right = withY(p5l, { side: 'right' })
    expect(marginOf(compose(right, figureSize)).r).toBeGreaterThan(20)
    // The bench plots turn their legends off; these show one.
    const named = (figure: Figure, layout: Layout = {}): Figure => ({
      data: ['a', 'b'].map(name => ({ ...figure.data[0]!, name, showlegend: true })), layout: { ...figure.layout, showlegend: true, ...layout },
    })
    const legendX = (out: ComposeResult) => Object.entries(out.layout).filter(([k]) => /^legend\d*$/.test(k)).map(([, v]) => v as Layout)
    // Its own vertical legend stands in a strip right of the plot: shown by the legend's place past the domain.
    const strip = compose(named(right), figureSize)
    expect(legendX(strip).some(l => (l.x as number) >= domainOf(strip, 'xaxis')[1]! - 1e-9)).toBe(true)
    expect(marginOf(strip).r).toBe(20)
    // A horizontal legend stands below the plot, so the right side is still open.
    const below = compose(named(right, { legend: { orientation: 'h' } }), figureSize)
    expect(legendX(below).some(l => (l.y as number) < domainOf(below, 'yaxis')[0]!)).toBe(true)
    expect(marginOf(below).r).toBeGreaterThan(20)
    // A collected legend's strip stands right of the whole group.
    const pooled = compose(wrap([named(p1), right], { ncol: 2, guides: 'collect' }), figureSize)
    expect(legendX(pooled).some(l => (l.x as number) >= domainOf(pooled, 'xaxis2')[1]! - 1e-9)).toBe(true)
    expect(marginOf(pooled).r).toBe(20)
  })
  it('a shared title over guessed labels asks nothing: the floors stand and each row keeps its own (M2 gate)', () => {
    // Plain numbers on right and top axes: the four-character guess never widens a margin, a shared title included.
    const p = withX(withY(p1, { side: 'right' }), { side: 'top' })
    const out = compose(wrap([p, p, p, p], { ncol: 2, axes: 'collect' }), figureSize)
    expect(marginOf(out)).toMatchObject({ l: 60, r: 20 })
    expect(titled(out, 'disp')).toHaveLength(0)
  })
  it("another plot's guide strip in the column is room, not a blocker (M2 gate, reviewer A 1)", () => {
    // The column's strip is as wide as its widest guide (the legend of the plot above); beside the long-label plot it is empty.
    const named: Figure = { data: ['a', 'b'].map(name => ({ ...p1.data[0]!, name, showlegend: true })), layout: { ...p1.layout, showlegend: true } }
    const right = withY(p5l, { side: 'right' })
    const out = compose(column(named, right), figureSize)
    const legend = Object.entries(out.layout).find(([k]) => /^legend\d*$/.test(k))![1] as Layout
    expect(legend.x as number).toBeGreaterThanOrEqual(domainOf(out, 'xaxis2')[1]! - 1e-9) // the strip is there
    const m = marginOf(out), inset = 1 - domainOf(out, 'xaxis2')[1]!
    const need = (edgeNeed(right, 'right', { labels: false, title: false }) as { room: number }).room
    expect(m.r + inset * (figureSize.width - m.l - m.r)).toBeGreaterThanOrEqual(need - 1e-6)
  })
  it("each shared title is judged by its own run: a group's title beside another group stays interior (M2 gate, reviewers A 6 and B 3)", () => {
    const longer = withY(p5l, { ticktext: [100, 200, 300, 400].map(v => `a much, much longer axis label signifying ${v}`) })
    const left = wrap([p5l, p5l], { ncol: 1, axisTitles: 'collect_y' }), right = wrap([longer, longer], { ncol: 1, axisTitles: 'collect_y' })
    // The left group narrow, so the right group's title edge has little inset room to hide a wrong exposure.
    const out = compose(wrap([left, right], { ncol: 2, widths: [1, 20] }), figureSize)
    expect(marginOf(out).l).toBe(marginOf(compose(wrap([left, spacer()], { ncol: 2, widths: [1, 20] }), figureSize)).l)
  })
  it('a shared title that asks nothing leaves its rows their native titles\' room (final review 1)', () => {
    // A over B in column 2, with C (titled apart, so it is no member) beside B: C blocks the shared title's path in row 2,
    // so the title asks nothing, and when it then has no room the rows fall back to native titles. A's stands in the
    // margin, past the empty cell: it must get its room, or a warning.
    const other = withY(p1, { title: { text: 'other' } })
    const out = compose(wrap([p5l, p5l, other], { design: '#A\nCB', widths: [1, 20], axisTitles: 'collect_y' }), figureSize)
    const meta = (out.layout.meta as { compose: { panels: Array<{ axisMap: Record<string, string> }> } }).compose
    const a = meta.panels[0]!, key = (id: string) => `${id[0]}axis${id.slice(1)}`
    const m = marginOf(out), inset = ((out.layout[key(a.axisMap.x!)] as Layout).domain as number[])[0]!
    const aTitle = ((out.layout[key(a.axisMap.y!)] as Layout).title as Layout).text
    if (aTitle === 'disp') {
      const need = (edgeNeed(p5l, 'left', { labels: false, title: false }) as { room: number }).room
      const fits = m.l + inset * (figureSize.width - m.l - m.r) >= need - 1e-6
      expect(fits || out.warnings.some(w => w.code === 'margin-capped'), 'the native title fits, or the side warns').toBe(true)
      expect(fits).toBe(true)
    } else expect(titled(out, 'disp')).toHaveLength(1)
  })
  it('dropped panels do not choose how the placed numeric-text axis is measured', () => {
    const n = plot({ data: [{ x: [1, 2], y: ['1'.repeat(25), '2'.repeat(25)] }] }, { id: 'n' })
    const strict = plot({ data: [], layout: { autotypenumbers: 'strict' } }, { id: 'strict' })
    const convert = plot({ data: [], layout: { autotypenumbers: 'convert types' } }, { id: 'convert' })
    const tree = column(wrap([n, strict], { design: 'A' }), convert)
    const out = compose(tree, { ...figureSize, panelOrder: ['strict', 'n', 'convert'] })
    expect(out.layout.autotypenumbers).toBe('convert types')
    expect(marginOf(out).l).toBe(60)
    const all = column(n, strict, convert)
    expect(marginOf(compose(all, { ...figureSize, panelOrder: ['strict', 'n', 'convert'] })).l).toBeGreaterThan(60)
    expect(marginOf(compose(all, { ...figureSize, panelOrder: ['convert', 'n', 'strict'] })).l).toBe(60)
  })
  it('a shared right title cannot grow through the non-owner row’s legend strip', () => {
    const right = withY(p5l, { side: 'right', tickvals: [100], ticktext: ['x'] })
    const legend = {
      data: ['a', 'b'].map(name => ({ ...right.data[0]!, name, showlegend: true })),
      layout: { ...right.layout, showlegend: true, yaxis: { ...(right.layout!.yaxis as Layout), ticktext: ['x'.repeat(30)] } },
    }
    const out = compose(wrap([right, legend], { ncol: 1, axisTitles: 'collect_y' }), figureSize)
    expect(Object.entries(out.layout).some(([k, v]) => /^legend\d*$/.test(k) && ((v as Layout).x as number) >= domainOf(out, 'xaxis2')[1]!)).toBe(true)
    expect(marginOf(out).r).toBe(20)
  })
  it('a nested group respects a collected right strip inherited from its ancestor', () => {
    const right = withY(p5l, { side: 'right' })
    const legend = { data: ['a', 'b'].map(name => ({ ...p1.data[0]!, name, showlegend: true })), layout: { ...p1.layout, showlegend: true } }
    const out = compose(wrap([column(legend, right)], { guides: 'collect' }), figureSize)
    expect(marginOf(out).r).toBe(20)
    expect(marginOf(compose(column(p1, right), figureSize)).r).toBeGreaterThan(20)
  })
  it('a shared title on the short-label row clears the non-owner’s long labels at automatic margins', () => {
    const out = compose(wrap([p1, p5l], { ncol: 1, axes: 'keep', axisTitles: 'collect_y' }), figureSize)
    expect(titled(out, 'disp')).toHaveLength(1)
    expect(marginOf(out).l).toBe(Math.ceil(p5lNeed()))
  })
  it('both sides grow together', () => {
    const leftPanel = withX(p5l, { domain: [0.2, 1] })
    const rightPanel = withX(withY(p5l, { side: 'right' }), { domain: [0, 0.8] })
    const out = compose(row(leftPanel, rightPanel), figureSize)
    const m = marginOf(out), leftInset = domainOf(out, 'xaxis')[0]!, rightInset = 1 - domainOf(out, 'xaxis2')[1]!
    expect(leftInset).toBeGreaterThan(0)
    expect(leftInset).toBeCloseTo(rightInset, 12)
    const nativeRoom = edgeRoom(leftPanel, 'left', { labels: false, title: false })!
    const required = Math.ceil((Math.max(nativeRoom, p5lNeed()) - leftInset * figureSize.width) / (1 - 2 * leftInset))
    expect(m).toMatchObject({ l: required, r: required })
    expect(out.warnings.map(w => w.code)).not.toContain('margin-capped')
  })
})

describe('limits on automatic growth (Task 4)', () => {
  it('caps a side at a third of the width and warns with the side, the applied and requested room, and the plots', () => {
    const huge = withY(p5l, { tickvals: [100], ticktext: ['x'.repeat(400)] })
    const out = compose(huge, figureSize)
    expect(marginOf(out).l).toBe(320)
    const capped = out.warnings.filter(w => w.code === 'margin-capped')
    expect(capped).toHaveLength(1)
    expect(capped[0]!.panels).toEqual(['panel-1'])
    expect(capped[0]!.message).toMatch(/composed left margin.*320 px.*axis decorations.*need/i)
  })
  it('a grown figure is one coherent pass: warnings appear once, and invalid caller margins still throw', () => {
    // Two passes here (the margin grows): the dropped-panel warning is the returned pass's alone.
    const out = compose(wrap([p5l, p1], { design: 'A' }), figureSize)
    expect(marginOf(out).l).toBeGreaterThan(60)
    expect(out.warnings.filter(w => w.code === 'dropped-panels')).toHaveLength(1)
    expect(() => compose(p5l, { ...figureSize, margin: { l: -5 } })).toThrow(/Invalid l margin/)
  })
  it('growth that would leave no room for the tracks keeps the layout that fits, and warns', () => {
    const scatter: Figure = { data: [{ type: 'scatter', mode: 'markers', x: [1, 2], y: [1, 2] }] }
    const legend: Figure = { data: ['a', 'b'].map((c, i) => ({ type: 'scatter', mode: 'markers', name: c.repeat(13), x: [1, 2], y: [i, 2 - i] })) }
    const at = (l: number | undefined, first = scatter) => compose(row(first, legend), { width: 700, gap: { x: 0.65 }, ...(l !== undefined && { margin: { l } }) })
    // The fixture: 60 px fits; 220 px leaves the tracks no room (measured at f8e95bf).
    expect(() => at(60)).not.toThrow()
    expect(() => at(220)).toThrow(/leave no room/)
    // Automatic growth for long labels on the scatter would need more: compose keeps the 60 px layout and warns.
    const long = withY(p1, { tickvals: [100], ticktext: ['x'.repeat(40)] })
    const out = at(undefined, long)
    expect(marginOf(out).l).toBe(60)
    const capped = out.warnings.filter(w => w.code === 'margin-capped')
    expect(capped).toHaveLength(1)
    // It names the room the labels need, not the capped margin growth stopped at (M2 gate, reviewers A 4 and B 5).
    const need = Math.ceil((edgeNeed(long, 'left', { labels: false, title: false }) as { room: number }).room)
    expect(need).toBeGreaterThan(Math.floor(700 / 3))
    expect(capped[0]!.message).toContain(`need ${need} px`)
    expect(capped[0]!.message).toContain('proposed margins together')
    expect(capped[0]!.panels).toEqual(['panel-1'])
  })
  it('an inset edge the second pass moves short gets one conservative correction, and then fits (M2 gate, reviewers A 1 and B 2)', () => {
    // Most of the room is the empty column's (a third of the width), the labels need more, and a wide legend strip
    // sized in pixels narrows that column when the margin grows: the second pass leaves the request a few px short.
    const named: Figure = {
      data: ['a long legend entry name', 'another long legend entry'].map(name => ({ ...p5l.data[0]!, name, showlegend: true })),
      layout: { ...p5l.layout, showlegend: true, yaxis: { ...(p5l.layout!.yaxis as Layout), tickvals: [100], ticktext: ['x'.repeat(59)] } },
    }
    const out = compose(wrap([named], { design: '#A', widths: [1, 2] }), figureSize)
    const m = marginOf(out), inset = domainOf(out, 'xaxis')[0]!
    const need = (edgeNeed(named, 'left', { labels: false, title: false }) as { room: number }).room
    // More than the empty column gives alone, and less than the cap plus that column: a fit is possible.
    expect(need).toBeGreaterThan(inset * (figureSize.width - 60 - 20))
    expect(need).toBeLessThan(320 + inset * (figureSize.width - 320 - 20))
    expect(m.l).toBeGreaterThan(60)
    const available = m.l + inset * (figureSize.width - m.l - m.r)
    expect(available).toBeGreaterThanOrEqual(need - 1e-6)
    expect(available - need, 'the correction preserves usable inset room').toBeLessThan(2)
    expect(out.warnings.map(w => w.code)).not.toContain('margin-capped')
  })
  it('an inset edge the second pass moves is checked at the final geometry and still fits (M2 gate, reviewer B 1)', () => {
    // The plot's own legend strip is sized in pixels, so a wider margin changes the empty column's paper width.
    const named: Figure = { data: ['a', 'b'].map(name => ({ ...p5l.data[0]!, name, showlegend: true })), layout: { ...p5l.layout, showlegend: true } }
    const out = compose(wrap([named], { design: '#A', widths: [1, 20] }), figureSize)
    const m = marginOf(out), inset = domainOf(out, 'xaxis')[0]!
    expect(m.l).toBeGreaterThan(60)
    expect(m.l + inset * (figureSize.width - m.l - m.r)).toBeGreaterThanOrEqual(p5lNeed() - 1e-6)
    expect(out.warnings.map(w => w.code)).not.toContain('margin-capped')
  })
})
