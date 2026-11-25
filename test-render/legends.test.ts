// Guides plan, M2: per-panel legends, rendered. Task 8 predeclares R's placement (bench/r/legend-boxes.R, measured
// 2026-11-24 at 960 x 640 px) before the code that has to meet it.
import { describe, expect, it } from 'vitest'
import { guideContainers } from '../bench/compare'
import { legendEntries, legendSize, showsLegend } from '../src/guides'
import { LEGEND_TABLE } from '../test/legends.cases'
import { column, compose, row, wrap, type ComposeResult } from '../src/index'
import { heat, p1, pA, pB, pC, pLB, pLong } from './legend-figures'
import { afterRender, openPage, useBrowser, withEditor } from './serve'

useBrowser()

type Box = { x0: number; x1: number; y0: number; y1: number }
type Measured = {
  panels: Array<{ id: string; plot: Box; cell: Box; xLabelsBottom: number }>
  legends: Array<{ id: string; box: Box; entries: string[] }>
  fills: Box[]
  marginR: number
}

/** Draws a composed figure (at 960 x 640 by default) and measures, in px (y down), each panel, each legend and each colour bar's fill. */
async function measure(page: import('playwright-core').Page, figure: ComposeResult, size = { width: 960, height: 640 }): Promise<Measured> {
  return page.evaluate(async ([f, at]) => {
    const gd = document.getElementById('chart') as any
    gd.style.width = `${at.width}px`; gd.style.height = `${at.height}px`
    await (window as any).Plotly.newPlot(gd, f.data, { ...f.layout, width: at.width, height: at.height })
    const fl = gd._fullLayout, size = fl._size, svg = gd.querySelector('.main-svg').getBoundingClientRect()
    const box = (el: Element) => { const r = el.getBoundingClientRect(); return { x0: r.left - svg.left, x1: r.right - svg.left, y0: r.top - svg.top, y1: r.bottom - svg.top } }
    const px = (c: Box) => ({ x0: size.l + c.x0 * size.w, x1: size.l + c.x1 * size.w, y0: size.t + (1 - c.y1) * size.h, y1: size.t + (1 - c.y0) * size.h })
    const panels = (f.layout.meta as any).compose.panels.map((p: any) => {
      // A domain-only panel (a pie) has no axes: its plotting area is its rect.
      if (p.axes.x.length === 0) { const plot = px(p.rect); return { id: p.id, plot, cell: px(p.cell), xLabelsBottom: plot.y1 } }
      const xa = fl[p.axes.x[0].replace(/^x/, 'xaxis')], ya = fl[p.axes.y[0].replace(/^y/, 'yaxis')]
      const labels = Array.from(gd.querySelectorAll(`.xaxislayer-above .${xa._id}tick text, .infolayer .g-${xa._id}title`)).map(t => box(t as Element))
      return {
        id: p.id, plot: { x0: xa._offset, x1: xa._offset + xa._length, y0: ya._offset, y1: ya._offset + ya._length },
        cell: px(p.cell), xLabelsBottom: Math.max(ya._offset + ya._length, ...labels.map(l => l.y1)),
      }
    })
    const legends = (Array.from(gd.querySelectorAll('.infolayer > g')) as Element[])
      .map(g => ({ g, id: (g.getAttribute('class') ?? '').split(' ')[0]! }))
      .filter(({ id }) => /^legend\d*$/.test(id))
      .map(({ g, id }) => ({ id, box: box(g.querySelector('.bg') ?? g), entries: Array.from(g.querySelectorAll(`.traces text.${id}text`)).map(t => t.textContent ?? '') }))
    const fills = Array.from(gd.querySelectorAll('.infolayer g.colorbar')).map(g => box((g as Element).querySelector('.cbfills') ?? (g as Element)))
    return { panels, legends, fills, marginR: size.r }
  }, [figure as any, size] as const) as Promise<Measured>
}

const width = (b: Box) => b.x1 - b.x0, height = (b: Box) => b.y1 - b.y0
const midX = (b: Box) => (b.x0 + b.x1) / 2, midY = (b: Box) => (b.y0 + b.y1) / 2
const legendOf = (m: Measured, entry: string) => {
  const found = m.legends.find(l => l.entries.includes(entry))
  expect(found, `a legend listing ${entry}`).toBeDefined()
  return found!
}
const draw = (root: Parameters<typeof compose>[0]) => compose(root, { width: 960, height: 640 })

