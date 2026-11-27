import type { Page } from 'playwright-core'
import { expect } from 'vitest'
import { afterRender } from '../serve'
import { clickLegend, dragGuide, exportSvg, saveAndReopen, type Box } from './helpers'

/** The first panel's guide strip (its cell beyond its plotting area), in paper units of the canonical figure. */
const firstStrip = (page: Page) => page.evaluate(() => { const p = (__editor.figure.layout.meta as any).compose.panels[0]; return p.cell.x1 - p.rect.x1 })
const stripOf = (page: Page, id: string) => page.evaluate(id => { const p = (__editor.figure.layout.meta as any).compose.panels.find((q: any) => q.id === id); return p.cell.x1 - p.rect.x1 }, id)
const near = (a: Box, b: Box, tolerance: number, what: string) => {
  expect(Math.abs(a.x - b.x), `${what} x`).toBeLessThanOrEqual(tolerance)
  expect(Math.abs(a.y - b.y), `${what} y`).toBeLessThanOrEqual(tolerance)
}

/**
 * Drags a guide with the mouse and checks the redrawn place, the strip given back, undo, redo, and a saved recipe
 * opened with setRecipe (which clears history). (Recipe 'bars': margins t 90, b 30, r 200.)
 */
async function dragGuideCheck(page: Page, selector: string, from: 'corner' | 'centre', panel: string, stored: () => Promise<unknown>) {
  const box = async () => (await page.locator(selector).first().boundingBox())!
  const strip = await stripOf(page, panel)
  expect(strip, 'the guide stands in a strip first').toBeGreaterThan(0.02)
  const before = await dragGuide(page, selector, from, -160, 90)
  const dropped = await box()
  // Moved by the dragged px within 6 px: an inverted y would move it up by 90 px instead.
  near(dropped, { ...before, x: before.x - 160, y: before.y + 90 }, 6, 'dropped')
  expect(await stripOf(page, panel), 'its strip room is taken back').toBeCloseTo(0, 6)
  expect(await stored()).toBeDefined()
  await afterRender(page, () => page.evaluate(() => __editor.undo()))
  near(await box(), before, 1.5, 'undone')
  expect(await stripOf(page, panel)).toBeCloseTo(strip, 9)
  await afterRender(page, () => page.evaluate(() => __editor.redo()))
  near(await box(), dropped, 1.5, 'redone')
  const saved = await page.evaluate(() => JSON.stringify(__editor.recipe))
  await afterRender(page, () => page.evaluate(json => __editor.setRecipe(JSON.parse(json)), saved))
  expect(await page.evaluate(() => __editor.canUndo)).toBe(false)
  near(await box(), dropped, 1.5, 'reopened')
}

/** The centre of the legend entry reading `label`. */
const entryAt = (page: Page, label: string) => page.evaluate(l => {
  const t = Array.from(document.querySelectorAll('.jsp-plot .infolayer g.traces > text[class^="legend"]')).find(e => e.textContent === l)!
  const r = t.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
}, label)
/** What a legend click could change: each trace's drawn visibility and the hidden pie labels. */
const shown = (page: Page) => page.evaluate(() => {
  const gd = document.querySelector('.jsp-plot') as any
  return { visible: gd._fullData.map((t: any) => t.visible), hidden: [...(gd._fullLayout.hiddenlabels ?? [])] }
})
/** Waits out Plotly's double-click delay, after which it would act on a click. */
const afterClickDelay = async (page: Page) => {
  const pressed = await page.evaluate(() => Date.now())
  await page.waitForFunction(t => Date.now() - t > ((document.querySelector('.jsp-plot') as any)._context.doubleClickDelay ?? 300) + 200, pressed)
}

/**
 * In Arrange a press on a legend never hides data (Task 6): a click, a double click and a 5 px nudge on an entry change
 * nothing and show no Plotly tip; a real drag from the same entry still moves the legend. In Explore a click hides.
 */
export async function editorLegendArrange(page: Page) {
  const before = await shown(page)
  const at = await entryAt(page, 'D1')
  await page.mouse.click(at.x, at.y); await afterClickDelay(page)
  await page.mouse.dblclick(at.x, at.y); await afterClickDelay(page)
  await page.mouse.move(at.x, at.y); await page.mouse.down(); await page.mouse.move(at.x + 5, at.y, { steps: 2 }); await page.mouse.up(); await afterClickDelay(page)
  expect(await shown(page)).toEqual(before)
  expect(await page.locator('.notifier-note').count(), 'no Plotly tip').toBe(0)
  await afterRender(page, async () => { await page.mouse.move(at.x, at.y); await page.mouse.down(); await page.mouse.move(at.x - 120, at.y + 60, { steps: 8 }); await page.mouse.up() })
  expect(await page.evaluate(() => __api.findPanel(__editor.recipe, 'p3').legend ?? null), 'the legend moved').not.toBeNull()
  expect(await shown(page)).toEqual(before)
  // Explore: a click shows and hides series as Plotly does, and the canonical figure never carried Arrange's lock.
  await clickLegend(page, 'D1')
  expect((await shown(page)).visible).toContain('legendonly')
  expect(await page.evaluate(() => JSON.stringify(__editor.figure.layout))).not.toContain('itemclick')
}

/** In Arrange neither a pie label nor a legend group (a shape and a trace) can be hidden by a click (Task 6; recipe 'pies'). */
export async function editorLegendArrangePies(page: Page) {
  const before = await shown(page)
  for (const label of ['Control', 'Points']) {
    const at = await entryAt(page, label)
    await page.mouse.click(at.x, at.y); await afterClickDelay(page)
  }
  expect(await shown(page)).toEqual(before)
  expect(await page.evaluate(() => JSON.stringify(__editor.recipe.sliceVisibility ?? null))).toBe('null')
}

