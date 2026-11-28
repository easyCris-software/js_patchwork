// Layout picker, Tasks 12–13: the demo's visible Layout control, used as a person uses it (spec §6, gate 4).
import type { Page } from 'playwright-core'
import { expect } from 'vitest'
import { afterRender } from '../serve'
import { applyOp, exportFile, exportSvg, openParsed, plotBox, recipeJson, statusText } from './helpers'

/**
 * Polls with room for a loaded machine: the panel answers within a frame, but a full parallel run once stalled the page
 * past expect.poll's default second (`editor-layout-shapes`, 2026-11-28 release check).
 */
const poll = <T>(fn: () => T | Promise<T>) => expect.poll(fn, { timeout: 5000 })
const layoutButton = (page: Page) => page.getByRole('button', { name: 'Layout', exact: true })
const panel = (page: Page) => page.locator('#layout-panel')
const control = (page: Page, name: string) => panel(page).getByRole('button', { name, exact: true })
/** Opens the Layout panel from its toolbar button. */
async function openPanel(page: Page) {
  if (await panel(page).isVisible()) return
  await layoutButton(page).click()
  await poll(() => panel(page).isVisible()).toBe(true)
}
/** Clicks a picker control and returns the status line once it has answered; waits for the render when the recipe changed. */
async function pick(page: Page, name: string): Promise<string> {
  const before = await page.evaluate(() => ({ renders: window.__renderCount, recipe: JSON.stringify(__editor.recipe) }))
  await page.getByRole('status').evaluate(s => { s.textContent = '' })
  await control(page, name).click()
  await page.waitForFunction(() => (document.querySelector('[role="status"]')?.textContent ?? '') !== '')
  if (await recipeJson(page) !== before.recipe) await page.waitForFunction(n => window.__renderCount > n, before.renders)
  return statusText(page)
}
/** The shape thumbnails marked as current (not the last-row or ratio options). */
const pressed = (page: Page) => panel(page).locator('.layout-shapes button[aria-pressed="true"]').allTextContents()
const layout = (page: Page) => page.evaluate(() => __editor.recipe.root.layout)
/** A panel's allocated cell in page px. */
const cellBox = (page: Page, id: string) => page.evaluate(id => {
  const gd = document.querySelector('.jsp-plot') as any, s = gd._fullLayout._size, g = gd.getBoundingClientRect()
  const c = gd.layout.meta.compose.panels.find((p: any) => p.id === id).cell
  return { x0: g.left + s.l + c.x0 * s.w, x1: g.left + s.l + c.x1 * s.w, frameX0: g.left + s.l, frameX1: g.left + s.l + s.w }
}, id)

/** The design a shape thumbnail previews, as its picture is drawn. */
const preview = (page: Page, name: string) => control(page, name).locator('.layout-thumb').getAttribute('data-design')
/** The note a control's accessible description points at. */
const noteOf = async (page: Page, name: string) => page.locator(`#${await control(page, name).getAttribute('aria-describedby')}`).textContent()

/** Shapes and the short-row alignment from the visible panel; the 26-plot fallback; an active family keeps its settings. */
export async function editorLayoutShapes(page: Page) {
  await openPanel(page)
  // Before a pick, a thumbnail previews what it applies and says how many blanks it brings (spec §6).
  expect(await preview(page, '2 columns')).toBe('AB\nCD')
  expect(await noteOf(page, '2 columns')).toBe('1 empty slot after this; 0 now.')
  expect(await pick(page, '2 columns')).toBe('Layout changed.')
  // Left's fillable D has no place in the centred picture.
  expect(await pick(page, 'Centre')).toBe('Layout changed. 1 empty slot was removed.')
  expect(await layout(page)).toEqual({ design: 'AABB\n#CC#', free: [2] })
  const [a, b] = [await plotBox(page, 'p2'), await plotBox(page, 'p3')]
  expect(Math.abs(a.width - b.width), 'A and B stay equal above the centred C').toBeLessThanOrEqual(1)
  const c = await cellBox(page, 'p4')
  expect(Math.abs((c.x0 + c.x1) / 2 - (c.frameX0 + c.frameX1) / 2), "C's slot is centred").toBeLessThanOrEqual(1)
  // The active family previews its current settings, and picking it again changes nothing.
  expect(await preview(page, '2 columns')).toBe('AABB\n#CC#')
  expect(await pick(page, '2 columns')).toBe('The plots are already laid out that way.')
  expect(await layout(page)).toEqual({ design: 'AABB\n#CC#', free: [2] })
  // 26 plots in four columns: Left needs 28 slots, so the thumbnail starts on (and shows) Right.
  await afterRender(page, () => page.evaluate(() => __editor.setRecipe(__api.createRecipe(Array.from({ length: 26 }, () => 'a')))))
  await openPanel(page)
  await poll(() => control(page, '4 columns').isEnabled()).toBe(true)
  const shown = await preview(page, '4 columns')
  expect(shown!.split('\n').at(-1)).toBe('##YZ')
  expect(await pick(page, '4 columns')).toMatch(/^Layout changed\./)
  expect((await layout(page)).design).toBe(shown)
  // Left is refused there, with its reason in view.
  expect(await control(page, 'Left').isDisabled()).toBe(true)
  expect(await noteOf(page, 'Left')).toBe('Left: This layout needs 28 slots; a layout holds at most 26.')
  expect(await panel(page).getByText('Left: This layout needs 28 slots; a layout holds at most 26.').isVisible()).toBe(true)
}

