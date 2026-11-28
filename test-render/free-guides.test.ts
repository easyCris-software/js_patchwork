// Layout picker, Task 6: isolated guide space and the picker's shapes, drawn on both Plotly bundles (spec §7, gate 3).
import type { Page } from 'playwright-core'
import { describe, expect, it } from 'vitest'
import { compose, layoutFor, wrap, type ComposeResult, type Figure, type LayoutChoice, type LayoutSpec } from '../src/index'
import { heat, p1, pA } from './legend-figures'
import { measure, type Box, type Measured } from './measure'
import { openPage, useBrowser } from './serve'

useBrowser()

const SIZE = { width: 960, height: 640 }
const width = (b: Box) => b.x1 - b.x0, height = (b: Box) => b.y1 - b.y0
const hbar = (): Figure => ({ data: [{ type: 'heatmap', z: [[1, 2, 3], [4, 5, 6]], colorbar: { orientation: 'h' } }] })
const longTitle = () => pA({ title: { text: 'a very looooooong legend title' } })
const CENTRED = 'AABB\n#CC#'
const draw = (kids: Figure[], layout: LayoutSpec, size = SIZE) => compose(wrap(kids, layout), size)
const near = (a: number, b: number, tolerance = 1, label = '') => expect(Math.abs(a - b), `${label} ${a} vs ${b}`).toBeLessThanOrEqual(tolerance)
/** The layout keys of a preset, without its metadata. */
const preset = (choice: LayoutChoice, n: number): LayoutSpec => { const { slots: _s, choice: _c, ...layout } = layoutFor(choice, n); return layout }

/** Every drawn guide's whole box in px, y down: each legend's background and each colour bar with its ticks and title. */
const guideBoxes = (page: Page) => page.evaluate(() => {
  const gd = document.getElementById('chart') as HTMLElement, svg = gd.querySelector('.main-svg')!.getBoundingClientRect()
  const box = (el: Element) => { const r = el.getBoundingClientRect(); return { x0: r.left - svg.left, x1: r.right - svg.left, y0: r.top - svg.top, y1: r.bottom - svg.top } }
  const legends = Array.from(gd.querySelectorAll('.infolayer > g')).filter(g => /^legend\d*$/.test((g.getAttribute('class') ?? '').split(' ')[0]!)).map(g => box(g.querySelector('.bg') ?? g))
  const bars = Array.from(gd.querySelectorAll('.infolayer g.colorbar')).map(box)
  return [...legends, ...bars]
}) as Promise<Box[]>

/** Plot A's and B's drawn widths in an SVG exported from the drawn chart, from their plot clip rectangles. */
const exportedWidths = (page: Page) => page.evaluate(async () => {
  const gd = document.getElementById('chart') as any
  const url: string = await (window as any).Plotly.toImage(gd, { format: 'svg', width: gd._fullLayout.width, height: gd._fullLayout.height })
  const doc = new DOMParser().parseFromString(decodeURIComponent(url.slice(url.indexOf(',') + 1)), 'image/svg+xml')
  const clip = (suffix: string) => Number(doc.querySelector(`clipPath[id$="${suffix}"] rect`)!.getAttribute('width'))
  return [clip('xyplot'), clip('x2y2plot')]
}) as Promise<number[]>

