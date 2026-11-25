// Axis collection drawn on both bundles (axis-collection plan, Tasks 8-9; spec §6.2, §6.5, §7). The geometry and the
// ranges are measured from Plotly, never read from compose's metadata alone.
import { describe, expect, it } from 'vitest'
import { compose, wrap, type ComposeResult } from '../src/index'
import type { ComposeMeta, Layout } from '../src/types'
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
})
