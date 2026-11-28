import type { Page } from 'playwright-core'
import { expect } from 'vitest'
import { afterRender, clickText } from '../serve'
import { apiCommand, applyOp, command, dragZoom, exportSvg, plotBox, recipeJson, saveAndReopen, statusText, textCentre, typeInto } from './helpers'

/** Each panel's saved x and y ranges. */
type Saved = Record<'p2' | 'p3' | 'p4' | 'p5', { x?: unknown[]; y?: unknown[] }>
const savedRanges = async (page: Page): Promise<Saved> => (await page.evaluate(() => Object.fromEntries(['p2', 'p3', 'p4', 'p5'].map(p => {
  const axes = __api.findPanel(__editor.recipe, p).axes ?? {}
  return [p, { x: axes.x?.range, y: axes.y?.range }]
})))) as Saved
/** How many collected axis runs hold `panel`. */
const runsWith = (page: Page, panel: string) => page.evaluate(p =>
  __editor.figure.layout.meta.compose.collectedAxes.filter((r: any) => r.kind === 'axes' && r.members.some((m: any) => m.panel === p)).length, panel)
const collectAll = (page: Page) => afterRender(page, () => page.evaluate(() => __editor.collectAxes('collect')))

/**
 * In explore mode a zoom on the kept member, or on a hidden one, moves its whole run and saves the range on every
 * member as one undo step; redo and reopen reproduce it; the run stays collected; a hidden member still hovers
 * (axis-collection plan, Task 11). The 2 × 2 is p2 p3 / p4 p5: x runs down columns, y runs along rows.
 */
export async function editorCollectZoom(page: Page) {
  await collectAll(page)
  await dragZoom(page, 'p4', [0.25, 0.35], [0.75, 0.8]) // p4 keeps column 1's x and row 2's y
  let r = await savedRanges(page)
  expect(r.p2.x).toEqual(r.p4.x); expect(r.p5.y).toEqual(r.p4.y)
  expect(r.p4.x).toBeDefined(); expect(r.p3.x).toBeUndefined()
  expect(await runsWith(page, 'p4')).toBe(2) // still collected after the zoom
  await afterRender(page, () => page.evaluate(() => __editor.undo()))
  r = await savedRanges(page)
  expect([r.p2.x, r.p4.x, r.p4.y, r.p5.y]).toEqual([undefined, undefined, undefined, undefined]) // one step
  await afterRender(page, () => page.evaluate(() => __editor.redo()))
  r = await savedRanges(page)
  expect(r.p2.x).toEqual(r.p4.x); expect(r.p2.x).toBeDefined()
  await dragZoom(page, 'p3', [0.25, 0.35], [0.75, 0.8]) // p3's x labels are hidden; its column keeps p5's
  r = await savedRanges(page)
  expect(r.p3.x).toEqual(r.p5.x); expect(r.p3.y).toEqual(r.p2.y); expect(r.p3.x).toBeDefined()
  // A double-click autoscale, from a hidden member and then from a keeper, clears each run it reaches in one step:
  // every source here is automatic (M3 gate, reviewer B).
  const centre = async (id: string) => { const b = await plotBox(page, id); return { x: b.x + b.width / 2, y: b.y + b.height / 2 } }
  const zoomedP3 = r.p3.x
  await page.waitForTimeout(1100) // past history's one-second merge of gestures on the same axes
  let at = await centre('p3')
  await afterRender(page, () => page.mouse.dblclick(at.x, at.y))
  r = await savedRanges(page)
  expect([r.p3.x, r.p5.x, r.p3.y, r.p2.y]).toEqual([undefined, undefined, undefined, undefined])
  expect(r.p4.x, 'another run keeps its zoom').toBeDefined()
  await afterRender(page, () => page.evaluate(() => __editor.undo()))
  r = await savedRanges(page)
  expect(r.p3.x).toEqual(zoomedP3); expect(r.p5.x).toEqual(zoomedP3)
  await page.waitForTimeout(1100)
  at = await centre('p5')
  await afterRender(page, () => page.mouse.dblclick(at.x, at.y))
  r = await savedRanges(page)
  expect([r.p3.x, r.p5.x]).toEqual([undefined, undefined])
  await afterRender(page, () => page.evaluate(() => __editor.undo()))
  r = await savedRanges(page)
  const saved = await saveAndReopen(page)
  expect(await recipeJson(page)).toBe(saved)
  const drawn = await page.evaluate(() => {
    const gd = document.querySelector('.jsp-plot') as any, meta = __editor.figure.layout.meta.compose
    const out = meta.panels.find((p: any) => p.id === 'p3').axisMap.x
    return gd._fullLayout[out === 'x' ? 'xaxis' : `xaxis${out.slice(1)}`].range
  })
  expect(drawn[0]).toBeCloseTo(r.p3.x![0] as number, 6)
  const hovered = await page.evaluate(() => {
    const gd = document.querySelector('.jsp-plot') as any, panel = __editor.figure.layout.meta.compose.panels.find((p: any) => p.id === 'p3')
    const curve = gd._fullData.findIndex((t: any) => t.xaxis === panel.axes.x[0] && t.yaxis === panel.axes.y[0])
    ;(window as any).Plotly.Fx.hover(gd, [{ curveNumber: curve, pointNumber: 0 }], `${panel.axes.x[0]}${panel.axes.y[0]}`)
    return document.querySelectorAll('.jsp-plot .hoverlayer .hovertext').length
  })
  expect(hovered, 'a hidden member still shows hover').toBeGreaterThan(0)
}

