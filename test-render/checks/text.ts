import type { Page } from 'playwright-core'
import { expect } from 'vitest'
import { afterRender, clickText, dragHandle } from '../serve'
import { addTextAt, cardBox, editorBox, exportSvg, plotBox, recordWarnings, saveAndReopen, textCentre, typeInto, warnings } from './helpers'

/** Labels B's secondary axis by clicking its placeholder; the source stays unchanged. */
export async function editorAxisTitle(page: Page) {
  await clickText(page, 'Click to enter Y axis title', { panel: 'p3', side: 'right' })
  await afterRender(page, async () => { await page.keyboard.type('Dose (mg)'); await page.keyboard.press('Enter') })
  expect(await page.evaluate(() => __api.findPanel(__editor.recipe, 'p3').axes.y2.title)).toBe('Dose (mg)')
  expect(await page.evaluate(() => JSON.stringify(__sources.b) === JSON.stringify(__pristine.b))).toBe(true)
}

/** A click inside a plot in add-text mode adds a note to that panel, in panel-local coordinates; clicking it edits it. */
export async function editorPanelNote(page: Page) {
  // Clicks at a point of the plotting area: since M2, p3's card also holds its legend strip.
  const b = await plotBox(page, 'p3')
  await addTextAt(page, b.x + b.width * 0.5, b.y + b.height * 0.4)
  const notes = await page.evaluate(() => __api.findPanel(__editor.recipe, 'p3').notes)
  expect(notes).toHaveLength(1); expect(notes[0].text).toBe('Text')
  expect(notes[0].x).toBeCloseTo(0.5, 1); expect(notes[0].y).toBeCloseTo(0.6, 1)
  await clickText(page, 'Text', { panel: 'p3' })
  await typeInto(page, 'Hello')
  expect(await page.evaluate(() => __api.findPanel(__editor.recipe, 'p3').notes[0].text)).toBe('Hello')
}

/** A click outside every plot in add-text mode adds a page note in paper coordinates; clicking it edits it. */
export async function editorPageNote(page: Page) {
  const host = await editorBox(page)
  await addTextAt(page, host.x + host.width - 12, host.y + host.height * 0.5)
  const notes = await page.evaluate(() => __editor.recipe.pageNotes)
  expect(notes).toHaveLength(1); expect(notes[0].x).toBeGreaterThan(1)
  await clickText(page, 'Text')
  await typeInto(page, 'Page note')
  expect(await page.evaluate(() => __editor.recipe.pageNotes[0].text)).toBe('Page note')
}

/** Clearing a note's text removes the note, on the page and in a panel. */
export async function editorNoteClearRemoves(page: Page) {
  const host = await editorBox(page)
  await addTextAt(page, host.x + host.width - 12, host.y + host.height * 0.5)
  await clickText(page, 'Text')
  await typeInto(page, '')
  expect(await page.evaluate(() => __editor.recipe.pageNotes)).toBeUndefined()
  const b = await cardBox(page, 'p3')
  await addTextAt(page, b.x + b.width * 0.5, b.y + b.height * 0.5)
  await clickText(page, 'Text', { panel: 'p3' })
  await typeInto(page, '')
  expect(await page.evaluate(() => __api.findPanel(__editor.recipe, 'p3').notes ?? [])).toEqual([])
  expect(await textCentre(page, 'Text')).toBeNull()
}

/** A panel note moves with its panel across a swap; the page note stays and A keeps its title. */
export async function editorNoteFollowsPanel(page: Page) {
  const b = await cardBox(page, 'p3'), host = await editorBox(page)
  await addTextAt(page, b.x + b.width * 0.5, b.y + b.height * 0.5)
  await addTextAt(page, host.x + 20, host.y + host.height - 12)
  // Drag the panel note to another spot inside B.
  const note = await page.evaluate(() => {
    const t = Array.from(document.querySelectorAll('.jsp-plot svg text')).find(e => e.textContent === 'Text' && (e.getBoundingClientRect().y < 600))!
    const r = t.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  })
  await afterRender(page, async () => {
    await page.mouse.move(note.x, note.y); await page.mouse.down()
    await page.mouse.move(note.x - 40, note.y + 30, { steps: 6 }); await page.mouse.up()
  })
  const before = await page.evaluate(() => {
    const f = __editor.figure, owners = f.layout.meta.compose.annotations
    const page = f.layout.annotations[owners.findIndex((o: any) => o.kind === 'page-note')]
    return { local: __api.findPanel(__editor.recipe, 'p3').notes[0], page: { x: page.x, y: page.y } }
  })
  expect(before.local.x).not.toBeCloseTo(0.5, 2)
  await dragHandle(page, 'p3', 'p4')
  const after = await page.evaluate(() => {
    const f = __editor.figure, owners = f.layout.meta.compose.annotations, meta = f.layout.meta.compose
    const note = f.layout.annotations[owners.findIndex((o: any) => o.kind === 'panel-note')]
    const page = f.layout.annotations[owners.findIndex((o: any) => o.kind === 'page-note')]
    const rect = meta.panels.find((p: any) => p.id === 'p3').rect
    return { note: { x: note.x, y: note.y }, rect, page: { x: page.x, y: page.y }, texts: f.layout.annotations.map((a: any) => a.text) }
  })
  expect(after.note.x).toBeCloseTo(after.rect.x0 + before.local.x * (after.rect.x1 - after.rect.x0), 9)
  expect(after.note.y).toBeCloseTo(after.rect.y0 + before.local.y * (after.rect.y1 - after.rect.y0), 9)
  expect(after.page).toEqual(before.page)
  expect(after.texts).toContain('Treatment response')
}