/** Featured bottom is the same picture as Full: picking the alias adds no step, and 2:1 then weights the rows. */
export async function editorLayoutRatio(page: Page) {
  await openPanel(page)
  await pick(page, '2 columns')
  expect(await pick(page, 'Full')).toBe('Layout changed. 1 empty slot was removed.')
  const undoable = await page.evaluate(() => { (window as any).__changes = 0; __editor.on('change', () => { (window as any).__changes++ }); return __editor.canUndo })
  expect(await pick(page, 'Featured bottom')).toBe('The plots are already laid out that way.')
  expect(await page.evaluate(() => (window as any).__changes)).toBe(0)
  expect(await page.evaluate(() => __editor.canUndo)).toBe(undoable)
  expect(await pressed(page)).toContain('Featured bottom')
  await poll(() => panel(page).getByRole('group', { name: 'Featured row : other row' }).isVisible()).toBe(true)
  expect(await pick(page, '2:1')).toBe('Layout changed.')
  expect(await layout(page)).toMatchObject({ design: 'AB\nCC', heights: [1, 2], free: [2] })
  const [top, bottom] = [await plotBox(page, 'p2'), await plotBox(page, 'p4')]
  expect(Math.abs(bottom.height / top.height - 2), `bottom ${bottom.height} vs top ${top.height}`).toBeLessThanOrEqual(0.1)
  // Undo returns to Featured bottom at Equal: the panel keeps the chosen shape and its row ratio (spec §2).
  await afterRender(page, () => page.getByRole('button', { name: 'Undo', exact: true }).click())
  await poll(() => pressed(page)).toEqual(['Featured bottom'])
  expect(await panel(page).getByRole('group', { name: 'Featured row : other row' }).isVisible()).toBe(true)
}

/** Centre with 2:1 active applies Centre and Equal together, as one step. */
export async function editorLayoutCentreEqual(page: Page) {
  await openPanel(page)
  await pick(page, '2 columns')
  await pick(page, '2:1')
  expect(await layout(page)).toEqual({ design: 'AB\nCD', widths: [2, 1] })
  // The active thumbnail draws its weights (maintainer review), not equal tracks.
  expect(await control(page, '2 columns').locator('.layout-thumb').evaluate(el => (el as HTMLElement).style.gridTemplateColumns)).toBe('2fr 1fr')
  expect(await pick(page, 'Centre')).toBe('Layout changed. 1 empty slot was removed.')
  expect(await layout(page)).toEqual({ design: 'AABB\n#CC#', free: [2] })
  await afterRender(page, () => page.getByRole('button', { name: 'Undo', exact: true }).click())
  expect(await layout(page)).toEqual({ design: 'AB\nCD', widths: [2, 1] })
}

