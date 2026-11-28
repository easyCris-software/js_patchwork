import type { Page } from 'playwright-core'
import { expect } from 'vitest'
import { afterRender } from '../serve'

/** A check walks through one editor feature on a page opened by `withEditor` (headless) or `feature` (headed). */
export type Check = (page: Page) => Promise<void>

export const handle = (id: string) => `.jsp-card[data-slot-id="${id}"] .jsp-handle`
export const rootIds = () => window.__editor.recipe.root.children.map((c: { id: string }) => c.id) as string[]
export const cardBox = async (page: Page, id: string) => (await page.locator(`.jsp-card[data-slot-id="${id}"]`).boundingBox())!
/** A panel's plotting area in page px, from its first axes. Since M1 a card also covers the panel's guide strip. */
export const plotBox = (page: Page, id: string) => page.evaluate(id => {
  const gd = document.querySelector('.jsp-plot') as any, fl = gd._fullLayout, g = gd.getBoundingClientRect()
  const panel = gd.layout.meta.compose.panels.find((p: any) => p.id === id)
  const xa = fl[`xaxis${panel.axes.x[0].slice(1)}`], ya = fl[`yaxis${panel.axes.y[0].slice(1)}`]
  return { x: g.left + xa._offset, y: g.top + ya._offset, width: xa._length, height: ya._length }
}, id)
export const editorBox = async (page: Page) => (await page.locator('#editor').boundingBox())!
/** The demo's visible status line (`role="status"`), trimmed: what a person reads after an action. */
export const statusText = async (page: Page) => ((await page.getByRole('status').textContent()) ?? '').trim()
export const recipeJson = (page: Page) => page.evaluate(() => JSON.stringify(__editor.recipe))

/** Reloads the demo page and waits for the editor's first render. */
export async function freshEditor(page: Page) {
  await page.reload()
  await page.waitForFunction(() => window.__ready || window.__editorError, undefined, { timeout: 20000 })
  expect(await page.evaluate(() => window.__editorError ?? null)).toBeNull()
}

/** Starts add-text mode and clicks at page coordinates; waits for the render. */
export async function addTextAt(page: Page, x: number, y: number) {
  await page.getByRole('button', { name: 'Add text', exact: true }).click()
  expect(await page.locator('.jsp-overlay.jsp-text-mode').count()).toBe(1)
  await afterRender(page, () => page.mouse.click(x, y))
  expect(await page.locator('.jsp-overlay.jsp-text-mode').count()).toBe(0)
}

/** Selects the editing text, types `text` (empty clears it) and commits with Enter; waits for the render. */
export async function typeInto(page: Page, text: string) {
  await afterRender(page, async () => {
    await page.keyboard.press('Control+A')
    if (text === '') await page.keyboard.press('Backspace')
    else await page.keyboard.type(text)
    await page.keyboard.press('Enter')
  })
}

/** Waits out Plotly's tip toasts ("Double-click on legend to isolate one trace" after a legend click, "Double-click to
 * zoom back out" after the first zoom), which cover the legend and the modebar for a few seconds. */
export const noTips = (page: Page) => page.waitForFunction(() => !document.querySelector('.notifier-note'), undefined, { timeout: 15000 })

/**
 * Clicks the legend entry whose text is `label` in Explore, where a legend click shows or hides series (Arrange keeps
 * legend presses for moving; editor usability Task 6); Plotly waits out its double-click delay; waits for the render.
 */
export async function clickLegend(page: Page, label: string) {
  await explore(page)
  await noTips(page)
  // Plotly counts a press within its double-click delay of the plot's previous press (a zoom drag, say) as a second
  // click, and a legend double click isolates the other entry. Wait that window out, as a person's pause would.
  await page.waitForFunction(() => {
    const gd = document.querySelector('.jsp-plot') as any
    return Date.now() - (gd._mouseDownTime ?? 0) > (gd._context.doubleClickDelay ?? 300) + 50
  })
  const at = await page.evaluate(l => {
    // Every legend's entries: Plotly names their text legendtext, legend2text, … (guides plan, M2).
    const t = Array.from(document.querySelectorAll('.jsp-plot .infolayer g.traces > text[class^="legend"]')).find(e => e.textContent === l)!
    const r = t.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  }, label)
  await afterRender(page, () => page.mouse.click(at.x, at.y))
}

/** The editor's explore mode, where Plotly zooms and pans (the editor arranges by default). */
export async function explore(page: Page) {
  if (await page.evaluate(() => __editor.mode) !== 'explore') await afterRender(page, () => page.evaluate(() => __editor.setMode('explore')))
}
/** Plotly's navigation buttons, which only explore mode shows. */
const NAVIGATION = ['Zoom', 'Pan', 'Box Select', 'Lasso Select', 'Zoom in', 'Zoom out', 'Autoscale']
export async function modebar(page: Page, title: string) {
  if (NAVIGATION.includes(title)) await explore(page)
  await noTips(page)
  await page.locator(`.jsp-plot .modebar-btn[data-title="${title}"]`).click({ force: true })
}

/** A real drag-zoom inside a panel's plotting area, from and to fractions of its card; waits for the render. */
export async function dragZoom(page: Page, panel: string, from: [number, number], to: [number, number]) {
  await explore(page)
  const c = await cardBox(page, panel)
  await afterRender(page, async () => {
    await page.mouse.move(c.x + c.width * from[0], c.y + c.height * from[1]); await page.mouse.down()
    await page.mouse.move(c.x + c.width * to[0], c.y + c.height * to[1], { steps: 8 }); await page.mouse.up()
  })
}