/**
 * A run re-decides on every render (axis-collection plan, Task 11): a recipe visibility edit or a source refresh
 * dissolves it, undo collects it again; copying from a fixed reference collects, from an automatic one does not;
 * turning collection off keeps explicit links and saved ranges and writes no derived link; a stale event is ignored;
 * Arrange stays locked.
 */
export async function editorCollectLifecycle(page: Page) {
  await collectAll(page)
  expect(await runsWith(page, 'p2')).toBe(2)
  expect(await page.evaluate(() => __editor.recipe.links)).toBeUndefined() // collection writes no recipe link
  // p2's trace has no legend entry of its own, so only the recipe edit can change it (spec §6.2)
  await applyOp(page, 'setTraceVisibility', 'p2', 'index:["f",0]', 'legendonly')
  expect(await runsWith(page, 'p2')).toBe(0)
  await afterRender(page, () => page.evaluate(() => __editor.undo()))
  expect(await runsWith(page, 'p2')).toBe(2)
  // a refresh that changes g alone dissolves p5's runs, and restoring it collects them again
  await afterRender(page, () => page.evaluate(() => {
    const s = (window as any).__sources
    __editor.setSources({ ...s, g: { ...s.g, data: [{ ...s.g.data[0], x: [1, 2, 3, 4, 5] }] } })
  }))
  expect(await runsWith(page, 'p5')).toBe(0)
  await afterRender(page, () => page.evaluate(() => __editor.setSources((window as any).__sources)))
  expect(await runsWith(page, 'p5')).toBe(2)
  // copy from a fixed reference collects the pair; from an automatic one the reference stays automatic and apart
  await applyOp(page, 'setAxisRange', 'p2', 'x', [10, 30])
  expect(await runsWith(page, 'p4')).toBe(1) // only its row's y run: column 1's x run is apart now
  await command(page, ['p2', 'p4'], 'Copy x range')
  expect(await runsWith(page, 'p4')).toBe(2)
  await command(page, ['p3', 'p5'], 'Copy x range')
  const auto = await page.evaluate(() => ({
    reference: __api.findPanel(__editor.recipe, 'p3').axes?.x?.range,
    apart: !__editor.figure.layout.meta.compose.collectedAxes.some((r: any) => r.kind === 'axes' && r.letter === 'x' && r.members.some((m: any) => m.panel === 'p5')),
    warning: __editor.figure.warnings.find((w: any) => w.code === 'axes-kept')?.message ?? '',
  }))
  expect(auto.reference).toBeUndefined()
  expect(auto.apart).toBe(true)
  expect(auto.warning).toContain('copy a range from a fixed one')
  // turning collection off keeps an explicit link and every saved range
  await command(page, ['p2', 'p4'], 'Link x')
  const kept = await page.evaluate(() => JSON.stringify([__editor.recipe.links, ['p2', 'p3', 'p4', 'p5'].map(p => __api.findPanel(__editor.recipe, p).axes)]))
  await afterRender(page, () => page.evaluate(() => __editor.collectAxes(undefined)))
  expect(await page.evaluate(() => JSON.stringify([__editor.recipe.links, ['p2', 'p3', 'p4', 'p5'].map(p => __api.findPanel(__editor.recipe, p).axes)]))).toBe(kept)
  expect(await page.evaluate(() => 'collectedAxes' in __editor.figure.layout.meta.compose)).toBe(false)
  // an event from the render before a swap changes nothing
  await collectAll(page)
  const before = await recipeJson(page)
  const stale = await page.evaluate(async () => {
    const { started, release, oldRelayout } = __armNextRender()
    __editor.apply((r: any) => __api.swapNodes(r, 'p2', 'p3'), 'swap')
    await started
    release()
    await new Promise(done => { const off = __editor.on('render', () => { off(); done(undefined) }) })
    const after = JSON.stringify(__editor.recipe)
    oldRelayout({ 'xaxis.range': [0, 1] })
    return { changed: JSON.stringify(__editor.recipe) !== after }
  })
  expect(stale.changed).toBe(false)
  expect(await recipeJson(page)).not.toBe(before) // the swap itself went through
  // Arrange (the editor's default here) keeps the run locked: a drag across a plot saves no range
  expect(await page.evaluate(() => __editor.mode)).toBe('arrange')
  const ranges = await savedRanges(page)
  const c = (await page.locator('.jsp-card[data-slot-id="p5"]').boundingBox())!
  await page.mouse.move(c.x + c.width * 0.3, c.y + c.height * 0.4); await page.mouse.down()
  await page.mouse.move(c.x + c.width * 0.7, c.y + c.height * 0.7, { steps: 8 }); await page.mouse.up()
  await page.waitForTimeout(300)
  expect(await savedRanges(page)).toEqual(ranges)
}

