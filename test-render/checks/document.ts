import type { Page } from 'playwright-core'
import { expect } from 'vitest'
import { composeRecipe } from '../../src/index'
import { afterRender, clickText, dragHandle } from '../serve'
import {
  addTextAt, cardBox, clickLegend, countInSvg, dragZoom, exportSvg, modebar, recipeJson, recordWarnings, saveAndReopen, typeInto, warnings,
} from './helpers'

/** Edits, undo and redo emit change events; a drag swap is one undo step. */
export async function editorUndoRedo(page: Page) {
  const result = await page.evaluate(async () => {
    const causes: string[] = []
    __editor.on('change', (e: { cause: string }) => causes.push(e.cause))
    const title = () => __api.findPanel(__editor.recipe, 'p2').title
    __editor.apply((r: any) => __api.setPanelTitle(r, 'p2', 'Edited'), 'title')
    const afterApply = [title(), __editor.canUndo, __editor.canRedo]
    __editor.undo()
    const afterUndo = [title(), __editor.canUndo, __editor.canRedo]
    __editor.redo()
    const afterRedo = [title(), __editor.canUndo, __editor.canRedo]
    let thrown = ''
    try { __editor.apply(() => { throw new Error('boom') }) } catch (e) { thrown = (e as Error).message }
    await new Promise<void>(done => { const off = __editor.on('render', () => { off(); done() }) })
    return { causes, afterApply, afterUndo, afterRedo, thrown, stillRedoable: __editor.canUndo }
  })
  expect(result.afterApply).toEqual(['Edited', true, false])
  expect(result.afterUndo).toEqual([undefined, false, true])
  expect(result.afterRedo).toEqual(['Edited', true, false])
  expect(result.causes).toEqual(['title', 'undo', 'redo'])
  expect(result.thrown).toBe('boom'); expect(result.stillRedoable).toBe(true)
  const beforeSwap = await recipeJson(page)
  await dragHandle(page, 'p3', 'p4')
  const afterSwap = await recipeJson(page)
  expect(afterSwap).not.toBe(beforeSwap)
  await afterRender(page, () => page.getByRole('button', { name: 'Undo', exact: true }).click())
  expect(await recipeJson(page)).toBe(beforeSwap)
  await afterRender(page, () => page.getByRole('button', { name: 'Redo', exact: true }).click())
  expect(await recipeJson(page)).toBe(afterSwap)
}

/** Saved after real edits and reopened in the same element, the editor shows the same figure Node composes from the saved recipe. */
export async function editorSaveReopen(page: Page) {
  await dragHandle(page, 'p3', 'p2')
  const b = await cardBox(page, 'p3')
  await addTextAt(page, b.x + b.width * 0.5, b.y + b.height * 0.5)
  await clickText(page, 'Treatment response')
  await typeInto(page, 'Response')
  const figureBefore = await page.evaluate(() => JSON.stringify(__editor.figure))
  const saved = await saveAndReopen(page)
  const reopened = await page.evaluate(() => JSON.stringify(__editor.figure))
  expect(JSON.parse(reopened)).toEqual(JSON.parse(figureBefore))
  const sources = await page.evaluate(() => __sources)
  expect(JSON.parse(reopened)).toEqual(JSON.parse(JSON.stringify(composeRecipe(JSON.parse(saved), sources, { width: 960, height: 640 }))))
  expect(await page.evaluate(() => ({ canUndo: __editor.canUndo, title: __api.findPanel(__editor.recipe, 'p2').title }))).toEqual({ canUndo: false, title: 'Response' })
}

/**
 * An SVG export has the figure's size and text, no editor chrome, placeholders or render-only uids, and canonical
 * styling while a point selection is active; it leaves sources, recipe and figure untouched.
 */
