import type { Page } from 'playwright-core'
import { expect } from 'vitest'
import { afterRender } from '../serve'
import { bodyOf, dragBody } from './body'
import { recipeJson } from './helpers'

/**
 * Remove from layout (editor usability spec §3, Task 11): the × on a plot's card, the Delete key on its focused grip
 * and editor.removeSelected() remove the plot and keep its slot as a blank another plot can be dragged into; every
 * empty cell the layout shows takes a dropped plot, by mouse or Alt+Arrow.
 */

type Rect = { x: number; y: number; width: number; height: number }
const order = (page: Page) => page.evaluate(() => (window as any).__api.allPanels(__editor.recipe).map((p: any) => p.id) as string[])
const children = (page: Page) => page.evaluate(() => __editor.recipe.root.children.map((c: any) => `${c.kind} ${c.id}`) as string[])
const cardRect = (page: Page, id: string) => page.evaluate(id => {
  const r = document.querySelector(`.jsp-card[data-slot-id="${id}"]`)!.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }
}, id)
const near = (a: Rect, b: Rect, what: string) => {
  for (const k of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(a[k] - b[k]), `${what} ${k}`).toBeLessThanOrEqual(1)
}
/** Records the results of commands the editor runs from its own controls. */
const recordCommands = (page: Page) => page.evaluate(() => { (window as any).__commands = []; __editor.on('command', (c: any) => (window as any).__commands.push(c)) })
const commands = (page: Page) => page.evaluate(() => (window as any).__commands as Array<{ cause: string; result: any }>)
const undo = (page: Page) => afterRender(page, () => page.evaluate(() => __editor.undo()))
/** The recipe without its id counter, which undo never lowers: undone ids are never handed out again. */
const content = async (page: Page) => { const { nextId: _, ...rest } = JSON.parse(await recipeJson(page)); return rest }

/**
 * The × removes B and keeps its slot: A and C stay where they were, and C drags into the blank. Undo brings B back.
 * Three copies of one plot, so every slot needs the same guide room and the survivors keep their exact pixels (spec
 * §3 promises the slot, not the pixels, when a removal takes the only legend in a track).
 */
export async function editorRemoveKeepsSlot(page: Page) {
  await afterRender(page, () => page.evaluate(() => __editor.setRecipe({ ...__api.createRecipe(['a', 'a', 'a']), annotation: { tagLevels: 'A' } })))
  const before = await content(page)
  const rects = { p2: await cardRect(page, 'p2'), p4: await cardRect(page, 'p4') }
  await recordCommands(page)
  const remove = page.getByRole('button', { name: 'Remove panel B from the layout', exact: true })
  expect(await remove.count()).toBe(1)
  await afterRender(page, () => remove.click())
  expect(await children(page)).toEqual(['panel p2', 'spacer s5', 'panel p4'])
  expect(await commands(page)).toEqual([{ cause: 'remove', result: { ok: true, changed: true, message: 'Removed B.', warnings: [] } }])
  near(await cardRect(page, 'p2'), rects.p2, 'A stays'); near(await cardRect(page, 'p4'), rects.p4, 'C stays')
  expect(await page.locator('.jsp-card[data-slot-id="s5"] .jsp-remove').count(), 'a blank has no remove control').toBe(0)
  await afterRender(page, async () => dragBody(page, await bodyOf(page, 'p4'), await (async () => { const r = await cardRect(page, 's5'); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()))
  expect(await children(page)).toEqual(['panel p2', 'panel p4', 'spacer s5'])
  await undo(page); await undo(page)
  expect(await content(page)).toEqual(before)
}

/** Delete on a focused grip removes that plot, and focus moves to the blank it leaves. */
export async function editorRemoveByKey(page: Page) {
  await page.keyboard.press('Shift')
  await page.locator('.jsp-card[data-slot-id="p2"] .jsp-handle').focus()
  await afterRender(page, () => page.keyboard.press('Delete'))
  expect(await children(page)).toEqual(['spacer s5', 'panel p3', 'panel p4'])
  expect(await page.evaluate(() => document.activeElement?.closest('.jsp-card')?.getAttribute('data-slot-id'))).toBe('s5')
}

/**
 * removeSelected() removes every selected plot as one undo step, refuses an empty selection, and three single
 * removals take three undos.
 */
export async function editorRemoveSelected(page: Page) {
  const before = await content(page)
  expect(await page.evaluate(() => { __editor.select([]); return __editor.removeSelected() })).toEqual({ ok: false, code: 'need-selection', reason: 'Select a plot to remove.' })
  const removed = await afterRender(page, () => page.evaluate(() => { __editor.select(['p2', 'p3']); return __editor.removeSelected() }))
  expect(removed).toEqual({ ok: true, changed: true, message: 'Removed 2 plots.', warnings: [] })
  expect(await order(page)).toEqual(['p4'])
  await undo(page)
  expect(await content(page), 'one undo brings both back').toEqual(before)
  // Tags follow panel order, so after A goes the next plot reads A: remove the first one three times.
  for (let i = 0; i < 3; i++) await afterRender(page, () => page.getByRole('button', { name: 'Remove panel A from the layout', exact: true }).click())
  expect(await order(page)).toEqual([])
  await undo(page); await undo(page); await undo(page)
  expect(await content(page), 'three undos bring all three back').toEqual(before)
}

/** Removing every plot leaves blanks to add into, and export refuses an empty figure until Undo. */
export async function editorRemoveLast(page: Page) {
  const before = await content(page)
  await afterRender(page, () => page.evaluate(() => { __editor.select(['p2', 'p3', 'p4']); return __editor.removeSelected() }))
  expect(await order(page)).toEqual([])
  expect(await page.getByRole('button', { name: 'Add a plot here' }).count()).toBeGreaterThan(0)
  expect(await page.evaluate(() => __editor.exportImage({ format: 'svg' }).then(() => 'exported', (e: any) => e.code))).toBe('empty-figure')
  await undo(page)
  expect(await content(page)).toEqual(before)
}

/**
 * Empty cells of a design take a dropped plot, by mouse and by Alt+Arrow (recipe 'bars', re-opened as a design with
 * areas C and D vacant): the plot keeps its id, and a blank takes its old place.
 */
export async function editorDropOnVacancy(page: Page) {
  await afterRender(page, () => page.evaluate(() => __editor.setRecipe(__api.createRecipe(['l', 'h'], { design: 'AB\nCD' }))))
  const vacancy = async (at: number) => {
    const r = (await page.locator(`.jsp-add[data-at="${at}"]`).boundingBox())!
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  }
  await afterRender(page, async () => dragBody(page, await bodyOf(page, 'p2'), await vacancy(3)))
  expect((await children(page)).map(c => c.split(' ')[0])).toEqual(['spacer', 'panel', 'spacer', 'panel'])
  expect((await children(page))[3]).toBe('panel p2')
  await undo(page)
  expect((await children(page))).toEqual(['panel p2', 'panel p3'])
  // Alt+ArrowDown from B's grip moves B into the vacant D below it.
  await page.locator('.jsp-card[data-slot-id="p3"] .jsp-handle').focus()
  await afterRender(page, () => page.keyboard.press('Alt+ArrowDown'))
  expect((await children(page))[3]).toBe('panel p3')
}
