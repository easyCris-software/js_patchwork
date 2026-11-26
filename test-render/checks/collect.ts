import type { Page } from 'playwright-core'
import { expect } from 'vitest'
import { afterRender } from '../serve'
import { command } from './helpers'

/**
 * Collect axes acts on the lowest group holding the selection (the root with none), is one undo step, skips a no-op,
 * and answers not-ready while a render is pending (axis-collection plan, Task 10).
 */
export async function editorCollectCommand(page: Page) {
  const before = await page.evaluate(() => JSON.stringify(__editor.figure))
  const on = await command(page, [], 'Collect axes')
  expect(on).toEqual({ ok: true, warnings: [] })
  expect(await page.evaluate(() => __editor.recipe.root.layout.axes)).toBe('collect')
  expect(await page.evaluate(() => __editor.figure.layout.meta.compose.collectedAxes.length)).toBeGreaterThan(0)
  expect(await page.evaluate(() => __editor.collectAxes('collect'))).toEqual({ ok: true, warnings: [] }) // a no-op
  // One undo restores the figure exactly, so the no-op added no step (Review Focus 4).
  await afterRender(page, () => page.evaluate(() => __editor.undo()))
  expect(await page.evaluate(() => JSON.stringify(__editor.figure))).toBe(before)
  expect(await page.evaluate(() => __editor.canUndo)).toBe(false)
  // While a render is held, the command waits for the plot to show the latest change.
  const held = await page.evaluate(() => {
    const gate = (window as any).__holdNextRender()
    ;(window as any).__gate = gate
    __editor.apply((r: any) => __api.setFigureText(r, { title: 'Held' }), 'title')
    return gate.started.then(() => __editor.collectAxes('collect'))
  })
  expect(held).toMatchObject({ ok: false, code: 'not-ready' })
  expect(await page.evaluate(() => __editor.recipe.root.layout.axes)).toBeUndefined()
  await afterRender(page, () => page.evaluate(() => (window as any).__gate.release()))
  expect(await page.evaluate(() => __editor.collectAxes('collect'))).toEqual({ ok: true, warnings: [] })
}
