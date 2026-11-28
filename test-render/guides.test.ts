import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { visibleColourBars } from '../src/guides'
import { makePlots } from '../bench/plots'
import { compose, plot, row, type Figure } from '../src/index'
import { TRUTH_TABLE } from '../test/guides.cases'
import { logProblems, type Bundle } from './plotly-logs'
import { openPage, served, useBrowser } from './serve'

useBrowser()

describe.each(['plotly2', 'plotly4'])('colour bars with %s', bundle => {
  it('matches the drawn colour bars for every case in the truth table', async () => {
    // The drawn count is the oracle (guides plan, Design); the resolved showscale is not used.
    const page = await served.browser!.newPage()
    let current = ''
    const pageErrors: string[] = [], logged = new Map<string, string[]>()
    page.on('pageerror', e => pageErrors.push(`${current}: ${e.message}`))
    page.on('console', m => { if (m.type() === 'error') logged.set(current, [...(logged.get(current) ?? []), m.text()]) })
    try {
      await page.goto(`${served.base}/examples/browser/index.html?plotly=${bundle}`)
      await page.waitForFunction(() => (window as any).__composeReady || (window as any).__composeError, undefined, { timeout: 20000 })
      for (const { name, trace } of TRUTH_TABLE) {
        current = name
        const drawn = await page.evaluate(async t => {
          const div = document.createElement('div')
          div.style.cssText = 'width: 600px; height: 400px'
          document.body.append(div)
          await (window as any).Plotly.newPlot(div, [t], { width: 600, height: 400 })
          const count = div.querySelectorAll('.infolayer g.colorbar').length
          ;(window as any).Plotly.purge(div); div.remove()
          return count
        }, trace)
        expect(visibleColourBars(trace), `${name} on ${bundle}`).toHaveLength(drawn)
      }
      expect(pageErrors).toEqual([])
      expect(logProblems(TRUTH_TABLE, logged, bundle as Bundle), 'console errors exactly as tagged').toEqual([])
    } finally {
      await page.close()
    }
  })

  it('shows the ggplotly bar title and ticks on both bundles (Task 4)', () =>
    openPage(`examples/browser/index.html?plotly=${bundle}`, () => (window as any).__composeReady || (window as any).__composeError, async page => {
      const figure = compose([plot(GGPLOTLY)], { width: 700, height: 450 })
      expect(figure.data).toHaveLength(2)
      expect(figure.data[1]!.opacity).toBe(0) // the helper trace that carries the bar is preserved
      const drawn = await page.evaluate(async f => {
        const div = document.getElementById('chart')!
        await (window as any).Plotly.newPlot(div, f.data, f.layout)
        const bars = Array.from(div.querySelectorAll('.infolayer g.colorbar'))
        return {
          bars: bars.length,
          title: bars[0]?.querySelector('.cbtitle text')?.textContent ?? null,
          ticks: Array.from(bars[0]?.querySelectorAll('text') ?? []).map(t => t.textContent ?? '').filter(s => /^\d+$/.test(s)),
        }
      }, { data: figure.data, layout: figure.layout })
      expect(drawn).toEqual({ bars: 1, title: 'mpg', ticks: ['15', '20', '25', '30'] })
    }))
})

/** R plotly 4.12.1's ggplotly(p3_bar), written by bench/r/ggplotly-fixture.R. */
const GGPLOTLY = JSON.parse(readFileSync(resolve(import.meta.dirname, '../test/fixtures/ggplotly-p3-bar.json'), 'utf8')) as Figure

// ---- Task 5: room for bars, rendered.