/**
 * Collect axes acts on the lowest group holding the selection (the root with none), is one undo step, skips a no-op,
 * and answers not-ready while a render is pending (axis-collection plan, Task 10).
 */
export async function editorCollectCommand(page: Page) {
  const before = await page.evaluate(() => JSON.stringify(__editor.figure))
  expect(await command(page, [], 'Collect axes')).toBe('Axes collected.')
  expect(await page.evaluate(() => __editor.recipe.root.layout.axes)).toBe('collect')
  expect(await page.evaluate(() => __editor.figure.layout.meta.compose.collectedAxes.length)).toBeGreaterThan(0)
  expect(await page.evaluate(() => __editor.collectAxes('collect'))) // a no-op
    .toEqual({ ok: true, changed: false, code: 'already-collected', message: 'Axes are already set that way.', warnings: [] })
  // One undo restores the figure exactly, so the no-op added no step (Review Focus 4).
  await afterRender(page, () => page.evaluate(() => __editor.undo()))
  expect(await page.evaluate(() => JSON.stringify(__editor.figure))).toBe(before)
  expect(await page.evaluate(() => __editor.canUndo)).toBe(false)
  // While a render is held, the command waits for the plot to show the latest change.
  const held = await page.evaluate(() => {
    const gate = (window as any).__holdNextRender()
    ;(window as any).__gate = gate
    __editor.apply((r: any) => __api.setFigureText(r, { title: 'Held' }), 'title')
    return gate.started.then(() => __editor.collectAxes('collect'))
  })
  expect(held).toMatchObject({ ok: false, code: 'not-ready' })
  expect(await page.evaluate(() => __editor.recipe.root.layout.axes)).toBeUndefined()
  await afterRender(page, () => page.evaluate(() => (window as any).__gate.release()))
  expect(await afterRender(page, () => page.evaluate(() => __editor.collectAxes('collect')))).toEqual({ ok: true, changed: true, message: 'Axes collected.', warnings: [] })
  // Task 15: with the gaps shrunk, each card covers its drawn plot area (the sources draw no guides, so a card is
  // its plot) to within 1 px. A resize recomputes the gaps: the figure is compose's at the new size, the cards follow,
  // and an independent composition from the same sources draws the same ranges at that geometry.
  await expectCardsOnPlots(page)
  const rects = () => page.evaluate(() => JSON.stringify(__editor.figure.layout.meta.compose.panels.map((p: any) => p.rect)))
  const wide = await rects()
  await afterRender(page, () => page.evaluate(() => { (document.getElementById('editor') as HTMLElement).style.width = '720px' }))
  const resized = await page.evaluate(() => {
    const plot = document.querySelector('#editor .jsp-plot') as HTMLElement
    const fresh = __api.composeRecipe(__editor.recipe, (window as any).__sources, { width: Math.round(plot.clientWidth), height: Math.round(plot.clientHeight) })
    return { width: plot.clientWidth, same: JSON.stringify(fresh) === JSON.stringify(__editor.figure) }
  })
  expect(resized).toEqual({ width: 720, same: true })
  expect(await rects(), 'the gaps were recomputed for the new width').not.toBe(wide)
  await expectCardsOnPlots(page)
  const oracle = await page.evaluate(async () => {
    const gd = document.querySelector('#editor .jsp-plot') as any, figure = __editor.figure
    const key = (id: string) => `${id[0]}axis${id.slice(1)}`
    const members = figure.layout.meta.compose.collectedAxes.filter((r: any) => r.kind === 'axes').flatMap((r: any) => r.members.map((m: any) => key(m.output)))
    const keep = __api.setAxisCollection(__editor.recipe, __editor.recipe.root.id, 'keep', 'keep')
    // Plotly 2 writes to nested trace objects. Give the control its own copy of the independent inputs.
    const loose = structuredClone(__api.composeRecipe(keep, (window as any).__sources, { width: gd.clientWidth, height: gd.clientHeight }))
    for (const k of Object.keys(loose.layout).filter(k => /^[xy]axis\d*$/.test(k))) {
      loose.layout[k] = { ...loose.layout[k], domain: figure.layout[k].domain }
    }
    const scratch = document.createElement('div')
    Object.assign(scratch.style, { position: 'absolute', left: '0', top: '0', width: `${gd.clientWidth}px`, height: `${gd.clientHeight}px` })
    document.body.append(scratch)
    await (window as any).Plotly.newPlot(scratch, loose.data, loose.layout)
    const differ = members.filter((k: string) => {
      const [a, b] = [gd._fullLayout[k].range, (scratch as any)._fullLayout[k].range]
      return Math.abs(a[0] - b[0]) > 1e-9 || Math.abs(a[1] - b[1]) > 1e-9
    })
    ;(window as any).Plotly.purge(scratch)
    scratch.remove()
    return { members: members.length, differ }
  })
  expect(oracle.members).toBeGreaterThan(0)
  expect(oracle.differ).toEqual([])
}

