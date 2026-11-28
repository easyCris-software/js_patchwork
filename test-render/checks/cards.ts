import type { Page } from 'playwright-core'
import { expect } from 'vitest'
import {
  activateAddButton, afterRender, dragHandle, existingPanelIds, readChildSource, readLastAddEvent, showVacancyFixture,
} from '../serve'
import { explore, freshEditor, handle, rootIds } from './helpers'

/**
 * Grips select and Shift adds; Escape anywhere on the page deselects, after a drag or add-text mode has taken its own
 * Escape, never one typed in a field or already handled, and in every editor on the page.
 */
export async function editorSelect(page: Page) {
  await page.evaluate(() => { (window as any).__selections = []; window.__editor.on('selection', (e: { ids: string[] }) => (window as any).__selections.push(e.ids)) })
  await page.locator(handle('p3')).click()
  await page.locator(handle('p2')).click({ modifiers: ['Shift'] })
  expect(await page.evaluate(() => (window as any).__selections)).toEqual([['p3'], ['p3', 'p2']])
  expect(await page.evaluate(() => window.__editor.selection)).toEqual(['p3', 'p2'])
  expect(await page.locator('.jsp-card.jsp-reference').getAttribute('data-slot-id')).toBe('p3')
  expect(await page.locator('.jsp-card.jsp-selected').count()).toBe(2)
  expect(await page.locator(handle('p3')).getAttribute('aria-label')).toBe(GRIP_HELP('Panel B'))
  expect(await page.locator(handle('p2')).getAttribute('aria-label')).toBe(GRIP_HELP('Panel A, Treatment response'))

  // Escape clears the whole selection from wherever focus is, even a toolbar button outside the editor.
  const selected = () => page.evaluate(() => window.__editor.selection)
  await page.keyboard.press('Escape')
  expect(await selected(), 'Escape deselects').toEqual([])
  expect(await page.evaluate(() => (window as any).__selections.at(-1)), 'and says so').toEqual([])
  expect(await page.locator('.jsp-card.jsp-selected').count()).toBe(0)
  await page.locator(handle('p3')).click()
  await page.getByRole('button', { name: 'Save', exact: true }).focus()
  await page.keyboard.press('Escape')
  expect(await selected(), 'Escape from the toolbar').toEqual([])
  // A drag under way takes the first Escape; the next one deselects.
  await page.locator(handle('p3')).click()
  const box = (await page.locator(handle('p3')).boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x - 60, box.y + 80, { steps: 5 })
  expect(await page.locator('.jsp-preview').count()).toBe(1)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  expect(await page.locator('.jsp-preview').count(), 'Escape cancels the drag').toBe(0)
  expect(await selected(), 'and keeps the selection').toEqual(['p3'])
  await page.keyboard.press('Escape')
  expect(await selected(), 'the next Escape deselects').toEqual([])
  // Escape typed in a text field, or one another handler already used, keeps the selection.
  await page.locator(handle('p3')).click()
  await page.evaluate(() => {
    const field = document.createElement('input')
    field.id = 'jsp-check-field'
    const used = document.createElement('button')
    used.id = 'jsp-check-used'
    used.addEventListener('keydown', e => { if (e.key === 'Escape') e.preventDefault() })
    document.body.append(field, used)
  })
  await page.locator('#jsp-check-field').focus()
  await page.keyboard.press('Escape')
  expect(await selected(), 'Escape in a text field').toEqual(['p3'])
  await page.locator('#jsp-check-used').focus()
  await page.keyboard.press('Escape')
  expect(await selected(), 'an Escape another handler used').toEqual(['p3'])
  await page.evaluate(() => { document.getElementById('jsp-check-field')?.remove(); document.getElementById('jsp-check-used')?.remove() })
  // Add-text mode takes the first Escape and keeps the selection.
  await page.evaluate(() => window.__editor.startText())
  expect(await page.locator('.jsp-text-mode').count()).toBe(1)
  await page.keyboard.press('Escape')
  expect(await page.locator('.jsp-text-mode').count(), 'Escape leaves add-text mode').toBe(0)
  expect(await selected(), 'and keeps the selection').toEqual(['p3'])
  // With two editors on the page, one Escape clears both selections: an editor's own Escape is not another handler's.
  const both = () => page.evaluate(() => [window.__editor.selection, (window as any).__second.selection])
  await page.evaluate(async () => {
    const w = window as any, host = document.createElement('div')
    host.id = 'jsp-check-second'
    host.style.cssText = 'width:400px;height:300px'
    document.body.append(host)
    w.__second = w.__createEditor(host, { plotly: w.Plotly, recipe: w.__api.createRecipe(['a']), sources: w.__sources })
    await new Promise<void>(done => { const off = w.__second.on('render', () => { off(); done() }) })
    w.__second.select([w.__second.recipe.root.children[0].id])
  })
  expect((await both()).map(ids => ids.length), 'a plot selected in each editor').toEqual([1, 1])
  await page.keyboard.press('Escape')
  expect(await both(), 'one Escape clears every editor').toEqual([[], []])
  // With nothing selected, Escape says nothing and is left unhandled for the page.
  const events = await page.evaluate(() => (window as any).__selections.length)
  await page.evaluate(() => {
    const w = window as any
    w.__escapes = []
    window.addEventListener('keydown', e => { if (e.key === 'Escape') w.__escapes.push(e.defaultPrevented) })
  })
  await page.keyboard.press('Escape')
  expect(await page.evaluate(() => [(window as any).__selections.length, (window as any).__escapes]), 'no event, not handled').toEqual([events, [false]])
  // A destroyed editor stops listening: a selection it kept is never cleared on it (that would throw "destroyed").
  await page.evaluate(() => {
    const w = window as any
    w.__second.select([w.__second.recipe.root.children[0].id])
    w.__second.destroy()
    document.getElementById('jsp-check-second')?.remove()
  })
  await page.keyboard.press('Escape')
  expect(await page.evaluate(() => (window as any).__escapes), 'nothing handled it').toEqual([false, false])
}
/** Every grip's box, and every drawn legend, legend scrollbar and colour bar box: what a grip must never cover (M2 gate). */
const gripsAndGuides = (page: Page) => page.evaluate(() => {
  const rect = (e: Element) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } }
  const guides = Array.from(document.querySelectorAll('.jsp-plot .infolayer .legend .bg, .jsp-plot .infolayer .legend .scrollbar, .jsp-plot .infolayer .colorbar .cbbg, .jsp-plot .infolayer .colorbar .cbfills'))
  return { grips: Array.from(document.querySelectorAll('.jsp-handle')).map(rect), guides: guides.map(rect).filter(r => r.width > 0 && r.height > 0) }
})
const overlaps = (a: { x: number; y: number; width: number; height: number }, b: typeof a) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
async function expectGripsClearOfGuides(page: Page) {
  const { grips, guides } = await gripsAndGuides(page)
  expect(grips.length).toBeGreaterThan(0)
  expect(guides.length, 'the preset draws guides').toBeGreaterThan(0)
  for (const [i, g] of grips.entries()) for (const [j, o] of guides.entries()) expect(overlaps(g, o), `grip ${i} clear of guide ${j}`).toBe(false)
}
/** Grips never cover a legend, its scrollbar or a colour bar (M2 gate; recipes 'scrolling' and 'bars'). */
export async function editorGripClearOfGuides(page: Page) {
  await expectGripsClearOfGuides(page)
}

