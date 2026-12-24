// Touch on the editor (editor usability, Task 5 and the M2 gate): a touch-capable page shorter than the demo, so the
// page can scroll, and the browser's own touch dispatch (CDP Input.dispatchTouchEvent), not mouse events relabelled
// as touch. Both bundles.
import type { Page } from 'playwright-core'
import { describe, expect, it } from 'vitest'
import { bodyOf } from './checks/body'
import { boxNow, frames, highlighted, scrollBox } from './checks/edge'
import { installEditorProbes } from './editor-probes'
import { served, useBrowser } from './serve'

useBrowser()

/**
 * With `hover`, the page also has a mouse, as a laptop with a touch screen does: there Plotly answers a finger on a plot
 * by laying a cover over the whole page until the finger lifts. A touch-only page, the browser's default here, has none.
 */
async function touchEditor(bundle: string, hover = false): Promise<Page> {
  const page = await served.browser!.newPage({ viewport: { width: 1000, height: 500 }, hasTouch: true })
  if (hover) await page.addInitScript(() => {
    const real = window.matchMedia.bind(window)
    window.matchMedia = query => (/hover:\s*none/.test(query) ? Object.create(real(query), { matches: { value: false } }) : real(query))
  })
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
  if (opts.cancel) expect(await page.locator('.jsp-preview').count(), 'a drag actually started').toBe(1)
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

  it.each(['grip', 'body'])('a second finger on a %s cannot take over or cancel the drag', async target => {
    const page = await touchEditor(bundle, target === 'body')
    try {
      const cdp = await page.context().newCDPSession(page)
      const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: Array<Point & { id: number }>) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
      const between = (a: Point, b: Point, f: number) => ({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f })
      const a = await bodyOf(page, 'p2'), b = await bodyOf(page, 'p3')
      const grip = (await page.locator('.jsp-card[data-slot-id="p4"] .jsp-handle').boundingBox())!
      const c = target === 'body' ? await bodyOf(page, 'p4') : { x: grip.x + grip.width / 2, y: grip.y + grip.height / 2 }
      // Finger 1 drags A part of the way; finger 2 presses C; both move onto B.
      await page.evaluate(() => { const ups: number[] = (window as any).__ups = []; window.addEventListener('pointerup', e => ups.push(e.pointerId), true) })
      await touch('touchStart', [{ ...a, id: 1 }])
      for (let i = 1; i <= 4; i++) await touch('touchMove', [{ ...between(a, b, i / 10), id: 1 }])
      const one = between(a, b, 0.4)
      await touch('touchStart', [{ ...one, id: 1 }, { ...c, id: 2 }])
      expect(await page.locator('.dragcover').count(), 'the second finger did not start a Plotly drag').toBe(0)
      for (let i = 1; i <= 6; i++) await touch('touchMove', [{ ...between(one, b, i / 6), id: 1 }, { ...between(c, b, i / 6), id: 2 }])
      // Another pointer's cancellation leaves the drag alone.
      await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 9999, pointerType: 'touch' })))
      expect(await page.locator('.jsp-preview').count(), "another pointer's cancel").toBe(1)
      // Both lift on B: the drop is finger 1's, so A and B swap; C stays.
      const renders = await page.evaluate(() => window.__renderCount)
      await touch('touchEnd', [])
      await page.waitForFunction(n => window.__renderCount > n, renders, { timeout: 10000 })
      expect(await page.evaluate(() => (window as any).__ups.length), 'both fingers lifted').toBe(2)
      expect(await order(page), 'A and B swapped').toEqual(['p3', 'p2', 'p4'])
    } finally {
      await page.close()
    }
  })

  it.each([['a touch screen alone', false], ['a touch screen beside a mouse', true]])('on %s, a finger drops only on a plot in view, and held at the edge of a scrolling workspace brings one there', async (_what, hover) => {
    const page = await touchEditor(bundle, hover)
    try {
      await scrollBox(page)
      const start = await boxNow(page), from = await bodyOf(page, 'p2'), hidden = await bodyOf(page, 'p4')
      expect(hidden.x, 'C lies past the workspace').toBeGreaterThan(start.right)
      await touchDrag(page, from, hidden)
      await frames(page)
      expect(await order(page), 'a drop on a plot out of view').toEqual(['p2', 'p3', 'p4'])
      // Any cover blocks the drop, even one using the same class as Plotly.
      const b = await bodyOf(page, 'p3')
      for (const kind of ['', 'dragcover']) {
        await page.evaluate(({ at, kind }) => {
          const top = document.createElement('div')
          top.id = 'jsp-check-cover'
          top.className = kind
          top.style.cssText = `position:fixed;z-index:5;background:#ddd;width:80px;height:80px;left:${at.x - 40}px;top:${at.y - 40}px`
          document.body.append(top)
        }, { at: b, kind })
        await touchDrag(page, from, b)
        await frames(page)
        expect(await order(page), `a drop on a plot under ${kind === '' ? 'something' : 'an older cover'}`).toEqual(['p2', 'p3', 'p4'])
        await page.evaluate(() => document.getElementById('jsp-check-cover')!.remove())
      }
      // One finger to the right edge, held there; then onto C, which has come into view.
      const cdp = await page.context().newCDPSession(page)
      const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: Point) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [at] : [] })
      const edge = { x: start.right - 8, y: from.y }
      await touch('touchStart', from)
      for (let i = 1; i <= 6; i++) await touch('touchMove', { x: from.x + ((edge.x - from.x) * i) / 6, y: from.y })
      expect(await page.locator('.dragcover').count(), 'the editor owns a body drag even on hybrid screens').toBe(0)
      await page.waitForFunction(() => { const b = document.querySelector('#jsp-check-box')!; return b.scrollLeft + b.clientWidth >= b.scrollWidth - 1 }, undefined, { timeout: 8000 })
      const c = await bodyOf(page, 'p4')
      expect(c.x, 'C came into view').toBeLessThan(start.right)
      for (let i = 1; i <= 4; i++) await touch('touchMove', { x: edge.x + ((c.x - edge.x) * i) / 4, y: from.y })
      expect(await highlighted(page)).toBe('p4')
      const renders = await page.evaluate(() => window.__renderCount)
      await touch('touchEnd')
      await page.waitForFunction(n => window.__renderCount > n, renders, { timeout: 10000 })
      expect(await order(page)).toEqual(['p4', 'p3', 'p2'])
      expect((await boxNow(page)).page, 'the page stays').toEqual([0, 0])
    } finally {
      await page.close()
    }
  })

  it.each([false, true])('a cancelled touch drag leaves no swap, preview or page cover (hover %s)', async hover => {
    const page = await touchEditor(bundle, hover)
    try {
      const before = await page.evaluate(() => JSON.stringify(__editor.recipe))
      await touchDrag(page, await bodyOf(page, 'p2'), await bodyOf(page, 'p4'), { cancel: true })
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
      expect(await page.evaluate(() => JSON.stringify(__editor.recipe))).toBe(before)
      expect(await page.locator('.jsp-preview').count()).toBe(0)
      expect(await page.locator('body > .dragcover').count()).toBe(0)
    } finally {
      await page.close()
    }
  })
})
