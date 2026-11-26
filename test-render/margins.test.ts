// Automatic side margins drawn on both bundles (auto-margins plan, Task 5; design §6). Every case is decided from what
// Plotly draws: tick label, title and annotation boxes relative to the figure's SVG, and the margins it resolved.
import { describe, expect, it } from 'vitest'
import { column, compose, row, wrap, type ComposeResult } from '../src/index'
import type { Figure, Layout } from '../src/types'
import { p1, p5l, p6, size } from '../test/collect/fixtures'
import { scaleChanges } from './checks/scale'
import { openPage, useBrowser } from './serve'

useBrowser()

type Box = { l: number; t: number; r: number; b: number }
type Tick = { axis: string; text: string; box: Box }
type Seen = {
  svg: { width: number; height: number }
  margin: { l: number; r: number }
  ticks: Tick[]
  annotations: Array<{ text: string; box: Box }>
  natives: Array<{ text: string; box: Box }>
  plots: Array<{ x: string; y: string; l: number; r: number; t: number; b: number }>
}
/** Draws a figure and reads it from the DOM: y tick labels by axis, annotations, native y titles, plot areas, margins. */
async function look(page: import('playwright-core').Page, figure: ComposeResult): Promise<Seen> {
  return page.evaluate(async f => {
    const gd = document.getElementById('chart') as any
    await (window as any).Plotly.newPlot(gd, f.data, f.layout)
    const svg = (gd.querySelector('.main-svg') as Element).getBoundingClientRect(), fl = gd._fullLayout
    const box = (el: Element) => { const r = el.getBoundingClientRect(); return { l: r.left - svg.left, t: r.top - svg.top, r: r.right - svg.left, b: r.bottom - svg.top } }
    const text = (el: Element) => (el.textContent ?? '').trim()
    const ticks = Object.keys(fl).filter(k => /^yaxis\d*$/.test(k)).flatMap(k => {
      const id = fl[k]._id
      return (Array.from(gd.querySelectorAll(`.yaxislayer-above .${id}tick text`)) as Element[]).filter(t => text(t) !== '').map(t => ({ axis: id, text: text(t), box: box(t) }))
    })
    // An annotation by its drawn text: its group also holds a transparent border and padding, 2 px a side, that draw nothing.
    const annotations = (Array.from(gd.querySelectorAll('.infolayer .annotation')) as Element[]).map(el => ({ text: text(el), box: box(el.querySelector('text') ?? el) }))
    const natives = (Array.from(gd.querySelectorAll('.infolayer g')) as Element[])
      .filter(el => /^g-y\d*title$/.test(el.getAttribute('class') ?? '') && text(el) !== '').map(el => ({ text: text(el), box: box(el) }))
    const plots = Object.values(fl._plots as Record<string, any>).filter(p => !p.mainplot)
      .map(p => ({ x: p.xaxis._id, y: p.yaxis._id, l: p.xaxis._offset, r: p.xaxis._offset + p.xaxis._length, t: p.yaxis._offset, b: p.yaxis._offset + p.yaxis._length }))
    const seen = { svg: { width: svg.width, height: svg.height }, margin: { l: fl._size.l, r: fl._size.r }, ticks, annotations, natives, plots }
    ;(window as any).Plotly.purge(gd)
    return seen
  }, figure as any) as Promise<Seen>
}
const overlaps = (a: Box, b: Box) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t
/** Inside the figure, to 1 CSS px. */
const inside = (b: Box, svg: Seen['svg']) => b.l >= -1 && b.r <= svg.width + 1 && b.t >= -1 && b.b <= svg.height + 1
const withY = (figure: Figure, extra: Layout): Figure => ({ ...figure, layout: { ...figure.layout, yaxis: { ...(figure.layout!.yaxis as Layout), ...extra } } })
const withX = (figure: Figure, extra: Layout): Figure => ({ ...figure, layout: { ...figure.layout, xaxis: { ...(figure.layout!.xaxis as Layout), ...extra } } })
const COLLECT = { axes: 'collect', axisTitles: 'collect' } as const
const longLabels = (options: Record<string, unknown> = {}) => compose(wrap([p5l, p5l, p5l, p6], { ncol: 2, nrow: 2, ...COLLECT }), { ...size, ...options })
const LONG = /^a long axis label signifying \d+$/