/** A hand-made layout reads "Custom layout", and opening the panel changes nothing. */
export async function editorLayoutCustom(page: Page) {
  await afterRender(page, () => page.evaluate(() => __editor.apply((r: any) => ({ ...r, root: { ...r.root, layout: { design: 'AAB\nCDD' } } }), 'custom')))
  const before = await page.evaluate(() => ({ recipe: JSON.stringify(__editor.recipe), undo: __editor.canUndo }))
  await openPanel(page)
  await poll(() => panel(page).getByText('Custom layout').isVisible()).toBe(true)
  expect(await pressed(page)).toEqual([])
  expect(await page.evaluate(() => ({ recipe: JSON.stringify(__editor.recipe), undo: __editor.canUndo }))).toEqual(before)
  // With every plot removed, the panel says why it offers nothing and leaves the layout as it is; focus stays in it.
  // An edit that does not move focus itself (Remove sends focus to the emptied slot, by design): the panel keeps it.
  await control(page, '1 column').focus()
  await afterRender(page, () => page.evaluate(() => __editor.apply((r: any) => ['p2', 'p3', 'p4'].reduce((x: any, id: string) => __api.removePanel(x, id, { keepSlot: true }), r), 'remove')))
  await poll(() => page.evaluate(() => document.activeElement?.id)).toBe('layout-heading')
  const emptied = await recipeJson(page)
  await poll(() => panel(page).getByText('There are no plots to lay out here.').isVisible()).toBe(true)
  expect(await recipeJson(page)).toBe(emptied)
  // A further redraw keeps focus there (maintainer pre-merge review): the heading is a focus target of its own.
  await afterRender(page, () => page.evaluate(() => __editor.apply((r: any) => __api.addPanel(r, 'a').recipe, 'add')))
  await poll(() => page.evaluate(() => document.activeElement?.id)).toBe('layout-heading')
}

/** The panel works from the keyboard, keeps focus across its redraws, and Escape returns focus to Layout. */
export async function editorLayoutKeyboard(page: Page) {
  await layoutButton(page).focus()
  await page.keyboard.press('Enter')
  await poll(() => panel(page).isVisible()).toBe(true)
  // Escape closes it from the Layout button too, before focus has entered the panel.
  await page.keyboard.press('Escape')
  await poll(() => panel(page).isVisible()).toBe(false)
  await page.keyboard.press('Enter')
  await poll(() => panel(page).isVisible()).toBe(true)
  const tabTo = async (name: string) => {
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press('Tab')
      if (await page.evaluate(() => (document.activeElement as HTMLElement | null)?.textContent?.trim()) === name) return
    }
    throw new Error(`no control named ${name} reached by Tab`)
  }
  await tabTo('1 column')
  const renders = await page.evaluate(() => window.__renderCount)
  await page.keyboard.press('Enter')
  await page.waitForFunction(n => window.__renderCount > n, renders)
  expect(await statusText(page)).toBe('Layout changed.')
  expect(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.textContent?.trim()), 'focus survives the redraw').toBe('1 column')
  await tabTo('2:1')
  const again = await page.evaluate(() => window.__renderCount)
  await page.keyboard.press('Enter')
  await page.waitForFunction(n => window.__renderCount > n, again)
  expect(await layout(page)).toEqual({ design: 'A\nB\nC', heights: [2, 1, 1] })
  await page.keyboard.press('Escape')
  await poll(() => panel(page).isVisible()).toBe(false)
  expect(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.textContent)).toBe('Layout')
}

/** The panel follows the selection's group, and a control drawn for another group applies nothing. */
export async function editorLayoutTarget(page: Page) {
  await openPanel(page)
  await poll(() => panel(page).getByRole('heading').textContent()).toBe('Layout of the whole figure')
  const stale = await control(page, '1 column').elementHandle()
  await page.evaluate(() => __editor.select(['p6']))
  await poll(() => panel(page).getByRole('heading').textContent()).toBe('Layout of group g5')
  const before = await recipeJson(page)
  await stale!.evaluate(el => (el as HTMLElement).click())
  expect(await statusText(page)).toBe('The selection changed; pick again for group g5.')
  expect(await recipeJson(page)).toBe(before)

  // A shape preferred in one group never describes another (maintainer review): the root and its nested group are both
  // the Full / Featured bottom picture; preferring Featured bottom at the root must leave the nested group reading Full.
  const panelOf = (id: string) => ({ kind: 'panel', id, source: 'f' })
  await openParsed(page, { format: 'js-patchwork.recipe', version: 1, nextId: 8, root: { kind: 'composition', id: 'g1', layout: { design: 'AB\nCC', free: [2] }, children: [
    panelOf('p2'), panelOf('p3'), { kind: 'composition', id: 'g4', layout: { design: 'AB\nCC', free: [2] }, children: [panelOf('p5'), panelOf('p6'), panelOf('p7')] },
  ] } })
  await page.evaluate(() => __editor.select([]))
  await openPanel(page)
  expect(await pick(page, 'Featured bottom')).toBe('The plots are already laid out that way.')
  expect(await pressed(page)).toEqual(['Featured bottom'])
  await page.evaluate(() => __editor.select(['p5']))
  await poll(() => panel(page).getByRole('heading').textContent()).toBe('Layout of group g4')
  expect(await pressed(page)).toEqual(['2 columns'])
  expect(await pick(page, '2:1')).toBe('Layout changed.')
  expect(await page.evaluate(() => __editor.recipe.root.children[2].layout)).toEqual({ design: 'AB\nCC', free: [2], widths: [2, 1] })
}