/** A grip's name and tooltip: what the panel is, and how to select, deselect and move it (Task 6). */
const GRIP_HELP = (name: string) => `${name}: click or press Enter to select, Escape to deselect; drag or press Alt+Arrow to move`

/**
 * Grips are visible without hovering, name how to select and move, show a focus ring, and in a cramped row stay
 * clear of each other and of the panel titles (Task 6).
 */
export async function editorGripVisible(page: Page) {
  await page.mouse.move(2, 2) // nowhere near a plot
  const grips = await page.locator('.jsp-handle').evaluateAll(hs => hs.map(h => ({ opacity: Number(getComputedStyle(h).opacity), label: h.getAttribute('aria-label'), title: h.getAttribute('title') })))
  expect(grips.length).toBe(3)
  for (const g of grips) {
    expect(g.opacity, `${g.label} is visible at rest`).toBeGreaterThanOrEqual(0.5)
    expect(g.title, 'the tooltip says what the name says').toBe(g.label)
    expect(g.label).toMatch(/: click or press Enter to select, Escape to deselect; drag or press Alt\+Arrow to move$/)
  }
  await expectGripsClearOfGuides(page)
  await page.keyboard.press('Shift') // keyboard modality, so focus shows its ring
  await page.locator(handle('p2')).focus()
  expect(await page.locator(handle('p2')).evaluate(h => getComputedStyle(h).outlineStyle)).not.toBe('none')
  // A cramped row of five: grips overlap neither each other nor any panel title.
  await afterRender(page, () => page.evaluate(() => __editor.setRecipe(__api.createRecipe(['a', 'b', 'c', 'a', 'b'], { nrow: 1 }))))
  const boxes = await page.evaluate(() => {
    const rect = (e: Element) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } }
    const gd = document.querySelector('.jsp-plot') as any, owners = gd.layout.meta.compose.annotations
    const titles = Array.from(gd.querySelectorAll('.infolayer .annotation') as NodeListOf<Element>).filter((_, i) => owners[i]?.kind === 'panel-title').map(rect)
    return { grips: Array.from(document.querySelectorAll('.jsp-handle')).map(rect), titles }
  })
  const overlap = (a: { x: number; y: number; width: number; height: number }, b: typeof a) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
  expect(boxes.grips.length).toBe(5)
  for (const [i, g] of boxes.grips.entries()) {
    for (const t of boxes.titles) expect(overlap(g, t), `grip ${i} clear of the titles`).toBe(false)
    for (const [j, o] of boxes.grips.entries()) if (j !== i) expect(overlap(g, o), `grips ${i} and ${j} apart`).toBe(false)
  }
}