/** Clicking a panel title edits it; the source stays unchanged. */
export async function editorPanelTitleEdit(page: Page) {
  await clickText(page, 'Treatment response')
  await typeInto(page, 'Dose response')
  expect(await page.evaluate(() => __api.findPanel(__editor.recipe, 'p2').title)).toBe('Dose response')
  expect(await page.evaluate(() => JSON.stringify(__sources.a) === JSON.stringify(__pristine.a))).toBe(true)
}

/** No duplicate title or subtitle placeholders, and every figure text can be clicked to edit. */
export async function editorFigureTextEdit(page: Page) {
  await afterRender(page, () => page.evaluate(() => __editor.apply((r: any) => __api.setFigureText(r, { title: 'Fig', subtitle: 'Sub', caption: 'Cap' }), 'text')))
  const placeholders = await page.evaluate(() => Array.from(document.querySelectorAll('.jsp-plot svg text')).map(t => t.textContent ?? '').filter(t => /Click to enter Plot (title|subtitle)/.test(t)))
  expect(placeholders).toEqual([])
  // Nothing visible stands in for the hidden placeholder: every drawn text has a real character.
  const drawn = await page.evaluate(() => Array.from(document.querySelectorAll('.jsp-plot svg text')).map(t => t.textContent ?? ''))
  expect(drawn.filter(t => t !== '' && t.replace(/​/g, '') === '')).toHaveLength(1)
  expect(drawn.some(t => /200b/.test(t))).toBe(false)
  for (const [text, next] of [['Fig', 'Fig 2'], ['Sub', 'Sub 2'], ['Cap', 'Cap 2']] as const) {
    await clickText(page, text)
    await typeInto(page, next)
  }
  expect(await page.evaluate(() => __editor.recipe.annotation)).toEqual({ tagLevels: 'A', title: 'Fig 2', subtitle: 'Sub 2', caption: 'Cap 2' })
}

/** A dragged subtitle or caption snaps back and changes nothing (a panel title moves: editorTitleMove). */
export async function editorLayoutTextSnapsBack(page: Page) {
  await afterRender(page, () => page.evaluate(() => __editor.apply((r: any) => __api.setFigureText(r, { subtitle: 'Sub', caption: 'Cap' }), 'setup')))
  const recipe = await page.evaluate(() => JSON.stringify(__editor.recipe))
  for (const text of ['Sub', 'Cap']) {
    const at = (await textCentre(page, text))!
    await afterRender(page, async () => {
      await page.mouse.move(at.x, at.y); await page.mouse.down()
      await page.mouse.move(at.x + 60, at.y + 50, { steps: 6 }); await page.mouse.up()
    })
    const snapped = (await textCentre(page, text))!
    expect(Math.abs(snapped.x - at.x) + Math.abs(snapped.y - at.y), text).toBeLessThan(2)
    expect(await page.evaluate(() => JSON.stringify(__editor.recipe))).toBe(recipe)
  }
}

type Box = { x: number; y: number; width: number; height: number }
/** The drawn box of the SVG text reading `text`, in page px. */
const textBox = (page: Page, text: string) => page.evaluate(text => {
  const t = Array.from(document.querySelectorAll('.jsp-plot svg text')).find(e => e.textContent === text)
  if (!t) return null
  const r = t.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }
}, text)
/** Panel `id`'s stored title position, and where compose drew its anchor, relative to its plotting area. */
const titleState = (page: Page, id: string) => page.evaluate(id => {
  const f = __editor.figure, meta = f.layout.meta.compose
  const i = meta.annotations.findIndex((o: any) => o.kind === 'panel-title' && o.panel === id)
  const a = f.layout.annotations[i], rect = meta.panels.find((p: any) => p.id === id).rect
  return { stored: __api.findPanel(__editor.recipe, id).titlePosition as { x: number; y: number } | undefined, drawn: { x: (a.x - rect.x0) / (rect.x1 - rect.x0), y: (a.y - rect.y0) / (rect.y1 - rect.y0) } }
}, id)
const nearBox = (actual: Box | null, expected: { x: number; y: number }, what: string, px = 2) => {
  expect(actual, what).not.toBeNull()
  expect(Math.abs(actual!.x - expected.x), `${what} x`).toBeLessThanOrEqual(px)
  expect(Math.abs(actual!.y - expected.y), `${what} y`).toBeLessThanOrEqual(px)
}
/** Where a stored anchor lands on screen in a plotting area, in page px. */
const anchorIn = (plot: Box, at: { x: number; y: number }) => ({ x: plot.x + at.x * plot.width, y: plot.y + (1 - at.y) * plot.height })