describe.each(['plotly2', 'plotly4'])('isolated guide space on %s', bundle => {
  const open = (check: (page: Page) => Promise<void>) =>
    openPage(`examples/browser/index.html?plotly=${bundle}`, () => (window as any).__composeReady || (window as any).__composeError, check)

  it('keeps A and B equal above an isolated C, whatever guide C draws', () => open(async page => {
    for (const [label, c, widens] of [['no guide', p1, false], ['legend', pA, true], ['long legend', longTitle, true], ['vertical bar', heat, true], ['horizontal bar', hbar, false]] as const) {
      const freed = await measure(page, draw([p1(), p1(), c()], { design: CENTRED, free: [2] }))
      near(width(freed.panels[0]!.plot), width(freed.panels[1]!.plot), 1, `${label} isolated`)
      const shared = await measure(page, draw([p1(), p1(), c()], { design: CENTRED }))
      const [a, b] = shared.panels
      if (widens) expect(width(b!.plot) - width(a!.plot), `${label} widens B without free`).toBeGreaterThan(1)
      else near(width(a!.plot), width(b!.plot), 1, `${label} leaves A and B equal without free`)
    }
  }))

  it("draws each uncrowded guide inside C's cell and clear of its plot", () => open(async page => {
    // An isolated horizontal bar needs 39% of C's cell at 960 x 640, past the 35% cap; it fits a taller figure.
    const TALL = { width: 960, height: 900 }
    for (const [label, c, below, size] of [['legend', pA, false, SIZE], ['vertical bar', heat, false, SIZE], ['horizontal bar', hbar, true, TALL]] as const) {
      const figure = draw([p1(), p1(), c()], { design: CENTRED, free: [2] }, size)
      expect(figure.warnings.filter(w => w.code === 'guides-crowded'), label).toEqual([])
      const m: Measured = await measure(page, figure, size)
      const boxes = await guideBoxes(page)
      expect(boxes, `${label}: one guide`).toHaveLength(1)
      const g = boxes[0]!, cell = m.panels[2]!.cell, plot = m.panels[2]!.plot
      const outside = { left: cell.x0 - g.x0, right: g.x1 - cell.x1, top: cell.y0 - g.y0, bottom: g.y1 - cell.y1 }
      // A full-length bar's 1 px outline is centred on the cell's edge and snapped to a whole pixel: 1.5 px allowance.
      expect(Object.entries(outside).filter(([, by]) => by > 1.5), `${label} inside C's cell ${JSON.stringify({ g, cell })}`).toEqual([])
      if (below) expect(g.y0, `${label} below C's plot`).toBeGreaterThanOrEqual(plot.y1 - 1)
      else expect(g.x0, `${label} right of C's plot`).toBeGreaterThanOrEqual(plot.x1 - 1)
    }
  }))

  it("gives a side-by-side plot back the height a horizontal bar took from it", () => open(async page => {
    const plain = await measure(page, draw([p1(), p1()], { design: 'AB' }))
    const shared = await measure(page, draw([p1(), hbar()], { design: 'AB' }))
    const freed = await measure(page, draw([p1(), hbar()], { design: 'AB', free: [1] }))
    expect(height(plain.panels[0]!.plot) - height(shared.panels[0]!.plot), 'the shared row strip shortens A').toBeGreaterThan(1)
    near(height(freed.panels[0]!.plot), height(plain.panels[0]!.plot), 1, 'isolation gives A its height back')
    expect(height(freed.panels[1]!.plot)).toBeLessThan(height(freed.panels[0]!.plot) - 1)
    const [bar] = await guideBoxes(page), cell = freed.panels[1]!.cell
    expect(bar!.y0).toBeGreaterThanOrEqual(freed.panels[1]!.plot.y1 - 1)
    expect(bar!.y1).toBeLessThanOrEqual(cell.y1 + 1)
  }))

  it("draws the picker's shapes with the expected extents", () => open(async page => {
    const shape = async (choice: LayoutChoice, n = 3) => (await measure(page, draw(Array.from({ length: n }, () => p1()), preset(choice, n)))).panels.map(p => p.plot)
    const [r1, r2, r3] = await shape({ kind: 'grid', columns: 3 })
    near(r1!.y0, r3!.y0); near(height(r1!), height(r3!)); near(width(r1!), width(r2!)); expect(r1!.x1 < r2!.x0 && r2!.x1 < r3!.x0).toBe(true)
    const [c1, c2, c3] = await shape({ kind: 'grid', columns: 1 })
    near(c1!.x0, c3!.x0); near(width(c1!), width(c3!)); near(height(c1!), height(c2!)); expect(c1!.y1 < c2!.y0 && c2!.y1 < c3!.y0).toBe(true)
    // Featured, 2:1: the big plot spans the other two and its track is twice theirs; left/right and top/bottom mirror.
    const ratio = (big: number, small: number) => expect(Math.abs(big / small - 2), `${big}/${small}`).toBeLessThanOrEqual(0.02)
    const [la, lb, lc] = await shape({ kind: 'featured', side: 'left', proportion: '2:1' })
    near(la!.y0, lb!.y0); near(la!.y1, lc!.y1); expect(la!.x1).toBeLessThan(lb!.x0); ratio(width(la!), width(lb!))
    const [ra, , rc] = await shape({ kind: 'featured', side: 'right', proportion: '2:1' })
    near(rc!.y0, ra!.y0); expect(ra!.x1).toBeLessThan(rc!.x0); ratio(width(rc!), width(ra!))
    const [ta, tb, tc] = await shape({ kind: 'featured', side: 'top', proportion: '2:1' })
    near(ta!.x0, tb!.x0); near(ta!.x1, tc!.x1); expect(ta!.y1).toBeLessThan(tb!.y0); ratio(height(ta!), height(tb!))
    const [ba, bb, bc] = await shape({ kind: 'featured', side: 'bottom', proportion: '2:1' })
    near(bc!.x0, ba!.x0); near(bc!.x1, bb!.x1); expect(ba!.y1).toBeLessThan(bc!.y0); ratio(height(bc!), height(ba!))
    // Two columns, three plots: where the short row's plot sits.
    const row = async (lastRow: 'left' | 'center' | 'right' | 'full') => shape({ kind: 'grid', columns: 2, lastRow })
    const [l1, , l3] = await row('left'); near(l3!.x0, l1!.x0); near(width(l3!), width(l1!))
    const [, g2, g3] = await row('right'); near(g3!.x0, g2!.x0); near(width(g3!), width(g2!))
    const [m1, m2, m3] = await row('center'); near((m3!.x0 + m3!.x1) / 2, (m1!.x0 + m2!.x1) / 2); near(width(m3!), width(m1!))
    const [f1, f2, f3] = await row('full'); near(f3!.x0, f1!.x0); near(f3!.x1, f2!.x1)
  }))

  it('leaves guides that a collect scope owns where they were', () => open(async page => {
    const scoped = (free?: number[]) => draw([p1(), p1(), pA()], { design: CENTRED, guides: 'collect', ...(free && { free }) })
    const freed = await measure(page, scoped([2])), freedBoxes = await guideBoxes(page)
    const shared = await measure(page, scoped()), sharedBoxes = await guideBoxes(page)
    freed.panels.forEach((p, k) => { near(p.plot.x0, shared.panels[k]!.plot.x0, 0.5); near(p.plot.x1, shared.panels[k]!.plot.x1, 0.5) })
    expect(freedBoxes).toHaveLength(1); near(freedBoxes[0]!.x0, sharedBoxes[0]!.x0, 0.5)
    expect(freedBoxes[0]!.x0, 'the scope legend stands right of every plot').toBeGreaterThanOrEqual(Math.max(...freed.panels.map(p => p.plot.x1)) - 1)
  }))

  it("crowds a tiny figure with a warning and keeps most of C's plot", () => open(async page => {
    const figure = draw([p1(), p1(), longTitle()], { design: CENTRED, free: [2] }, { width: 300, height: 200 })
    expect(figure.warnings.some(w => w.code === 'guides-crowded')).toBe(true)
    const m = await measure(page, figure, { width: 300, height: 200 })
    expect(width(m.panels[2]!.plot)).toBeGreaterThanOrEqual(0.65 * width(m.panels[2]!.cell) - 1)
  }))

  it('keeps A and B equal at other sizes and in a fresh SVG export', () => open(async page => {
    for (const size of [{ width: 700, height: 450 }, { width: 1200, height: 800 }]) {
      const m = await measure(page, draw([p1(), p1(), pA()], { design: CENTRED, free: [2] }, size), size)
      near(width(m.panels[0]!.plot), width(m.panels[1]!.plot), 1, `${size.width} px`)
    }
    await measure(page, draw([p1(), p1(), pA()], { design: CENTRED, free: [2] }))
    const [a, b] = await exportedWidths(page)
    expect(a).toBeGreaterThan(0); near(a!, b!, 1, 'exported')
  }))
})

// Keep the result type in use for readers of the helpers above.
export type { ComposeResult }