/** Escape cancels a drag; then B dragged onto A swaps them: tags stay by position, colours and settings do not change, nothing renders mid-drag. */
export async function editorSwapDrag(page: Page) {
  const unchanged = await page.evaluate(() => ({ recipe: JSON.stringify(window.__editor.recipe), calls: __reactCalls }))
  const box = (await page.locator(handle('p3')).boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x - 60, box.y + 80, { steps: 5 })
  expect(await page.locator('.jsp-preview').count()).toBe(1)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await page.waitForTimeout(300)
  expect(await page.evaluate(() => ({ recipe: JSON.stringify(window.__editor.recipe), calls: __reactCalls }))).toEqual(unchanged)
  expect(await page.locator('.jsp-preview').count()).toBe(0)

  const before = await page.evaluate(() => ({ colors: __renderedTraceColorsByUid(), calls: __reactCalls }))
  await dragHandle(page, 'p3', 'p2', { steps: 12, assertBetweenSteps: async () => expect(await page.evaluate(() => __reactCalls)).toBe(before.calls) })
  const after = await page.evaluate(() => ({ colors: __renderedTraceColorsByUid(), calls: __reactCalls, tagOn: __tagOwner('A') }))
  expect(Object.keys(before.colors).length).toBeGreaterThanOrEqual(2)
  expect(new Set(Object.values(before.colors)).size).toBeGreaterThanOrEqual(2)
  expect(after.colors).toEqual(before.colors); expect(after.calls).toBe(before.calls + 1); expect(after.tagOn).toBe('p3')
  expect(await page.evaluate(rootIds)).toEqual(['p3', 'p2', 'p4'])
}

export async function editorSwapKeyboard(page: Page) {
  await page.locator(handle('p2')).focus()
  await page.keyboard.press('Enter')
  expect(await page.evaluate(() => window.__editor.selection)).toEqual(['p2'])
  const renders = await page.evaluate(() => window.__renderCount)
  await page.keyboard.press('Alt+ArrowRight')
  await page.waitForFunction(n => window.__renderCount > n, renders)
  expect(await page.evaluate(rootIds)).toEqual(['p3', 'p2', 'p4'])
  expect(await page.evaluate(() => document.activeElement?.closest('.jsp-card')?.getAttribute('data-slot-id'))).toBe('p2')
}

