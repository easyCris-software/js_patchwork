import type { Page } from 'playwright-core'
import { describe, expect, it } from 'vitest'
import { activateAddButton, afterRender, clickText, readLastAddEvent, showVacancyFixture, useBrowser, withEditor } from './serve'

useBrowser()

const drawnTexts = (page: Page) => page.evaluate(() => Array.from(document.querySelectorAll('.jsp-plot svg text')).map(t => t.textContent ?? ''))
const textMode = (page: Page) => page.locator('.jsp-overlay.jsp-text-mode').count()
/** Every note in the recipe, panel and page. */
const noteCount = (page: Page) => page.evaluate(() =>
  __api.allPanels(__editor.recipe).reduce((n: number, p: any) => n + (p.notes?.length ?? 0), 0) + (__editor.recipe.pageNotes?.length ?? 0))
/** Selects the editing text, types `text` and commits with Enter; waits for the render. */
const typeInto = (page: Page, text: string) => afterRender(page, async () => {
  await page.keyboard.press('Control+A'); await page.keyboard.type(text); await page.keyboard.press('Enter')
})
const centreOf = (page: Page, text: string) => page.evaluate(text => {
  const t = Array.from(document.querySelectorAll('.jsp-plot svg text')).find(e => e.textContent === text)
  if (!t) return null
  const r = t.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
}, text)

