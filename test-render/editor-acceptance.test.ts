import { describe, expect, it } from 'vitest'
import { composeRecipe } from '../src/index'
import { EDITOR_CHECKS } from './checks'
import { addTextAt, cardBox, clickLegend, countInSvg, dragZoom, exportSvg, modebar, recipeJson, saveAndReopen, typeInto } from './checks/helpers'
import { afterRender, clickText, dragHandle, useBrowser, withEditor } from './serve'

useBrowser()

const IDS = [
  'editor-legend-collected', 'editor-legend-slices', 'editor-legend-shape-trace', 'editor-legend-drag', 'editor-colorbar-drag', 'editor-reset-guides', 'editor-colour-axis-drag', 'editor-undo-redo', 'editor-save-reopen', 'editor-export',
  'editor-export-empty', 'editor-export-png', 'editor-export-selection', 'editor-export-failure', 'editor-source-refresh', 'editor-missing-source', 'editor-view-state', 'editor-selection-isolation',
  'editor-legend-arrange', 'editor-legend-arrange-pies',
]

describe.each(['plotly2', 'plotly4'])('editor acceptance with %s', bundle => {
  for (const id of IDS) it(id, () => withEditor(bundle, EDITOR_CHECKS[id]!.run, EDITOR_CHECKS[id]!.opts))

  // The spec §11 flow in one document: each step builds on the one before. The headed suite walks each step's feature on its own.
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
    // The reference is p2, named by its current tag (earlier steps reorder the panels).
    const tag = await page.evaluate(() => {
      const f = __editor.figure, owners = f.layout.meta.compose.annotations
      return f.layout.annotations[owners.findIndex((o: any) => o.kind === 'tag' && o.panel === 'p2')].text
    })
    expect(match).toEqual({ ok: true, changed: true, message: `Appearance matched to ${tag}.`, warnings: [] })
    expect(await page.evaluate(() => (document.querySelector('.jsp-plot') as any).layout[`xaxis${__editor.figure.layout.meta.compose.panels.find((p: any) => p.id === 'p4').axes.x[0].slice(1)}`].gridcolor)).toBe('red')
    // 10. A drag inside A zooms and moves no card.
    await modebar(page, 'Zoom')
    const slots = await page.evaluate(() => JSON.stringify(__editor.figure.layout.meta.compose.slots))
    await dragZoom(page, 'p2', [0.2, 0.3], [0.6, 0.7])
    expect(Array.isArray(await page.evaluate(() => __api.findPanel(__editor.recipe, 'p2').axes?.x?.range))).toBe(true)
    expect(await page.evaluate(() => JSON.stringify(__editor.figure.layout.meta.compose.slots))).toBe(slots)
  }))
})