/** "Add a plot here" in an empty figure, a vacant design area and an empty nested group adds at the displayed destination. */
export async function editorAddAction(page: Page) {
  for (const [i, which] of (['empty-root', 'vacant-B', 'empty-nested-group'] as const).entries()) {
    if (i > 0) await freshEditor(page)
    const { into, at, panelIdsBefore } = await showVacancyFixture(page, which)
    await activateAddButton(page, which, which === 'empty-nested-group' ? 'keyboard' : 'pointer')
    expect(await readLastAddEvent(page), which).toEqual({ into, at })
    expect(await readChildSource(page, into, at), which).toBe('new')
    expect(await existingPanelIds(page), which).toEqual(expect.arrayContaining(panelIdsBefore))
    expect(await existingPanelIds(page), `${which}: one click adds one plot`).toHaveLength(panelIdsBefore.length + 1)
  }
}

/** Adding, replacing and removing panels through the editor redraws the cards; tags follow the new order. */
export async function editorAddRemoveReplace(page: Page) {
  const cards = () => page.evaluate(() => Array.from(document.querySelectorAll('.jsp-card[data-slot-id^="p"]')).map(c => c.getAttribute('data-slot-id')!).sort())
  expect(await cards()).toEqual(['p2', 'p3', 'p4'])
  const added = await afterRender(page, () => page.evaluate(() => {
    let id = ''
    __editor.apply((r: any) => { const out = __api.addPanel(r, 'a'); id = out.id; return out.recipe }, 'add')
    return id
  }))
  expect(await cards()).toEqual(['p2', 'p3', 'p4', added].sort())
  expect(await page.evaluate(() => __tagOwner('D'))).toBe(added)
  await afterRender(page, () => page.evaluate(() => __editor.apply((r: any) => __api.replaceSource(r, 'p3', 'c'), 'replace')))
  const shown = await page.evaluate(() => (document.querySelector('.jsp-plot') as any).data.filter((t: any) => String(t.uid).startsWith('p3_')).map((t: any) => t.name))
  expect(shown).toEqual(['L1', 'L2'])
  await afterRender(page, () => page.evaluate(() => __editor.apply((r: any) => __api.removePanel(r, 'p2'), 'remove')))
  expect(await cards()).toEqual(['p3', 'p4', added].sort())
  expect(await page.evaluate(() => __tagOwner('A'))).toBe('p3')
}

/**
 * Cards stay on their plots after a resize: each card is its panel's cell (its plot and its guide strip, guides
 * plan M1 and M2), and holds its plotting area.
 */
export async function editorCardsFollowResize(page: Page) {
  const check = () => page.evaluate(() => Array.from(document.querySelectorAll('.jsp-card[data-slot-id^="p"]')).map(card => {
    const gd = document.querySelector('.jsp-plot') as any, id = card.getAttribute('data-slot-id')!, size = gd._fullLayout._size
    const panel = gd.layout.meta.compose.panels.find((p: any) => p.id === id), xa = gd._fullLayout[`xaxis${panel.axes.x[0].slice(1)}`]
    const r = card.getBoundingClientRect(), g = gd.getBoundingClientRect()
    const ya = gd._fullLayout[`yaxis${panel.axes.y[0].slice(1)}`]
    const cell = { left: size.l + panel.cell.x0 * size.w, top: size.t + (1 - panel.cell.y1) * size.h, width: (panel.cell.x1 - panel.cell.x0) * size.w, height: (panel.cell.y1 - panel.cell.y0) * size.h }
    const outside = Math.max(0, r.left - g.left - xa._offset, g.left + xa._offset + xa._length - r.right, r.top - g.top - ya._offset, g.top + ya._offset + ya._length - r.bottom)
    return Math.max(Math.abs(r.left - g.left - cell.left), Math.abs(r.width - cell.width), Math.abs(r.top - g.top - cell.top), Math.abs(r.height - cell.height), outside)
  }))
  const first = await check()
  expect(first).toHaveLength(3)
  for (const d of first) expect(d).toBeLessThan(1)
  await page.evaluate(() => Object.assign(document.getElementById('editor')!.style, { width: '700px', height: '460px' }))
  await page.waitForFunction(() => window.__editor.figure.layout.width === 700 && window.__editor.figure.layout.height === 460 && (document.querySelector('.jsp-plot') as any).layout.height === 460)
  for (const d of await check()) expect(d).toBeLessThan(1)
}

/** In explore mode, dragging inside a plotting area zooms and saves the range; it never moves a card. */
export async function editorZoomInsidePlot(page: Page) {
  await explore(page)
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
}