describe.each(['plotly2', 'plotly4'])('per-panel legends with %s', bundle => {
  const open = (check: (page: import('playwright-core').Page) => Promise<void>) =>
    openPage(`examples/browser/index.html?plotly=${bundle}`, () => (window as any).__composeReady || (window as any).__composeError, check)

  // R, pA | pB: two guide boxes, each centred beside its own panel; panels 370.3 and 370.3 px wide.
  it('gives each plot its own legend beside it', () => open(async page => {
    const m = await measure(page, draw(row(pA(), pB())))
    expect(m.legends).toHaveLength(2)
    const [a, b] = m.panels
    const la = legendOf(m, 'vs 0'), lb = legendOf(m, 'gear 3')
    expect(la.entries).toEqual(['vs 0', 'vs 1'])
    expect(lb.entries).toEqual(['gear 3', 'gear 4', 'gear 5'])
    expect(la.box.x0).toBeGreaterThanOrEqual(a!.plot.x1)
    expect(la.box.x1).toBeLessThanOrEqual(b!.plot.x0)
    expect(lb.box.x0).toBeGreaterThanOrEqual(b!.plot.x1)
    expect(lb.box.x1).toBeLessThanOrEqual(960)
    expect(Math.abs(midY(la.box) - midY(a!.plot))).toBeLessThanOrEqual(2)
    expect(Math.abs(midY(lb.box) - midY(b!.plot))).toBeLessThanOrEqual(2)
    expect(Math.abs(width(a!.plot) - width(b!.plot))).toBeLessThanOrEqual(2)
  }))

  // R, (pA | pB) collected: one box at the right, the stack centred; panels 396.1 and 396.1 px wide.
  it('pools legends when the group collects', () => open(async page => {
    const m = await measure(page, draw(wrap([pA(), pB()], { guides: 'collect' })))
    expect(m.legends).toHaveLength(1)
    const [a, b] = m.panels, l = m.legends[0]!
    expect(l.entries).toEqual(['vs 0', 'vs 1', 'gear 3', 'gear 4', 'gear 5'])
    expect(guideContainers(m.legends.map(g => g.box), m.panels.map(p => p.cell))).toBe(1)
    expect(l.box.x0).toBeGreaterThanOrEqual(Math.max(a!.plot.x1, b!.plot.x1))
    expect(Math.abs(midY(l.box) - midY(a!.plot))).toBeLessThanOrEqual(2)
    expect(Math.abs(width(a!.plot) - width(b!.plot))).toBeLessThanOrEqual(2)
  }))

  // R, (pA | pA) collected: one box, one legend.
  it('holds the drawn legend in its estimate for capitals, digits and lowercase (T1)', () => open(async page => {
    for (const [name, texts] of [['capitals', ['MEASURED WIDTH', 'WIDE CAPITALS']], ['digits', ['0123456789012', '9876543210987']], ['lowercase', ['measured width', 'lower letters']]] as const) {
      const figure = { data: texts.map((text, k) => ({ type: 'scatter', x: [1, 2], y: [k, k + 1], name: text })) }
      const drawn = await page.evaluate(async f => {
        const gd = document.getElementById('chart') as any
        await (window as any).Plotly.newPlot(gd, f.data, { width: 960, height: 640 })
        const width = gd.querySelector('.infolayer .legend .bg').getBoundingClientRect().width
        ;(window as any).Plotly.purge(gd)
        return width as number
      }, figure)
      const estimate = legendSize(texts, {}, 960).width
      expect(estimate, `${name} on ${bundle}: the estimate holds the drawn legend`).toBeGreaterThanOrEqual(drawn)
      expect(estimate, `${name} on ${bundle}: within 15% of it`).toBeLessThanOrEqual(drawn * 1.15)
    }
  }))

  it('two adjacent narrow horizontal legends overlap, and compose warns (K1)', () => open(async page => {
    const horizontal = { data: [1, 2, 3, 4].map(k => ({ type: 'scatter', mode: 'markers', x: [1, 2], y: [k, k + 1], name: `Entry name ${k}` })), layout: { legend: { orientation: 'h' } } }
    const figure = compose(row(horizontal, horizontal), { width: 500, height: 400 })
    expect(figure.warnings).toContainEqual(expect.objectContaining({ code: 'guides-crowded', panels: ['panel-1', 'panel-2'], message: expect.stringMatching(/^A horizontal legend is wider/) }))
    const m = await measure(page, figure, { width: 500, height: 400 })
    expect(m.legends).toHaveLength(2)
    const [a, b] = m.legends.map(l => l.box)
    expect(a!.x1 > b!.x0 && b!.x1 > a!.x0 && a!.y1 > b!.y0 && b!.y1 > a!.y0, 'the drawn legend boxes overlap').toBe(true)
  }))

  // plotly.js 2.35.2 has no legend maxheight, so only 3.1 and later scroll a legend taller than its strip. Plotly
  // already scrolls a vertical legend taller than the plot; a horizontal one may grow to half the figure, past the
  // strip the 35% cap leaves it, unless capped.
  it.runIf(bundle === 'plotly4')('scrolls an oversized horizontal legend within its strip (T2)', () => open(async page => {
    const many = { data: Array.from({ length: 60 }, (_, k) => ({ type: 'scatter', x: [1, 2], y: [k, k + 1], name: `entry ${k}` })), layout: { legend: { orientation: 'h' } } }
    const figure = draw(row(many as any, pB()))
    expect(figure.warnings.map(w => w.code)).toContain('guides-crowded')
    const m = await measure(page, figure)
    const box = legendOf(m, 'entry 0').box, own = m.panels[0]!
    expect(box.y0, 'below its plot').toBeGreaterThanOrEqual(own.plot.y1)
    expect(box.y1, 'within its cell').toBeLessThanOrEqual(own.cell.y1 + 1)
  }))

  it('holds grouped legends at a custom gap (T6)', () => open(async page => {
    const one = (name: string, group?: string) => ({ type: 'scatter', x: [1, 2], y: [1, 2], name, ...(group === undefined ? {} : { legendgroup: group }) })
    const groups = { data: [one('a', 'g1'), one('b', 'g2'), one('c', 'g3')], layout: { legend: { tracegroupgap: 35 } } }
    const m = await measure(page, draw(row(groups as any, pB())))
    expect(Math.round(height(legendOf(m, 'a').box))).toBe(137)
    const mixed = { data: [one('a', 'g1'), one('b', 'g1'), one('c', 'g2'), one('d'), one('e')] }
    const estimate = legendSize(['a', 'b', 'c', 'd', 'e'], {}, 960, ['g1', 'g1', 'g2', null, null]).height
    const n = await measure(page, draw(row(mixed as any, pB())))
    expect(Math.abs(height(legendOf(n, 'a').box) - estimate)).toBeLessThanOrEqual(1)
  }))

  it('merges identical legends when collected', () => open(async page => {
    const m = await measure(page, draw(wrap([pA(), pA()], { guides: 'collect' })))
    expect(m.legends.map(l => l.entries)).toEqual([['vs 0', 'vs 1']])
  }))

  // R, pA / pB: two boxes, each centred on its own panel, with equal left edges.
  it("keeps stacked plots' legends apart", () => open(async page => {
    const m = await measure(page, draw(column(pA(), pB())))
    const [a, b] = m.panels
    const la = legendOf(m, 'vs 0'), lb = legendOf(m, 'gear 3')
    expect(Math.abs(midY(la.box) - midY(a!.plot))).toBeLessThanOrEqual(2)
    expect(Math.abs(midY(lb.box) - midY(b!.plot))).toBeLessThanOrEqual(2)
    expect(guideContainers(m.legends.map(l => l.box), m.panels.map(p => p.cell))).toBe(2)
  }))

  // R, pLB | p1: one box, the legend above the colour bar, both left edges at 451.8; panels 386.3 and 386.3 px wide.
  it("stacks a plot's legend above its colour bar", () => open(async page => {
    const m = await measure(page, draw(row(pLB(), p1())))
    expect(m.legends).toHaveLength(1)
    expect(m.fills).toHaveLength(1)
    const l = m.legends[0]!.box, bar = m.fills[0]!, [a, b] = m.panels
    expect(Math.abs(l.x0 - bar.x0)).toBeLessThanOrEqual(2)
    expect(l.y1).toBeLessThanOrEqual(bar.y0)
    expect(l.x0).toBeGreaterThanOrEqual(a!.plot.x1)
    expect(Math.abs(width(a!.plot) - width(b!.plot))).toBeLessThanOrEqual(2)
    expect(guideContainers([l, bar], m.panels.map(p => p.cell))).toBe(1)
  }))

  // R, pA (legend at the bottom) | pB: pA's legend centred under its panel; both panels 396.1 x 539.9 px.
  it('puts a horizontal legend under its plot', () => open(async page => {
    const m = await measure(page, draw(row(pA({ orientation: 'h' }), pB())))
    const [a, b] = m.panels
    const la = legendOf(m, 'vs 0'), lb = legendOf(m, 'gear 3')
    expect(la.box.y0).toBeGreaterThanOrEqual(a!.xLabelsBottom)
    expect(Math.abs(midX(la.box) - midX(a!.plot))).toBeLessThanOrEqual(2)
    expect(lb.box.x0).toBeGreaterThanOrEqual(b!.plot.x1)
    expect(Math.abs(width(a!.plot) - width(b!.plot))).toBeLessThanOrEqual(2)
    expect(Math.abs(height(a!.plot) - height(b!.plot))).toBeLessThanOrEqual(2)
  }))

  // R, (pA | ((pB | pC) keep)) collected: three boxes. Declared deviation: R draws the scope's box over pC's legend
  // (both at x 908.5, y 270.2-336.6); js-patchwork keeps them apart.
  it("keeps a keep child's legends inside a collect scope", () => open(async page => {
    const m = await measure(page, draw(wrap([pA(), wrap([pB(), pC()], { guides: 'keep' })], { guides: 'collect' })))
    expect(m.legends).toHaveLength(3)
    const [, b, c] = m.panels
    const la = legendOf(m, 'vs 0'), lb = legendOf(m, 'gear 3'), lc = legendOf(m, 'am 0')
    expect(lb.box.x0).toBeGreaterThanOrEqual(b!.plot.x1)
    expect(lb.box.x1).toBeLessThanOrEqual(c!.plot.x0)
    expect(lc.box.x0).toBeGreaterThanOrEqual(c!.plot.x1)
    expect(la.box.x0).toBeGreaterThanOrEqual(lc.box.x1)
  }))

  // js-patchwork's own: the estimate holds the drawn legend, so Plotly's auto-margin never grows.
  it("keeps the right margin when the last column's legend has long entries", () => open(async page => {
    const m = await measure(page, draw(row(p1(), pLong())))
    expect(m.legends).toHaveLength(1)
    expect(m.marginR).toBe(20)
    expect(m.legends[0]!.box.x1).toBeLessThanOrEqual(960 - 20 + 1)
  }))

  // js-patchwork's own: heatmaps are never listed, so no legend allowance narrows their strips (78.8 px at defaults).
  it('sizes heatmap bar strips without a legend allowance', () => open(async page => {
    const m = await measure(page, draw(row(heat(), heat())))
    expect(m.legends).toHaveLength(0)
    for (const p of m.panels) expect(Math.abs(p.cell.x1 - p.plot.x1 - 78.8)).toBeLessThanOrEqual(1)
  }))
})

