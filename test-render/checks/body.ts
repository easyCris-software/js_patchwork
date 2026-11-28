import type { Page } from 'playwright-core'
import { expect } from 'vitest'
import { afterRender, clickText, dragHandle } from '../serve'
import { explore, recipeJson, rootIds, typeInto } from './helpers'

/**
 * Arrange is the move tool (editor usability spec §2, Task 5): in Arrange a plot is dragged by its body to swap it,
 * reusing the grip's preview, highlight, swap and undo. Legends, titles, notes and controls keep their own gestures.
 */

type Point = { x: number; y: number }
/** Panel `id`'s plotting rectangle on the page, from the composed meta and Plotly's plotting area. */
export const panelRect = (page: Page, id: string) => page.evaluate(id => {
  const gd = document.querySelector('.jsp-plot') as any, s = gd._fullLayout._size, g = gd.getBoundingClientRect()
  const r = gd.layout.meta.compose.panels.find((p: any) => p.id === id).rect
  return { x: g.left + s.l + r.x0 * s.w, y: g.top + s.t + (1 - r.y1) * s.h, width: (r.x1 - r.x0) * s.w, height: (r.y1 - r.y0) * s.h }
}, id)
/** A point on panel `id`'s body: by default 40% across and 50% down its plotting area. */
export const bodyOf = async (page: Page, id: string, fx = 0.4, fy = 0.5): Promise<Point> => {
  const r = await panelRect(page, id)
  return { x: r.x + r.width * fx, y: r.y + r.height * fy }
}
/** A real mouse press at `from`, moves to `to` in steps, release; `during` runs halfway with the button down. */
export async function dragBody(page: Page, from: Point, to: Point, opts: { steps?: number; during?: () => Promise<void>; via?: Point; escape?: boolean } = {}) {
  const steps = opts.steps ?? 8
  await page.mouse.move(from.x, from.y); await page.mouse.down()
  const mid = opts.via ?? { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }
  await page.mouse.move(mid.x, mid.y, { steps })
  await opts.during?.()
  if (opts.escape) await page.keyboard.press('Escape')
  await page.mouse.move(to.x, to.y, { steps }); await page.mouse.up()
}
/** Every drawn axis range of panel `id` (read-only invariant). */
const rangesOf = (page: Page, id: string) => page.evaluate(id => {
  const gd = document.querySelector('.jsp-plot') as any, panel = gd.layout.meta.compose.panels.find((p: any) => p.id === id)
  return [...panel.axes.x, ...panel.axes.y].map((a: string) => gd._fullLayout[`${a[0]}axis${a.slice(1)}`].range.slice())
}, id)
const savedZooms = (page: Page) => page.evaluate(() =>
  (window as any).__api.allPanels(__editor.recipe).flatMap((p: any) => Object.values(p.axes ?? {}).filter((a: any) => a.range !== undefined)).length)
const panelOrder = (page: Page) => page.evaluate(() => (window as any).__api.allPanels(__editor.recipe).map((p: any) => p.id) as string[])
const selection = (page: Page) => page.evaluate(() => __editor.selection as string[])
/** Nothing is being dragged: no preview and no highlighted destination. */
const noDrag = async (page: Page) => {
  expect(await page.locator('.jsp-preview').count()).toBe(0)
  expect(await page.locator('.jsp-card.jsp-drop-target').count()).toBe(0)
}
/** Waits a render if one is pending, else returns: so a gesture that should change nothing can be checked. */
const settle = (page: Page) => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))

/** Records every warning the editor emits from now on as [code, message]. */
const recordTold = (page: Page) => page.evaluate(() => { (window as any).__told = []; __editor.on('warning', (w: any) => (window as any).__told.push([w.code, w.message])) })
const told = (page: Page) => page.evaluate(() => (window as any).__told as Array<[string, string]>)

/**
 * A plot drag a redraw cuts off says so, once, and swaps nothing, even when released on another plot (Task 7; opened
 * with `delay`).
 */
export async function editorDragInterrupted(page: Page) {
  await recordTold(page)
  const from = await bodyOf(page, 'p2'), to = await bodyOf(page, 'p4')
  await page.mouse.move(from.x, from.y); await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 8 })
  expect(await page.locator('.jsp-preview').count()).toBe(1)
  await afterRender(page, () => page.evaluate(() => __editor.apply((r: any) => __api.setPanelTitle(r, 'p3', 'Redrawn'), 'title')))
  const after = await recipeJson(page)
  expect(await page.locator('.jsp-preview').count(), 'the redraw ended the drag').toBe(0)
  await page.mouse.move(to.x + 5, to.y + 5); await page.mouse.up()
  await settle(page)
  expect(await recipeJson(page), 'no swap').toBe(after)
  expect(await told(page)).toEqual([['move-reverted', 'That move could not be saved; drag it again.']])
}

