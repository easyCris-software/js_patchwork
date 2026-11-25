// Guides plan, M2 follow-up review (2026-11-24): the reviewer's cases, composed with the public compose() and drawn
// with Plotly alone, as an app that uses the package without its editor draws them. Real clicks on both bundles.
import { describe, expect, it } from 'vitest'
import { compose, row, wrap, type ComposeResult, type Figure, type Trace } from '../src/index'
import { openPage, useBrowser } from './serve'

useBrowser()

type Page = import('playwright-core').Page
const size = { width: 950, height: 580 }
const fig = (data: Trace[], layout?: Record<string, unknown>): Figure => ({ data, ...(layout && { layout }) })

/** Draws a composed figure in #chart. */
const draw = (page: Page, f: ComposeResult) => page.evaluate(async f => {
  const gd = document.getElementById('chart') as any
  gd.style.width = `${f.layout.width}px`; gd.style.height = `${f.layout.height}px`
  await (window as any).Plotly.newPlot(gd, f.data, f.layout)
}, f as any)
/** What the reader sees: each trace's visibility, each legend entry (dimmed when hidden), the drawn bars' labels. */
const seen = (page: Page) => page.evaluate(() => {
  const gd = document.getElementById('chart') as any
  return {
    visible: gd._fullData.map((t: any) => `${t.name}:${t.visible}`) as string[],
    entries: (Array.from(gd.querySelectorAll('.infolayer g.traces')) as Element[]).map(g => ({ text: g.textContent ?? '', dim: Number(getComputedStyle(g).opacity) < 1 })),
    bars: (Array.from(gd.querySelectorAll('.infolayer g.colorbar')) as Element[]).map(g => Array.from(g.querySelectorAll('text')).map(t => t.textContent ?? '')),
  }
})
/** A real click on the toggle of the first legend entry with this text; waits until a trace is hidden. */
async function clickEntry(page: Page, text: string) {
  const at = await page.evaluate(text => {
    const item = (Array.from(document.querySelectorAll('#chart .infolayer g.traces')) as Element[]).find(g => g.textContent === text)!
    const r = item.querySelector('rect[class$="toggle"]')!.getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  }, text)
  await page.mouse.click(at.x, at.y)
  await page.waitForFunction(() => (document.getElementById('chart') as any)._fullData.some((t: any) => t.visible === 'legendonly'), undefined, { timeout: 5000 })
  await page.waitForTimeout(100)
}

