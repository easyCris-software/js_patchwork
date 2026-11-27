import type { Page } from 'playwright-core'
import { expect } from 'vitest'
import { composeRecipe } from '../../src/index'
import { afterRender, clickText, dragHandle } from '../serve'
import {
  addTextAt, cardBox, clickLegend, countInSvg, dragZoom, exportFile, exportSvg, modebar, recipeJson, recordWarnings, saveAndReopen, typeInto, warnings,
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

/** A PNG's width and height from its IHDR chunk, after checking its signature. */
const pngSize = (bytes: Buffer) => {
  expect([...bytes.subarray(0, 8)], 'PNG signature').toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  expect(bytes.subarray(12, 16).toString('latin1'), 'IHDR first').toBe('IHDR')
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
}
const fromDataUrl = (url: string) => Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')
const status = async (page: Page) => ((await page.getByRole('status').textContent()) ?? '').trim()

/**
 * Export PNG downloads the figure at its size (the demo's 960 × 640) at scale 1 and says the export started once the
 * file has downloaded; the API draws the same figure at scale 2 as 1920 × 1280 (editor usability §5, Task 17).
 */
export async function editorExportPng(page: Page) {
  const png = await exportFile(page, 'png')
  expect(pngSize(png)).toEqual({ width: 960, height: 640 })
  expect(await status(page)).toBe('Export started: figure.png.')
  const doubled = fromDataUrl(await page.evaluate(() => __editor.exportImage({ format: 'png', scale: 2 })))
  expect(pngSize(doubled)).toEqual({ width: 1920, height: 1280 })
}

/**
 * An export shows the recipe's hidden series hidden and never a point selection: after a box select in Explore fades
 * the unselected points on screen, the exported PNG is pixel for pixel the one exported before, and an unselected
 * marker keeps its full colour (Task 17).
 */
export async function editorExportSelection(page: Page) {
  await afterRender(page, () => page.evaluate(() => __editor.apply((r: any) => __api.setTraceVisibility(r, 'p4', 'uid:c2', 'legendonly'), 'setup')))
  const clean = await exportFile(page, 'png')
  // The last of A's four points (x 4, y 5): the box below takes the first two only.
  const marker = await page.evaluate(() => {
    const gd = document.querySelector('.jsp-plot') as any, g = gd.getBoundingClientRect()
    const points = Array.from(gd.querySelectorAll('.scatterlayer .trace')).find((t: any) => t.__data__?.[0]?.trace?.uid?.startsWith('p2_')) as Element
    const r = Array.from(points.querySelectorAll('path.point')).at(-1)!.getBoundingClientRect()
    return { x: Math.round(r.x + r.width / 2 - g.x), y: Math.round(r.y + r.height / 2 - g.y) }
  })
  await modebar(page, 'Box Select')
  const a = await cardBox(page, 'p2')
  await page.mouse.move(a.x + a.width * 0.02, a.y + a.height * 0.02); await page.mouse.down()
  await page.mouse.move(a.x + a.width * 0.45, a.y + a.height * 0.98, { steps: 8 }); await page.mouse.up()
  await page.waitForTimeout(500)
  const onScreen = await page.evaluate(() => {
    const gd = document.querySelector('.jsp-plot') as any
    const trace = gd.data.find((t: any) => String(t.uid).startsWith('p2_'))
    const points = Array.from(gd.querySelectorAll('.scatterlayer .trace')).find((t: any) => t.__data__?.[0]?.trace?.uid?.startsWith('p2_')) as Element
    return { selected: trace.selectedpoints?.length ?? 0, lastOpacity: getComputedStyle(Array.from(points.querySelectorAll('path.point')).at(-1)!).opacity }
  })
  expect(onScreen.selected, 'some points are selected').toBeGreaterThan(0)
  expect(Number(onScreen.lastOpacity), 'the unselected point is faded on screen').toBeLessThan(0.5)
  const selected = await exportFile(page, 'png')
  const compared = await page.evaluate(async ({ a, b, at }) => {
    const pixels = async (base64: string) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob())
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height), g = canvas.getContext('2d')!
      g.drawImage(bitmap, 0, 0)
      return g.getImageData(0, 0, bitmap.width, bitmap.height).data
    }
    const [p, q] = [await pixels(a), await pixels(b)]
    let differing = 0
    for (let i = 0; i < p.length; i++) if (p[i] !== q[i]) differing++
    const k = (at.y * 960 + at.x) * 4
    return { differing, marker: [q[k], q[k + 1], q[k + 2]] }
  }, { a: clean.toString('base64'), b: selected.toString('base64'), at: marker })
  expect(compared.differing, 'the export ignores the selection').toBe(0)
  // Plotly's first trace colour, #1f77b4; faded to opacity 0.2 over white it would be about (210, 228, 240).
  for (const [i, channel] of [31, 119, 180].entries()) expect(Math.abs(compared.marker[i]! - channel), `marker channel ${i}`).toBeLessThanOrEqual(12)
}

/**
 * A failed export says so and leaves the session as it was, and the next export works; an empty figure says to add
 * a plot. Neither downloads anything (Task 17).
 */
export async function editorExportFailure(page: Page) {
  let downloads = 0
  page.on('download', () => { downloads++ })
  await afterRender(page, () => page.evaluate(() => __editor.apply((r: any) => __api.setPanelTitle(r, 'p2', 'Kept'), 'title')))
  const session = () => page.evaluate(() => JSON.stringify([__editor.recipe, __editor.canUndo, __editor.canRedo, __editor.selection]))
  const before = await session()
  await page.evaluate(() => {
    const plotly = (window as any).Plotly, real = plotly.toImage
    plotly.toImage = () => { plotly.toImage = real; return Promise.reject(new Error('the drawing could not be read')) }
  })
  await page.getByRole('button', { name: 'Export PNG', exact: true }).click()
  await page.waitForFunction(() => /^Export failed/.test(document.querySelector('[role="status"]')?.textContent ?? ''))
  expect(await status(page)).toBe('Export failed: the drawing could not be read')
  expect(await session(), 'the session is as it was').toBe(before)
  expect(pngSize(await exportFile(page, 'png'))).toEqual({ width: 960, height: 640 })
  expect(downloads, 'only the export that worked downloaded').toBe(1)

  await afterRender(page, () => page.evaluate(() => __editor.setRecipe(__api.createRecipe([]))))
  await page.getByRole('button', { name: 'Export SVG', exact: true }).click()
  await page.waitForFunction(() => (document.querySelector('[role="status"]')?.textContent ?? '') === 'Add a plot to export.')
  await page.waitForTimeout(300)
  expect(downloads, 'an empty figure downloads nothing').toBe(1)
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