export async function editorExport(page: Page) {
  await afterRender(page, () => page.evaluate(() => __editor.apply((r: any) => {
    let next = __api.setAxisTitle(r, 'p3', 'y2', 'Dose (mg)')
    next = __api.addNote(next, 'p3', { text: 'Note B', x: 0.5, y: 0.5 }).recipe
    return __api.setTraceVisibility(next, 'p4', 'uid:c2', 'legendonly')
  }, 'setup')))
  const svg = await exportSvg(page)
  expect(svg).toMatch(/<svg[^>]*width="960"[^>]*height="640"/)
  for (const text of ['Note B', 'Dose (mg)', 'Treatment response']) expect(svg).toContain(`>${text}<`)
  expect(svg).not.toContain('Click to enter'); expect(svg).not.toContain('jsp-')
  expect(svg).not.toContain('_007c') // render-only uids
  expect(await countInSvg(page, svg, '.scatterlayer .trace .js-line')).toBe(2) // B's D2 and C's L1 are drawn; L2 is hidden
  const snapshot = () => page.evaluate(() => JSON.stringify([__sources, __editor.recipe, __editor.figure]))
  const before = await snapshot()
  await modebar(page, 'Box Select')
  const a = await cardBox(page, 'p2')
  await page.mouse.move(a.x + a.width * 0.05, a.y + a.height * 0.05); await page.mouse.down()
  await page.mouse.move(a.x + a.width * 0.5, a.y + a.height * 0.95, { steps: 8 }); await page.mouse.up()
  await page.waitForTimeout(500)
  expect(await page.evaluate(() => (document.querySelector('.jsp-plot') as any).data[0].selectedpoints?.length ?? 0)).toBeGreaterThan(0)
  const selected = await exportSvg(page)
  expect(selected).not.toMatch(/opacity: ?0\.2/) // Plotly's unselected-point styling stays on screen only
  expect(await snapshot()).toBe(before)
}

/** Exporting an editor with no panels rejects with empty-figure, while saving still works. */
export async function editorExportEmpty(page: Page) {
  const result = await page.evaluate(async () => {
    __editor.setRecipe(__api.createRecipe([]))
    let code = ''
    try { await __editor.exportImage({ format: 'svg' }) } catch (e) { code = (e as { code?: string }).code ?? String(e) }
    const reparsed = __api.parseRecipe(JSON.parse(JSON.stringify(__editor.recipe)))
    return { code, panels: reparsed.root.children.length }
  })
  expect(result).toEqual({ code: 'empty-figure', panels: 0 })
}

/** A saved zoom survives a refresh with the same categories and is skipped, with a warning, when they change. */
export async function editorSourceRefresh(page: Page) {
  await dragZoom(page, 'p3', [0.2, 0.3], [0.7, 0.7])
  const saved = await page.evaluate(() => __api.findPanel(__editor.recipe, 'p3').axes.x)
  expect(saved.rangeFacts).toEqual({ type: 'category', categories: ['lo', 'mid', 'hi'] })
  const live = () => page.evaluate(() => [...(document.querySelector('.jsp-plot') as any).layout.xaxis2.range])
  await afterRender(page, () => page.evaluate(() => __editor.setSources({ ...__sources, b: { figure: __sources.b, revision: 'r2', axisFacts: { x: { type: 'category', categories: ['lo', 'mid', 'hi'] } } } })))
  expect(await live()).toEqual(saved.range)
  await recordWarnings(page)
  await afterRender(page, () => page.evaluate(() => __editor.setSources({ ...__sources, b: { figure: __sources.b, revision: 'r3', axisFacts: { x: { type: 'category', categories: ['hi', 'lo'] } } } })))
  expect(await warnings(page)).toContain('stale-override')
  expect(await page.evaluate(() => __api.findPanel(__editor.recipe, 'p3').axes.x.range)).toEqual(saved.range)
  expect(await live()).not.toEqual(saved.range)
}

/** A missing source leaves an empty panel and warns once per document, not on every render. */
export async function editorMissingSource(page: Page) {
  const codes = await page.evaluate(async () => {
    const seen: string[] = []
    window.__editor.on('warning', (w: { code: string }) => seen.push(w.code))
    const rendered = new Promise<void>(done => { const off = window.__editor.on('render', () => { off(); done() }) })
    const { b: _, ...rest } = window.__sources
    window.__editor.setSources(rest)
    await rendered
    const again = new Promise<void>(done => { const off = window.__editor.on('render', () => { off(); done() }) })
    window.__editor.apply((r: any) => window.__api.setPanelTitle(r, 'p2', 'T'), 'title')
    await again
    return seen
  })
  expect(codes).toEqual(['missing-source'])
  expect(await page.locator('.jsp-card[data-slot-id="p3"]').count()).toBe(1)
}

