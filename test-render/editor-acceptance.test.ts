import type { Page } from 'playwright-core'
import { describe, expect, it } from 'vitest'
import { composeRecipe } from '../src/index'
import { afterRender, clickText, dragHandle, useBrowser, withEditor } from './serve'

useBrowser()

const cardBox = async (page: Page, id: string) => (await page.locator(`.jsp-card[data-slot-id="${id}"]`).boundingBox())!
const recipeJson = (page: Page) => page.evaluate(() => JSON.stringify(__editor.recipe))
/** Clicks the legend entry whose text is `label` (Plotly waits out its double-click delay); waits for the render. */
async function clickLegend(page: Page, label: string) {
  // Plotly's tip toast ("Double-click on legend to isolate one trace") covers the legend for a few seconds.
  await page.waitForFunction(() => !document.querySelector('.notifier-note'), undefined, { timeout: 15000 })
  const at = await page.evaluate(l => {
    const t = Array.from(document.querySelectorAll('.jsp-plot .legend text.legendtext')).find(e => e.textContent === l)!
    const r = t.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  }, label)
  await afterRender(page, () => page.mouse.click(at.x, at.y))
}
const modebar = (page: Page, title: string) => page.locator(`.jsp-plot .modebar-btn[data-title="${title}"]`).click({ force: true })
async function addTextAt(page: Page, x: number, y: number) {
  await page.evaluate(() => __editor.startText())
  await afterRender(page, () => page.mouse.click(x, y))
}
async function typeInto(page: Page, text: string) {
  await afterRender(page, async () => { await page.keyboard.press('Control+A'); await page.keyboard.type(text); await page.keyboard.press('Enter') })
}
async function dragZoom(page: Page, panel: string, from: [number, number], to: [number, number]) {
  const c = await cardBox(page, panel)
  await afterRender(page, async () => {
    await page.mouse.move(c.x + c.width * from[0], c.y + c.height * from[1]); await page.mouse.down()
    await page.mouse.move(c.x + c.width * to[0], c.y + c.height * to[1], { steps: 8 }); await page.mouse.up()
  })
}
/** Saves, destroys and reopens the editor in the same element; returns the saved JSON. */
async function saveAndReopen(page: Page) {
  return afterRender(page, () => page.evaluate(() => {
    const saved = JSON.stringify(__editor.recipe)
    __editor.destroy()
    ;(window as any).__open(__api.parseRecipe(JSON.parse(saved)), __sources)
    return saved
  }))
}
/** Counts elements matching `selector` in an exported SVG, parsed in the page. */
const countInSvg = (page: Page, svg: string, selector: string) =>
  page.evaluate(({ svg, selector }) => new DOMParser().parseFromString(svg, 'image/svg+xml').querySelectorAll(selector).length, { svg, selector })
const exportSvg = (page: Page) => page.evaluate(async () => decodeURIComponent((await __editor.exportImage({ format: 'svg' })).replace(/^data:image\/svg\+xml,/, '')))

