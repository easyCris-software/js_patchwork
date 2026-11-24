import type { Page } from 'playwright-core'
import { expect } from 'vitest'
import { afterRender } from '../serve'
import { clickLegend, exportSvg, saveAndReopen } from './helpers'

/** Hides two collected identical bars with one click, keeps it through save and reopen, and undoes the whole gesture. (Recipe 'collected'.) */
export async function editorLegendCollected(page: Page) {
  const legendItems = () => page.evaluate(() => Array.from(document.querySelectorAll('.jsp-plot .infolayer g.traces > text[class^="legend"]')).map(t => t.textContent))
  expect(await legendItems()).toEqual(['Ctl'])
  await clickLegend(page, 'Ctl')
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