// ---- Task 9: Plotly's own legend decision is the oracle; pies and isolation per legend.

/** Reads every drawn legend: its id and its entries. */
const readLegends = () => (Array.from(document.querySelectorAll('#chart .infolayer > g')) as Element[])
  .map(g => ({ g, id: (g.getAttribute('class') ?? '').split(' ')[0]! }))
  .filter(({ id }) => /^legend\d*$/.test(id))
  .map(({ g, id }) => ({ id, entries: Array.from(g.querySelectorAll(`.traces text.${id}text`)).map(t => t.textContent ?? '') }))

describe.each(['plotly2', 'plotly4'])('legend decisions with %s', bundle => {
  const open = (check: (page: import('playwright-core').Page) => Promise<void>) =>
    openPage(`examples/browser/index.html?plotly=${bundle}`, () => (window as any).__composeReady || (window as any).__composeError, check)

  it("matches Plotly's legend decision for every case in the table", () => open(async page => {
    for (const { name, figure } of LEGEND_TABLE) {
      const drawn = await page.evaluate(async ([f, read]) => {
        const gd = document.getElementById('chart') as any
        await (window as any).Plotly.newPlot(gd, f.data, { width: 600, height: 400, ...(f.layout ?? {}) })
        const legends = new Function(`return (${read})()`)() as Array<{ entries: string[] }>
        ;(window as any).Plotly.purge(gd)
        return legends
      }, [figure, readLegends.toString()] as const)
      expect(drawn.length > 0, `${name} on ${bundle}`).toBe(showsLegend(figure))
      if (drawn.length > 0) expect([...drawn[0]!.entries].sort(), `${name} on ${bundle}`).toEqual([...legendEntries(figure).texts].sort())
    }
  }))

  it("lists both pies' slices, each in its own legend", () => open(async page => {
    const pie = () => ({ data: [{ type: 'pie', labels: ['Control', 'Dose'], values: [1, 2] }] })
    const f = compose([pie(), pie()], { width: 960, height: 640 })
    const drawn = await page.evaluate(async ([f, read]) => {
      const gd = document.getElementById('chart') as any
      await (window as any).Plotly.newPlot(gd, f.data, f.layout)
      return new Function(`return (${read})()`)() as Array<{ id: string; entries: string[] }>
    }, [f, readLegends.toString()] as const)
    expect(drawn.map(l => l.id)).toEqual(['legend', 'legend2'])
    for (const l of drawn) expect([...l.entries].sort()).toEqual(['Control', 'Dose'])
  }))

  it("isolates within one plot's legend", () => open(async page => {
    const two = (p: string) => ({ data: [1, 2].map(k => ({ type: 'scatter', mode: 'markers', name: `${p}${k}`, x: [1, 2], y: [k, k + 1] })) })
    const f = compose([two('a'), { data: [{ type: 'scatter', x: [1, 2], y: [2, 1], name: 'lone' }] }, two('c')], { width: 960, height: 640 })
    const at = await page.evaluate(async f => {
      const gd = document.getElementById('chart') as any
      await (window as any).Plotly.newPlot(gd, f.data, f.layout)
      const item = Array.from(gd.querySelectorAll('.legend2 .traces')).find(t => (t as Element).textContent === 'c1') as Element
      const r = item.querySelector('.legend2toggle')!.getBoundingClientRect()
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
    }, f as any)
    await page.mouse.dblclick(at.x, at.y)
    await page.waitForFunction(() => (document.getElementById('chart') as any)._fullData.some((t: any) => t.visible === 'legendonly'), undefined, { timeout: 5000 })
    const visible = await page.evaluate(() => (document.getElementById('chart') as any)._fullData.map((t: any) => `${t.name}:${t.visible}`))
    expect(visible).toEqual(['a1:true', 'a2:true', 'lone:true', 'c1:true', 'c2:legendonly'])
  }))
})