/**
 * A Plotly callback from a superseded render changes nothing and announces nothing: no edit, no extra render and no
 * warning (Task 7; opened with `delay`).
 */
export async function editorStaleCallbackIgnored(page: Page) {
  await recordTold(page)
  const calls = await page.evaluate(() => __reactCalls)
  const outcome = await page.evaluate(async () => {
    const gate = window.__armNextRender()
    __editor.apply((r: any) => __api.setPanelTitle(r, 'p2', 'Held'), 'title')
    await gate.started
    gate.oldRelayout({ 'legend2.x': 0.2, 'legend2.y': 0.2, 'annotations[0].x': 0.9 })
    const rendered = new Promise<void>(done => { const off = __editor.on('render', () => { off(); done() }) })
    gate.release(); await rendered
    return { title: __api.findPanel(__editor.recipe, 'p2').title, legend: __api.findPanel(__editor.recipe, 'p4').legend ?? null, canUndo: __editor.canUndo }
  })
  await settle(page)
  expect(outcome).toEqual({ title: 'Held', legend: null, canUndo: true })
  expect(await page.evaluate(() => __reactCalls), 'one render, for the title').toBe(calls + 1)
  expect(await told(page)).toEqual([])
}

/**
 * Unpainted space inside a plotting area is body too (M2 gate): Plotly's svg ignores the pointer there, so the press
 * lands on its container. A press in the empty corner of a pie's rectangle moves the pie (recipe 'pies').
 */
export async function editorBodyDragUnpainted(page: Page) {
  const corner = await bodyOf(page, 'p2', 0.03, 0.03)
  expect(await page.evaluate(({ x, y }) => !document.elementFromPoint(x, y)?.closest('.pielayer'), corner), 'the corner is empty').toBe(true)
  await afterRender(page, async () => dragBody(page, corner, await bodyOf(page, 'p3', 0.5, 0.5)))
  expect(await panelOrder(page)).toEqual(['p3', 'p2', 'p4'])
}

/**
 * A plot drag ends cleanly when the mode changes or the editor is destroyed under it: no preview, no highlight, no
 * swap and no error (M2 gate). In Explore a grip drag a redraw cuts off still says so.
 */
export async function editorBodyDragCleanup(page: Page) {
  const recipe = await recipeJson(page)
  await dragBody(page, await bodyOf(page, 'p2'), await bodyOf(page, 'p4'), {
    during: async () => {
      expect(await page.locator('.jsp-preview').count()).toBe(1)
      await afterRender(page, () => page.evaluate(() => __editor.setMode('explore')))
      await noDrag(page)
    },
  })
  await settle(page)
  expect(await recipeJson(page), 'a mode change mid-drag swaps nothing').toBe(recipe)
  // Explore: a moved grip drag cut by a redraw raises move-reverted.
  await recordTold(page)
  const grip = (await page.locator('.jsp-card[data-slot-id="p2"] .jsp-handle').boundingBox())!, to = await bodyOf(page, 'p4')
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2); await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 8 })
  await afterRender(page, () => page.evaluate(() => __editor.apply((r: any) => __api.setPanelTitle(r, 'p3', 'Redrawn'), 'title')))
  await page.mouse.up(); await settle(page)
  expect(await told(page)).toEqual([['move-reverted', 'That move could not be saved; drag it again.']])
  // Destroyed mid-drag: the drag's listeners and preview go with the editor.
  await afterRender(page, () => page.evaluate(() => __editor.setMode('arrange')))
  await dragBody(page, await bodyOf(page, 'p2'), await bodyOf(page, 'p4'), {
    during: async () => { await page.evaluate(() => __editor.destroy()); await noDrag(page) },
  })
  expect(await page.evaluate(() => document.querySelectorAll('.jsp-overlay, .jsp-moving, .jsp-arrange').length)).toBe(0)
}

/** A sunburst drags by its body too (M2 gate; recipe 'native': p4 is a sunburst). */
export async function editorBodyDragSunburst(page: Page) {
  const from = await bodyOf(page, 'p4', 0.5, 0.5)
  expect(await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('.sunburstlayer'), from), 'the press lands on the sunburst').toBe(true)
  await afterRender(page, async () => dragBody(page, from, await bodyOf(page, 'p2')))
  expect(await panelOrder(page)).toEqual(['p4', 'p3', 'p2'])
}

