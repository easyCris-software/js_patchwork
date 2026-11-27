import type { Page } from 'playwright-core'
import { expect } from 'vitest'
import { afterRender, clickText, dragHandle } from '../serve'
import { addTextAt, cardBox, editorBox, plotBox, recordWarnings, textCentre, typeInto, warnings } from './helpers'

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

/** A dragged panel title snaps back and changes nothing. */
export async function editorLayoutTextSnapsBack(page: Page) {
  const recipe = await page.evaluate(() => JSON.stringify(__editor.recipe))
  const title = (await textCentre(page, 'Treatment response'))!
  await afterRender(page, async () => {
    await page.mouse.move(title.x, title.y); await page.mouse.down()
    await page.mouse.move(title.x + 60, title.y + 50, { steps: 6 }); await page.mouse.up()
  })
  const snapped = (await textCentre(page, 'Treatment response'))!
  expect(Math.abs(snapped.x - title.x) + Math.abs(snapped.y - title.y)).toBeLessThan(2)
  expect(await page.evaluate(() => JSON.stringify(__editor.recipe))).toBe(recipe)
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