describe.each(['plotly2', 'plotly4'])('automatic side margins drawn with %s', bundle => {
  const open = (check: (page: import('playwright-core').Page) => Promise<void>) =>
    openPage(`examples/browser/index.html?plotly=${bundle}`, () => (window as any).__composeReady || (window as any).__composeError, check)

  it('long-axis-labels at the default margin: complete labels, one centred disp clear of them, aligned plots, independent ranges', () => open(async page => {
    const seen = await look(page, longLabels())
    const left = [...seen.plots].sort((a, b) => a.l - b.l || a.t - b.t).slice(0, 2).sort((a, b) => a.t - b.t)
    const labels = seen.ticks.filter(t => left.some(p => p.y === t.axis))
    expect(left).toHaveLength(2)
    // This five-car fixture spans 75.7–360 disp. Only its three in-range ticks should draw on each outer axis.
    const visibleLabels = [100, 200, 300].map(value => `a long axis label signifying ${value}`)
    for (const p of left) expect(labels.filter(t => t.axis === p.y).map(t => t.text).sort(), p.y).toEqual(visibleLabels)
    for (const t of labels) {
      expect(t.text, 'the whole text').toMatch(LONG)
      expect(inside(t.box, seen.svg), `${t.text} inside the figure`).toBe(true)
    }
    const disp = seen.annotations.filter(a => a.text === 'disp')
    expect(disp).toHaveLength(1)
    expect(seen.natives.filter(n => n.text === 'disp')).toEqual([])
    const title = disp[0]!.box
    expect(inside(title, seen.svg)).toBe(true)
    expect(labels.filter(t => overlaps(t.box, title))).toEqual([])
    // Centred across both rows, beside them.
    const mid = (left[0]!.t + left[1]!.b) / 2
    expect(Math.abs((title.t + title.b) / 2 - mid)).toBeLessThanOrEqual(2)
    expect(title.r).toBeLessThanOrEqual(Math.min(...labels.map(t => t.box.l)) + 1)
    expect(Math.abs(left[0]!.l - left[1]!.l), 'the left plots align').toBeLessThanOrEqual(0.5)
    expect(await scaleChanges(page, axes => compose(wrap([p5l, p5l, p5l, p6], { ncol: 2, nrow: 2, axes, axisTitles: axes }), size), 'long labels')).toEqual([])
  }))

  it('a set margin is kept: 60 clips the labels and keeps a native title per row, 260 shares one', () => open(async page => {
    const sixty = await look(page, longLabels({ margin: { l: 60 } }))
    expect(sixty.margin.l).toBe(60)
    expect(sixty.natives.filter(n => n.text === 'disp')).toHaveLength(2)
    expect(sixty.annotations.filter(a => a.text === 'disp')).toEqual([])
    expect(sixty.ticks.some(t => LONG.test(t.text) && t.box.l < -1), 'the long labels overflow a 60 px margin').toBe(true)
    const wide = await look(page, longLabels({ margin: { l: 260 } }))
    expect(wide.margin.l).toBe(260)
    expect(wide.annotations.filter(a => a.text === 'disp')).toHaveLength(1)
  }))

  it('the scale control detects a subplot lost during collection', () => open(async page => {
    const problems = await scaleChanges(page, mode => compose(mode === 'keep' ? row(p1, p1) : p1, size), 'missing panel')
    expect(problems).toContain('missing panel: yaxis2 only when kept')
  }))

  it('two inset edges grow together, and both sides fit', () => open(async page => {
    const leftPlot = withX(p5l, { domain: [0.1, 1] }), rightPlot = withX(withY(p5l, { side: 'right' }), { domain: [0, 0.9] })
    const seen = await look(page, compose(row(leftPlot, rightPlot), size))
    expect(seen.margin.l).toBeGreaterThan(60)
    expect(seen.margin.r).toBeGreaterThan(20)
    const long = seen.ticks.filter(t => LONG.test(t.text))
    expect(new Set(long.map(t => t.axis)), 'both inset axes draw the long labels').toEqual(new Set(['y', 'y2']))
    for (const t of long) expect(inside(t.box, seen.svg), t.text).toBe(true)
  }))

  it('a level only the categoryarray lists is drawn and gets room', () => open(async page => {
    const name = 'a very long category name the data lack'
    const plot: Figure = { data: [{ type: 'scatter', mode: 'markers', x: [1, 2], y: ['a', 'b'] }], layout: { yaxis: { type: 'category', categoryarray: ['a', name, 'b'], title: { text: 'kind' } } } }
    const seen = await look(page, compose(plot, size))
    const level = seen.ticks.find(t => t.text === name)
    expect(level, 'the level is drawn').toBeDefined()
    expect(inside(level!.box, seen.svg)).toBe(true)
    expect(seen.margin.l).toBeGreaterThan(60)
  }))

  it('an unknown neighbour does not veto: a date plot below a long-label plot, which still gets room', () => open(async page => {
    const dated: Figure = { data: [{ type: 'scatter', mode: 'markers', x: [1, 2], y: ['2026-01-01', '2026-02-01'] }], layout: { yaxis: { title: { text: 'when' } } } }
    const both = await look(page, compose(column(p5l, dated), size))
    expect(both.margin.l).toBeGreaterThan(60)
    const measured = both.ticks.filter(t => LONG.test(t.text))
    expect(measured.length).toBeGreaterThan(0)
    for (const t of measured) expect(inside(t.box, both.svg), t.text).toBe(true)
    expect((await look(page, compose(dated, size))).margin.l).toBe(60)
  }))

  it('labels that fit keep the floors: plain numbers, strict numeric text and short tick text', () => open(async page => {
    const strict: Figure = { data: [{ type: 'scatter', mode: 'markers', x: [1, 2], y: ['1', '2'] }], layout: { autotypenumbers: 'strict', yaxis: { title: { text: 'v' } } } }
    const short = withY(p1, { tickvals: [100, 200], ticktext: ['a', 'b'] })
    for (const figure of [p1, strict, short]) {
      const seen = await look(page, compose(figure, size))
      expect(seen.margin).toEqual({ l: 60, r: 20 })
      for (const t of seen.ticks) expect(inside(t.box, seen.svg), t.text).toBe(true)
    }
  }))

  it('wide numbers written as text: converted, Plotly draws short numbers and the margin stays; strict, it draws the text and the margin grows (M3 gate)', () => open(async page => {
    const wide = ['1000000000000', '2000000000000', '3000000000000']
    const plot = (layout: Layout): Figure => ({ data: [{ type: 'scatter', mode: 'markers', x: [1, 2, 3], y: wide }], layout: { ...layout, yaxis: { title: { text: 'v' } } } })
    const converted = await look(page, compose(plot({}), size))
    expect(converted.margin.l, 'numbers Plotly formats ask for nothing').toBe(60)
    expect(converted.ticks.length).toBeGreaterThan(0)
    expect(converted.ticks.every(t => t.text.length < 13), 'drawn as formatted numbers, shorter than the text').toBe(true)
    for (const t of converted.ticks) expect(inside(t.box, converted.svg), t.text).toBe(true)
    const strict = await look(page, compose(plot({ autotypenumbers: 'strict' }), size))
    expect(strict.ticks.map(t => t.text).sort(), 'drawn as written').toEqual(wide)
    for (const t of strict.ticks) expect(inside(t.box, strict.svg), t.text).toBe(true)
  }))

  it('the right side: a bare right axis grows to fit; beside its own legend strip it keeps 20 px', () => open(async page => {
    const right = withY(p5l, { side: 'right' })
    const bare = await look(page, compose(right, size))
    expect(bare.margin.r).toBeGreaterThan(20)
    const labels = bare.ticks.filter(t => LONG.test(t.text))
    expect(labels.length).toBeGreaterThan(0)
    for (const t of labels) expect(inside(t.box, bare.svg), t.text).toBe(true)
    const named: Figure = { data: ['a', 'b'].map(name => ({ ...right.data[0]!, name, showlegend: true })), layout: { ...right.layout, showlegend: true } }
    expect((await look(page, compose(named, size))).margin.r).toBe(20)
  }))

  it('fits tick text that Plotly leaves as literal entities', () => open(async page => {
    const literal = '&quot;'.repeat(4)
    const out = compose(withY(p5l, { tickvals: [100], ticktext: [literal] }), size)
    const seen = await look(page, out)
    expect(seen.ticks.map(t => t.text)).toEqual([literal])
    expect(inside(seen.ticks[0]!.box, seen.svg)).toBe(true)
  }))

  it('a capped side warns and the figure keeps its size', () => open(async page => {
    const huge = withY(p5l, { tickvals: [100], ticktext: ['x'.repeat(400)] })
    const out = compose(huge, size)
    expect(out.warnings.map(w => w.code)).toContain('margin-capped')
    const seen = await look(page, out)
    expect(seen.margin.l).toBe(320)
    expect(Math.round(seen.svg.width)).toBe(size.width)
  }))
})
