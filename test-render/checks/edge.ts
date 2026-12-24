import type { Page } from 'playwright-core'
import { expect } from 'vitest'
import { afterRender } from '../serve'
import { bodyOf, panelRect } from './body'
import { handle, recipeJson, rootIds } from './helpers'

/**
 * Dragging a plot inside a workspace that scrolls: it lands only on a plot the person sees, and near an edge of the
 * workspace the drag scrolls it. Both start from a grip or a plot's body.
 */

type Point = { x: number; y: number }
const BOX = '#jsp-check-box'

/**
 * Puts the demo's editor in a box that scrolls both ways, as an app's workspace does, on a page that scrolls too: the
 * page's own scrolling must stay out of it. `below` leaves that much room under the editor, so that a scroll which is
 * watched for a while does not run into its end.
 */
export const scrollBox = (page: Page, below = 0) => page.evaluate(below => {
  const host = document.getElementById('editor')!, box = document.createElement('div')
  box.id = 'jsp-check-box'
  box.style.cssText = 'box-sizing:border-box;width:620px;height:460px;margin:8px;padding:16px;border:3px solid #999;overflow:auto'
  host.style.marginBottom = `${below}px`
  host.before(box)
  box.append(host)
  document.body.style.cssText += 'min-width:3000px;min-height:3000px'
}, below)
/** The box's visible client area in window pixels, its scroll position and extent, and the page's own scroll. */
export const boxNow = (page: Page) => page.evaluate(selector => {
  const box = document.querySelector(selector)!, r = box.getBoundingClientRect()
  return {
    left: r.left + box.clientLeft, top: r.top + box.clientTop, right: r.left + box.clientLeft + box.clientWidth, bottom: r.top + box.clientTop + box.clientHeight,
    scroll: [box.scrollLeft, box.scrollTop], extent: [box.scrollWidth, box.scrollHeight], page: [window.scrollX, window.scrollY],
  }
}, BOX)
export const setScroll = (page: Page, left: number, top: number) =>
  page.evaluate(({ selector, left, top }) => { document.querySelector(selector)!.scrollTo(left, top) }, { selector: BOX, left, top })
/** Lets `count` frames pass: long enough for a scroll that should not be happening to show. */
export const frames = (page: Page, count = 12) => page.evaluate(count => new Promise<void>(done => {
  const next = (left: number) => { if (left === 0) done(); else requestAnimationFrame(() => next(left - 1)) }
  next(count)
}), count)
/** The highlighted destination's id, or null. */
export const highlighted = (page: Page) =>
  page.evaluate(() => document.querySelector('.jsp-card.jsp-drop-target')?.getAttribute('data-slot-id') ?? null)
/** Whether the topmost element at a window point belongs to the editor. */
const seesEditor = (page: Page, at: Point) =>
  page.evaluate(({ x, y }) => document.querySelector('#editor')!.contains(document.elementFromPoint(x, y)), at)