/** Saves, destroys and reopens the editor in the same element; returns the saved JSON. */
export async function saveAndReopen(page: Page) {
  const saved = await recipeJson(page)
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  expect(await page.evaluate(() => (window as any).__saved)).toBe(saved)
  await afterRender(page, () => page.getByRole('button', { name: 'Reopen', exact: true }).click())
  return saved
}

/** Counts elements matching `selector` in an exported SVG, parsed in the page. */
export const countInSvg = (page: Page, svg: string, selector: string) =>
  page.evaluate(({ svg, selector }) => new DOMParser().parseFromString(svg, 'image/svg+xml').querySelectorAll(selector).length, { svg, selector })
/** Clicks the demo's Export PNG or Export SVG and returns the downloaded file's bytes, once the download completes. */
export async function exportFile(page: Page, format: 'png' | 'svg'): Promise<Buffer> {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: `Export ${format.toUpperCase()}`, exact: true }).click(),
  ])
  expect(download.suggestedFilename()).toBe(`figure.${format}`)
  const stream = await download.createReadStream()
  if (!stream) throw new Error(`${format} download has no readable content`)
  const chunks: Buffer[] = []
  for await (const chunk of stream) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks)
}
export const exportSvg = async (page: Page) => (await exportFile(page, 'svg')).toString('utf8')

/** Applies an operation through the editor and waits for its render. */
export const applyOp = (page: Page, op: string, ...args: unknown[]) =>
  afterRender(page, () => page.evaluate(({ op, args }) => __editor.apply((r: any) => __api[op](r, ...args), op), { op, args }))

/**
 * Selects plots by their grips, clicks the demo's toolbar button `label` and returns what the status line then says:
 * what a person reads (editor usability, Task 4). Waits for the render when the recipe changed.
 */
export async function command(page: Page, selection: string[], label: string): Promise<string> {
  for (const [i, id] of selection.entries()) await page.locator(handle(id)).click({ modifiers: i ? ['Shift'] : [] })
  expect(await page.evaluate(() => __editor.selection)).toEqual(selection)
  const before = await page.evaluate(() => ({ renders: window.__renderCount, recipe: JSON.stringify(__editor.recipe) }))
  await page.getByRole('status').evaluate(s => { s.textContent = '' }) // so a stale message cannot pass for this one
  await page.getByRole('button', { name: label, exact: true }).click()
  await page.waitForFunction(() => (document.querySelector('[role="status"]')?.textContent ?? '') !== '')
  if (await recipeJson(page) !== before.recipe) await page.waitForFunction(n => window.__renderCount > n, before.renders)
  return statusText(page)
}

export type CommandResult = { ok: boolean; changed?: boolean; code?: string; message?: string; reason?: string; warnings?: Array<{ code: string; message: string }> }
/** Runs `__editor[method](...args)` with `selection` through the structured API; waits for the render when it changed. */
export async function apiCommand(page: Page, selection: string[], method: string, ...args: unknown[]): Promise<CommandResult> {
  const renders = await page.evaluate(() => window.__renderCount)
  const result = await page.evaluate(({ selection, method, args }) => { __editor.select(selection); return (__editor as any)[method](...args) }, { selection, method, args })
  if (result.changed) await page.waitForFunction(n => window.__renderCount > n, renders)
  return result
}

export const xRange = (page: Page, panel: string) => page.evaluate(p => __api.findPanel(__editor.recipe, p).axes?.x?.range, panel)

/** Records every `warning` code the editor emits from now on in `window.__warnings`. */
export const recordWarnings = (page: Page) =>
  page.evaluate(() => { (window as any).__warnings = []; __editor.on('warning', (w: any) => (window as any).__warnings.push(w.code)) })
export const warnings = (page: Page) => page.evaluate(() => (window as any).__warnings as string[])

/** The centre of the first drawn SVG text reading `text`. */
export const textCentre = (page: Page, text: string) => page.evaluate(text => {
  const t = Array.from(document.querySelectorAll('.jsp-plot svg text')).find(e => e.textContent === text)
  if (!t) return null
  const r = t.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
}, text)

export type Box = { x: number; y: number; width: number; height: number }
/** A real drag of the guide under `selector`, from a point inside it; waits for the render the drop causes. */
export async function dragGuide(page: Page, selector: string, from: 'corner' | 'centre', dx: number, dy: number): Promise<Box> {
  const box = (await page.locator(selector).first().boundingBox())!
  const at = from === 'corner' ? { x: box.x + 4, y: box.y + 4 } : { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  await afterRender(page, async () => {
    await page.mouse.move(at.x, at.y); await page.mouse.down()
    await page.mouse.move(at.x + dx / 2, at.y + dy / 2, { steps: 6 }); await page.mouse.move(at.x + dx, at.y + dy, { steps: 6 }); await page.mouse.up()
  })
  return box
}

/** Opens another document in the demo editor, from source keys and an optional layout and recipe fields, and waits for its first render. */
export const openRecipe = (page: Page, keys: string[], layout: object = {}, extra: object = {}) =>
  afterRender(page, () => page.evaluate(({ keys, layout, extra }) => { __editor.setRecipe({ ...__api.createRecipe(keys, layout), ...extra }) }, { keys, layout, extra }))
/** Opens a recipe given as JSON in the demo editor, checked by `parseRecipe`, and waits for its first render. */
export const openParsed = (page: Page, json: object) =>
  afterRender(page, () => page.evaluate(json => { __editor.setRecipe(__api.parseRecipe(json)) }, json))