/** After Undo the panel marks the earlier shape, never the undone one. */
export async function editorLayoutMarkAfterUndo(page: Page) {
  await openPanel(page)
  expect(await pressed(page)).toEqual(['3 columns'])
  await pick(page, '1 column')
  expect(await pressed(page)).toEqual(['1 column'])
  await afterRender(page, () => page.getByRole('button', { name: 'Undo', exact: true }).click())
  await poll(() => pressed(page)).toEqual(['3 columns'])
  // Reopened with the panel open: the panel follows the new editor, and one pick is one undo step.
  await pick(page, '1 column')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await afterRender(page, () => page.getByRole('button', { name: 'Reopen', exact: true }).click())
  await poll(() => pressed(page)).toEqual(['1 column'])
  await page.evaluate(() => { (window as any).__changes = 0; __editor.on('change', () => { (window as any).__changes++ }) })
  expect(await pick(page, '3 columns')).toBe('Layout changed.')
  expect(await page.evaluate(() => [(window as any).__changes, __editor.canUndo])).toEqual([1, true])
  await afterRender(page, () => page.getByRole('button', { name: 'Undo', exact: true }).click())
  expect(await layout(page)).toEqual({ design: 'A\nB\nC' })
  expect(await page.evaluate(() => __editor.canUndo), 'the reopened document starts its own history').toBe(false)
}

// ---- Task 13: editor geometry around an isolated slot, refills, and the whole walkthrough.
/** The page-px box of an element. */
const boxOf = async (page: Page, selector: string) => (await page.locator(selector).first().boundingBox())!
const cardOf = (page: Page, id: string) => boxOf(page, `.jsp-card[data-slot-id="${id}"]`)
/** A panel's allocated cell in page px (rect convention: x, y, width, height). */
const cellPx = (page: Page, id: string) => page.evaluate(id => {
  const gd = document.querySelector('.jsp-plot') as any, s = gd._fullLayout._size, g = gd.getBoundingClientRect()
  const c = gd.layout.meta.compose.panels.find((p: any) => p.id === id).cell
  return { x: g.left + s.l + c.x0 * s.w, y: g.top + s.t + (1 - c.y1) * s.h, width: (c.x1 - c.x0) * s.w, height: (c.y1 - c.y0) * s.h }
}, id)
const children = (page: Page) => page.evaluate(() => __editor.recipe.root.children.map((c: any) => c.id) as string[])
const near = (a: number, b: number, tolerance: number, label: string) => expect(Math.abs(a - b), `${label}: ${a} vs ${b}`).toBeLessThanOrEqual(tolerance)
/** The plot clip widths of two panels in an exported SVG. */
const clipWidths = (page: Page, svg: string, ids: string[]) => page.evaluate(({ svg, ids }) => {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml'), panels = __editor.figure.layout.meta.compose.panels
  return ids.map(id => { const p = panels.find((q: any) => q.id === id); return Number(doc.querySelector(`clipPath[id$="${p.axes.x[0]}${p.axes.y[0]}plot"] rect`)!.getAttribute('width')) })
}, { svg, ids })
/** Drags one plot's body onto another's with real mouse input and waits for the swap's render. */
async function dragBody(page: Page, from: string, to: string) {
  const a = await plotBox(page, from), b = await plotBox(page, to)
  await afterRender(page, async () => {
    await page.mouse.move(a.x + a.width * 0.4, a.y + a.height * 0.5)
    await page.mouse.down()
    await page.mouse.move(b.x + b.width * 0.4, b.y + b.height * 0.5, { steps: 12 })
    await page.mouse.up()
  })
}
async function closePanel(page: Page) {
  if (await panel(page).isVisible()) await layoutButton(page).click()
  await poll(() => panel(page).isVisible()).toBe(false)
}