/** Presses at `from` and starts the drag with a short move that stays clear of the edges. */
export async function startDrag(page: Page, from: Point) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + 6, from.y + 6)
  expect(await page.locator('.jsp-preview').count(), 'the drag began').toBe(1)
}
export const grip = async (page: Page, id: string): Promise<Point> => {
  const box = (await page.locator(handle(id)).boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}
const state = async (page: Page) => ({ recipe: await recipeJson(page), canUndo: await page.evaluate(() => __editor.canUndo as boolean), calls: await page.evaluate(() => __reactCalls) })

/**
 * A plot lands only on what the person sees at the pointer: a card hidden by its scrolling workspace, or lying under a
 * header or a dialog, is neither highlighted nor swapped, and the visible part of the same card still is.
 */
export async function editorDropVisible(page: Page) {
  const before = await state(page)
  const unchanged = async (what: string) => {
    await frames(page, 3)
    expect(await state(page), what).toEqual(before)
    expect(await page.locator('.jsp-preview').count(), what).toBe(0)
  }
  // Something opaque over the upper half of B.
  const b = await panelRect(page, 'p3')
  const cover = (host: 'page' | 'editor') => page.evaluate(({ b, host }) => {
    const top = document.createElement('div')
    top.id = 'jsp-check-cover'
    top.style.cssText = `position:fixed;z-index:5;background:#ddd;left:${b.x - 10}px;top:${b.y - 10}px;width:${b.width + 20}px;height:${b.height / 2 + 10}px`
    document.querySelector(host === 'page' ? 'body' : '#editor')!.append(top)
  }, { b, host })
  const uncover = () => page.evaluate(() => { document.getElementById('jsp-check-cover')?.remove() })
  const covered = { x: b.x + b.width / 2, y: b.y + b.height * 0.25 }, open = { x: b.x + b.width / 2, y: b.y + b.height * 0.8 }
  for (const host of ['page', 'editor'] as const) {
    await cover(host)
    await startDrag(page, await bodyOf(page, 'p2'))
    await page.mouse.move(covered.x, covered.y, { steps: 6 })
    expect(await highlighted(page), `under a cover of the ${host}`).toBeNull()
    await page.mouse.move(open.x, open.y, { steps: 4 })
    expect(await highlighted(page), 'the visible part of the same card').toBe('p3')
    await page.mouse.move(covered.x, covered.y, { steps: 4 })
    expect(await highlighted(page), 'back under the cover').toBeNull()
    await page.mouse.up()
    await unchanged(`released on a cover of the ${host}`)
    await uncover()
  }
  // Something that opens over the card while the pointer rests on it: the release looks again.
  await startDrag(page, await bodyOf(page, 'p2'))
  await page.mouse.move(covered.x, covered.y, { steps: 6 })
  expect(await highlighted(page)).toBe('p3')
  await cover('page')
  // An unrelated cover can even use Plotly's class. It still blocks the release.
  await page.evaluate(() => { document.getElementById('jsp-check-cover')!.className = 'dragcover' })
  await page.mouse.up()
  await unchanged('released on a cover that opened under the pointer')
  await uncover()

  // The visible part of a card whose other part is covered takes the plot, in one undo step.
  await cover('page')
  await afterRender(page, async () => {
    await startDrag(page, await bodyOf(page, 'p2'))
    await page.mouse.move(open.x, open.y, { steps: 6 })
    await page.mouse.up()
  })
  expect(await page.evaluate(rootIds)).toEqual(['p3', 'p2', 'p4'])
  await afterRender(page, () => page.evaluate(() => __editor.undo()))
  expect(await recipeJson(page), 'one undo step').toBe(before.recipe)
  await uncover()

  // C to the right of what a scrolling workspace shows: its card's rectangle is under the pointer, unseen.
  await scrollBox(page)
  const box = await boxNow(page), hidden = await bodyOf(page, 'p4')
  expect(hidden.x, 'C lies past the workspace').toBeGreaterThan(box.right)
  expect(hidden.y > box.top && hidden.y < box.bottom, 'and beside it').toBe(true)
  const now = await state(page)
  await startDrag(page, await bodyOf(page, 'p2'))
  await page.mouse.move(hidden.x, hidden.y)
  expect(await highlighted(page), 'outside the workspace').toBeNull()
  await page.mouse.up()
  await frames(page, 3)
  expect(await state(page), 'released outside the workspace').toEqual(now)
}
/**
 * Near an edge of the workspace a drag scrolls it, held still too, until the plot it is for shows: the page around it
 * stays, the scroll range does not grow, and the drop is one undo step. From a plot's body across, from a grip down.
 */
export async function editorEdgeScroll(page: Page) {
  await scrollBox(page)
  const recipe = await recipeJson(page), start = await boxNow(page)
  expect(start.extent[0]! > start.right - start.left && start.extent[1]! > start.bottom - start.top, 'the workspace scrolls both ways').toBe(true)
  /** Holds the pointer still until the workspace has scrolled as far as it goes along one axis, and only that one. */
  const holdToTheEnd = async (axis: 0 | 1) => {
    const calls = await page.evaluate(() => __reactCalls)
    await page.waitForFunction(({ selector, axis }) => {
      const box = document.querySelector(selector)!
      return axis === 0 ? box.scrollLeft + box.clientWidth >= box.scrollWidth - 1 : box.scrollTop + box.clientHeight >= box.scrollHeight - 1
    }, { selector: BOX, axis }, { timeout: 8000 })
    await frames(page)
    const now = await boxNow(page)
    expect(now.scroll[1 - axis], 'the other way stays').toBe(0)
    expect(now.page, 'the page stays').toEqual(start.page)
    expect(now.extent, 'the preview adds nothing to scroll').toEqual(start.extent)
    expect(await page.evaluate(() => __reactCalls), 'nothing is redrawn').toBe(calls)
  }

  // Across, from A's body to C, which is not in view yet.
  const a = await bodyOf(page, 'p2')
  expect(await seesEditor(page, await bodyOf(page, 'p4')), 'C is out of view').toBe(false)
  await startDrag(page, a)
  await page.mouse.move(start.right - 8, a.y, { steps: 6 })
  // Away from the edge the scrolling ends, well before the workspace does.
  await page.waitForFunction(selector => document.querySelector(selector)!.scrollLeft > 20, BOX, { timeout: 8000 })
  await page.mouse.move(start.right - 200, a.y)
  await frames(page, 2)
  const held = (await boxNow(page)).scroll
  await frames(page)
  expect((await boxNow(page)).scroll, 'moving away stops it').toEqual(held)
  expect(held[0]!, 'before the end').toBeLessThan(start.extent[0]! - (start.right - start.left) - 12)
  await page.mouse.move(start.right - 8, a.y, { steps: 6 })
  await holdToTheEnd(0)
  const c = await bodyOf(page, 'p4')
  expect(await seesEditor(page, c), 'C came into view').toBe(true)
  await afterRender(page, async () => {
    // The drop is judged where the plots lie now.
    await page.mouse.move(c.x, c.y, { steps: 4 })
    expect(await highlighted(page)).toBe('p4')
    await page.mouse.up()
  })
  expect(await page.evaluate(rootIds)).toEqual(['p4', 'p3', 'p2'])
  await afterRender(page, () => page.evaluate(() => __editor.undo()))
  expect(await recipeJson(page), 'one undo step').toBe(recipe)
  await afterRender(page, () => page.evaluate(() => __editor.redo()))
  expect(await page.evaluate(rootIds)).toEqual(['p4', 'p3', 'p2'])
  await afterRender(page, () => page.evaluate(() => __editor.undo()))

  // Down, from A's grip, then onto B.
  await setScroll(page, 0, 0)
  const g = await grip(page, 'p2')
  await startDrag(page, g)
  await page.mouse.move(g.x, start.bottom - 8, { steps: 6 })
  await holdToTheEnd(1)
  const b = await bodyOf(page, 'p3')
  await afterRender(page, async () => {
    await page.mouse.move(b.x, b.y, { steps: 4 })
    expect(await highlighted(page)).toBe('p3')
    await page.mouse.up()
  })
  expect(await page.evaluate(rootIds)).toEqual(['p3', 'p2', 'p4'])
}