/** Every panel's card covers its drawn plot area to within 1 px. */
async function expectCardsOnPlots(page: Page) {
  const off = await page.evaluate(() => {
    const gd = document.querySelector('#editor .jsp-plot') as any, fl = gd._fullLayout, g = gd.getBoundingClientRect()
    const axis = (id: string) => fl[`${id[0]}axis${id.slice(1)}`]
    return __editor.figure.layout.meta.compose.panels.map((p: any) => {
      const card = document.querySelector(`.jsp-card[data-slot-id="${p.id}"]`)!.getBoundingClientRect()
      const xa = axis(p.axes.x[0]), ya = axis(p.axes.y[0])
      return [p.id, Math.max(Math.abs(card.left - g.left - xa._offset), Math.abs(card.width - xa._length), Math.abs(card.top - g.top - ya._offset), Math.abs(card.height - ya._length))]
    }) as Array<[string, number]>
  })
  expect(off.filter(([, d]) => d >= 1), 'cards off their plots by 1 px or more').toEqual([])
}

/**
 * The demo's Collect axes button toggles the lowest group holding the selection and keeps that group's own
 * axisTitles both ways; the other group is untouched (editor usability, Task 4; recipe 'nested': g2 collects, g5 not).
 */
export async function editorCollectToggleKeepsTitles(page: Page) {
  await applyOp(page, 'setAxisCollection', 'g2', 'collect', 'keep')
  const layouts = () => page.evaluate(() => {
    const groups = __editor.recipe.root.children as Array<{ id: string; layout: Record<string, unknown> }>
    return Object.fromEntries(groups.map(g => [g.id, { axes: g.layout.axes, axisTitles: g.layout.axisTitles }]))
  })
  const g5 = (await layouts()).g5
  expect(await command(page, ['p3'], 'Collect axes')).toBe('Axes no longer collected.')
  expect(await layouts()).toEqual({ g2: { axes: undefined, axisTitles: 'keep' }, g5 })
  expect(await command(page, ['p3'], 'Collect axes')).toBe('Axes collected.')
  expect(await layouts()).toEqual({ g2: { axes: 'collect', axisTitles: 'keep' }, g5 })
  expect(await statusText(page)).toBe('Axes collected.')
  // Axes off with titles still shared says both, never "Axes collected." (maintainer review, 2026-11-27).
  await applyOp(page, 'setAxisCollection', 'g2', 'collect', 'collect')
  expect(await command(page, ['p3'], 'Collect axes')).toBe('Axes no longer collected. Axis titles collected.')
  expect(await layouts()).toEqual({ g2: { axes: undefined, axisTitles: 'collect' }, g5 })
  expect(await page.evaluate(() => __editor.figure.layout.meta.compose.collectedAxes.filter((r: any) => r.group === 'g2').map((r: any) => r.kind)), 'only title runs')
    .toEqual(expect.arrayContaining(['titles']))
  expect(await page.evaluate(() => __editor.figure.layout.meta.compose.collectedAxes.some((r: any) => r.group === 'g2' && r.kind === 'axes'))).toBe(false)
}

