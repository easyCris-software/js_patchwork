// Axis collection drawn on both bundles (axis-collection plan, Tasks 8-9; spec §6.2, §6.5, §7). The geometry and the
// ranges are measured from Plotly, never read from compose's metadata alone.
import { describe, expect, it } from 'vitest'
import { annotate, area, column, compose, spacer, wrap, type ComposeResult } from '../src/index'
import type { ComposeMeta, Figure, Layout } from '../src/types'
import { p1, shaped, size } from '../test/collect/fixtures'
import { openPage } from './serve'
import { useBrowser } from './serve'

useBrowser()

type Drawn = {
  areas: Record<string, { l: number; t: number; w: number; h: number }>
  ranges: Record<string, number[]>
  headings: Array<{ text: string; box: { l: number; t: number; r: number; b: number } }>
  lines: number
  tickText: Record<string, number>
}
/** Draws a figure at its size and measures what Plotly drew: plot areas, ranges, heading boxes, axis lines, tick labels. */
async function draw(page: import('playwright-core').Page, figure: ComposeResult): Promise<Drawn> {
  return page.evaluate(async f => {
    const gd = document.getElementById('chart') as any
    await (window as any).Plotly.newPlot(gd, f.data, f.layout)
    const fl = gd._fullLayout, g = gd.getBoundingClientRect()
    const areas: Drawn['areas'] = {}, ranges: Drawn['ranges'] = {}, tickText: Drawn['tickText'] = {}
    for (const key of Object.keys(fl).filter(k => /^[xy]axis\d*$/.test(k))) {
      const a = fl[key]
      ranges[key] = [...a.range]
      tickText[key] = Array.from(gd.querySelectorAll(`.${a._id}tick text`)).filter((t: any) => t.textContent !== '').length
    }
    for (const sub of Object.keys(fl._plots)) {
      const p = fl._plots[sub]
      areas[sub] = { l: p.xaxis._offset, t: p.yaxis._offset, w: p.xaxis._length, h: p.yaxis._length }
    }
    const headings = Array.from(gd.querySelectorAll('.infolayer .annotation, .annotation')).map((el: any) => {
      const r = el.getBoundingClientRect()
      return { text: el.textContent ?? '', box: { l: r.left - g.left, t: r.top - g.top, r: r.right - g.left, b: r.bottom - g.top } }
    })
    const lines = Array.from(gd.querySelectorAll('path.xline, path.yline')).filter((p: any) => (p.getAttribute('d') ?? '') !== '').length
    ;(window as any).Plotly.purge(gd)
    return { areas, ranges, headings, lines, tickText }
  }, figure as any)
}
const metaOf = (out: ComposeResult) => (out.layout.meta as { compose: ComposeMeta }).compose
const keyOf = (id: string) => `${id[0]}axis${id.slice(1) === '1' ? '' : id.slice(1)}`

type Box = { l: number; t: number; r: number; b: number }
type Plot = Box & { xTicks: number; yTicks: number; xTitle: string; yTitle: string; titleBoxes: { x?: Box; y?: Box } }
type Seen = { plots: Plot[]; annotations: Array<{ text: string; box: Box }>; legends: Box[] }
/**
 * Draws a figure and reads it from the DOM alone (Task 15: native title counts and observed positions decide): each
 * plot's area, its drawn tick labels and native titles, every annotation and every legend box. Plots come in reading
 * order (top to bottom by their tops, then left to right).
 */