/**
 * A title dropped outside its plot's area (its cell: the plot and its guide strip) lands at the nearest edge and the
 * status line says so (M4 gate). A top-row title sits on its cell's top already, so a drag straight up snaps back.
 */
export async function editorTitleKeptInside(page: Page) {
  const KEPT = "A panel title stays within its plot's area."
  const t0 = (await textBox(page, 'Treatment response'))!, plot0 = await plotBox(page, 'p2')
  const corner = anchorIn(plot0, { x: 0, y: 1 }), offset = { x: t0.x - corner.x, bottom: t0.y + t0.height - corner.y }
  const c = { x: t0.x + t0.width / 2, y: t0.y + t0.height / 2 }
  const drop = async (to: { x: number; y: number }) => afterRender(page, async () => {
    await page.mouse.move(c.x, c.y); await page.mouse.down()
    await page.mouse.move(to.x, to.y, { steps: 8 }); await page.mouse.up()
  })
  // A sideways move that drifts a pixel up past the top edge is simply stored, with no message (final review).
  await drop({ x: c.x + 80, y: c.y - 1 })
  nearBox(await textBox(page, 'Treatment response'), { x: t0.x + 80, y: t0.y }, 'a sideways move with a pixel of drift')
  expect(await page.getByRole('status').textContent(), 'no message for a pixel').not.toContain(KEPT)
  expect((await titleState(page, 'p2')).stored?.y).toBeCloseTo(1, 9)
  await afterRender(page, () => page.getByRole('button', { name: 'Undo', exact: true }).click())
  nearBox(await textBox(page, 'Treatment response'), t0, 'back at its corner after Undo')
  await drop({ x: c.x, y: c.y - 40 })
  nearBox(await textBox(page, 'Treatment response'), t0, 'a drag straight up snaps back')
  expect((await titleState(page, 'p2')).stored).toBeUndefined()
  expect(await page.getByRole('status').textContent()).toContain(KEPT)

  // Far down and right, over the next plot and below the figure: the anchor lands on the bottom-right corner of A's
  // cell (its card).
  await drop({ x: c.x + 600, y: c.y + 620 })
  const card = await cardBox(page, 'p2'), t1 = (await textBox(page, 'Treatment response'))!
  expect(Math.abs(t1.x - (card.x + card.width + offset.x)), 'at the right edge').toBeLessThanOrEqual(2)
  expect(Math.abs(t1.y + t1.height - (card.y + card.height + offset.bottom)), 'at the bottom edge').toBeLessThanOrEqual(2)
  const state = await titleState(page, 'p2')
  expect(state.stored).toEqual({ x: expect.closeTo(state.drawn.x, 9), y: expect.closeTo(state.drawn.y, 9) })
  expect(await page.getByRole('status').textContent()).toContain(KEPT)
}

/**
 * Drag a panel title (spec §4, Task 15): real input moves "Treatment response" 60 px right and 30 px down and it stays
 * there, stored as its drawn anchor. Undo once puts it back and Redo moves it again; it keeps its place relative to its
 * plot through a swap; Save and Reopen keep it with a fresh history, and the exported SVG shows it where the screen does.
 */