/**
 * Equal widths and Make uniform judge their sizes-not-equal warning from the layout the proposed recipe will draw
 * (axis-collection plan, Task 13). The demo is a row of two rows, g2 [p3 p4] collecting and g5 [p6 p7] not: equal
 * weights make p3 and p6 equal for the recipe alone, but g2's freed gap widens p3.
 */
export async function editorCollectSizes(page: Page) {
  const width = (id: string) => page.evaluate(id => {
    const gd = document.querySelector('.jsp-plot') as any, panel = __editor.figure.layout.meta.compose.panels.find((p: any) => p.id === id)
    const xa = gd._fullLayout[panel.axes.x[0] === 'x' ? 'xaxis' : `xaxis${panel.axes.x[0].slice(1)}`]
    return xa._length as number
  }, id)
  const codes = (r: { warnings?: Array<{ code: string }> }) => (r.warnings ?? []).map(w => w.code)
  const widths = await apiCommand(page, ['p3', 'p6'], 'equalSizes', 'width')
  expect(codes(widths)).toContain('sizes-not-equal')
  expect(Math.abs(await width('p3') - await width('p6'))).toBeGreaterThan(1) // the drawn plots agree with the warning
  expect(codes(await apiCommand(page, ['p3', 'p6'], 'makeUniform'))).toContain('sizes-not-equal')
  await applyOp(page, 'setAxisCollection', 'g2', undefined)
  expect(codes(await apiCommand(page, ['p3', 'p6'], 'equalSizes', 'width'))).not.toContain('sizes-not-equal')
  expect(Math.abs(await width('p3') - await width('p6'))).toBeLessThan(0.5)
}

/**
 * The shared title stands for every member: editing it sets all four titles in one undo step, a drag snaps it back,
 * and no blanked member shows a "Click to enter" placeholder, in the page or the export (axis-collection plan,
 * Task 12).
 */
export async function editorCollectTitles(page: Page) {
  await collectAll(page)
  const titles = () => page.evaluate(() => ['p2', 'p3', 'p4', 'p5'].map(p => __api.findPanel(__editor.recipe, p).axes?.x?.title))
  await clickText(page, 'mpg')
  await typeInto(page, 'Miles')
  expect(await titles()).toEqual(['Miles', 'Miles', 'Miles', 'Miles'])
  await afterRender(page, () => page.evaluate(() => __editor.undo()))
  expect(await titles()).toEqual([undefined, undefined, undefined, undefined])
  const before = (await textCentre(page, 'mpg'))!
  await afterRender(page, async () => {
    await page.mouse.move(before.x, before.y); await page.mouse.down()
    await page.mouse.move(before.x + 40, before.y - 60, { steps: 8 }); await page.mouse.up()
  })
  const after = (await textCentre(page, 'mpg'))!
  expect(Math.abs(after.x - before.x) + Math.abs(after.y - before.y), 'the shared title snaps back').toBeLessThan(1)
  expect(await page.evaluate(() => Array.from(document.querySelectorAll('.jsp-plot svg text')).map(t => t.textContent).filter(t => t?.startsWith('Click to enter') && t.includes('axis title')))).toEqual([]) // the figure's own title placeholder is the editor's, not collection's
  expect(await exportSvg(page)).not.toContain('Click to enter')
}