async function look(page: import('playwright-core').Page, figure: ComposeResult): Promise<Seen> {
  const seen = await page.evaluate(async f => {
    const gd = document.getElementById('chart') as any
    await (window as any).Plotly.newPlot(gd, f.data, f.layout)
    const fl = gd._fullLayout, g = gd.getBoundingClientRect()
    const box = (el: Element) => { const r = el.getBoundingClientRect(); return { l: r.left - g.left, t: r.top - g.top, r: r.right - g.left, b: r.bottom - g.top } }
    const text = (el: Element | null | undefined) => (el?.textContent ?? '').trim()
    const count = (selector: string) => Array.from(gd.querySelectorAll(selector)).filter(t => text(t as Element) !== '').length
    const plots = Object.values(fl._plots as Record<string, any>).filter(p => !p.mainplot).map(p => {
      const xa = p.xaxis, ya = p.yaxis
      const xt = gd.querySelector(`.infolayer .g-${xa._id}title`), yt = gd.querySelector(`.infolayer .g-${ya._id}title`)
      return {
        l: xa._offset, r: xa._offset + xa._length, t: ya._offset, b: ya._offset + ya._length,
        xTicks: count(`.xaxislayer-above .${xa._id}tick text`), yTicks: count(`.yaxislayer-above .${ya._id}tick text`),
        xTitle: text(xt), yTitle: text(yt),
        titleBoxes: { ...(text(xt) !== '' && { x: box(xt) }), ...(text(yt) !== '' && { y: box(yt) }) },
      }
    })
    const annotations = Array.from(gd.querySelectorAll('.infolayer .annotation')).map(el => ({ text: text(el as Element), box: box(el as Element) }))
    const legends = (Array.from(gd.querySelectorAll('.infolayer > g')) as Element[])
      .filter(el => /^legend\d*$/.test((el.getAttribute('class') ?? '').split(' ')[0]!)).map(el => box(el.querySelector('.bg') ?? el))
    ;(window as any).Plotly.purge(gd)
    return { plots, annotations, legends }
  }, figure as any) as Seen
  seen.plots.sort((a, b) => Math.round(a.t) - Math.round(b.t) || a.l - b.l)
  return seen
}
/** Every drawn title with this text, native or generated, by its box. */
const drawnTitles = (seen: Seen, text: string): Box[] => [
  ...seen.plots.flatMap(p => [p.xTitle === text ? p.titleBoxes.x : undefined, p.yTitle === text ? p.titleBoxes.y : undefined]).filter((b): b is Box => b !== undefined),
  ...seen.annotations.filter(a => a.text === text).map(a => a.box),
]
const overlaps = (a: Box, b: Box) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t
const centreX = (b: Box) => (b.l + b.r) / 2
const centreY = (b: Box) => (b.t + b.b) / 2
const withAxes = (figure: Figure, x: Layout, y: Layout): Figure => ({
  ...figure, layout: { ...figure.layout, xaxis: { ...(figure.layout?.xaxis as Layout), ...x }, yaxis: { ...(figure.layout?.yaxis as Layout), ...y } },
})
const titled = (figure: Figure, x: string, y: string) => withAxes(figure, { title: { text: x } }, { title: { text: y } })

type Scales = Record<string, { range: Array<number | string>; domain: number[] }>
/** Every cartesian axis's drawn range and domain. */
const scalesOf = (page: import('playwright-core').Page, figure: ComposeResult) => page.evaluate(async f => {
  const gd = document.getElementById('chart') as any
  await (window as any).Plotly.newPlot(gd, f.data, f.layout)
  const fl = gd._fullLayout, out: Record<string, { range: unknown[]; domain: number[] }> = {}
  for (const key of Object.keys(fl).filter(k => /^[xy]axis\d*$/.test(k))) out[key] = { range: [...fl[key].range], domain: [...fl[key].domain] }
  ;(window as any).Plotly.purge(gd)
  return out
}, figure as any) as Promise<Scales>
/**
 * The scale acceptance rule (review P1): drawn with collection, and again with independent axes at the same final
 * panel dimensions (the collection ties removed, each member's labels and ticks as its kept member draws them, which its
 * equal drawing key makes its own), every axis of both letters keeps its range and its domain, on both bundles.
 */
async function scaleChanges(page: import('playwright-core').Page, out: ComposeResult, label: string): Promise<string[]> {
  const loose = JSON.parse(JSON.stringify(out)) as ComposeResult
  for (const run of metaOf(out).collectedAxes ?? []) {
    if (run.kind !== 'axes') continue
    const kept = loose.layout[keyOf(run.kept.output)] as Layout
    for (const m of run.members) {
      const axis = loose.layout[keyOf(m.output)] as Layout
      delete axis.matches
      for (const key of ['showticklabels', 'ticks'] as const) { if (key in kept) axis[key] = kept[key]; else delete axis[key] }
    }
  }
  const [collected, apart] = [await scalesOf(page, out), await scalesOf(page, loose)]
  const same = (a: number | string, b: number | string | undefined, tolerance: number) =>
    typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) <= tolerance : a === b
  return Object.entries(collected).flatMap(([key, { range, domain }]) => {
    const other = apart[key]
    if (other === undefined) return [`${label}: ${key} only when collected`]
    return [
      ...(range.every((v, i) => same(v, other.range[i], 1e-9)) ? [] : [`${label}: ${key} range ${JSON.stringify(range)} collected, ${JSON.stringify(other.range)} apart`]),
      ...(domain.every((v, i) => same(v, other.domain[i], 1e-12)) ? [] : [`${label}: ${key} domain ${JSON.stringify(domain)} collected, ${JSON.stringify(other.domain)} apart`]),
    ]
  })
}
const scatterOf = (x: Array<number | string>, y: number[], extra: Layout = {}): Figure =>
  ({ data: [{ type: 'scatter', mode: 'markers', x, y }], layout: { xaxis: { title: { text: 'x' } }, yaxis: { title: { text: 'y' } }, ...extra } })