/** A zoom, a legend click and the drag mode survive the re-render of a later edit. */
export async function editorViewState(page: Page) {
  const a = await cardBox(page, 'p2')
  await addTextAt(page, a.x + a.width / 2, a.y + a.height / 2)
  await dragZoom(page, 'p2', [0.2, 0.3], [0.6, 0.7])
  const range = await page.evaluate(() => [...(document.querySelector('.jsp-plot') as any).layout.xaxis.range])
  await clickLegend(page, 'L2')
  await modebar(page, 'Pan')
  await clickText(page, 'Text')
  await typeInto(page, 'Edited note')
  const state = await page.evaluate(() => {
    const gd = document.querySelector('.jsp-plot') as any
    return { l2: gd._fullData.find((t: any) => t.name === 'L2').visible, dragmode: gd._fullLayout.dragmode, range: [...gd.layout.xaxis.range], note: __api.findPanel(__editor.recipe, 'p2').notes[0].text }
  })
  expect(state).toEqual({ l2: 'legendonly', dragmode: 'pan', range, note: 'Edited note' })
}

/**
 * A point selection and a zoom stay with their panel through a swap and are never handed to another panel; an old
 * render completion and a late event after the document is replaced change nothing. (Opened with `delay`.)
 */
export async function editorSelectionIsolation(page: Page) {
  await dragZoom(page, 'p2', [0.1, 0.1], [0.9, 0.9])
  const zoomed = await page.evaluate(() => __api.findPanel(__editor.recipe, 'p2').axes.x.range)
  await modebar(page, 'Box Select')
  const a = await cardBox(page, 'p2')
  await page.mouse.move(a.x + a.width * 0.02, a.y + a.height * 0.02); await page.mouse.down()
  await page.mouse.move(a.x + a.width * 0.98, a.y + a.height * 0.98, { steps: 8 }); await page.mouse.up()
  await page.waitForTimeout(500)
  const selectedOf = (uidPart: string) => page.evaluate(u => {
    const gd = document.querySelector('.jsp-plot') as any
    return gd.data.find((t: any) => String(t.uid).startsWith(u))?.selectedpoints ?? null
  }, uidPart)
  const selected = await selectedOf('p2_')
  expect(selected?.length).toBeGreaterThan(0)
  await dragHandle(page, 'p2', 'p3')
  expect(await selectedOf('p2_')).toEqual(selected)
  expect(await page.evaluate(() => __api.findPanel(__editor.recipe, 'p2').axes.x.range)).toEqual(zoomed)
  await afterRender(page, () => page.evaluate(() => __editor.apply((r: any) => __api.removePanel(r, 'p2'), 'remove')))
  const b = await page.evaluate(() => {
    const gd = document.querySelector('.jsp-plot') as any, meta = __editor.figure.layout.meta.compose
    const out = meta.panels.find((p: any) => p.id === 'p3').axisMap.x
    return { selected: gd.data.filter((t: any) => String(t.uid).startsWith('p3_')).map((t: any) => t.selectedpoints ?? null), range: gd.layout[out === 'x' ? 'xaxis' : `xaxis${out.slice(1)}`].range, out }
  })
  expect(b.out).toBe('x')
  expect(b.selected.every((s: unknown) => s === null)).toBe(true)
  expect(b.range).not.toEqual(zoomed)
  // A render held open, then superseded by a new document: its completion and its late events change nothing.
  const actual = await page.evaluate(async () => {
    const { started, release, oldRelayout } = __armNextRender()
    __editor.apply((r: any) => __api.setPanelTitle(r, 'p3', 'Old'))
    await started
    const confirmed = __nextConfirmedRenderFor('c')
    __editor.setRecipe(__api.createRecipe(['c']))
    release(); await confirmed
    oldRelayout({ 'xaxis.title.text': 'Stale edit' })
    return __currentViewSnapshot()
  })
  expect(actual.sourceKeys).toEqual(['c'])
  expect(actual.canonicalNames).toEqual(['L1', 'L2']); expect(actual.liveNames).toEqual(['L1', 'L2'])
  expect(actual.xOwnerSource).toBe('c')
  expect(actual.savedAxisTitle).toBeUndefined(); expect(actual.canUndo).toBe(false)
}