// ---- Task 10: the size estimate against Plotly's drawn boxes, resizing, export.

describe.each(['plotly2', 'plotly4'])('legend room with %s', bundle => {
  const open = (check: (page: import('playwright-core').Page) => Promise<void>) =>
    openPage(`examples/browser/index.html?plotly=${bundle}`, () => (window as any).__composeReady || (window as any).__composeError, check)

  it('holds the drawn legend in its estimate for ordinary labels', () => open(async page => {
    const pie = { data: [{ type: 'pie', labels: ['Control group', 'Low dose', 'High dose'], values: [1, 2, 3] }] }
    for (const [name, figure] of [['pA', pA()], ['pB', pB()], ['pLong', pLong()], ['pie', pie], ['pA at 16 px', pA({ font: { size: 16 } })]] as const) {
      const composed = draw([figure])
      const m = await measure(page, composed)
      expect(m.legends, name).toHaveLength(1)
      const drawn = m.legends[0]!.box
      const estimate = legendSize(legendEntries(figure).texts, composed.layout.legend as Record<string, unknown>, 880)
      expect(width(drawn), `${name} width`).toBeLessThanOrEqual(estimate.width + 1)
      expect(height(drawn), `${name} height`).toBeLessThanOrEqual(estimate.height + 1)
      expect(estimate.width, `${name} width is not wildly over`).toBeLessThan(1.5 * width(drawn))
    }
  }))

  it('redraws legends beside their plots after a resize', () => open(async page => {
    for (const size of [{ width: 700, height: 450 }, { width: 960, height: 640 }]) {
      const m = await measure(page, compose(row(pA(), pB()), size), size)
      const [a, b] = m.panels
      const la = legendOf(m, 'vs 0'), lb = legendOf(m, 'gear 3')
      expect(la.box.x0, `${size.width}`).toBeGreaterThanOrEqual(a!.plot.x1)
      expect(la.box.x1, `${size.width}`).toBeLessThanOrEqual(b!.plot.x0)
      expect(lb.box.x0, `${size.width}`).toBeGreaterThanOrEqual(b!.plot.x1)
      expect(m.marginR, `${size.width}`).toBe(20)
    }
  }))

  it('exports every legend to SVG', () => open(async page => {
    const f = draw(row(pA(), pB()))
    const exported = await page.evaluate(async f => {
      const gd = document.getElementById('chart') as any
      await (window as any).Plotly.newPlot(gd, f.data, f.layout)
      const url = await (window as any).Plotly.toImage(gd, { format: 'svg', width: 960, height: 640 })
      const svg = new DOMParser().parseFromString(decodeURIComponent(url.slice(url.indexOf(',') + 1)), 'image/svg+xml')
      return (Array.from(svg.querySelectorAll('.infolayer > g')) as Element[])
        .map(g => (g.getAttribute('class') ?? '').split(' ')[0]!)
        .filter(id => /^legend\d*$/.test(id))
        .map(id => ({ id, entries: Array.from(svg.querySelectorAll(`.infolayer > g.${id} .traces text.${id}text`)).map(t => t.textContent) }))
    }, f as any)
    expect(exported).toEqual([
      { id: 'legend', entries: ['vs 0', 'vs 1'] },
      { id: 'legend2', entries: ['gear 3', 'gear 4', 'gear 5'] },
    ])
  }))
})