type Box = { x0: number; x1: number; y0: number; y1: number }
const MTCARS = {
  mpg: [21, 22.8, 21.4, 18.7, 18.1, 14.3, 24.4, 22.8, 19.2, 17.8], cyl: [6, 4, 6, 8, 6, 8, 4, 4, 6, 6],
  disp: [160, 108, 258, 360, 225, 360, 146.7, 140.8, 167.6, 167.6], hp: [110, 93, 110, 175, 105, 245, 62, 95, 123, 123],
  wt: [2.62, 2.32, 3.215, 3.44, 3.46, 3.57, 3.19, 3.15, 3.44, 3.44], gear: [4, 4, 3, 3, 3, 3, 4, 4, 4, 4],
  qsec: [16.46, 18.61, 19.44, 17.02, 20.22, 15.84, 20, 22.9, 18.3, 18.9], vs: [0, 1, 1, 0, 1, 0, 1, 1, 1, 1],
}
const PLOTS = makePlots(MTCARS)
/**
 * p1 with a two-entry legend with long entries. In M1 it stood at Plotly's default place and widened the right
 * margin; since M2 it stands in p1's own strip.
 */
const P1_LEGEND: Figure = {
  data: [
    { ...PLOTS.p1.data[0]!, name: 'a deliberately long first legend entry', showlegend: true },
    { ...PLOTS.p1.data[0]!, name: 'a deliberately long second legend entry', showlegend: true },
  ],
  layout: { ...PLOTS.p1.layout, showlegend: true },
}

/** Renders a composed figure at 960 × 640 and measures, in px, each panel's plotting area and cell, its y tick labels and every drawn bar. */
async function measure(page: import('playwright-core').Page, figure: { data: unknown[]; layout: Record<string, unknown> }) {
  return page.evaluate(async f => {
    const gd = document.getElementById('chart') as any
    gd.style.width = '960px'; gd.style.height = '640px'
    await (window as any).Plotly.newPlot(gd, f.data, { ...f.layout, width: 960, height: 640 })
    const fl = gd._fullLayout, size = fl._size, svg = gd.querySelector('.main-svg').getBoundingClientRect()
    const box = (r: DOMRect) => ({ x0: r.left - svg.left, x1: r.right - svg.left, y0: r.top - svg.top, y1: r.bottom - svg.top })
    const px = (c: { x0: number; x1: number; y0: number; y1: number }) => ({ x0: size.l + c.x0 * size.w, x1: size.l + c.x1 * size.w, y0: size.t + (1 - c.y1) * size.h, y1: size.t + (1 - c.y0) * size.h })
    const panels = (f.layout.meta as any).compose.panels.map((p: any) => {
      const xa = fl[p.axes.x[0].replace(/^x/, 'xaxis')], ya = fl[p.axes.y[0].replace(/^y/, 'yaxis')]
      const ticks = Array.from(gd.querySelectorAll(`.yaxislayer-above .${ya._id}tick text`)).map(t => box((t as Element).getBoundingClientRect()))
      return { id: p.id, plot: { x0: xa._offset, x1: xa._offset + xa._length, y0: ya._offset, y1: ya._offset + ya._length }, cell: px(p.cell ?? p.rect), ticksLeft: Math.min(...ticks.map(t => t.x0)) }
    })
    const groups = Array.from(gd.querySelectorAll('.infolayer g.colorbar')) as Element[]
    const bars = groups.map(g => box(g.getBoundingClientRect()))
    const fills = groups.map(g => box((g.querySelector('.cbfills') ?? g).getBoundingClientRect()))
    // A bar's box includes half of its widest border stroke beyond its rects (T26): that is the tolerance.
    const slack = groups.map(g => Math.max(0, ...Array.from(g.querySelectorAll('rect')).map(r => parseFloat(getComputedStyle(r).strokeWidth) || 0)) / 2 + 0.01)
    return { panels, bars, fills, slack, marginR: size.r }
  }, figure as any) as Promise<{ panels: Array<{ id: string; plot: Box; cell: Box; ticksLeft: number }>; bars: Box[]; fills: Box[]; slack: number[]; marginR: number }>
}

