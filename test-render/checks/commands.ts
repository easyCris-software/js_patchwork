import type { Page } from 'playwright-core'
import { expect } from 'vitest'
import { afterRender } from '../serve'
import { applyOp, command, dragGuide, dragZoom, plotBox, recordWarnings, warnings, xRange } from './helpers'

/** Matches C's appearance to A without touching C's series colours. */
export async function editorMatchAppearance(page: Page) {
  await applyOp(page, 'setAxisStyle', ['p2'], 'both', { gridcolor: 'red', showgrid: true })
  const before = await page.evaluate(() => __renderedTraceColorsByUid())
  const result = await command(page, ['p2', 'p4'], 'Match appearance')
  expect(result).toEqual({ ok: true, warnings: [] })
  const after = await page.evaluate(() => {
    const gd = document.querySelector('.jsp-plot') as any
    return { a: gd.layout.xaxis.gridcolor, c: gd.layout.xaxis3.gridcolor, cy: gd.layout.yaxis4.gridcolor, colors: __renderedTraceColorsByUid() }
  })
  expect([after.a, after.c, after.cy]).toEqual(['red', 'red', 'red'])
  expect(after.colors).toEqual(before)
}

/** Evens widths after setTrackSizes([2,1,1]). */
export async function editorEqualSizes(page: Page) {
  await applyOp(page, 'setTrackSizes', 'g1', { widths: [2, 1, 1] })
  // Equal widths evens the plotting areas, as patchwork's weights do; cards also hold the guide strips (M1, M2).
  const widths = () => Promise.all(['p2', 'p3', 'p4'].map(async id => (await plotBox(page, id)).width))
  const uneven = await widths()
  expect(uneven[0]! - uneven[1]!).toBeGreaterThan(50)
  expect(await command(page, ['p2', 'p3', 'p4'], 'Equal widths')).toEqual({ ok: true, warnings: [] })
  const even = await widths()
  for (const w of even) expect(Math.abs(w - even[0]!)).toBeLessThan(1)
}

/** Runs Make uniform as one undoable step. */
export async function editorMakeUniform(page: Page) {
  await applyOp(page, 'setAxisStyle', ['p2'], 'both', { gridcolor: 'red', showgrid: true })
  await applyOp(page, 'setTrackSizes', 'g1', { widths: [2, 1, 1] })
  const before = await page.evaluate(() => JSON.stringify(__editor.recipe))
  expect((await command(page, ['p2', 'p3', 'p4'], 'Make uniform')).ok).toBe(true)
  const after = await page.evaluate(() => ({ c: __api.findPanel(__editor.recipe, 'p4').axisStyle?.x?.gridcolor, widths: __editor.recipe.root.layout.widths }))
  expect(after).toEqual({ c: 'red', widths: [2, 2, 2] })
  await afterRender(page, () => page.getByRole('button', { name: 'Undo', exact: true }).click())
  expect(await page.evaluate(() => JSON.stringify(__editor.recipe))).toBe(before)
}

/** Copies a numeric x range; different axis titles copy with a titles-differ warning naming the panel and axis. */
export async function editorCopyRange(page: Page) {
  const ok = await command(page, ['p2', 'p4'], 'Copy x range')
  expect(ok.ok).toBe(true)
  const live = await page.evaluate(() => [...(document.querySelector('.jsp-plot') as any).layout.xaxis.range])
  expect(await xRange(page, 'p4')).toEqual(live)
  await applyOp(page, 'setAxisTitle', 'p2', 'x', 'Time (s)')
  await applyOp(page, 'setAxisTitle', 'p4', 'x', 'Time (ms)')
  const titled = await command(page, ['p2', 'p4'], 'Copy x range')
  expect(titled.ok).toBe(true)
  expect(titled.warnings![0]!.code).toBe('titles-differ')
  expect(titled.warnings![0]!.message.startsWith("Panel C's x axis: ")).toBe(true)
}

/** Refuses category axes, axes of another type and a lone selection, changing nothing. */
export async function editorCopyRangeRefused(page: Page) {
  const before = await page.evaluate(() => ({ recipe: JSON.stringify(__editor.recipe), canUndo: __editor.canUndo }))
  expect(await command(page, ['p2', 'p3'], 'Copy x range')).toMatchObject({ ok: false, code: 'type-differs' })
  expect(await command(page, ['p2'], 'Copy x range')).toMatchObject({ ok: false, code: 'need-selection' })
  expect(await page.evaluate(() => ({ recipe: JSON.stringify(__editor.recipe), canUndo: __editor.canUndo }))).toEqual(before)
  await afterRender(page, () => page.evaluate(() => __editor.setSources({ ...__sources, d: { data: [{ type: 'bar', name: 'E', x: ['north', 'south', 'east'], y: [2, 1, 3] }] } })))
  await afterRender(page, () => page.evaluate(() => __editor.apply((r: any) => __api.addPanel(r, 'd').recipe, 'add')))
  const added = await page.evaluate(() => ({ recipe: JSON.stringify(__editor.recipe), canUndo: __editor.canUndo }))
  const d = await page.evaluate(() => __api.allPanels(__editor.recipe).find((p: any) => p.source === 'd').id as string)
  expect(await command(page, ['p3', d], 'Copy x range')).toMatchObject({ ok: false, code: 'categories-differ' })
  expect(await page.evaluate(() => ({ recipe: JSON.stringify(__editor.recipe), canUndo: __editor.canUndo }))).toEqual(added)
}