/** A drag from A's body onto C's swaps them in one undo step, with a preview, no redraw mid-drag and no zoom. */
export async function editorBodyDragSwap(page: Page) {
  const before = await page.evaluate(() => ({ calls: __reactCalls, recipe: JSON.stringify(__editor.recipe) }))
  const ranges = await rangesOf(page, 'p2')
  // The visible cue (M2 gate): a grab cursor over a plot's body while arranging, grabbing while moving.
  const cursorAt = (p: Point) => page.evaluate(({ x, y }) => getComputedStyle(document.elementFromPoint(x, y)!).cursor, p)
  const start = await bodyOf(page, 'p2')
  expect(await cursorAt(start)).toBe('grab')
  await afterRender(page, async () => dragBody(page, start, await bodyOf(page, 'p4'), {
    during: async () => {
      expect(await cursorAt(await bodyOf(page, 'p3')), 'grabbing while moving').toBe('grabbing')
      expect(await page.locator('.jsp-preview').count(), 'a preview follows the pointer').toBe(1)
      expect(await page.locator('.jsp-card.jsp-drop-target').count(), 'the plot under the pointer is highlighted').toBe(1)
      expect(await page.evaluate(() => __reactCalls), 'nothing redraws mid-drag').toBe(before.calls)
      expect(await rangesOf(page, 'p2'), 'nothing zooms mid-drag').toEqual(ranges)
    },
  }))
  expect(await page.evaluate(rootIds)).toEqual(['p4', 'p3', 'p2'])
  await noDrag(page)
  expect(await savedZooms(page)).toBe(0)
  await afterRender(page, () => page.evaluate(() => __editor.undo()))
  expect(await recipeJson(page), 'one undo step').toBe(before.recipe)
  await explore(page)
  expect(await cursorAt(await bodyOf(page, 'p2')), 'no grab cue in Explore').not.toBe('grab')
}

/**
 * A click on a plot's body selects it (Shift adds) and leaves focus on its handle, where Enter toggles it and Escape
 * deselects; after a drag only the drag's own click is swallowed.
 */
export async function editorBodyClickSelects(page: Page) {
  const click = async (id: string, modifiers: Array<'Shift'> = []) => {
    const at = await bodyOf(page, id)
    for (const m of modifiers) await page.keyboard.down(m)
    await page.mouse.click(at.x, at.y)
    for (const m of modifiers) await page.keyboard.up(m)
  }
  await click('p3')
  expect(await selection(page)).toEqual(['p3'])
  await click('p2', ['Shift'])
  expect(await selection(page)).toEqual(['p3', 'p2'])
  await afterRender(page, async () => dragBody(page, await bodyOf(page, 'p2'), await bodyOf(page, 'p4')))
  expect(await selection(page), 'a drag selects nothing').toEqual(['p3', 'p2'])
  await click('p4')
  expect(await selection(page), 'the next ordinary click still selects').toEqual(['p4'])
  // The click puts keyboard focus on the plot's handle, as a click on the handle does: Enter then toggles the plot out
  // and back in, and Escape clears the selection.
  expect(await page.evaluate(() => {
    const focused = document.activeElement
    return focused?.classList.contains('jsp-handle') ? focused.closest('.jsp-card')?.getAttribute('data-slot-id') : null
  }), 'focus is on the clicked plot\'s handle').toBe('p4')
  await page.keyboard.press('Enter')
  expect(await selection(page), 'Enter deselects a clicked plot').toEqual([])
  await page.keyboard.press('Enter')
  expect(await selection(page), 'and selects it again').toEqual(['p4'])
  await page.keyboard.press('Escape')
  expect(await selection(page), 'Escape deselects').toEqual([])
}

/** Gestures that must not swap: release outside, Escape, a crossing that comes back, a drop on itself, a gap, an axis margin. */
export async function editorBodyDragCancels(page: Page) {
  const before = await page.evaluate(() => ({ calls: __reactCalls, recipe: JSON.stringify(__editor.recipe) }))
  const unchanged = async (what: string) => {
    await settle(page)
    expect(await page.evaluate(() => ({ calls: __reactCalls, recipe: JSON.stringify(__editor.recipe) })), what).toEqual(before)
    await noDrag(page)
  }
  const toolbar = (await page.locator('#toolbar').boundingBox())!
  await dragBody(page, await bodyOf(page, 'p2'), { x: toolbar.x + toolbar.width / 2, y: toolbar.y + toolbar.height / 2 })
  await unchanged('released outside the figure')
  await dragBody(page, await bodyOf(page, 'p2'), await bodyOf(page, 'p4'), { escape: true })
  await unchanged('Escape cancels')
  await dragBody(page, await bodyOf(page, 'p2'), await bodyOf(page, 'p2', 0.5, 0.6), { via: await bodyOf(page, 'p4') })
  await unchanged('crossed C, came back, dropped on itself')
  // A press in the gap between A and B, or on A's x axis below its plot, starts no move.
  const a = await panelRect(page, 'p2'), b = await panelRect(page, 'p3')
  for (const [what, from] of [['a gap', { x: (a.x + a.width + b.x) / 2, y: a.y + a.height / 2 }], ['an axis margin', { x: a.x + a.width / 2, y: a.y + a.height + 12 }]] as const) {
    await dragBody(page, from, await bodyOf(page, 'p4'), {
      during: async () => expect(await page.locator('.jsp-preview').count(), `${what} starts no move`).toBe(0),
    })
    await unchanged(what)
  }
}