describe.each(['plotly2', 'plotly4'])('bar room with %s', bundle => {
  const open = (check: (page: import('playwright-core').Page) => Promise<void>) =>
    openPage(`examples/browser/index.html?plotly=${bundle}`, () => (window as any).__composeReady || (window as any).__composeError, check)

  it('keeps equal plotting areas when one panel has a bar, with the bar clear of the neighbour', () => open(async page => {
    const m = await measure(page, compose(row(plot(PLOTS.p3_bar), plot(PLOTS.p1)), { width: 960, height: 640 }))
    const [p3, p1] = m.panels
    expect(Math.abs((p3!.plot.x1 - p3!.plot.x0) - (p1!.plot.x1 - p1!.plot.x0))).toBeLessThanOrEqual(2) // R: 392 and 393 px
    expect(m.bars).toHaveLength(1)
    const slack = m.slack[0]!
    expect(m.bars[0]!.x0, 'bar box within its cell, allowing half its border stroke').toBeGreaterThanOrEqual(p3!.cell.x0 - slack)
    expect(m.bars[0]!.x1, 'bar box within its cell, allowing half its border stroke').toBeLessThanOrEqual(p3!.cell.x1 + slack)
    expect(m.bars[0]!.x1).toBeLessThan(p1!.ticksLeft)
    expect(m.marginR).toBe(20) // the bar sits inside the plot area: no auto-margin
  }))

  it('clears the neighbour tick labels when the neighbour shows its own legend', () => open(async page => {
    // M1 gate (reviewers A4 and B3) checked this against a figure-edge legend. Since M2 the legend stands in p1's
    // own strip. This legend is so wide that the two strips pass the 35% cap (M2 plan review, I6): compose warns,
    // the strips are narrowed, and the bar must still clear p1's tick labels.
    const figure = compose(row(plot(PLOTS.p3_bar), plot(P1_LEGEND)), { width: 960, height: 640 })
    expect(figure.warnings).toContainEqual(expect.objectContaining({ code: 'guides-crowded', panels: ['panel-1', 'panel-2'] }))
    const m = await measure(page, figure)
    const [, p1] = m.panels
    expect(m.bars[0]!.x1).toBeLessThan(p1!.ticksLeft)
    // The narrowed legend strip cannot hold this legend, so it runs past the plot area and Plotly's auto-margin
    // grows: what the warning announces. Legends that fit keep the margin (test-render/legends.test.ts).
  }))

  it('fits a titled horizontal bar in its strip (T3)', () => open(async page => {
    const titled: Figure = { data: [{ type: 'heatmap', z: [[0, 1], [2, 3]], colorbar: { orientation: 'h', title: { text: 'Level' } } }] }
    const m = await measure(page, compose(row(plot(titled), plot(PLOTS.p1)), { width: 960, height: 640 }))
    const own = m.panels[0]!
    expect(m.bars).toHaveLength(1)
    expect(m.bars[0]!.y0, 'below the plot').toBeGreaterThanOrEqual(own.plot.y1)
    expect(m.bars[0]!.y1, 'inside its cell').toBeLessThanOrEqual(own.cell.y1 + m.slack[0]!)
  }))

  it('fits stacked bars in their strip (K9)', () => open(async page => {
    const two: Figure = { data: [
      { type: 'heatmap', z: [[0, 1], [2, 3]], colorbar: { title: { text: 'first' } } },
      { type: 'contour', z: [[5, 6], [7, 9]], colorbar: { title: { text: 'second' }, lenmode: 'pixels', len: 150 } },
    ] }
    const m = await measure(page, compose(row(plot(two), plot(PLOTS.p1)), { width: 960, height: 640 }))
    const own = m.panels[0]!
    expect(m.bars).toHaveLength(2)
    const [a, b] = [...m.bars].sort((p, q) => p.y0 - q.y0)
    expect(a!.y1, 'the stacked bars do not overlap').toBeLessThanOrEqual(b!.y0 + 1)
    for (const [k, bar] of m.bars.entries()) {
      expect(bar.y0, 'inside the strip').toBeGreaterThanOrEqual(own.cell.y0 - m.slack[k]!)
      expect(bar.y1, 'inside the strip').toBeLessThanOrEqual(own.cell.y1 + m.slack[k]!)
    }
  }))

  it("clears the neighbour tick labels when the neighbour's legend fits", () => open(async page => {
    // v0.3 Task 13 (K15–17): the same layout as above with a legend that fits its strip, so nothing is narrowed.
    const fitting: Figure = { ...P1_LEGEND, data: P1_LEGEND.data.map((t, k) => ({ ...t, name: `entry ${k + 1}` })) }
    const figure = compose(row(plot(PLOTS.p3_bar), plot(fitting)), { width: 960, height: 640 })
    expect(figure.warnings.filter(w => w.code === 'guides-crowded')).toEqual([])
    const m = await measure(page, figure)
    const [, p1] = m.panels
    expect(m.bars[0]!.x1).toBeLessThan(p1!.ticksLeft)
  }))

  /** Renders a composed figure at 960 × 640; returns the bar fill box and the boxes of the matched axis labels. */
  const fillAndLabels = (page: import('playwright-core').Page, figure: { data: unknown[]; layout: Record<string, unknown> }, labels: string) =>
    page.evaluate(async ({ f, labels }) => {
      const gd = document.getElementById('chart') as any
      gd.style.width = '960px'; gd.style.height = '640px'
      await (window as any).Plotly.newPlot(gd, f.data, { ...f.layout, width: 960, height: 640 })
      const svg = gd.querySelector('.main-svg').getBoundingClientRect()
      const box = (el: Element) => { const r = el.getBoundingClientRect(); return { x0: r.left - svg.left, x1: r.right - svg.left, y0: r.top - svg.top, y1: r.bottom - svg.top } }
      const bar = gd.querySelector('.infolayer g.colorbar')
      return { fill: box(bar.querySelector('.cbfills') ?? bar), labels: Array.from(gd.querySelectorAll(labels)).map(el => box(el as Element)) }
    }, { f: figure as any, labels }) as Promise<{ fill: Box; labels: Box[] }>

  it('puts a horizontal bar below its panel x-axis labels and title (M1 gate)', () => open(async page => {
    const trace = PLOTS.p3_bar.data[0]!
    const fig: Figure = { data: [{ ...trace, marker: { ...(trace.marker as object), colorbar: { title: { text: 'mpg' }, orientation: 'h' } } }], layout: PLOTS.p3_bar.layout }
    const m = await fillAndLabels(page, compose([plot(fig)], { width: 960, height: 640 }), '.xaxislayer-above .xtick text, .infolayer .g-xtitle')
    expect(m.labels.length).toBeGreaterThan(1)
    expect(m.fill.y0).toBeGreaterThan(Math.max(...m.labels.map(l => l.y1)))
  }))

  it('puts a vertical bar right of a right-side y axis labels and title (M1 gate)', () => open(async page => {
    const fig: Figure = {
      data: [{ ...PLOTS.p1.data[0]! }, { ...PLOTS.p3_bar.data[0]!, yaxis: 'y2' }],
      layout: { ...PLOTS.p1.layout, yaxis2: { side: 'right', overlaying: 'y', title: { text: 'wt' } } },
    }
    const m = await fillAndLabels(page, compose([plot(fig)], { width: 960, height: 640 }), 'g.y2tick text, .infolayer .g-y2title')
    expect(m.labels.length).toBeGreaterThan(1)
    expect(m.fill.x0).toBeGreaterThan(Math.max(...m.labels.map(l => l.x1)))
  }))

  it.each([['first', 0], ['second', 1]] as const)('places the ggplotly bar inside its own panel cell (fixture %s)', (_, at) => open(async page => {
    const kids = at === 0 ? [plot(GGPLOTLY), plot(PLOTS.p1)] : [plot(PLOTS.p1), plot(GGPLOTLY)]
    const m = await measure(page, compose(row(...kids), { width: 960, height: 640 }))
    const own = m.panels[at]!, other = m.panels[1 - at]!
    expect(m.bars).toHaveLength(1)
    const slack = m.slack[0]!
    expect(m.bars[0]!.x0, 'bar box within its cell, allowing half its border stroke').toBeGreaterThanOrEqual(own.cell.x0 - slack)
    expect(m.bars[0]!.x1, 'bar box within its cell, allowing half its border stroke').toBeLessThanOrEqual(own.cell.x1 + slack)
    expect(m.fills[0]!.x0).toBeGreaterThan(own.plot.x1) // ownership: the bar itself starts after the plotting area
    if (at === 0) expect(m.bars[0]!.x1).toBeLessThan(other.ticksLeft)
  }))
})