// ---- M2 gate (reviewer A, I2): a grouped legend draws taller by Plotly's group gaps; its bars stay below it.

describe.each(['plotly2', 'plotly4'])('grouped legends with %s', bundle => {
  const open = (check: (page: import('playwright-core').Page) => Promise<void>) =>
    openPage(`examples/browser/index.html?plotly=${bundle}`, () => (window as any).__composeReady || (window as any).__composeError, check)

  it('keeps a collected legend above its bar when its entries are grouped', () => open(async page => {
    const colours = ['#111', '#222', '#333']
    const plot = (bar: boolean) => ({
      data: [
        ...['a', 'b', 'c'].map((name, k) => ({ type: 'scatter', mode: 'markers', name, x: [1, 2], y: [k, k], marker: { color: colours[k] } })),
        ...(bar ? [{ type: 'scatter', mode: 'markers', name: 'd', x: [1, 2], y: [3, 3], marker: { color: [1, 2], colorbar: {} } }] : []),
      ],
    })
    const m = await measure(page, draw(wrap([plot(true), plot(false)], { guides: 'collect' })))
    expect(m.legends.map(l => l.entries)).toEqual([['a', 'b', 'c', 'd']])
    expect(m.fills).toHaveLength(1)
    expect(m.legends[0]!.box.y1).toBeLessThanOrEqual(m.fills[0]!.y0)
  }))
})