/** Legend drags, title editing and Explore's zoom keep working; none of them swaps a plot. */
export async function editorBodyDragSpares(page: Page) {
  const order = await panelOrder(page)
  const legend = (await page.locator('.jsp-plot .infolayer .legend .bg').first().boundingBox())!
  await afterRender(page, () => dragBody(page, { x: legend.x + 4, y: legend.y + 4 }, { x: legend.x - 80, y: legend.y + 60 }))
  expect(await page.evaluate(() => (window as any).__api.findPanel(__editor.recipe, 'p3').legend ?? null), 'the legend moved').not.toBeNull()
  expect(await panelOrder(page)).toEqual(order)
  await clickText(page, 'Treatment response', { panel: 'p2' })
  await typeInto(page, 'Dose response')
  expect(await page.evaluate(() => (window as any).__api.findPanel(__editor.recipe, 'p2').title)).toBe('Dose response')
  expect(await panelOrder(page)).toEqual(order)
  await explore(page)
  await afterRender(page, async () => dragBody(page, await bodyOf(page, 'p2', 0.25, 0.3), await bodyOf(page, 'p2', 0.65, 0.7)))
  expect(await savedZooms(page), 'Explore still zooms').toBeGreaterThan(0)
  expect(await panelOrder(page)).toEqual(order)
}

/** A pie is dragged by its slices: the swap happens, and no slice is hidden or selected (recipe 'pies'). */
export async function editorBodyDragPie(page: Page) {
  const state = () => page.evaluate(() => {
    const gd = document.querySelector('.jsp-plot') as any
    return { hidden: gd.layout.hiddenlabels ?? [], slices: JSON.stringify(__editor.recipe.sliceVisibility ?? null), selected: gd.data.some((t: any) => t.selectedpoints !== undefined) }
  })
  const before = await state()
  const from = await bodyOf(page, 'p2', 0.5, 0.5)
  expect(await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('.pielayer'), from), 'the press lands on a slice').toBe(true)
  await afterRender(page, async () => dragBody(page, from, await bodyOf(page, 'p3', 0.5, 0.5)))
  expect(await panelOrder(page)).toEqual(['p3', 'p2', 'p4'])
  expect(await state()).toEqual(before)
}

/** A body drag swaps plots in different nested groups (recipe 'nested': g2 [p3 p4], g5 [p6 p7]). */
export async function editorBodyDragNested(page: Page) {
  await afterRender(page, async () => dragBody(page, await bodyOf(page, 'p3'), await bodyOf(page, 'p6')))
  expect(await panelOrder(page)).toEqual(['p6', 'p4', 'p3', 'p7'])
}

/**
 * A WebGL plot drags by its body; a sankey keeps its own node drag and never swaps from its body, while its grip
 * still moves it (recipe 'native': p2 a scattergl plot, p3 a sankey).
 */
export async function editorBodyDragNative(page: Page) {
  // The sankey's own drag comes first: after a swap Plotly animates sankey nodes into place, and a node measured
  // mid-animation can still lie over the neighbouring plot.
  const order = await panelOrder(page)
  // The last node (Right) has room to move; Plotly moves it with the pointer and snaps it back into its column on release.
  const node = page.locator('.jsp-plot .sankey-node').last()
  const box = (await node.locator('.node-rect').boundingBox())!
  const transform = () => node.evaluate(n => n.getAttribute('transform'))
  const before = await transform()
  await dragBody(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 }, { x: box.x + box.width / 2, y: box.y + box.height / 2 - 60 }, {
    during: async () => {
      expect(await page.locator('.jsp-preview').count(), 'a sankey node drag starts no move').toBe(0)
      expect(await transform(), "the sankey's own drag moves the node").not.toBe(before)
    },
  })
  await settle(page)
  expect(await panelOrder(page)).toEqual(order)
  // The WebGL plot drags by its body; the sankey's grip still moves it.
  await afterRender(page, async () => dragBody(page, await bodyOf(page, 'p2'), await bodyOf(page, 'p3')))
  expect(await panelOrder(page)).toEqual(['p3', 'p2', 'p4'])
  await dragHandle(page, 'p3', 'p2')
  expect(await panelOrder(page)).toEqual(['p2', 'p3', 'p4'])
}
