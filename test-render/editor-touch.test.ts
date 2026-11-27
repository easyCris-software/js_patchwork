// Touch on the editor (editor usability, Task 5 and the M2 gate): a touch-capable page shorter than the demo, so the
// page can scroll, and the browser's own touch dispatch (CDP Input.dispatchTouchEvent), not mouse events relabelled
// as touch. Both bundles.
import type { Page } from 'playwright-core'
import { describe, expect, it } from 'vitest'
import { bodyOf } from './checks/body'
import { installEditorProbes } from './editor-probes'
import { served, useBrowser } from './serve'

useBrowser()

async function touchEditor(bundle: string): Promise<Page> {
  const page = await served.browser!.newPage({ viewport: { width: 1000, height: 500 }, hasTouch: true })
  await installEditorProbes(page)
  await page.goto(`${served.base}/examples/editor/index.html?plotly=${bundle}&recipe=default`)
  await page.waitForFunction(() => window.__ready || window.__editorError, undefined, { timeout: 20000 })
  expect(await page.evaluate(() => window.__editorError ?? null)).toBeNull()
  // Record the pointer type of every press, to prove the input really is touch.
  await page.evaluate(() => { (window as any).__pointerTypes = []; window.addEventListener('pointerdown', e => (window as any).__pointerTypes.push(e.pointerType), true) })
  return page
}
type Point = { x: number; y: number }
/** One finger from `from` to `to` in `steps` moves through the browser's touch pipeline; ends with a cancel when asked. */
async function touchDrag(page: Page, from: Point, to: Point, opts: { steps?: number; cancel?: boolean } = {}) {
  const steps = opts.steps ?? 10
  const cdp = await page.context().newCDPSession(page)
  const at = (i: number) => ({ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] })
  for (let i = 1; i <= steps; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [at(i)] })
  await cdp.send('Input.dispatchTouchEvent', { type: opts.cancel ? 'touchCancel' : 'touchEnd', touchPoints: [] })
}
const order = (page: Page) => page.evaluate(() => (window as any).__api.allPanels(__editor.recipe).map((p: any) => p.id) as string[])
const scrollY = (page: Page) => page.evaluate(() => window.scrollY)
/** Brings `point` (page coordinates at scroll 0) into the viewport: scrolls to the top first. */
const top = (page: Page) => page.evaluate(() => window.scrollTo(0, 0))

describe.each(['plotly2', 'plotly4'])('touch in the editor with %s', bundle => {
  it('a finger drag on a plot body swaps it, a tap selects, and both are touch input', async () => {
    const page = await touchEditor(bundle)
    try {
      const renders = await page.evaluate(() => window.__renderCount)
      await touchDrag(page, await bodyOf(page, 'p2'), await bodyOf(page, 'p4'))
      await page.waitForFunction(n => window.__renderCount > n, renders, { timeout: 10000 })
      expect(await order(page)).toEqual(['p4', 'p3', 'p2'])
      expect(await scrollY(page), 'a body drag does not scroll the page').toBe(0)
      const tap = await bodyOf(page, 'p3')
      await page.touchscreen.tap(tap.x, tap.y)
      await page.waitForFunction(() => __editor.selection.length > 0, undefined, { timeout: 5000 })
      expect(await page.evaluate(() => __editor.selection)).toEqual(['p3'])
      expect(new Set(await page.evaluate(() => (window as any).__pointerTypes))).toEqual(new Set(['touch']))
    } finally {
      await page.close()
    }
  })

  it('a swipe that starts outside the gesture area, in the gap between two plots, still scrolls the page', async () => {
    const page = await touchEditor(bundle)
    try {
      await top(page)
      // Plots, guides and text are gesture areas (titles and notes are draggable); the gap between A and B is not.
      const gap = await page.evaluate(() => {
        const gd = document.querySelector('.jsp-plot') as any, s = gd._fullLayout._size, g = gd.getBoundingClientRect()
        const [a, b] = ['p2', 'p3'].map(id => gd.layout.meta.compose.panels.find((p: any) => p.id === id).rect)
        return { x: g.left + s.l + ((a.x1 + b.x0) / 2) * s.w, y: g.top + s.t + (1 - (a.y0 + a.y1) / 2) * s.h }
      })
      await touchDrag(page, gap, { x: gap.x, y: gap.y - 200 }, { steps: 12 })
      await page.waitForFunction(() => window.scrollY > 0, undefined, { timeout: 5000 })
      expect(await order(page)).toEqual(['p2', 'p3', 'p4'])
    } finally {
      await page.close()
    }
  })

  it('a cancelled touch drag swaps nothing and leaves no preview', async () => {
    const page = await touchEditor(bundle)
    try {
      const before = await page.evaluate(() => JSON.stringify(__editor.recipe))
      await touchDrag(page, await bodyOf(page, 'p2'), await bodyOf(page, 'p4'), { cancel: true })
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
      expect(await page.evaluate(() => JSON.stringify(__editor.recipe))).toBe(before)
      expect(await page.locator('.jsp-preview').count()).toBe(0)
    } finally {
      await page.close()
    }
  })
})