describe.each(['plotly2', 'plotly4'])('editor acceptance with %s', bundle => {
  it('runs the acceptance flow of spec §11, steps 1–10, with real input', () => withEditor(bundle, async page => {
    // 1. Drag B onto A.
    const colors = await page.evaluate(() => __renderedTraceColorsByUid())
    await dragHandle(page, 'p3', 'p2')
    const step1 = await page.evaluate(() => ({ rect: __editor.figure.layout.meta.compose.panels.find((p: any) => p.id === 'p3').rect, tag: __tagOwner('A'), colors: __renderedTraceColorsByUid() }))
    expect(step1.rect.x0).toBe(0); expect(step1.tag).toBe('p3'); expect(step1.colors).toEqual(colors)
    // 2. Label B's y2.
    await clickText(page, 'Click to enter Y axis title', { panel: 'p3', side: 'right' })
    await afterRender(page, async () => { await page.keyboard.type('Dose (mg)'); await page.keyboard.press('Enter') })
    expect(await page.evaluate(() => __api.findPanel(__editor.recipe, 'p3').axes.y2.title)).toBe('Dose (mg)')
    expect(await page.evaluate(() => JSON.stringify(__sources.b) === JSON.stringify(__pristine.b))).toBe(true)
    // 3. A panel note on B and a page note.
    const b = await cardBox(page, 'p3'), host = (await page.locator('#editor').boundingBox())!
    await addTextAt(page, b.x + b.width * 0.5, b.y + b.height * 0.5)
    await addTextAt(page, host.x + host.width - 12, host.y + host.height * 0.5)
    // 4. Swap B with C.
    const beforeSwap = await recipeJson(page)
    const pagePos = await page.evaluate(() => __editor.recipe.pageNotes[0])
    await dragHandle(page, 'p3', 'p4')
    const afterSwap = await recipeJson(page)
    const step4 = await page.evaluate(() => {
      const f = __editor.figure, owners = f.layout.meta.compose.annotations
      const at = (kind: string) => f.layout.annotations[owners.findIndex((o: any) => o.kind === kind)]
      return { note: at('panel-note'), page: at('page-note'), rect: f.layout.meta.compose.panels.find((p: any) => p.id === 'p3').rect, local: __api.findPanel(__editor.recipe, 'p3').notes[0], texts: f.layout.annotations.map((a: any) => a.text) }
    })
    expect(step4.note.x).toBeCloseTo(step4.rect.x0 + step4.local.x * (step4.rect.x1 - step4.rect.x0), 9)
    expect([step4.page.x, step4.page.y]).toEqual([pagePos.x, pagePos.y])
    expect(step4.texts).toContain('Treatment response')
    // 5. Undo, then redo.
    await afterRender(page, () => page.evaluate(() => __editor.undo()))
    expect(await recipeJson(page)).toBe(beforeSwap)
    await afterRender(page, () => page.evaluate(() => __editor.redo()))
    expect(await recipeJson(page)).toBe(afterSwap)
    // 6. Hide L2, switch to pan, edit a note.
    await clickLegend(page, 'L2')
    await modebar(page, 'Pan')
    await clickText(page, 'Text', { panel: 'p3' })
    await typeInto(page, 'Note B')
    const step6 = await page.evaluate(() => {
      const gd = document.querySelector('.jsp-plot') as any
      return { l2: gd._fullData.find((t: any) => t.name === 'L2').visible, dragmode: gd._fullLayout.dragmode, note: __api.findPanel(__editor.recipe, 'p3').notes[0].text }
    })
    expect(step6).toEqual({ l2: 'legendonly', dragmode: 'pan', note: 'Note B' })
    // 7. Save, destroy, reopen at 960×640.
    const figureBefore = await page.evaluate(() => JSON.stringify(__editor.figure))
    const saved = await saveAndReopen(page)
    const reopened = await page.evaluate(() => JSON.stringify(__editor.figure))
    expect(JSON.parse(reopened)).toEqual(JSON.parse(figureBefore))
    const sources = await page.evaluate(() => __sources)
    expect(JSON.parse(reopened)).toEqual(JSON.parse(JSON.stringify(composeRecipe(JSON.parse(saved), sources, { width: 960, height: 640 }))))
    // 8. Export an SVG.
    const svg = await exportSvg(page)
    expect(svg).toMatch(/<svg[^>]*width="960"[^>]*height="640"/)
    for (const text of ['Note B', 'Text', 'Dose (mg)']) expect(svg).toContain(`>${text}<`)
    expect(svg).not.toContain('Click to enter'); expect(svg).not.toContain('jsp-')
    expect(await countInSvg(page, svg, '.scatterlayer .trace .js-line')).toBe(2) // B's D2 and C's L1 are drawn; L2 is hidden
    // 9. Commands.
    await afterRender(page, () => page.evaluate(() => __editor.apply((r: any) => __api.setAxisStyle(r, ['p2'], 'both', { gridcolor: 'red', showgrid: true }), 'style')))
    const match = await afterRender(page, () => page.evaluate(() => { __editor.select(['p2', 'p4']); return __editor.matchAppearance() }))
    expect(match).toEqual({ ok: true, warnings: [] })
    expect(await page.evaluate(() => (document.querySelector('.jsp-plot') as any).layout[`xaxis${__editor.figure.layout.meta.compose.panels.find((p: any) => p.id === 'p4').axes.x[0].slice(1)}`].gridcolor)).toBe('red')
    // 10. A drag inside A zooms and moves no card.
    await modebar(page, 'Zoom')
    const slots = await page.evaluate(() => JSON.stringify(__editor.figure.layout.meta.compose.slots))
    await dragZoom(page, 'p2', [0.2, 0.3], [0.6, 0.7])
    expect(Array.isArray(await page.evaluate(() => __api.findPanel(__editor.recipe, 'p2').axes?.x?.range))).toBe(true)
    expect(await page.evaluate(() => JSON.stringify(__editor.figure.layout.meta.compose.slots))).toBe(slots)
  }))

  it('hides two collected identical bars with one click, keeps it through save and reopen, and undoes the whole gesture', () => withEditor(bundle, async page => {
    const legendItems = () => page.evaluate(() => Array.from(document.querySelectorAll('.jsp-plot .legend text.legendtext')).map(t => t.textContent))
    expect(await legendItems()).toEqual(['Ctl'])
    await clickLegend(page, 'Ctl')
    const hidden = await page.evaluate(() => ({ traces: __api.allPanels(__editor.recipe).map((p: any) => p.traces), live: (document.querySelector('.jsp-plot') as any)._fullData.map((t: any) => t.visible) }))
    expect(hidden.live).toEqual(['legendonly', 'legendonly'])
    expect(hidden.traces).toEqual([{ 'index:["k",0]': { visible: 'legendonly' } }, { 'index:["m",0]': { visible: 'legendonly' } }])
    await afterRender(page, () => page.evaluate(() => __editor.undo()))
    expect(await page.evaluate(() => ({ canUndo: __editor.canUndo, traces: __api.allPanels(__editor.recipe).map((p: any) => p.traces ?? null) }))).toEqual({ canUndo: false, traces: [null, null] })
    await afterRender(page, () => page.evaluate(() => __editor.redo()))
    await saveAndReopen(page)
    expect(await page.evaluate(() => (document.querySelector('.jsp-plot') as any)._fullData.map((t: any) => t.visible))).toEqual(['legendonly', 'legendonly'])
    expect(await legendItems()).toEqual(['Ctl'])
    await clickLegend(page, 'Ctl')
    expect(await page.evaluate(() => (document.querySelector('.jsp-plot') as any)._fullData.map((t: any) => t.visible))).toEqual([true, true])
    expect(await page.evaluate(() => __api.allPanels(__editor.recipe).map((p: any) => p.traces ?? null))).toEqual([null, null])
  }, { recipe: 'collected' }))

  it('keeps a shared pie label hidden through reopen and SVG, and undoes a grouped shape and trace toggle together', () => withEditor(bundle, async page => {
    await clickLegend(page, 'Control')
    expect(await page.evaluate(() => __editor.recipe.sliceVisibility)).toEqual({ Control: false })
    await saveAndReopen(page)
    expect(await page.evaluate(() => (document.querySelector('.jsp-plot') as any).layout.hiddenlabels)).toEqual(['Control'])
    const svg = await exportSvg(page)
    // With Control hidden, each pie's only slice (Dose) reads 100%; with it shown they would read 33.3% and 66.7%.
    const sliceTexts = await page.evaluate(svg => Array.from(new DOMParser().parseFromString(svg, 'image/svg+xml').querySelectorAll('.pielayer .slicetext')).map(t => t.textContent), svg)
    expect(sliceTexts.length).toBeGreaterThanOrEqual(2); expect(new Set(sliceTexts)).toEqual(new Set(['100%']))
    await clickLegend(page, 'Points')
    const grouped = await page.evaluate(() => {
      const f = __editor.figure, meta = f.layout.meta.compose
      const g = meta.panels.find((p: any) => p.id === 'p4')
      return { trace: f.data[meta.traces.findIndex((t: any) => t.panel === 'p4')].visible, shape: f.layout.shapes[g.shapeStart].visible, canUndo: __editor.canUndo }
    })
    expect(grouped).toEqual({ trace: 'legendonly', shape: 'legendonly', canUndo: true })
    await afterRender(page, () => page.evaluate(() => __editor.undo()))
    const back = await page.evaluate(() => {
      const f = __editor.figure, meta = f.layout.meta.compose, g = meta.panels.find((p: any) => p.id === 'p4')
      return { trace: f.data[meta.traces.findIndex((t: any) => t.panel === 'p4')].visible, shape: f.layout.shapes[g.shapeStart].visible, canUndo: __editor.canUndo }
    })
    expect(back).toEqual({ trace: undefined, shape: undefined, canUndo: false })
  }, { recipe: 'pies' }))

  it('exports canonical styling while a point selection is active, and leaves sources, recipe and figure untouched', () => withEditor(bundle, async page => {
    const snapshot = () => page.evaluate(() => JSON.stringify([__sources, __editor.recipe, __editor.figure]))
    const before = await snapshot()
    await modebar(page, 'Box Select')
    const a = await cardBox(page, 'p2')
    await page.mouse.move(a.x + a.width * 0.05, a.y + a.height * 0.05); await page.mouse.down()
    await page.mouse.move(a.x + a.width * 0.5, a.y + a.height * 0.95, { steps: 8 }); await page.mouse.up()
    await page.waitForTimeout(500)
    expect(await page.evaluate(() => (document.querySelector('.jsp-plot') as any).data[0].selectedpoints?.length ?? 0)).toBeGreaterThan(0)
    const svg = await exportSvg(page)
    expect(svg).not.toMatch(/opacity: ?0\.2/) // Plotly's unselected-point styling stays on screen only
    expect(await snapshot()).toBe(before)
  }))

  it('keeps a selection and zoom with their panel through a swap, and never hands them to another panel', () => withEditor(bundle, async page => {
    await dragZoom(page, 'p2', [0.1, 0.1], [0.9, 0.9])
    const zoomed = await page.evaluate(() => __api.findPanel(__editor.recipe, 'p2').axes.x.range)
    await modebar(page, 'Box Select')
    const a = await cardBox(page, 'p2')
    await page.mouse.move(a.x + a.width * 0.02, a.y + a.height * 0.02); await page.mouse.down()
    await page.mouse.move(a.x + a.width * 0.98, a.y + a.height * 0.98, { steps: 8 }); await page.mouse.up()
    await page.waitForTimeout(500)
    const selectedOf = (uidPart: string) => page.evaluate(u => {
      const gd = document.querySelector('.jsp-plot') as any
      return gd.data.find((t: any) => String(t.uid).startsWith(u))?.selectedpoints ?? null
    }, uidPart)
    const selected = await selectedOf('p2_')
    expect(selected?.length).toBeGreaterThan(0)
    await dragHandle(page, 'p2', 'p3')
    expect(await selectedOf('p2_')).toEqual(selected)
    expect(await page.evaluate(() => __api.findPanel(__editor.recipe, 'p2').axes.x.range)).toEqual(zoomed)
    await afterRender(page, () => page.evaluate(() => __editor.apply((r: any) => __api.removePanel(r, 'p2'), 'remove')))
    const b = await page.evaluate(() => {
      const gd = document.querySelector('.jsp-plot') as any, meta = __editor.figure.layout.meta.compose
      const out = meta.panels.find((p: any) => p.id === 'p3').axisMap.x
      return { selected: gd.data.filter((t: any) => String(t.uid).startsWith('p3_')).map((t: any) => t.selectedpoints ?? null), range: gd.layout[out === 'x' ? 'xaxis' : `xaxis${out.slice(1)}`].range, out }
    })
    expect(b.out).toBe('x')
    expect(b.selected.every((s: unknown) => s === null)).toBe(true)
    expect(b.range).not.toEqual(zoomed)
  }))

  it('keeps a saved zoom through a refresh with the same categories and skips it, with a warning, when they change', () => withEditor(bundle, async page => {
    await dragZoom(page, 'p3', [0.2, 0.3], [0.7, 0.7])
    const saved = await page.evaluate(() => __api.findPanel(__editor.recipe, 'p3').axes.x)
    expect(saved.rangeFacts).toEqual({ type: 'category', categories: ['lo', 'mid', 'hi'] })
    const live = () => page.evaluate(() => [...(document.querySelector('.jsp-plot') as any).layout.xaxis2.range])
    await afterRender(page, () => page.evaluate(() => __editor.setSources({ ...__sources, b: { figure: __sources.b, revision: 'r2', axisFacts: { x: { type: 'category', categories: ['lo', 'mid', 'hi'] } } } })))
    expect(await live()).toEqual(saved.range)
    await page.evaluate(() => { (window as any).__warnings = []; __editor.on('warning', (w: any) => (window as any).__warnings.push(w.code)) })
    await afterRender(page, () => page.evaluate(() => __editor.setSources({ ...__sources, b: { figure: __sources.b, revision: 'r3', axisFacts: { x: { type: 'category', categories: ['hi', 'lo'] } } } })))
    expect(await page.evaluate(() => (window as any).__warnings)).toContain('stale-override')
    expect(await page.evaluate(() => __api.findPanel(__editor.recipe, 'p3').axes.x.range)).toEqual(saved.range)
    expect(await live()).not.toEqual(saved.range)
  }))

  it('reports empty-figure when exporting an editor with no panels, while saving still works', () => withEditor(bundle, async page => {
    const result = await page.evaluate(async () => {
      __editor.setRecipe(__api.createRecipe([]))
      let code = ''
      try { await __editor.exportImage({ format: 'svg' }) } catch (e) { code = (e as { code?: string }).code ?? String(e) }
      const reparsed = __api.parseRecipe(JSON.parse(JSON.stringify(__editor.recipe)))
      return { code, panels: reparsed.root.children.length }
    })
    expect(result).toEqual({ code: 'empty-figure', panels: 0 })
  }))
})