/** Links x axes so zooming one moves the other, refuses categories that differ, and unlinks them. */
export async function editorLinkAxes(page: Page) {
  expect((await command(page, ['p2', 'p4'], 'Link x')).ok).toBe(true)
  await dragZoom(page, 'p2', [0.2, 0.3], [0.6, 0.7])
  const a = await xRange(page, 'p2'), c = await xRange(page, 'p4')
  expect(Array.isArray(a)).toBe(true); expect(c).toEqual(a)
  expect(await page.evaluate(() => (document.querySelector('.jsp-plot') as any).layout.xaxis3.matches)).toBe('x')
  expect((await command(page, ['p2'], 'Unlink x')).ok).toBe(true)
  expect(await page.evaluate(() => __editor.recipe.links)).toBeUndefined()
  await dragZoom(page, 'p2', [0.3, 0.3], [0.5, 0.6])
  expect(await xRange(page, 'p2')).not.toEqual(a)
  expect(await xRange(page, 'p4')).toEqual(c)
  await afterRender(page, () => page.evaluate(() => __editor.setSources({ ...__sources, d: { data: [{ type: 'bar', name: 'E', x: ['north', 'south', 'east'], y: [2, 1, 3] }] } })))
  await afterRender(page, () => page.evaluate(() => __editor.apply((r: any) => __api.addPanel(r, 'd').recipe, 'add')))
  const d = await page.evaluate(() => __api.allPanels(__editor.recipe).find((p: any) => p.source === 'd').id as string)
  expect(await command(page, ['p3', d], 'Link x')).toMatchObject({ ok: false, code: 'categories-differ' })
  expect(await page.evaluate(() => __editor.recipe.links)).toBeUndefined()
}

/** Suspends a three-axis link when a refreshed source becomes incompatible, and restores it. */
export async function editorLinkSuspended(page: Page) {
  await afterRender(page, () => page.evaluate(() => __editor.setRecipe(__api.createRecipe(['a', 'c', 'a']))))
  expect((await command(page, ['p2', 'p3', 'p4'], 'Link x')).ok).toBe(true)
  const matches = () => page.evaluate(() => ['xaxis2', 'xaxis3'].map(k => __editor.figure.layout[k].matches))
  expect(await matches()).toEqual(['x', 'x'])
  await recordWarnings(page)
  await afterRender(page, () => page.evaluate(() => __editor.setSources({ ...__sources, c: { figure: __sources.c, revision: 'c2', axisFacts: { x: { type: 'log' } } } })))
  expect(await matches()).toEqual([undefined, undefined])
  expect(await warnings(page)).toContain('link-skipped')
  await afterRender(page, () => page.evaluate(() => __editor.setSources({ ...__sources, c: { figure: __sources.c, revision: 'c3', axisFacts: { x: { type: 'linear' } } } })))
  expect(await matches()).toEqual(['x', 'x'])
}

/**
 * After a legend drag and a colour-bar drag, resetGuides() returns both to their strips in one undo step, and
 * answers not-ready while a render is pending. (Recipe 'bars', with a render that can be held.)
 */
export async function editorResetGuides(page: Page) {
  const legend = '.jsp-plot .infolayer .legend .bg', bar = '.jsp-plot .infolayer g.colorbar .cbfills'
  const box = async (selector: string) => (await page.locator(selector).first().boundingBox())!
  const automatic = { legend: await box(legend), bar: await box(bar) }
  await dragGuide(page, legend, 'corner', -160, 90)
  await dragGuide(page, bar, 'centre', -160, 90)
  const stored = () => page.evaluate(() => ({ legend: __api.findPanel(__editor.recipe, 'p2').legend ?? null, bars: __api.findPanel(__editor.recipe, 'p3').colorbars ?? null }))
  const dragged = await stored()
  expect(dragged.legend).not.toBeNull(); expect(dragged.bars).not.toBeNull()
  // Mid-render it answers not-ready and changes nothing.
  const pending = await page.evaluate(async () => {
    const editor = window.__editor, gate = window.__armNextRender()
    editor.apply((r: any) => window.__api.setPanelTitle(r, 'p2', 'Held'), 'title')
    await gate.started
    const before = JSON.stringify(editor.recipe), result = editor.resetGuides()
    const unchanged = JSON.stringify(editor.recipe) === before
    const rendered = new Promise<void>(done => { const off = editor.on('render', () => { off(); done() }) })
    gate.release(); await rendered
    return { code: result.ok ? 'ok' : result.code, unchanged }
  })
  expect(pending).toEqual({ code: 'not-ready', unchanged: true })
  await afterRender(page, () => page.evaluate(() => __editor.undo())) // the held title
  const result = await afterRender(page, () => page.evaluate(() => __editor.resetGuides()))
  expect(result).toEqual({ ok: true, warnings: [] })
  expect(await stored()).toEqual({ legend: null, bars: null })
  const near = (a: { x: number; y: number }, b: { x: number; y: number }, what: string) => {
    expect(Math.abs(a.x - b.x), `${what} x`).toBeLessThanOrEqual(1.5); expect(Math.abs(a.y - b.y), `${what} y`).toBeLessThanOrEqual(1.5)
  }
  near(await box(legend), automatic.legend, 'legend back in its strip'); near(await box(bar), automatic.bar, 'bar back in its strip')
  // One undo restores both drops.
  await afterRender(page, () => page.evaluate(() => __editor.undo()))
  expect(await stored()).toEqual(dragged)
}
