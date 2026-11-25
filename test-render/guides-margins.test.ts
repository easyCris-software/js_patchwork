// Review P2: a guide dropped inside the figure stays where it was dropped when Plotly's automargin widens the
// margins (long y-axis labels: 60 → hundreds of px), through the drop, a resize and a reopen. Both bundles.
import { describe, expect, it } from 'vitest'
import { dragGuide, exportSvg, saveAndReopen } from './checks/helpers'
import { afterRender, useBrowser, withEditor } from './serve'

useBrowser()

type Page = import('playwright-core').Page
const bar = '.jsp-plot .infolayer g.colorbar .cbfills'
const box = async (page: Page) => (await page.locator(bar).first().boundingBox())!
/** Waits until no render has started for 400 ms: a corrective render may follow the one an action causes. */
async function settle(page: Page) {
  for (let last = -1; ;) {
    const now = await page.evaluate(() => window.__renderCount)
    if (now === last) return
    last = now
    await page.waitForTimeout(400)
  }
}
const figureBox = (page: Page) => page.evaluate(() => { const r = document.querySelector('.jsp-plot .main-svg')!.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } })

describe.each(['plotly2', 'plotly4'])('a dragged guide with automatic margins on %s', bundle => {
  it('stays where it was dropped through the drop, a resize and a reopen', () => withEditor(bundle, async page => {
    const left = await page.evaluate(() => (document.querySelector('.jsp-plot') as any)._fullLayout._size.l)
    expect(left, 'automargin widened the left margin').toBeGreaterThan(150)
    // Drop the bar's centre at the figure's centre.
    const before = await box(page), fig = await figureBox(page)
    const dx = fig.x + fig.width / 2 - (before.x + before.width / 2), dy = fig.y + fig.height / 2 - (before.y + before.height / 2)
    await dragGuide(page, bar, 'centre', dx, dy)
    await settle(page)
    const dropped = await box(page)
    expect(Math.abs(dropped.x - (before.x + dx)), 'dropped x').toBeLessThanOrEqual(6)
    expect(Math.abs(dropped.y - (before.y + dy)), 'dropped y').toBeLessThanOrEqual(6)
    // A resize keeps it at the same fraction of the figure.
    const fraction = (b: { x: number; width: number }, f: { x: number; width: number }) => (b.x + b.width / 2 - f.x) / f.width
    const at = fraction(dropped, fig)
    await afterRender(page, () => page.evaluate(() => { document.getElementById('editor')!.style.width = '800px' }))
    await settle(page)
    expect(Math.abs(fraction(await box(page), await figureBox(page)) - at) * (await figureBox(page)).width, 'after a resize').toBeLessThanOrEqual(6)
    await afterRender(page, () => page.evaluate(() => { document.getElementById('editor')!.style.width = '' }))
    await settle(page)
    // Reopened in a fresh editor, which knows no drawn margins yet: its first render places the guide with the
    // composed ones, and the corrective render puts it back where it was dropped (M4 review fixes, reviewer B).
    await saveAndReopen(page)
    await settle(page)
    const reopened = await box(page)
    expect(Math.abs(reopened.x - dropped.x), 'reopened x').toBeLessThanOrEqual(6)
    expect(Math.abs(reopened.y - dropped.y), 'reopened y').toBeLessThanOrEqual(6)
  }, { recipe: 'margins' }))

  it("keeps a dragged guide's anchor and length at two sizes and in a fresh export with long labels (T22)", () => withEditor(bundle, async page => {
    const before = await box(page), fig = await figureBox(page)
    await dragGuide(page, bar, 'centre', fig.x + fig.width / 2 - (before.x + before.width / 2), fig.y + fig.height / 2 - (before.y + before.height / 2))
    await settle(page)
    const stored = () => page.evaluate(() => Object.values(__api.findPanel(__editor.recipe, 'p2').colorbars ?? {})[0] as { xanchor: string; yanchor: string })
    const drawnAnchors = () => page.evaluate(() => { const b = (document.querySelector('.jsp-plot') as any)._fullData[0].colorbar; return { xanchor: b.xanchor, yanchor: b.yanchor } })
    const kept = await stored()
    expect(await drawnAnchors(), 'drawn with the anchors it was stored with').toEqual({ xanchor: kept.xanchor, yanchor: kept.yanchor })
    const length = (await box(page)).height
    for (const width of ['800px', '']) {
      await afterRender(page, () => page.evaluate(w => { document.getElementById('editor')!.style.width = w }, width))
      await settle(page)
      expect(await stored(), `stored anchors at width ${width || 'default'}`).toEqual(kept)
      expect(await drawnAnchors()).toEqual({ xanchor: kept.xanchor, yanchor: kept.yanchor })
      expect(Math.abs((await box(page)).height - length), `bar length at width ${width || 'default'}`).toBeLessThanOrEqual(1)
    }
    // A fresh export draws the bar once, with the same length.
    const svg = await exportSvg(page)
    const exported = await page.evaluate(s => {
      const doc = new DOMParser().parseFromString(s, 'image/svg+xml'), fills = doc.querySelectorAll('g.colorbar .cbfills rect')
      return { bars: doc.querySelectorAll('g.colorbar').length, height: Array.from(fills).reduce((sum, r) => sum + Number(r.getAttribute('height') ?? 0), 0) }
    }, svg)
    expect(exported.bars).toBe(1)
    expect(Math.abs(exported.height - length), 'exported bar length').toBeLessThanOrEqual(2)
  }, { recipe: 'margins' }))
})