/** C's slot keeps its own guide space whoever fills it: through a swap, a removal, a refill and an export (gate 3). */
export async function editorLayoutIsolatedSlot(page: Page) {
  await openPanel(page)
  await pick(page, '2 columns')
  await pick(page, 'Centre')
  await closePanel(page)
  const [a, b, c] = [await plotBox(page, 'p2'), await plotBox(page, 'p3'), await plotBox(page, 'p4')]
  near(a.width, b.width, 1, 'A and B above the centred C')
  const legend = await boxOf(page, '.infolayer .legend .bg'), card = await cardOf(page, 'p4')
  expect(legend.x >= card.x - 1 && legend.x + legend.width <= card.x + card.width + 1 && legend.y >= card.y - 1 && legend.y + legend.height <= card.y + card.height + 1, "C's legend inside C's card").toBe(true)
  expect(legend.x, "C's legend right of its plot").toBeGreaterThanOrEqual(c.x + c.width - 1)

  // Swap C into A's slot: the two exchange places; slot 2 stays isolated.
  const before = { a: await cardOf(page, 'p2'), c: await cardOf(page, 'p4') }
  await dragBody(page, 'p4', 'p2')
  expect(await children(page)).toEqual(['p4', 'p3', 'p2'])
  expect(await layout(page)).toEqual({ design: 'AABB\n#CC#', free: [2] })
  const after = { a: await cardOf(page, 'p2'), c: await cardOf(page, 'p4') }
  // Each card stands on its new slot's cell, in the row it moved to. A legend now in slot 0 shares its column's strip,
  // so the tracks (and slot 2's left edge) may shift: compare rows and cells, not old x positions.
  near(after.c.y, before.a.y, 2, "C's card in A's row"); near(after.c.x, before.a.x, 2, "C's card at A's left edge")
  near(after.a.y, before.c.y, 2, "A's card in C's row")
  for (const id of ['p4', 'p2']) { const [k, cl] = [await cardOf(page, id), await cellPx(page, id)]; for (const d of ['x', 'y', 'width', 'height'] as const) near(k[d], cl[d], 1, `card ${id} ${d}`) }

  // Remove slot 2's plot with its ×, then refill the blank with the real Add control.
  await afterRender(page, () => page.locator('.jsp-card[data-slot-id="p2"] .jsp-remove').click())
  expect(await layout(page)).toEqual({ design: 'AABB\n#CC#', free: [2] })
  await afterRender(page, () => page.getByRole('button', { name: 'Add a plot here' }).click())
  const filled = await page.evaluate(() => { const c = __editor.recipe.root.children[2]; return { id: c.id as string, source: c.source as string } })
  // The demo adds the first source no plot shows: c and b are shown, so a.
  expect(filled.source).toBe('a')
  expect(filled.id).toMatch(/^p\d+$/); expect(filled.id).not.toBe('p2')

  // The new occupant's card is its cell.
  await page.locator(`.jsp-card[data-slot-id="${filled.id}"] .jsp-handle`).click()
  const [box, cell] = [await cardOf(page, filled.id), await cellPx(page, filled.id)]
  for (const k of ['x', 'y', 'width', 'height'] as const) near(box[k], cell[k], 1, `card ${k}`)

  // The exported SVG draws the upper plots as the editor does.
  const svg = await exportSvg(page)
  const [ea, eb] = await clipWidths(page, svg, ['p4', 'p3'])
  near(ea!, eb!, 1, 'exported upper plots')

  // Separately, with plain plots above: whatever guide the plot in slot 2 draws, the upper peers stay equal.
  await afterRender(page, () => page.evaluate(() => __editor.setRecipe(__api.createRecipe(['a', 'b', 'c'], { design: 'AABB\n#CC#', free: [2] }))))
  // Slot 2 starts with c's legend; then a colour bar, then no guide.
  for (const source of ['c', 'h', 'a']) {
    if (source !== 'c') await applyOp(page, 'replaceSource', 'p4', source)
    const [x, y] = [await plotBox(page, 'p2'), await plotBox(page, 'p3')]
    near(x.width, y.width, 1, `upper peers with ${source} in slot 2`)
  }
}