describe.each(['plotly2', 'plotly4'])('a legend drawn wider than its estimate with %s (Task 18)', bundle => {
  /** Waits until no render has started for 400 ms: a corrective render may follow the first. */
  async function settle(page: import('playwright-core').Page) {
    for (let last = -1; ;) {
      const now = await page.evaluate(() => window.__renderCount)
      if (now === last) return
      last = now
      await page.waitForTimeout(400)
    }
  }

  it('gives a legend wider than its estimate its measured room after one render', () => withEditor(bundle, async page => {
    await settle(page)
    const seen = await look(page)
    expect(seen.legend.x1, 'the legend fits its strip').toBeLessThanOrEqual(seen.stripRight + 1)
    const hits = seen.ticks.filter(t => t.x0 < seen.legend.x1 && t.x1 > seen.legend.x0 && t.y0 < seen.legend.y1 && t.y1 > seen.legend.y0)
    expect(hits, 'no neighbour tick label under the legend').toEqual([])
    expect(seen.renders, 'one render, then one correction').toBe(2)
    // A source refresh with longer labels measures afresh (M4 gate, reviewer A): the old size is not reused.
    await afterRender(page, () => page.evaluate(() => __editor.setSources({ ...__sources, n: (window as any).__wideLegendSources(true).n })))
    await settle(page)
    const refreshed = await look(page)
    expect(refreshed.legend.x1, 'the longer legend fits its strip').toBeLessThanOrEqual(refreshed.stripRight + 1)
    expect(refreshed.legend.x1, 'and is wider than before').toBeGreaterThan(seen.legend.x1)
    expect(refreshed.renders, 'one render, then one correction').toBe(4)
  }, { recipe: 'wide' }))

  it('gives a wrapped horizontal legend its drawn height, unscrolled (final review I2)', () => withEditor(bundle, async page => {
    await settle(page)
    const seen = await page.evaluate(() => {
      const gd = document.querySelector('.jsp-plot') as any, size = gd._fullLayout._size, legend = gd._fullLayout.legend
      const svg = gd.querySelector('.main-svg').getBoundingClientRect(), bg = gd.querySelector('.infolayer .legend .bg').getBoundingClientRect()
      const own = (window as any).__editor.figure.layout.meta.compose.panels.find((p: any) => p.id === 'p2')
      return { full: legend._height as number, shown: (legend._effHeight ?? legend._height) as number, bottom: bg.bottom - svg.top, cellBottom: size.t + (1 - own.cell.y0) * size.h, renders: window.__renderCount }
    })
    expect(seen.shown, 'the whole legend shows: no scroll').toBeGreaterThanOrEqual(seen.full - 1)
    expect(seen.bottom, 'within its cell').toBeLessThanOrEqual(seen.cellBottom + 1)
    expect(seen.renders, 'one render, then one correction').toBe(2)
  }, { recipe: 'wrapped' }))

  it('gives a scrolling legend room for its scrollbar (agent B)', () => withEditor(bundle, async page => {
    await settle(page)
    const seen = await look(page)
    // Plotly's laid-out width leaves out the scrollbar (92 px against a 102 px drawn box, both bundles): the room
    // planned must hold the drawn box, scrollbar and all.
    const planned = await page.evaluate(() => ({
      estimate: (window as any).__editor.figure.layout.meta.compose.legends[0].estimate.width as number,
      drawn: Number(document.querySelector('.jsp-plot .infolayer .legend .bg')!.getAttribute('width')),
    }))
    expect(planned.drawn, 'the planned room holds the drawn box').toBeLessThanOrEqual(planned.estimate + 1)
    expect(seen.legend.x1, 'the legend and its scrollbar fit the strip').toBeLessThanOrEqual(seen.stripRight + 1)
    const hits = seen.ticks.filter(t => t.x0 < seen.legend.x1 && t.x1 > seen.legend.x0 && t.y0 < seen.legend.y1 && t.y1 > seen.legend.y0)
    expect(hits, 'no neighbour tick label under the legend').toEqual([])
  }, { recipe: 'scrolling' }))

  /** The drawn legend box, its strip's right edge, the neighbour's y tick labels and the render count. */
  async function look(page: import('playwright-core').Page) {
    return page.evaluate(() => {
      const gd = document.querySelector('.jsp-plot') as any, size = gd._fullLayout._size, svg = gd.querySelector('.main-svg').getBoundingClientRect()
      const box = (el: Element) => { const r = el.getBoundingClientRect(); return { x0: r.left - svg.left, x1: r.right - svg.left, y0: r.top - svg.top, y1: r.bottom - svg.top } }
      const panels = (window as any).__editor.figure.layout.meta.compose.panels
      const own = panels.find((p: any) => p.id === 'p2'), other = panels.find((p: any) => p.id === 'p3')
      const ya = gd._fullLayout[other.axes.y[0].replace(/^y/, 'yaxis')]
      return {
        legend: box(gd.querySelector('.infolayer .legend .bg')),
        stripRight: size.l + own.cell.x1 * size.w,
        ticks: Array.from(gd.querySelectorAll(`.yaxislayer-above .${ya._id}tick text`)).map(t => box(t as Element)),
        renders: window.__renderCount,
      }
    })
  }
})