/**
 * The review's reproductions (P1, review gate A1), each a figure collection must leave at its independent scale, with
 * the number of axis runs each must form: none for a plot kept out, at least one where the rule is exercised, so the
 * oracle never passes because nothing was tied (review gate A2).
 */
const SCALE_CASES: Array<[string, ComposeResult, number]> = (() => {
  const stacked = (second: boolean): Figure => ({
    data: [{ type: 'scatter', showlegend: false, x: [1, 2, 3], y: [3, 6, 9], stackgroup: 'one' }, { type: 'scatter', showlegend: false, x: [1, 2, 3], y: [3, 6, 9], stackgroup: 'one', ...(second && { xaxis: 'x2' }) }],
    layout: second ? { xaxis2: { overlaying: 'x', side: 'top' } } : {},
  })
  const tall = scatterOf([0, 5, 10], [0, 150, 300])
  const rgb = Array.from({ length: 10 }, (_, r) => Array.from({ length: 10 }, (_, c) => [r * 25, c * 25, 128]))
  const ranged = { xaxis: { type: 'linear', range: [0, 10] }, yaxis: { type: 'linear', range: [0, 10] } }
  const inside = (key: 'xaxis' | 'yaxis') => withAxes(p1, key === 'xaxis' ? { ticklabelposition: 'inside' } : {}, key === 'yaxis' ? { ticklabelposition: 'inside' } : {})
  const badDates = (year: number): Figure => scatterOf([`${year}-03-01`, `${year}-09-01`], [1, 2], { xaxis: { type: 'date', range: ['not a date', 'also not'] } })
  const fixed60 = { barmode: 'group', xaxis: { type: 'linear', range: [0, 60] } }
  const histogram = (x: number[]): Figure => ({ data: [{ type: 'histogram', x, alignmentgroup: 'True', offsetgroup: 'M', showlegend: false }], layout: fixed60 })
  const offsets = (groups: string[]): Figure => ({ data: groups.map((g, k) => ({ type: 'bar', x: [10, 30], y: [k + 1, k + 2], offsetgroup: g, showlegend: false })), layout: fixed60 })
  const grouped = (heights: number[][]): Figure => ({ data: heights.map(y => ({ type: 'bar', x: [10, 30], y, showlegend: false })), layout: fixed60 })
  const fixedScatter = (x: number[], y: number[]): Figure => scatterOf(x, y, { xaxis: { type: 'linear', range: [0, 40], title: { text: 'x' } } })
  return [
    ['a second x axis in one panel, y collected', compose(wrap([stacked(false), stacked(true)], { nrow: 1, axes: 'collect' }), size), 0],
    ['scaleanchor written as x1', compose(wrap([withAxes(tall, {}, { scaleanchor: 'x1' }), tall], { ncol: 1, axes: 'collect' }), size), 0],
    ['an image trace beside a scatter, both fixed at [0, 10]', compose(wrap([{ data: [{ type: 'image', z: rgb }], layout: ranged }, { ...scatterOf([1, 9], [1, 9]), layout: ranged }], { ncol: 1, axes: 'collect' }), size), 0],
    ['inside x tick labels', compose(wrap([inside('xaxis'), inside('xaxis')], { ncol: 1, axes: 'collect' }), size), 0],
    ['inside y tick labels', compose(wrap([inside('yaxis'), inside('yaxis')], { nrow: 1, axes: 'collect' }), size), 0],
    ['invalid date range ends over series in 2000 and 2020', compose(wrap([badDates(2000), badDates(2020)], { ncol: 1, axes: 'collect' }), size), 0],
    ['grouped histograms with different data, both fixed at [0, 60]', compose(wrap([histogram([1, 1, 1, 1.5, 2, 2, 2.5, 3]), histogram([0, 9, 18, 27, 36, 45, 54, 60])], { ncol: 1, axes: 'collect' }), size), 0],
    ['bars in different offset groups, both fixed at [0, 60]', compose(wrap([offsets(['a']), offsets(['a', 'b'])], { ncol: 1, axes: 'collect' }), size), 0],
    // Tied, with different data: only the proof keeps their scales equal.
    ['fixed ranges over different data', compose(wrap([fixedScatter([1, 5], [1, 2]), fixedScatter([10, 30], [100, 900])], { ncol: 1, axes: 'collect' }), size), 1],
    ['grouped bars without offset groups, different heights, fixed at [0, 60]', compose(wrap([grouped([[1, 2]]), grouped([[5, 9], [3, 4]])], { ncol: 1, axes: 'collect' }), size), 1],
  ]
})()