/** Left's fillable blank and a removed plot's blank both refill, and each step undoes alone. */
export async function editorLayoutRefill(page: Page) {
  await openPanel(page)
  // A control drawn before a plot was removed applies nothing: the group now has fewer cells.
  const stale = await control(page, '1 column').elementHandle()
  await afterRender(page, () => page.evaluate(() => { __editor.select(['p4']); __editor.removeSelected() }))
  const removed = await recipeJson(page)
  await stale!.evaluate(el => (el as HTMLElement).click())
  expect(await statusText(page)).toBe('The figure changed; pick again for the whole figure.')
  expect(await recipeJson(page)).toBe(removed)
  await afterRender(page, () => page.getByRole('button', { name: 'Undo', exact: true }).click())
  await pick(page, '2 columns')
  await closePanel(page)
  expect(await layout(page)).toEqual({ design: 'AB\nCD' })
  expect(await page.getByRole('button', { name: 'Add a plot here' }).count(), "D's blank").toBe(1)
  await afterRender(page, () => page.locator('.jsp-card[data-slot-id="p3"] .jsp-remove').click())
  const blank = (await children(page))[1]!
  expect(blank).toMatch(/^s\d+$/)
  expect(await page.getByRole('button', { name: 'Add a plot here' }).count(), "B's blank and D's").toBe(2)
  await afterRender(page, () => page.locator(`.jsp-card[data-slot-id="${blank}"] .jsp-add`).click())
  const refilled = (await children(page))[1]!
  expect(refilled).toMatch(/^p\d+$/)
  const undo = () => afterRender(page, () => page.getByRole('button', { name: 'Undo', exact: true }).click())
  await undo(); expect((await children(page))[1]).toBe(blank)
  await undo(); expect(await children(page)).toEqual(['p2', 'p3', 'p4'])
  await undo(); expect(await layout(page)).toEqual({})
}

/**
 * The picker from visible controls only (gate 4): a shape, a ratio, Centre in one step, remove and refill, Undo, Redo,
 * Save, Reopen and both exports, checking what the status says and what is drawn or downloaded.
 */
export async function editorLayoutWalkthrough(page: Page) {
  const press = (name: string) => afterRender(page, () => page.getByRole('button', { name, exact: true }).click())
  await openPanel(page)
  expect(await pick(page, '2 columns')).toBe('Layout changed.')
  expect(await pick(page, '2:1')).toBe('Layout changed.')
  const [a, b] = [await plotBox(page, 'p2'), await plotBox(page, 'p3')]
  expect(Math.abs(a.width / b.width - 2), 'the first column twice the second').toBeLessThanOrEqual(0.05)
  expect(await pick(page, 'Centre')).toBe('Layout changed. 1 empty slot was removed.')
  await closePanel(page)
  const centred = { design: 'AABB\n#CC#', free: [2] }
  expect(await layout(page)).toEqual(centred)

  await afterRender(page, () => page.locator('.jsp-card[data-slot-id="p4"] .jsp-remove').click())
  expect(await statusText(page)).toMatch(/^Removed /)
  await afterRender(page, () => page.getByRole('button', { name: 'Add a plot here' }).click())
  expect(await statusText(page)).toMatch(/^Added /)
  await press('Undo'); expect(await statusText(page)).toBe('Undone.')
  expect(await page.getByRole('button', { name: 'Add a plot here' }).count(), 'the blank is back').toBe(1)
  await press('Redo'); expect(await statusText(page)).toBe('Redone.')
  expect(await page.getByRole('button', { name: 'Add a plot here' }).count(), 'refilled again').toBe(0)

  await page.getByRole('button', { name: 'Save', exact: true }).click()
  expect(await statusText(page)).toBe('Saved.')
  await press('Reopen')
  expect(await statusText(page)).toBe('Reopened the saved figure.')
  expect(await layout(page)).toEqual(centred)
  const ids = (await children(page)).slice(0, 2)
  const drawn = [await plotBox(page, ids[0]!), await plotBox(page, ids[1]!)]
  near(drawn[0]!.width, drawn[1]!.width, 1, 'reopened upper plots')

  const png = await exportFile(page, 'png')
  expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([960, 640])
  expect(png.length, 'a drawn image, not a blank one').toBeGreaterThan(10_000)
  const svg = await exportSvg(page)
  const widths = await clipWidths(page, svg, ids)
  near(widths[0]!, widths[1]!, 1, 'exported upper plots')
  near(widths[0]!, drawn[0]!.width, 1, 'export against the reopened drawing')
}
