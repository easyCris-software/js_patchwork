import { describe, expect, it } from 'vitest'
import {
  activateAddButton, dragHandle, existingPanelIds, readChildSource, readLastAddEvent, showVacancyFixture, useBrowser, withEditor,
} from './serve'

useBrowser()

const handle = (id: string) => `.jsp-card[data-slot-id="${id}"] .jsp-handle`
const rootIds = () => window.__editor.recipe.root.children.map((c: { id: string }) => c.id) as string[]

describe.each(['plotly2', 'plotly4'])('editor cards with %s', bundle => {
  it('keeps cards on their plots after a resize and a legend-widened margin', () => withEditor(bundle, async page => {
    const check = () => page.evaluate(() => Array.from(document.querySelectorAll('.jsp-card[data-slot-id^="p"]')).map(card => {
      const gd = document.querySelector('.jsp-plot') as any, id = card.getAttribute('data-slot-id')!
      const panel = gd.layout.meta.compose.panels.find((p: any) => p.id === id), xa = gd._fullLayout[`xaxis${panel.axes.x[0].slice(1)}`]
      const r = card.getBoundingClientRect(), g = gd.getBoundingClientRect()
      return Math.abs(r.left - g.left - xa._offset) + Math.abs(r.width - xa._length)
    }))
    const first = await check()
    expect(first).toHaveLength(3)
    for (const d of first) expect(d).toBeLessThan(1)
    await page.evaluate(() => { (document.getElementById('editor') as HTMLElement).style.width = '700px' })
    await page.waitForFunction(() => window.__lastRender?.width === 700)
    for (const d of await check()) expect(d).toBeLessThan(1)
  }))

  it('selects with a click, adds with shift, and marks the first as reference', () => withEditor(bundle, async page => {
    await page.evaluate(() => { (window as any).__selections = []; window.__editor.on('selection', (e: { ids: string[] }) => (window as any).__selections.push(e.ids)) })
    await page.locator(handle('p3')).click()
    await page.locator(handle('p2')).click({ modifiers: ['Shift'] })
    expect(await page.evaluate(() => (window as any).__selections)).toEqual([['p3'], ['p3', 'p2']])
    expect(await page.evaluate(() => window.__editor.selection)).toEqual(['p3', 'p2'])
    expect(await page.locator('.jsp-card.jsp-reference').getAttribute('data-slot-id')).toBe('p3')
    expect(await page.locator('.jsp-card.jsp-selected').count()).toBe(2)
    expect(await page.locator(handle('p3')).getAttribute('aria-label')).toBe('Panel B: select or move')
    expect(await page.locator(handle('p2')).getAttribute('aria-label')).toBe('Panel A, Treatment response: select or move')
  }))

  it('swaps B onto A with a drag: tags stay by position, colours and settings do not change, nothing renders mid-drag', () =>
    withEditor(bundle, async page => {
      const before = await page.evaluate(() => ({ colors: __renderedTraceColorsByUid(), calls: __reactCalls }))
      await dragHandle(page, 'p3', 'p2', { steps: 12, assertBetweenSteps: async () => expect(await page.evaluate(() => __reactCalls)).toBe(before.calls) })
      const after = await page.evaluate(() => ({ colors: __renderedTraceColorsByUid(), calls: __reactCalls, tagOn: __tagOwner('A') }))
      expect(Object.keys(before.colors).length).toBeGreaterThanOrEqual(2)
      expect(new Set(Object.values(before.colors)).size).toBeGreaterThanOrEqual(2)
      expect(after.colors).toEqual(before.colors); expect(after.calls).toBe(before.calls + 1); expect(after.tagOn).toBe('p3')
      expect(await page.evaluate(rootIds)).toEqual(['p3', 'p2', 'p4'])
    }))

  it('cancels a drag with Escape', () => withEditor(bundle, async page => {
    const before = await page.evaluate(() => ({ recipe: JSON.stringify(window.__editor.recipe), calls: __reactCalls }))
    const box = (await page.locator(handle('p3')).boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x - 60, box.y + 80, { steps: 5 })
    expect(await page.locator('.jsp-preview').count()).toBe(1)
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await page.waitForTimeout(300)
    const after = await page.evaluate(() => ({ recipe: JSON.stringify(window.__editor.recipe), calls: __reactCalls }))
    expect(after).toEqual(before)
    expect(await page.locator('.jsp-preview').count()).toBe(0)
  }))

  it('selects with Enter and swaps with Alt+Arrow from the keyboard', () => withEditor(bundle, async page => {
    await page.locator(handle('p2')).focus()
    await page.keyboard.press('Enter')
    expect(await page.evaluate(() => window.__editor.selection)).toEqual(['p2'])
    const renders = await page.evaluate(() => window.__renderCount)
    await page.keyboard.press('Alt+ArrowRight')
    await page.waitForFunction(n => window.__renderCount > n, renders)
    expect(await page.evaluate(rootIds)).toEqual(['p3', 'p2', 'p4'])
    expect(await page.evaluate(() => document.activeElement?.closest('.jsp-card')?.getAttribute('data-slot-id'))).toBe('p2')
  }))

  it('zooms when dragging inside a plotting area and never moves a card', () => withEditor(bundle, async page => {
    const slots = () => page.evaluate(() => JSON.stringify(window.__editor.figure.layout.meta.compose.slots))
    const before = await slots()
    const card = (await page.locator('.jsp-card[data-slot-id="p2"]').boundingBox())!
    const renders = await page.evaluate(() => window.__renderCount)
    await page.mouse.move(card.x + card.width * 0.2, card.y + card.height * 0.3)
    await page.mouse.down()
    await page.mouse.move(card.x + card.width * 0.7, card.y + card.height * 0.7, { steps: 8 })
    await page.mouse.up()
    await page.waitForFunction(n => window.__renderCount > n, renders)
    const range = await page.evaluate(() => window.__api.findPanel(window.__editor.recipe, 'p2').axes?.x?.range)
    expect(Array.isArray(range)).toBe(true)
    expect(await slots()).toBe(before)
  }))

  it.each(['empty-root', 'vacant-B', 'empty-nested-group'] as const)('adds at the displayed destination: %s', which =>
    withEditor(bundle, async page => {
      const { into, at, panelIdsBefore } = await showVacancyFixture(page, which)
      await activateAddButton(page, which, which === 'empty-nested-group' ? 'keyboard' : 'pointer')
      expect(await readLastAddEvent(page)).toEqual({ into, at })
      expect(await readChildSource(page, into, at)).toBe('new')
      expect(await existingPanelIds(page)).toEqual(expect.arrayContaining(panelIdsBefore))
    }))
})