/** A panel's legend dragged out of its strip stays where it was dropped. (Recipe 'bars'.) */
export async function editorLegendDrag(page: Page) {
  await dragGuideCheck(page, '.jsp-plot .infolayer .legend .bg', 'corner', 'p2', () => page.evaluate(() => __api.findPanel(__editor.recipe, 'p2').legend))
  expect(await firstStrip(page)).toBeCloseTo(0, 6)
}

/** A panel's colour bar dragged out of its strip stays where it was dropped. (Recipe 'bars'.) */
export async function editorColorbarDrag(page: Page) {
  await dragGuideCheck(page, '.jsp-plot .infolayer g.colorbar .cbfills', 'centre', 'p3', () => page.evaluate(() => __api.findPanel(__editor.recipe, 'p3').colorbars))
}

/** A shared colour axis's bar dragged out of its strip stays where it was dropped. (Recipe 'axes': margins t 90, b 30, r 200.) */
export async function editorColourAxisDrag(page: Page) {
  await dragGuideCheck(page, '.jsp-plot .infolayer g.colorbar .cbfills', 'centre', 'p2', () => page.evaluate(() => __api.findPanel(__editor.recipe, 'p2').colorbars?.['coloraxis:coloraxis']))
}

/** Hides two collected identical bars with one click, keeps it through save and reopen, and undoes the whole gesture. (Recipe 'collected'.) */
export async function editorLegendCollected(page: Page) {
  const legendItems = () => page.evaluate(() => Array.from(document.querySelectorAll('.jsp-plot .infolayer g.traces > text[class^="legend"]')).map(t => t.textContent))
  /** Each drawn entry and whether it is dimmed, as Plotly draws an entry whose traces are hidden. */
  const drawnEntries = () => page.evaluate(() => (Array.from(document.querySelectorAll('.jsp-plot .infolayer g.traces')) as Element[])
    .map(g => ({ text: g.textContent ?? '', dim: Number(getComputedStyle(g).opacity) < 1 })))
  expect(await legendItems()).toEqual(['Ctl'])
  await clickLegend(page, 'Ctl')
  // The click recomposes with both traces hidden by the recipe; the pooled entry stays one entry, greyed (K4).
  expect(await drawnEntries()).toEqual([{ text: 'Ctl', dim: true }])
  const hidden = await page.evaluate(() => ({ traces: __api.allPanels(__editor.recipe).map((p: any) => p.traces), live: (document.querySelector('.jsp-plot') as any)._fullData.map((t: any) => t.visible) }))
  expect(hidden.live).toEqual(['legendonly', 'legendonly'])
  expect(hidden.traces).toEqual([{ 'index:["k",0]': { visible: 'legendonly' } }, { 'index:["m",0]': { visible: 'legendonly' } }])
  await afterRender(page, () => page.evaluate(() => __editor.undo()))
  expect(await page.evaluate(() => ({ canUndo: __editor.canUndo, traces: __api.allPanels(__editor.recipe).map((p: any) => p.traces ?? null) }))).toEqual({ canUndo: false, traces: [null, null] })
  await afterRender(page, () => page.evaluate(() => __editor.redo()))
  await saveAndReopen(page)
  expect(await page.evaluate(() => (document.querySelector('.jsp-plot') as any)._fullData.map((t: any) => t.visible))).toEqual(['legendonly', 'legendonly'])
  expect(await legendItems()).toEqual(['Ctl'])
  await clickLegend(page, 'Ctl')
  expect(await page.evaluate(() => (document.querySelector('.jsp-plot') as any)._fullData.map((t: any) => t.visible))).toEqual([true, true])
  expect(await page.evaluate(() => __api.allPanels(__editor.recipe).map((p: any) => p.traces ?? null))).toEqual([null, null])
  expect(await drawnEntries()).toEqual([{ text: 'Ctl', dim: false }])
}

/** A pie label shared by two pies is hidden with one click and stays hidden through reopen and SVG export. (Recipe 'pies'.) */
export async function editorLegendSlices(page: Page) {
  await clickLegend(page, 'Control')
  expect(await page.evaluate(() => __editor.recipe.sliceVisibility)).toEqual({ Control: false })
  await saveAndReopen(page)
  expect(await page.evaluate(() => (document.querySelector('.jsp-plot') as any).layout.hiddenlabels)).toEqual(['Control'])
  const svg = await exportSvg(page)
  // With Control hidden, each pie's only slice (Dose) reads 100%; with it shown they would read 33.3% and 66.7%.
  const sliceTexts = await page.evaluate(svg => Array.from(new DOMParser().parseFromString(svg, 'image/svg+xml').querySelectorAll('.pielayer .slicetext')).map(t => t.textContent), svg)
  expect(sliceTexts.length).toBeGreaterThanOrEqual(2); expect(new Set(sliceTexts)).toEqual(new Set(['100%']))
}

/** A shape and a trace in one legend group toggle together and undo together. (Recipe 'pies'.) */
export async function editorLegendShapeTrace(page: Page) {
  await clickLegend(page, 'Points')
  const state = () => page.evaluate(() => {
    const f = __editor.figure, meta = f.layout.meta.compose, g = meta.panels.find((p: any) => p.id === 'p4')
    return { trace: f.data[meta.traces.findIndex((t: any) => t.panel === 'p4')].visible, shape: f.layout.shapes[g.shapeStart].visible, canUndo: __editor.canUndo }
  })
  expect(await state()).toEqual({ trace: 'legendonly', shape: 'legendonly', canUndo: true })
  await afterRender(page, () => page.evaluate(() => __editor.undo()))
  expect(await state()).toEqual({ trace: undefined, shape: undefined, canUndo: false })
}
