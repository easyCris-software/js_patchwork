// Layout picker, Task 10: editor.arrange and editor.layoutTarget through the structured API, on both bundles (spec §4).
import type { Page } from 'playwright-core'
import { describe, expect, it } from 'vitest'
import { afterRender, useBrowser, withEditor } from './serve'
import { apiCommand, exportSvg, openParsed, openRecipe, saveAndReopen } from './checks/helpers'

useBrowser()

/** Counts `change` events from now on. */
const countChanges = (page: Page) => page.evaluate(() => { (window as any).__changes = 0; __editor.on('change', () => { (window as any).__changes++ }) })
const changes = (page: Page) => page.evaluate(() => (window as any).__changes as number)
const recipe = (page: Page) => page.evaluate(() => JSON.stringify(__editor.recipe))
const rootLayout = (page: Page) => page.evaluate(() => __editor.recipe.root.layout)

describe.each(['plotly2', 'plotly4'])('editor.arrange with %s', bundle => {
  it('changes nothing for a repeat pick', () => withEditor(bundle, async page => {
    await countChanges(page)
    const before = await recipe(page)
    expect(await apiCommand(page, [], 'arrange', { kind: 'grid', columns: 3 })).toEqual({ ok: true, changed: false, code: 'already-arranged', message: 'The plots are already laid out that way.', warnings: [] })
    expect(await changes(page)).toBe(0)
    expect(await recipe(page)).toBe(before)
    expect(await page.evaluate(() => __editor.canUndo)).toBe(false)
  }))

  it('applies a shape as one undo step and keeps the selection', () => withEditor(bundle, async page => {
    const before = await recipe(page)
    const result = await apiCommand(page, ['p2'], 'arrange', { kind: 'grid', columns: 2, lastRow: 'center' })
    expect(result).toMatchObject({ ok: true, changed: true, message: 'Layout changed.', warnings: [] })
    expect(await rootLayout(page)).toEqual({ design: 'AABB\n#CC#', free: [2] })
    expect(await page.evaluate(() => __editor.selection)).toEqual(['p2'])
    await afterRender(page, () => page.evaluate(() => __editor.undo()))
    expect(await recipe(page)).toBe(before)
    await afterRender(page, () => page.evaluate(() => __editor.redo()))
    expect(await rootLayout(page)).toEqual({ design: 'AABB\n#CC#', free: [2] })
  }))

  it('keeps titles and notes with their plots through a shape change, save, reopen and export', () => withEditor(bundle, async page => {
    await afterRender(page, () => page.evaluate(() => __editor.apply((r: any) => {
      let next = __api.setPanelTitle(r, 'p4', 'Third plot')
      next = __api.addNote(next, 'p4', { text: 'Panel note', x: 0.5, y: 0.5 }).recipe
      return __api.addNote(next, 'page', { text: 'Page note', x: 0.05, y: 0.95 }).recipe
    }, 'setup')))
    await apiCommand(page, [], 'arrange', { kind: 'grid', columns: 1 })
    await saveAndReopen(page)
    const drawn = await page.evaluate(() => {
      const gd = document.querySelector('.jsp-plot') as any, fl = gd._fullLayout
      const panel = gd.layout.meta.compose.panels.find((p: any) => p.id === 'p4')
      const xa = fl[`xaxis${panel.axes.x[0].slice(1)}`], ya = fl[`yaxis${panel.axes.y[0].slice(1)}`]
      const note = Array.from(gd.querySelectorAll('.annotation')).find((a: any) => a.textContent === 'Panel note') as Element
      const r = note.getBoundingClientRect(), g = gd.querySelector('.main-svg').getBoundingClientRect()
      return { note: { x: (r.left + r.right) / 2 - g.left, y: (r.top + r.bottom) / 2 - g.top }, plot: { x0: xa._offset, x1: xa._offset + xa._length, y0: ya._offset, y1: ya._offset + ya._length },
        texts: Array.from(gd.querySelectorAll('.annotation')).map((a: any) => a.textContent) }
    })
    expect(drawn.texts).toEqual(expect.arrayContaining(['Third plot', 'Panel note', 'Page note']))
    // The panel note keeps its place inside its own plot, now the bottom one of a column.
    expect(drawn.note.x > drawn.plot.x0 && drawn.note.x < drawn.plot.x1 && drawn.note.y > drawn.plot.y0 && drawn.note.y < drawn.plot.y1).toBe(true)
    expect(await rootLayout(page)).toEqual({ design: 'A\nB\nC' })
    const svg = await exportSvg(page)
    for (const text of ['Third plot', 'Panel note', 'Page note']) expect(svg).toContain(text)
  }))

  it('acts on the lowest group holding the selection', () => withEditor(bundle, async page => {
    const groups = () => page.evaluate(() => __editor.recipe.root.children.map((g: any) => JSON.stringify(g)))
    const [g2] = await groups()
    expect(await apiCommand(page, ['p6'], 'arrange', { kind: 'grid', columns: 1 })).toMatchObject({ ok: true, changed: true })
    const after = await groups()
    expect(after[0]).toBe(g2)
    expect(JSON.parse(after[1]!).layout).toEqual({ design: 'A\nB' })
    expect(await rootLayout(page)).toEqual({ nrow: 1 })
    const inner = await groups()
    expect(await apiCommand(page, ['p3', 'p6'], 'arrange', { kind: 'grid', columns: 1 })).toMatchObject({ ok: true, changed: true })
    expect(await rootLayout(page)).toEqual({ design: 'A\nB' })
    expect(await groups()).toEqual(inner)
  }, { recipe: 'nested' }))

  it('refuses no plots, too many slots and an impossible combination, changing nothing', () => withEditor(bundle, async page => {
    const centred = await apiCommand(page, [], 'arrange', { kind: 'grid', columns: 2, lastRow: 'center', proportion: '2:1' })
    expect(centred).toEqual({ ok: false, code: 'bad-value', reason: 'A centred last row needs equal columns.' })
    await openRecipe(page, Array.from({ length: 26 }, () => 'a'))
    const many = await apiCommand(page, [], 'arrange', { kind: 'grid', columns: 4, lastRow: 'left' })
    expect(many).toMatchObject({ ok: false, code: 'too-many-cells', reason: expect.stringContaining('28') })
    expect(await apiCommand(page, [], 'arrange', { kind: 'grid', columns: 4, lastRow: 'right' })).toMatchObject({ ok: true, changed: true })
    await openRecipe(page, ['a', 'b'])
    await afterRender(page, () => page.evaluate(() => { __editor.select(['p2', 'p3']); __editor.removeSelected() }))
    expect(await apiCommand(page, [], 'arrange', { kind: 'grid', columns: 1 })).toMatchObject({ ok: false, code: 'need-cells', reason: 'There are no plots to lay out here.' })
  }))

  it('waits for a pending render', () => withEditor(bundle, async page => {
    await countChanges(page)
    const held = await page.evaluate(() => {
      const gate = (window as any).__holdNextRender(); (window as any).__gate = gate
      __editor.apply((r: any) => __api.setFigureText(r, { title: 'Held' }), 'title')
      return gate.started.then(() => __editor.arrange({ kind: 'grid', columns: 1 }))
    })
    expect(held).toMatchObject({ ok: false, code: 'not-ready' })
    expect(await rootLayout(page)).toEqual({})
    expect(await changes(page)).toBe(1) // the title only
    await afterRender(page, () => page.evaluate(() => (window as any).__gate.release()))
  }, { delay: true }))

  it('refuses a layout whose explicit gaps leave no room, keeping the drawing and history', () => withEditor(bundle, async page => {
    await openRecipe(page, ['a', 'b', 'c', 'a', 'b', 'c', 'a'], {}, { options: { gap: { x: 0.1 } } })
    const before = await recipe(page)
    const result = await apiCommand(page, [], 'arrange', { kind: 'grid', columns: 4, lastRow: 'full' })
    expect(result).toMatchObject({ ok: false, code: 'invalid-size', reason: expect.stringContaining('gaps leave no room') })
    expect(await recipe(page)).toBe(before)
    expect(await page.evaluate(() => [__editor.canUndo, __editor.figure.layout.meta.compose.panels.length])).toEqual([false, 7])
  }))

  it('resets the moved guides it names, and undo restores them', () => withEditor(bundle, async page => {
    const at = { x: 0.3, y: 0.6, xanchor: 'left', yanchor: 'top' }
    await afterRender(page, () => page.evaluate(at => __editor.apply((r: any) => __api.setLegendPosition(r, 'p2', at), 'legend'), at))
    const result = await apiCommand(page, [], 'arrange', { kind: 'grid', columns: 1 })
    expect(result).toMatchObject({ ok: true, changed: true })
    expect(result.warnings).toEqual([expect.objectContaining({ code: 'guides-reset', panels: ['p2'] })])
    expect(await page.evaluate(() => __api.findPanel(__editor.recipe, 'p2').legend)).toBeUndefined()
    await afterRender(page, () => page.evaluate(() => __editor.undo()))
    expect(await page.evaluate(() => __api.findPanel(__editor.recipe, 'p2').legend)).toEqual(at)
  }, { recipe: 'bars' }))

  it('reports the group it would act on, its cells, blanks and current shape', () => withEditor(bundle, async page => {
    const rootId = await page.evaluate(() => __editor.recipe.root.id)
    expect(await page.evaluate(() => __editor.layoutTarget())).toEqual({ group: rootId, cells: 3, blanks: 0, current: { kind: 'grid', columns: 3, lastRow: 'left', proportion: 'equal' } })
    await afterRender(page, () => page.evaluate(() => { __editor.select(['p3']); __editor.removeSelected() }))
    expect(await page.evaluate(() => __editor.layoutTarget())).toEqual({ group: rootId, cells: 2, blanks: 1 })
    await afterRender(page, () => page.evaluate(() => { __editor.select(['p2', 'p4']); __editor.removeSelected() }))
    expect(await page.evaluate(() => __editor.layoutTarget())).toEqual({ group: rootId, cells: 0, blanks: 3 })
  }))

  it('names the blank positions a shape removes', () => withEditor(bundle, async page => {
    await afterRender(page, () => page.evaluate(() => { __editor.select(['p3']); __editor.removeSelected() }))
    expect(await apiCommand(page, [], 'arrange', { kind: 'grid', columns: 2 })).toMatchObject({ ok: true, changed: true, message: 'Layout changed. 1 empty slot was removed.' })
    expect(await rootLayout(page)).toEqual({ design: 'AB' })
  }))

  it('names every reset owner once, by its tag', () => withEditor(bundle, async page => {
    const at = { x: 0.3, y: 0.6, xanchor: 'left', yanchor: 'top' }
    await afterRender(page, () => page.evaluate(at => __editor.apply((r: any) => __api.setLegendPosition(__api.setLegendPosition(r, 'p2', at), 'p3', at), 'legends'), at))
    const result = await apiCommand(page, [], 'arrange', { kind: 'grid', columns: 1 })
    expect(result.warnings).toEqual([{ code: 'guides-reset', panels: ['p2', 'p3'], message: 'The moved legends and colour bars of A and B returned to their automatic places.' }])
  }))

  it('keeps a preferred alias while it still describes the group, and counts only drawn blanks', () => withEditor(bundle, async page => {
    await apiCommand(page, [], 'arrange', { kind: 'grid', columns: 2, lastRow: 'full' })
    expect(await page.evaluate(() => __editor.layoutTarget({ kind: 'featured', side: 'bottom' }).current)).toEqual({ kind: 'featured', side: 'bottom', proportion: 'equal' })
    expect(await page.evaluate(() => __editor.layoutTarget({ kind: 'featured', side: 'top' }).current)).toEqual({ kind: 'grid', columns: 2, lastRow: 'full', proportion: 'equal' })
    const recipe = (layout: object, children: object[]) => ({ format: 'js-patchwork.recipe', version: 1, nextId: 9, root: { kind: 'composition', id: 'g1', layout, children } })
    const panel = (id: string) => ({ kind: 'panel', id, source: 'a' }), blank = (id: string) => ({ kind: 'spacer', id })
    await openParsed(page, recipe({ design: 'AB' }, [panel('p2'), panel('p3'), blank('s4')]))
    expect(await page.evaluate(() => __editor.layoutTarget())).toMatchObject({ cells: 2, blanks: 0 })
    await openParsed(page, recipe({ design: 'AB\nCD' }, [panel('p2'), blank('s3'), panel('p4')]))
    expect(await page.evaluate(() => __editor.layoutTarget())).toMatchObject({ cells: 2, blanks: 2 })
  }))

  it('says it could not check a missing plot instead of calling the plots uniform', () => withEditor(bundle, async page => {
    await openRecipe(page, ['a', 'gone'])
    await apiCommand(page, ['p2', 'p3'], 'makeUniform')
    const before = await page.evaluate(() => ({ recipe: JSON.stringify(__editor.recipe), undo: __editor.canUndo }))
    const again = await apiCommand(page, ['p2', 'p3'], 'makeUniform')
    expect(again).toMatchObject({ ok: true, changed: false, code: 'appearance-unchecked', message: 'Sizes match. Appearance could not be checked for this plot.' })
    expect(again.warnings).toContainEqual(expect.objectContaining({ code: 'missing-source' }))
    expect(await page.evaluate(() => ({ recipe: JSON.stringify(__editor.recipe), undo: __editor.canUndo }))).toEqual(before)
  }))
})