describe.each(['plotly2', 'plotly4'])('axis collection drawn with %s', bundle => {
  const open = (check: (page: import('playwright-core').Page) => Promise<void>) =>
    openPage(`examples/browser/index.html?plotly=${bundle}`, () => (window as any).__composeReady || (window as any).__composeError, check)

  it('the collected 2 × 2: plot areas follow the meta, headings clear every plot, frames stay, labels hide', () => open(async page => {
    const out = compose(wrap([p1, p1, p1, p1], { ncol: 2, axes: 'collect' }), size)
    const drawn = await draw(page, out)
    const s = { l: 60, t: 40, w: size.width - 80, h: size.height - 90 }
    for (const panel of metaOf(out).panels) {
      const sub = `${panel.axes.x[0]}${panel.axes.y[0]}`, a = drawn.areas[sub]!
      expect(Math.abs(a.l - (s.l + panel.rect.x0 * s.w))).toBeLessThan(0.5)
      expect(Math.abs(a.w - (panel.rect.x1 - panel.rect.x0) * s.w)).toBeLessThan(0.5)
      expect(Math.abs(a.t - (s.t + (1 - panel.rect.y1) * s.h))).toBeLessThan(0.5)
    }
    const plots = Object.values(drawn.areas)
    for (const { text, box } of drawn.headings.filter(h => h.text === 'Plot 1')) {
      const inside = plots.filter(p => box.l < p.l + p.w && box.r > p.l && box.t < p.t + p.h && box.b > p.t)
      expect(inside, `${text} overlaps a plot`).toEqual([])
    }
    const keep = await draw(page, compose(wrap([p1, p1, p1, p1], { ncol: 2 }), size))
    expect(drawn.lines, 'mirror frames stay').toBe(keep.lines)
    for (const run of metaOf(out).collectedAxes!.filter(r => r.kind === 'axes'))
      for (const m of run.members) expect(drawn.tickText[keyOf(m.output)], m.output).toSatisfy((n: number) => (m === run.kept ? n > 0 : n === 0))
  }))

  it('shared titles are drawn once, centred on their members, clear of tick labels and inside the figure (Task 9)', () => open(async page => {
    const out = compose(wrap([p1, p1, p1, p1], { ncol: 2, axes: 'collect' }), size)
    const measured = await page.evaluate(async f => {
      const gd = document.getElementById('chart') as any
      await (window as any).Plotly.newPlot(gd, f.data, f.layout)
      const g = gd.getBoundingClientRect(), fl = gd._fullLayout
      const box = (el: any) => { const r = el.getBoundingClientRect(); return { l: r.left - g.left, t: r.top - g.top, r: r.right - g.left, b: r.bottom - g.top } }
      const shared = Array.from(gd.querySelectorAll('.annotation')).filter((el: any) => ['mpg', 'disp'].includes(el.textContent)).map((el: any) => ({ text: el.textContent, box: box(el) }))
      const ticks = Array.from(gd.querySelectorAll('.xtick text, .ytick text, [class*="tick"] text')).filter((t: any) => t.textContent !== '').map(box)
      const areas = Object.values(fl._plots).map((p: any) => ({ l: p.xaxis._offset, t: p.yaxis._offset, r: p.xaxis._offset + p.xaxis._length, b: p.yaxis._offset + p.yaxis._length }))
      const nativeTitles = Array.from(gd.querySelectorAll('.infolayer [class*="title"]')).map((t: any) => t.textContent).filter((t: string) => t === 'mpg' || t === 'disp')
      ;(window as any).Plotly.purge(gd)
      return { shared, ticks, areas, nativeTitles, width: g.width, height: g.height }
    }, out as any)
    expect(measured.shared.map(s => s.text).sort()).toEqual(['disp', 'mpg'])
    expect(measured.nativeTitles, 'no member draws its own title').toEqual([])
    const span = { l: Math.min(...measured.areas.map(a => a.l)), r: Math.max(...measured.areas.map(a => a.r)), t: Math.min(...measured.areas.map(a => a.t)), b: Math.max(...measured.areas.map(a => a.b)) }
    const mpg = measured.shared.find(s => s.text === 'mpg')!.box, disp = measured.shared.find(s => s.text === 'disp')!.box
    expect(Math.abs((mpg.l + mpg.r) / 2 - (span.l + span.r) / 2)).toBeLessThan(1)
    expect(Math.abs((disp.t + disp.b) / 2 - (span.t + span.b) / 2)).toBeLessThan(1)
    for (const s of measured.shared) {
      expect(s.box.l >= 0 && s.box.t >= 0 && s.box.r <= measured.width && s.box.b <= measured.height, `${s.text} inside the figure: ${JSON.stringify(s.box)}`).toBe(true)
      const hit = measured.ticks.filter(t => s.box.l < t.r && s.box.r > t.l && s.box.t < t.b && s.box.b > t.t)
      expect(hit, `${s.text} clears every tick label`).toEqual([])
    }
  }))

  it('scale acceptance rule: collected and independent draw every axis with the same range and domain (review P1)', () => open(async page => {
    const changes: string[] = []
    for (const [label, out] of [
      ['the collected 2 × 2', compose(wrap([p1, p1, p1, p1], { ncol: 2, axes: 'collect' }), size)],
      ['a column of three', compose(wrap([p1, p1, p1], { ncol: 1, axes: 'collect' }), size)],
      ['the x = 100 shape', compose(wrap([p1, shaped(p1)], { ncol: 1, axes: 'collect' }), size)],
      ...SCALE_CASES.map(([label, out]) => [label, out] as [string, ComposeResult]),
    ] as Array<[string, ComposeResult]>) changes.push(...await scaleChanges(page, out, label))
    expect(changes).toEqual([])
    // Each case ties what it should: an exclusion forms no run; a tie-forming case does, so the rule was exercised.
    const runs = SCALE_CASES.map(([label, out, want]) => [label, (metaOf(out).collectedAxes ?? []).filter(r => r.kind === 'axes').length >= 1 ? Math.max(1, want) : 0, want])
    expect(runs.filter(([, got, want]) => (want === 0 ? got !== 0 : got === 0)), 'cases that tied what they should not, or nothing').toEqual([])
  }))

  it('independent-range oracle: without the collection ties, every member draws the same range at the same size', () => open(async page => {
    for (const out of [
      compose(wrap([p1, p1, p1, p1], { ncol: 2, axes: 'collect' }), size),
      compose(wrap([p1, p1, p1], { ncol: 1, axes: 'collect' }), size),
      // The measured counterexample: tied, the plain panel would widen to the shape's x = 100 (spec §6.2).
      compose(wrap([p1, shaped(p1)], { ncol: 1, axes: 'collect' }), size),
    ]) {
      const collected = await draw(page, out)
      const loose = JSON.parse(JSON.stringify(out)) as ComposeResult
      for (const run of metaOf(out).collectedAxes!.filter(r => r.kind === 'axes'))
        for (const m of run.members) delete (loose.layout[keyOf(m.output)] as Layout).matches
      const apart = await draw(page, loose)
      for (const run of metaOf(out).collectedAxes!.filter(r => r.kind === 'axes'))
        for (const m of run.members) {
          const [a, b] = [collected.ranges[keyOf(m.output)]!, apart.ranges[keyOf(m.output)]!]
          expect(a[0]).toBeCloseTo(b[0]!, 9)
          expect(a[1]).toBeCloseTo(b[1]!, 9)
        }
    }
  }))

  it('shared titles stand at the drawn axes, honour standoff, and never meet tick labels (review P2)', () => open(async page => {
    const measure = (out: ComposeResult) => page.evaluate(async f => {
      const gd = document.getElementById('chart') as any
      await (window as any).Plotly.newPlot(gd, f.data, f.layout)
      const g = gd.getBoundingClientRect(), fl = gd._fullLayout
      const box = (el: Element) => { const r = el.getBoundingClientRect(); return { l: r.left - g.left, t: r.top - g.top, r: r.right - g.left, b: r.bottom - g.top } }
      const titles = Array.from(gd.querySelectorAll('.infolayer .annotation')).filter((el: any) => el.textContent === 'mpg').map(el => box(el as Element))
      const natives = Array.from(gd.querySelectorAll('.infolayer [class*="xtitle"]')).filter((el: any) => el.textContent === 'mpg').map(el => box(el as Element))
      const labels = Array.from(gd.querySelectorAll('.xaxislayer-above [class*="tick"] text')).filter((t: any) => t.textContent !== '').map(t => box(t as Element))
      const plots = Object.values(fl._plots as Record<string, any>).map(p => ({ l: p.xaxis._offset, r: p.xaxis._offset + p.xaxis._length, b: p.yaxis._offset + p.yaxis._length }))
      ;(window as any).Plotly.purge(gd)
      return { titles, natives, labels, plots }
    }, out as any)
    // Inset domains: centred on the drawn span, just past the drawn edge's labels (3 px), not the cell's.
    const inset = withAxes(p1, { domain: [0.3, 0.9] }, { domain: [0.25, 1] })
    const a = await measure(compose(wrap([inset, inset, inset, inset], { ncol: 2, axisTitles: 'collect' }), size))
    expect(a.titles).toHaveLength(1)
    const span = { l: Math.min(...a.plots.map(p => p.l)), r: Math.max(...a.plots.map(p => p.r)), b: Math.max(...a.plots.map(p => p.b)) }
    expect(Math.abs(centreX(a.titles[0]!) - (span.l + span.r) / 2), 'centred on the drawn axes').toBeLessThan(1)
    const below = a.labels.filter(l => l.t >= span.b - 1)
    expect(a.titles[0]!.t - Math.max(...below.map(l => l.b)), 'just past the labels').toBeGreaterThanOrEqual(0)
    expect(a.titles[0]!.t - Math.max(...below.map(l => l.b)), 'just past the labels').toBeLessThan(8)
    // standoff 0 and 75 differ by 75 px, as native titles do.
    const at = async (standoff: number) => {
      const p = withAxes(p1, { title: { text: 'mpg', standoff } }, {})
      return (await measure(compose(wrap([p, p], { ncol: 2, axisTitles: 'collect' }), { ...size, margin: { b: 160 } }))).titles[0]!.t
    }
    expect((await at(75)) - (await at(0)), 'standoff moves the title').toBeCloseTo(75, 0)
    // Rotated labels, with room to spare: the title stays native, as Plotly places it, clear of every label.
    const turned = withAxes(p1, { tickangle: 60 }, {})
    const c = await measure(compose(wrap([turned, turned, turned, turned], { ncol: 2, axisTitles: 'collect' }), { ...size, margin: { b: 200 } }))
    expect(c.titles, 'no generated title beside rotated labels').toEqual([])
    for (const t of c.natives) expect(c.labels.filter(l => overlaps(t, l)), 'a title meets a tick label').toEqual([])
  }))

  // ---- Topology (spec §7.2; Task 15). Each case is decided from what the DOM draws.
  it('top and right axes keep the topmost and rightmost labels, and their titles stand on those edges', () => open(async page => {
    const p = withAxes(p1, { side: 'top' }, { side: 'right' })
    const seen = await look(page, compose(wrap([p, p, p, p], { ncol: 2, axes: 'collect' }), size))
    const [tl, tr, bl, br] = seen.plots as [Plot, Plot, Plot, Plot]
    expect([tl.xTicks > 0, tr.xTicks > 0, bl.xTicks, br.xTicks]).toEqual([true, true, 0, 0])
    expect([tl.yTicks, tr.yTicks > 0, bl.yTicks, br.yTicks > 0]).toEqual([0, true, 0, true])
    // The default top and right margins (40 and 20 px) leave no room for a shared title, so each column keeps one x title
    // above it and each row one y title beside it, natively (M4 gate).
    expect(seen.annotations.filter(n => n.text === 'mpg' || n.text === 'disp')).toEqual([])
    expect([tl.xTitle, tr.xTitle, bl.xTitle, br.xTitle]).toEqual(['mpg', 'mpg', '', ''])
    expect([tl.yTitle, tr.yTitle, bl.yTitle, br.yTitle]).toEqual(['', 'disp', '', 'disp'])
    for (const q of [tl, tr]) expect(centreY(q.titleBoxes.x!), 'an x title stands above the top row').toBeLessThan(q.t)
    for (const q of [tr, br]) expect(centreX(q.titleBoxes.y!), 'a y title stands right of the right column').toBeGreaterThan(q.r)
  }))

  it('unequal spans: a plot spanning two columns keeps its x labels, and the hole it leaves in a used track breaks its row', () => open(async page => {
    // AAB / CDE: column 2 holds D's left edge, so A's covered cell in row 1 is a hole that interrupts A … B (spec §4).
    const seen = await look(page, compose(wrap([p1, p1, p1, p1, p1], { design: 'AAB\nCDE', axes: 'collect' }), size))
    const [a, b, c, d, e] = seen.plots as [Plot, Plot, Plot, Plot, Plot]
    expect(a.r - a.l, 'A spans two columns').toBeGreaterThan(1.5 * (b.r - b.l))
    expect([a, b, c, d, e].map(q => q.xTicks > 0)).toEqual([true, false, true, true, true])
    expect([a, b, c, d, e].map(q => q.yTicks > 0)).toEqual([true, true, true, false, false])
    expect([drawnTitles(seen, 'mpg').length, drawnTitles(seen, 'disp').length]).toEqual([1, 1])
    // AAB / CCD: no plot has its left edge on column 2, so that track is absent from the comparison grid and the rows join.
    const joined = await look(page, compose(wrap([p1, p1, p1, p1], { design: 'AAB\nCCD', axes: 'collect' }), size))
    expect(joined.plots.map(q => q.xTicks > 0)).toEqual([false, false, true, true])
    expect(joined.plots.map(q => q.yTicks > 0)).toEqual([true, false, true, false])
  }))

  for (const [name, layout] of [
    ['a slot absent from the compact grid (A#B)', wrap([p1, p1], { design: 'A#B', axes: 'collect' })],
    ['an explicit spacer', wrap([p1, spacer(), p1], { nrow: 1, axes: 'collect' })],
  ] as const) {
    it(`${name}: one outer y axis, and one x title stretched across both plots`, () => open(async page => {
      const seen = await look(page, compose(layout, size))
      const [a, b] = seen.plots as [Plot, Plot]
      expect(b.l - a.r, 'the empty column keeps its room').toBeGreaterThan(100)
      expect([a.yTicks > 0, b.yTicks, a.xTicks > 0, b.xTicks > 0]).toEqual([true, 0, true, true])
      const mpg = drawnTitles(seen, 'mpg')
      expect(mpg).toHaveLength(1)
      expect(Math.abs(centreX(mpg[0]!) - (a.l + b.r) / 2), 'centred across both plots').toBeLessThan(1)
      expect(mpg[0]!.t).toBeGreaterThanOrEqual(a.b)
    }))
  }

  it('an untitled middle plot breaks the x title run; the others keep their own titles', () => open(async page => {
    const untitled = withAxes(p1, { title: { text: '' } }, {})
    const seen = await look(page, compose(wrap([p1, untitled, p1], { nrow: 1, axes: 'collect' }), size))
    const [a, m, c] = seen.plots as [Plot, Plot, Plot]
    expect([a.xTitle, m.xTitle, c.xTitle]).toEqual(['mpg', '', 'mpg'])
    expect(seen.annotations.filter(n => n.text === 'mpg')).toEqual([])
    expect([a.yTicks > 0, m.yTicks, c.yTicks], 'its axes still collect').toEqual([true, 0, 0])
  }))

  it('a mixed title rectangle (A A / A B): x titles merge down the first column, y titles across the first row', () => open(async page => {
    const [aa, ab] = [titled(p1, 'A', 'A'), titled(p1, 'B', 'B')]
    const seen = await look(page, compose(wrap([aa, aa, aa, ab], { ncol: 2, axes: 'collect' }), size))
    expect(seen.plots.map(q => q.xTitle)).toEqual(['', 'A', 'A', 'B'])
    expect(seen.plots.map(q => q.yTitle)).toEqual(['A', '', 'A', 'B'])
    expect(seen.annotations.filter(n => n.text === 'A' || n.text === 'B'), 'an L-shaped region is not one title').toEqual([])
  }))

  it('a nested group is a barrier: the outer group collects nothing through it, the inner one collects its own', () => open(async page => {
    const seen = await look(page, compose(wrap([p1, wrap([p1, p1], { ncol: 1, axes: 'collect' })], { nrow: 1, axes: 'collect' }), size))
    const [outer, top, bottom] = seen.plots as [Plot, Plot, Plot]
    expect(outer.l).toBeLessThan(top.l)
    expect([outer.yTicks > 0, top.yTicks > 0, bottom.yTicks > 0], 'no y run crosses the barrier').toEqual([true, true, true])
    expect([outer.xTicks > 0, top.xTicks, bottom.xTicks > 0], 'the inner column collects its x axes').toEqual([true, 0, true])
    // Aligned on both sides of a nested group, plots that would join if it were not a barrier keep their labels (M4 gate).
    const between = await look(page, compose(wrap([p1, wrap([p1]), p1], { nrow: 1, axes: 'collect' }), size))
    expect(between.plots.map(q => Math.round(q.t)), 'all three line up').toEqual(Array(3).fill(Math.round(between.plots[0]!.t)))
    expect(between.plots.map(q => q.yTicks > 0)).toEqual([true, true, true])
  }))

  it('overlapping design areas are barriers: they keep their axes', () => open(async page => {
    const seen = await look(page, compose(wrap([p1, p1, p1, p1], { design: [area(1, 1), area(1, 1, 1, 2), area(2, 1), area(2, 2)], axes: 'collect' }), size))
    const wide = seen.plots.reduce((w, q) => (q.r - q.l > w.r - w.l ? q : w))
    const narrowTop = seen.plots.find(q => q !== wide && Math.abs(q.t - wide.t) < 1)!
    const bottom = seen.plots.filter(q => q.t > wide.b).sort((p, q) => p.l - q.l) as [Plot, Plot]
    expect([wide.xTicks > 0, wide.yTicks > 0, narrowTop.xTicks > 0, narrowTop.yTicks > 0]).toEqual([true, true, true, true])
    expect([bottom[0].yTicks > 0, bottom[1].yTicks], 'the clear row still collects').toEqual([true, 0])
  }))

  it('a collected boundary beside a legend strip: the strip keeps its width and stays clear of the plots', () => open(async page => {
    const legendary: Figure = withAxes({
      data: [{ type: 'scatter', mode: 'markers', name: 'a', x: [1, 2], y: [1, 2] }, { type: 'scatter', mode: 'markers', name: 'b', x: [2, 3], y: [2, 3] }],
      layout: { title: { text: 'Plot' } },
    }, { type: 'linear', range: [0, 4], title: { text: 'x' } }, { type: 'linear', range: [0, 4], title: { text: 'y' } })
    const [kept, collected] = [
      await look(page, compose(wrap([legendary, legendary, legendary, legendary], { ncol: 2 }), size)),
      await look(page, compose(wrap([legendary, legendary, legendary, legendary], { ncol: 2, axes: 'collect' }), size)),
    ]
    expect(collected.plots[1]!.yTicks, 'the right column gave up its y labels').toBe(0)
    expect(collected.legends).toHaveLength(4)
    const width = (b: Box) => b.r - b.l
    collected.legends.forEach((legend, i) => expect(Math.abs(width(legend) - width(kept.legends[i]!)), `legend ${i} width`).toBeLessThan(1))
    for (const legend of collected.legends) expect(collected.plots.filter(q => overlaps(legend, q)), 'a legend overlaps a plot').toEqual([])
  }))

  it('tags stay clear of every plot once the gaps shrink', () => open(async page => {
    const seen = await look(page, compose(annotate(wrap([p1, p1, p1, p1], { ncol: 2, axes: 'collect' }), { tagLevels: 'A' }), size))
    const tags = seen.annotations.filter(n => ['A', 'B', 'C', 'D'].includes(n.text))
    expect(tags).toHaveLength(4)
    for (const tag of tags) expect(seen.plots.filter(q => overlaps(tag.box, q)), `tag ${tag.text} overlaps a plot`).toEqual([])
  }))

  it('a bare compose() figure with a toggleable legend is not autorange-collected: a legend click moves one plot only', () => open(async page => {
    const toggly: Figure = {
      data: [{ type: 'scatter', mode: 'markers', name: 'near', x: [1, 2], y: [1, 2] }, { type: 'scatter', mode: 'markers', name: 'far', x: [1, 50], y: [1, 50] }],
      layout: { xaxis: { title: { text: 'x' } }, yaxis: { title: { text: 'y' } } },
    }
    const out = compose(wrap([toggly, toggly], { ncol: 1, axes: 'collect' }), size)
    expect((metaOf(out).collectedAxes ?? []).filter(r => r.kind === 'axes')).toEqual([])
    const read = () => page.evaluate(() => {
      const fl = (document.getElementById('chart') as any)._fullLayout
      return { x: [...fl.xaxis.range] as number[], x2: [...fl.xaxis2.range] as number[] }
    })
    // The `far` entry of the first plot's own legend.
    const at = await page.evaluate(async f => {
      const gd = document.getElementById('chart') as any
      await (window as any).Plotly.newPlot(gd, f.data, f.layout)
      const entry = Array.from(gd.querySelectorAll('.infolayer .legend .traces')).find((t: any) => t.textContent === 'far') as Element
      const r = entry.getBoundingClientRect()
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
    }, out as any)
    const before = await read()
    await page.mouse.click(at.x, at.y)
    await page.waitForTimeout(700) // Plotly waits out its double-click delay before a single click
    const after = await read()
    await page.evaluate(() => (window as any).Plotly.purge(document.getElementById('chart')))
    const moved = (k: 'x' | 'x2') => Math.abs(before[k][1]! - after[k][1]!) > 1
    expect([moved('x'), moved('x2')].filter(Boolean), 'exactly one plot rescaled').toHaveLength(1)
  }))
})