describe.each(['plotly2', 'plotly4'])('the M2 review cases with %s', bundle => {
  const open = (check: (page: Page) => Promise<void>) =>
    openPage(`examples/browser/index.html?plotly=${bundle}`, () => (window as any).__composeReady || (window as any).__composeError, check)
  const lines = (y: number): Trace[] => [
    { type: 'scatter', mode: 'lines', name: 'Treatment', x: [1, 2], y: [y, 2], line: { color: 'red' } },
    { type: 'scatter', mode: 'lines', name: 'Control', x: [1, 2], y: [2, y], line: { color: 'blue' } },
  ]

  it('F1: draws a bar for each binned heatmap, whose ranges differ', () => open(async page => {
    const binned = (x: number[]): Trace => ({ type: 'histogram2d', x, y: [0, 0, 0, 0], z: [1, 2, 3, 4], histfunc: 'sum' })
    await draw(page, compose(wrap([fig([binned([0, 0, 1, 1])]), fig([binned([0, 1, 0, 1])])], { guides: 'collect' }), size))
    const ranges = await page.evaluate(() => (document.getElementById('chart') as any)._fullData.map((t: any) => [t.zmin, t.zmax]))
    expect(ranges).toEqual([[3, 7], [4, 6]])
    expect((await seen(page)).bars).toHaveLength(2)
  }))

  it('F2: draws both renamed ticks', () => open(async page => {
    const heat = (label: string): Trace => ({ type: 'heatmap', z: [[0, 1], [2, 3]], colorbar: { labelalias: { 0: label } } })
    await draw(page, compose(wrap([fig([heat('Control')]), fig([heat('Disease')])], { guides: 'collect' }), size))
    const labels = (await seen(page)).bars.flat()
    expect(labels).toContain('Control')
    expect(labels).toContain('Disease')
  }))

  it("F3: under toggleitem, a click hides one plot's Treatment and its entry alone dims", () => open(async page => {
    const toggle = { legend: { groupclick: 'toggleitem' } }
    await draw(page, compose(wrap([fig(lines(1), toggle), fig(lines(3), toggle)], { guides: 'collect' }), size))
    await clickEntry(page, 'Treatment')
    const after = await seen(page)
    expect(after.visible).toEqual(['Treatment:legendonly', 'Control:true', 'Treatment:true', 'Control:true'])
    expect(after.entries.filter(e => e.text === 'Treatment').map(e => e.dim)).toEqual([true, false])
  }))

  it('F3: under the default groupclick, the pooled entry hides Treatment in both plots', () => open(async page => {
    await draw(page, compose(wrap([fig(lines(1)), fig(lines(3))], { guides: 'collect' }), size))
    await clickEntry(page, 'Treatment')
    const after = await seen(page)
    expect(after.visible).toEqual(['Treatment:legendonly', 'Control:true', 'Treatment:legendonly', 'Control:true'])
    expect(after.entries.filter(e => e.text === 'Treatment').map(e => e.dim)).toEqual([true])
  }))

  it('F4: keeps a colour bar for the heatmap still drawn after Day 1 is clicked off', () => open(async page => {
    const day = (name: string): Trace => ({ type: 'heatmap', z: [[0, 1], [2, 3]], name, showlegend: true })
    await draw(page, compose(wrap([fig([day('Day 1')]), fig([day('Day 2')])], { guides: 'collect' }), size))
    await clickEntry(page, 'Day 1')
    const after = await seen(page)
    expect(after.visible).toEqual(['Day 1:legendonly', 'Day 2:true'])
    expect(after.bars).toHaveLength(1)
  }))

  it('F4: shares one bar between heatmaps of one legend group, which one click hides together', () => open(async page => {
    const day = (name: string): Trace => ({ type: 'heatmap', z: [[0, 1], [2, 3]], name, showlegend: true, legendgroup: 'g' })
    await draw(page, compose(wrap([fig([day('Day 1'), day('Day 2')]), fig([{ type: 'scatter', x: [1], y: [1], name: 'other' }])], { guides: 'collect' }), size))
    expect((await seen(page)).bars).toHaveLength(1)
    await clickEntry(page, 'Day 1')
    expect((await seen(page)).visible).toEqual(['Day 1:legendonly', 'Day 2:legendonly', 'other:true'])
  }))

  it("L1: keeps a legend's group headings above its plot's colour bar", () => open(async page => {
    const titled = (name: string, group: string, text: string): Trace => ({ type: 'scatter', x: [1, 2], y: [1, 2], name, legendgroup: group, legendgrouptitle: { text } })
    const p = fig([titled('a', 'g1', 'Group one'), titled('b', 'g2', 'Group two'), titled('c', 'g3', 'Group three'), { type: 'heatmap', z: [[0, 1], [2, 3]], colorbar: { title: { text: 'Level' } } }])
    await draw(page, compose(row(p, fig([{ type: 'scatter', x: [1, 2], y: [1, 2] }])), size))
    const boxes = await page.evaluate(() => {
      const gd = document.getElementById('chart') as any
      const top = (el: Element) => el.getBoundingClientRect().top, bottom = (el: Element) => el.getBoundingClientRect().bottom
      return { legendBottom: bottom(gd.querySelector('.infolayer .legend .bg')), barTop: top(gd.querySelector('.infolayer g.colorbar')) }
    })
    expect(boxes.legendBottom).toBeLessThanOrEqual(boxes.barTop + 0.5)
  }))

  it('L2: draws no legend, as Plotly would, for a figure with an empty trace', () => open(async page => {
    await draw(page, compose(fig([{ type: 'scatter', x: [1, 2], y: [1, 2] }, { type: 'scatter', x: [], y: [] }]), size))
    const drawn = await page.evaluate(() => {
      const gd = document.getElementById('chart') as any
      return { legends: gd.querySelectorAll('.infolayer .legend').length, domain: gd._fullLayout.xaxis.domain }
    })
    expect(drawn).toEqual({ legends: 0, domain: [0, 1] })
  }))
})
