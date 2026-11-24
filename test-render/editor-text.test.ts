import type { Page } from 'playwright-core'
import { describe, expect, it } from 'vitest'
import { afterRender, clickText, dragHandle, useBrowser, withEditor } from './serve'

useBrowser()

/** Starts add-text mode and clicks at page coordinates; waits for the render. */
async function addTextAt(page: Page, x: number, y: number) {
  await page.evaluate(() => window.__editor.startText())
  expect(await page.locator('.jsp-overlay.jsp-text-mode').count()).toBe(1)
  await afterRender(page, () => page.mouse.click(x, y))
  expect(await page.locator('.jsp-overlay.jsp-text-mode').count()).toBe(0)
}
const cardBox = async (page: Page, id: string) => (await page.locator(`.jsp-card[data-slot-id="${id}"]`).boundingBox())!
const editorBox = async (page: Page) => (await page.locator('#editor').boundingBox())!
/** Selects the editing text, types `text` (empty clears it) and commits with Enter; waits for the render. */
async function typeInto(page: Page, text: string) {
  await afterRender(page, async () => {
    await page.keyboard.press('Control+A')
    if (text === '') await page.keyboard.press('Backspace')
    else await page.keyboard.type(text)
    await page.keyboard.press('Enter')
  })
}

describe.each(['plotly2', 'plotly4'])('editor text with %s', bundle => {
  it("labels B's secondary axis by clicking its placeholder; the source stays unchanged", () => withEditor(bundle, async page => {
    await clickText(page, 'Click to enter Y axis title', { panel: 'p3', side: 'right' })
    await afterRender(page, async () => { await page.keyboard.type('Dose (mg)'); await page.keyboard.press('Enter') })
    expect(await page.evaluate(() => __api.findPanel(__editor.recipe, 'p3').axes.y2.title)).toBe('Dose (mg)')
    expect(await page.evaluate(() => JSON.stringify(__sources.b) === JSON.stringify(__pristine.b))).toBe(true)
  }))

  it('adds a panel note inside a plot and a page note elsewhere, edits one and removes one by clearing it', () => withEditor(bundle, async page => {
    const b = await cardBox(page, 'p3'), host = await editorBox(page)
    await addTextAt(page, b.x + b.width * 0.5, b.y + b.height * 0.4)
    await addTextAt(page, host.x + host.width - 12, host.y + host.height * 0.5)
    const added = await page.evaluate(() => ({ panel: __api.findPanel(__editor.recipe, 'p3').notes, page: __editor.recipe.pageNotes }))
    expect(added.panel).toHaveLength(1); expect(added.panel[0].text).toBe('Text')
    expect(added.panel[0].x).toBeCloseTo(0.5, 1); expect(added.panel[0].y).toBeCloseTo(0.6, 1)
    expect(added.page).toHaveLength(1); expect(added.page[0].x).toBeGreaterThan(1)
    await clickText(page, 'Text', { panel: 'p3' })
    await typeInto(page, 'Hello')
    expect(await page.evaluate(() => __api.findPanel(__editor.recipe, 'p3').notes[0].text)).toBe('Hello')
    await clickText(page, 'Text')
    await typeInto(page, '')
    expect(await page.evaluate(() => __editor.recipe.pageNotes)).toBeUndefined()
  }))

  it('moves a panel note with its panel across a swap; the page note stays and A keeps its title', () => withEditor(bundle, async page => {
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
  }))

  it('snaps a dragged panel title back and reverts an edited tag with a warning', () => withEditor(bundle, async page => {
    const recipe = await page.evaluate(() => { (window as any).__warnings = []; __editor.on('warning', (w: any) => (window as any).__warnings.push(w.code)); return JSON.stringify(__editor.recipe) })
    const title = await page.evaluate(() => {
      const t = Array.from(document.querySelectorAll('.jsp-plot svg text')).find(e => e.textContent === 'Treatment response')!
      const r = t.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
    })
    await afterRender(page, async () => {
      await page.mouse.move(title.x, title.y); await page.mouse.down()
      await page.mouse.move(title.x + 60, title.y + 50, { steps: 6 }); await page.mouse.up()
    })
    const snapped = await page.evaluate(() => {
      const t = Array.from(document.querySelectorAll('.jsp-plot svg text')).find(e => e.textContent === 'Treatment response')!
      const r = t.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
    })
    expect(Math.abs(snapped.x - title.x) + Math.abs(snapped.y - title.y)).toBeLessThan(2)
    await clickText(page, 'A', { panel: 'p2' })
    await typeInto(page, 'Z')
    expect(await page.evaluate(() => JSON.stringify(__editor.recipe))).toBe(recipe)
    expect(await page.evaluate(() => (window as any).__warnings)).toContain('tags-follow-order')
    expect(await page.evaluate(() => Array.from(document.querySelectorAll('.jsp-plot svg text')).some(t => t.textContent === 'Z'))).toBe(false)
  }))

  it('shows no duplicate title or subtitle placeholders and lets every figure text be clicked to edit', () => withEditor(bundle, async page => {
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
  }))
})
