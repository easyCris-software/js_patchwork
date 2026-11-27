// Touch on the editor (editor usability, Task 5): a touch-capable page and the browser's own touch dispatch (CDP
// Input.dispatchTouchEvent), not mouse events relabelled as touch. Both bundles.
import type { Page } from 'playwright-core'
import { describe, expect, it } from 'vitest'
import { bodyOf } from './checks/body'
import { installEditorProbes } from './editor-probes'
import { served, useBrowser } from './serve'

useBrowser()

async function touchEditor(bundle: string): Promise<Page> {
  const page = await served.browser!.newPage({ viewport: { width: 1000, height: 800 }, hasTouch: true })
  await installEditorProbes(page)
  await page.goto(`${served.base}/examples/editor/index.html?plotly=${bundle}&recipe=default`)
  await page.waitForFunction(() => window.__ready || window.__editorError, undefined, { timeout: 20000 })
  expect(await page.evaluate(() => window.__editorError ?? null)).toBeNull()
  return page
}
/** One finger from `from` to `to` in `steps` moves, through the browser's touch pipeline. */
async function touchDrag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, steps = 10) {
  const cdp = await page.context().newCDPSession(page)
  const at = (i: number) => ({ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] })
  for (let i = 1; i <= steps; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [at(i)] })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
}
const order = (page: Page) => page.evaluate(() => (window as any).__api.allPanels(__editor.recipe).map((p: any) => p.id) as string[])

describe.each(['plotly2', 'plotly4'])('touch in the editor with %s', bundle => {
  it('a finger drag on a plot body swaps it, and a tap selects a plot', async () => {
    const page = await touchEditor(bundle)
    try {
      const renders = await page.evaluate(() => window.__renderCount)
      await touchDrag(page, await bodyOf(page, 'p2'), await bodyOf(page, 'p4'))
      await page.waitForFunction(n => window.__renderCount > n, renders, { timeout: 10000 })
      expect(await order(page)).toEqual(['p4', 'p3', 'p2'])
      const tap = await bodyOf(page, 'p3')
      await page.touchscreen.tap(tap.x, tap.y)
      await page.waitForFunction(() => __editor.selection.length > 0, undefined, { timeout: 5000 })
      expect(await page.evaluate(() => __editor.selection)).toEqual(['p3'])
    } finally {
      await page.close()
    }
  })
})