describe.each(['plotly2', 'plotly4'])('M4 gate fixes with %s', bundle => {
  it("M4 fix: without a figure title, shows Plotly's title placeholder but never its subtitle placeholder, and the title can still be typed", () =>
    withEditor(bundle, async page => {
      const before = await drawnTexts(page)
      expect(before).toContain('Click to enter Plot title')
      expect(before.filter(t => /Click to enter Plot subtitle/.test(t))).toEqual([])
      await clickText(page, 'Click to enter Plot title')
      await typeInto(page, 'Fig')
      expect(await page.evaluate(() => __editor.recipe.annotation)).toEqual({ tagLevels: 'A', title: 'Fig' })
      expect((await drawnTexts(page)).filter(t => /Click to enter Plot (title|subtitle)/.test(t))).toEqual([])
    }))

  it('M4 fix: commands answer not-ready while a render is pending, change nothing, and run once it lands', () => withEditor(bundle, async page => {
    const result = await page.evaluate(async () => {
      const editor = window.__editor, api = window.__api
      const gate = window.__armNextRender()
      editor.apply((r: any) => api.setPanelTitle(r, 'p2', 'Held'), 'title')
      await gate.started
      editor.select(['p2', 'p4'])
      const recipe = JSON.stringify(editor.recipe)
      const pending = [editor.copyRange('x'), editor.linkAxes('x'), editor.matchAppearance(), editor.equalSizes('width'), editor.makeUniform()]
      const unchanged = JSON.stringify(editor.recipe) === recipe
      const rendered = new Promise<void>(done => { const off = editor.on('render', () => { off(); done() }) })
      gate.release()
      await rendered
      return { pending: pending.map((r: any) => (r.ok ? 'ok' : r.code)), unchanged, after: editor.copyRange('x').ok }
    })
    expect(result).toEqual({ pending: ['not-ready', 'not-ready', 'not-ready', 'not-ready', 'not-ready'], unchanged: true, after: true })
  }, { delay: true }))

  it('M4 fix: in add-text mode a click on a card handle adds one note and selects nothing', () => withEditor(bundle, async page => {
    await page.evaluate(() => { (window as any).__selections = []; __editor.on('selection', (e: any) => (window as any).__selections.push(e.ids)); __editor.startText() })
    const handle = (await page.locator('.jsp-card[data-slot-id="p3"] .jsp-handle').boundingBox())!
    await afterRender(page, () => page.mouse.click(handle.x + handle.width / 2, handle.y + handle.height / 2))
    expect(await page.evaluate(() => ({ selection: __editor.selection, events: (window as any).__selections }))).toEqual({ selection: [], events: [] })
    expect(await noteCount(page)).toBe(1)
    expect(await textMode(page)).toBe(0)
  }))

  it('M4 fix: in add-text mode a click on "Add a plot here" adds a page note and asks the host for no panel', () => withEditor(bundle, async page => {
    await showVacancyFixture(page, 'empty-root')
    await page.evaluate(() => __editor.startText())
    const button = (await page.locator('.jsp-add[data-into="g1"][data-at="0"]').boundingBox())!
    await afterRender(page, () => page.mouse.click(button.x + button.width * 0.3, button.y + button.height * 0.3))
    expect(await readLastAddEvent(page)).toBeUndefined()
    expect(await page.evaluate(() => ({ panels: __api.allPanels(__editor.recipe).length, notes: __editor.recipe.pageNotes?.length ?? 0 }))).toEqual({ panels: 0, notes: 1 })
    expect(await textMode(page)).toBe(0)
  }))

  it('M4 fix: in add-text mode, Enter on "Add a plot here" still asks for a plot, adds no note and ends add-text mode', () => withEditor(bundle, async page => {
    await showVacancyFixture(page, 'empty-root')
    await page.evaluate(() => __editor.startText())
    await activateAddButton(page, 'empty-root', 'keyboard')
    expect(await readLastAddEvent(page)).toEqual({ into: 'g1', at: 0 })
    expect(await page.evaluate(() => __api.allPanels(__editor.recipe).length)).toBe(1)
    expect(await noteCount(page)).toBe(0)
    expect(await textMode(page)).toBe(0)
  }))

  it('M4 coverage: refuses to copy or link x between category axes whose categories differ, changing nothing', () => withEditor(bundle, async page => {
    await afterRender(page, () => page.evaluate(() => __editor.setSources({ ...__sources, d: { data: [{ type: 'bar', name: 'E', x: ['north', 'south', 'east'], y: [2, 1, 3] }] } })))
    await afterRender(page, () => page.evaluate(() => __editor.apply((r: any) => __api.addPanel(r, 'd').recipe, 'add')))
    const before = await page.evaluate(() => ({ recipe: JSON.stringify(__editor.recipe), canUndo: __editor.canUndo }))
    const results = await page.evaluate(() => {
      const d = __api.allPanels(__editor.recipe).find((p: any) => p.source === 'd').id
      __editor.select(['p3', d])
      return [__editor.copyRange('x'), __editor.linkAxes('x')]
    })
    expect(results.map((r: any) => (r.ok ? 'ok' : r.code))).toEqual(['categories-differ', 'categories-differ'])
    expect(await page.evaluate(() => ({ recipe: JSON.stringify(__editor.recipe), canUndo: __editor.canUndo }))).toEqual(before)
  }))

  it('M4 coverage: edits a panel title by clicking it', () => withEditor(bundle, async page => {
    await clickText(page, 'Treatment response')
    await typeInto(page, 'Dose response')
    expect(await page.evaluate(() => __api.findPanel(__editor.recipe, 'p2').title)).toBe('Dose response')
    expect(await page.evaluate(() => JSON.stringify(__sources.a) === JSON.stringify(__pristine.a))).toBe(true)
  }))

  it("M4 coverage: edits and drags a named source annotation; the edit is keyed by its name and the source is unchanged", () => withEditor(bundle, async page => {
    const pristine = await page.evaluate(async () => {
      const n = { data: [{ type: 'scatter', mode: 'markers', x: [1, 2, 3], y: [1, 3, 2] }],
        layout: { annotations: [{ name: 'peak', text: 'Peak', x: 2, y: 3, xref: 'x', yref: 'y', showarrow: false }] } }
      ;(window as any).__n = n
      const rendered = new Promise<void>(done => { const off = __editor.on('render', () => { off(); done() }) })
      __editor.setSources({ ...__sources, n })
      __editor.setRecipe(__api.createRecipe(['n']))
      await rendered
      return JSON.stringify(n)
    })
    await clickText(page, 'Peak')
    await typeInto(page, 'Top')
    expect(await page.evaluate(() => __api.findPanel(__editor.recipe, 'p2').annotations)).toEqual({ 'name:peak': { text: 'Top' } })
    const at = (await centreOf(page, 'Top'))!
    await afterRender(page, async () => {
      await page.mouse.move(at.x, at.y); await page.mouse.down()
      await page.mouse.move(at.x + 60, at.y + 40, { steps: 6 }); await page.mouse.up()
    })
    const patch = await page.evaluate(() => __api.findPanel(__editor.recipe, 'p2').annotations['name:peak'])
    expect(patch.text).toBe('Top')
    expect(patch.x).toBeGreaterThan(2); expect(patch.y).toBeLessThan(3)
    const moved = (await centreOf(page, 'Top'))!
    expect(Math.abs(moved.x - at.x - 60)).toBeLessThan(3); expect(Math.abs(moved.y - at.y - 40)).toBeLessThan(3)
    expect(await page.evaluate(() => JSON.stringify((window as any).__n))).toBe(pristine)
  }))

  it('M4 coverage: the exported SVG carries no render-only uid, though the live plot does', () => withEditor(bundle, async page => {
    const out = await page.evaluate(async () => {
      const gd = document.querySelector('.jsp-plot') as any
      const decode = (url: string) => decodeURIComponent(url.replace(/^data:image\/svg\+xml,/, ''))
      const live = decode(await window.Plotly.toImage({ data: gd.data, layout: gd.layout }, { format: 'svg', width: 960, height: 640 }))
      const exported = decode(await __editor.exportImage({ format: 'svg' }))
      return { live: live.includes('_007c'), exported: exported.includes('_007c'), uids: gd.data.map((t: any) => t.uid) }
    })
    expect(out.uids.some((u: string) => u.includes('_007c'))).toBe(true)
    expect(out.live).toBe(true) // the guard can fail: a render copy's uids do reach the SVG
    expect(out.exported).toBe(false)
  }))
})