export async function editorTitleMove(page: Page) {
  expect((await titleState(page, 'p2')).stored).toBeUndefined()
  const t0 = (await textBox(page, 'Treatment response'))!, plot0 = await plotBox(page, 'p2')
  const c = { x: t0.x + t0.width / 2, y: t0.y + t0.height / 2 }
  await afterRender(page, async () => {
    await page.mouse.move(c.x, c.y); await page.mouse.down()
    await page.mouse.move(c.x + 60, c.y + 30, { steps: 8 }); await page.mouse.up()
  })
  const t1 = (await textBox(page, 'Treatment response'))!
  nearBox(t1, { x: t0.x + 60, y: t0.y + 30 }, 'the dropped title')
  const moved = await titleState(page, 'p2')
  expect(moved.stored, 'stored as drawn').toEqual({ x: expect.closeTo(moved.drawn.x, 9), y: expect.closeTo(moved.drawn.y, 9) })
  // From its corner (0, 1): 60 px right and 30 px down, in plotting-area units.
  expect(Math.abs(moved.stored!.x * plot0.width - 60), 'stored x').toBeLessThanOrEqual(1.5)
  expect(Math.abs((1 - moved.stored!.y) * plot0.height - 30), 'stored y').toBeLessThanOrEqual(1.5)

  await afterRender(page, () => page.getByRole('button', { name: 'Undo', exact: true }).click())
  nearBox(await textBox(page, 'Treatment response'), t0, 'after one Undo')
  expect((await titleState(page, 'p2')).stored).toBeUndefined()
  await afterRender(page, () => page.getByRole('button', { name: 'Redo', exact: true }).click())
  nearBox(await textBox(page, 'Treatment response'), t1, 'after Redo')

  // The text box keeps its offset from the anchor wherever the anchor goes.
  const offset = { x: t1.x - anchorIn(plot0, moved.stored!).x, y: t1.y - anchorIn(plot0, moved.stored!).y }
  await dragHandle(page, 'p2', 'p3')
  expect((await titleState(page, 'p2')).drawn, 'the same place relative to its plot').toEqual({ x: expect.closeTo(moved.stored!.x, 9), y: expect.closeTo(moved.stored!.y, 9) })
  const plot1 = await plotBox(page, 'p2'), expected = anchorIn(plot1, moved.stored!)
  const t2 = (await textBox(page, 'Treatment response'))!
  nearBox(t2, { x: expected.x + offset.x, y: expected.y + offset.y }, 'after the swap')

  await saveAndReopen(page)
  expect(await page.getByRole('button', { name: 'Undo', exact: true }).isDisabled(), 'Reopen starts a fresh history').toBe(true)
  expect((await titleState(page, 'p2')).stored).toEqual(moved.stored)
  nearBox(await textBox(page, 'Treatment response'), t2, 'after Reopen')

  const svg = await exportSvg(page)
  const exported = await page.evaluate(svg => {
    const host = document.createElement('div')
    host.style.cssText = 'position:absolute;left:0;top:0;visibility:hidden'
    host.innerHTML = svg
    document.body.append(host)
    const root = host.querySelector('svg')!.getBoundingClientRect()
    const t = Array.from(host.querySelectorAll('text')).find(e => e.textContent === 'Treatment response')
    const r = t?.getBoundingClientRect()
    host.remove()
    return r ? { x: r.x - root.x, y: r.y - root.y, width: r.width, height: r.height } : null
  }, svg)
  const origin = await page.evaluate(() => { const r = document.querySelector('.jsp-plot')!.getBoundingClientRect(); return { x: r.x, y: r.y } })
  nearBox(exported, { x: t2.x - origin.x, y: t2.y - origin.y }, 'in the exported SVG')
}

/**
 * A dragged caption or subtitle stays in place and says so, once, in a move-reverted warning the status line shows
 * (editor usability, Task 7).
 */
export async function editorFixedTextExplains(page: Page) {
  await afterRender(page, () => page.evaluate(() => __editor.apply((r: any) => __api.setFigureText(r, { subtitle: 'Sub', caption: 'Cap' }), 'setup')))
  await page.evaluate(() => { (window as any).__told = []; __editor.on('warning', (w: any) => (window as any).__told.push([w.code, w.message])) })
  const recipe = await page.evaluate(() => JSON.stringify(__editor.recipe))
  for (const [text, kind] of [['Cap', 'caption'], ['Sub', 'subtitle']] as const) {
    await page.evaluate(() => { (window as any).__told = [] })
    const at = (await textCentre(page, text))!
    await afterRender(page, async () => {
      await page.mouse.move(at.x, at.y); await page.mouse.down()
      await page.mouse.move(at.x + 60, at.y - 40, { steps: 6 }); await page.mouse.up()
    })
    expect(await page.evaluate(() => (window as any).__told)).toEqual([['move-reverted', `The ${kind} stays in place.`]])
    expect(await page.getByRole('status').textContent()).toContain(`The ${kind} stays in place.`)
    expect(await page.evaluate(() => JSON.stringify(__editor.recipe))).toBe(recipe)
  }
}

/** An edited tag reverts, with a tags-follow-order warning. */
export async function editorTagReverts(page: Page) {
  const recipe = await page.evaluate(() => JSON.stringify(__editor.recipe))
  await recordWarnings(page)
  await clickText(page, 'A', { panel: 'p2' })
  await typeInto(page, 'Z')
  expect(await page.evaluate(() => JSON.stringify(__editor.recipe))).toBe(recipe)
  expect(await warnings(page)).toContain('tags-follow-order')
  expect(await page.evaluate(() => Array.from(document.querySelectorAll('.jsp-plot svg text')).some(t => t.textContent === 'Z'))).toBe(false)
}
