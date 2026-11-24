import type { Page } from 'playwright-core'
import { describe, expect, it } from 'vitest'
import { afterRender, useBrowser, withEditor } from './serve'

useBrowser()

/** Applies an operation through the editor and waits for its render. */
const applyOp = (page: Page, op: string, ...args: unknown[]) =>
  afterRender(page, () => page.evaluate(({ op, args }) => __editor.apply((r: any) => __api[op](r, ...args), op), { op, args }))
/** Runs an editor command with a selection; waits for the render when it changed something. */
async function command(page: Page, selection: string[], name: string, ...args: unknown[]) {
  const renders = await page.evaluate(() => window.__renderCount)
  const result = await page.evaluate(({ selection, name, args }) => { __editor.select(selection); return __editor[name](...args) }, { selection, name, args })
  if (result.ok) await page.waitForFunction(n => window.__renderCount > n, renders, { timeout: 10000 }).catch(() => undefined)
  return result as { ok: boolean; code?: string; reason?: string; warnings?: Array<{ code: string; message: string }> }
}
/** A real drag-zoom inside a panel's plotting area. */
async function zoom(page: Page, panel: string, from: [number, number], to: [number, number]) {
  const card = (await page.locator(`.jsp-card[data-slot-id="${panel}"]`).boundingBox())!
  await afterRender(page, async () => {
    await page.mouse.move(card.x + card.width * from[0], card.y + card.height * from[1]); await page.mouse.down()
    await page.mouse.move(card.x + card.width * to[0], card.y + card.height * to[1], { steps: 8 }); await page.mouse.up()
  })
}
const xRange = (page: Page, panel: string) => page.evaluate(p => __api.findPanel(__editor.recipe, p).axes?.x?.range, panel)

describe.each(['plotly2', 'plotly4'])('editor commands with %s', bundle => {
  it("matches C's appearance to A without touching C's series colours", () => withEditor(bundle, async page => {
    await applyOp(page, 'setAxisStyle', ['p2'], 'both', { gridcolor: 'red', showgrid: true })
    const before = await page.evaluate(() => __renderedTraceColorsByUid())
    const result = await command(page, ['p2', 'p4'], 'matchAppearance')
    expect(result).toEqual({ ok: true, warnings: [] })
    const after = await page.evaluate(() => {
      const gd = document.querySelector('.jsp-plot') as any
      return { a: gd.layout.xaxis.gridcolor, c: gd.layout.xaxis3.gridcolor, cy: gd.layout.yaxis4.gridcolor, colors: __renderedTraceColorsByUid() }
    })
    expect([after.a, after.c, after.cy]).toEqual(['red', 'red', 'red'])
    expect(after.colors).toEqual(before)
  }))

  it('evens widths after setTrackSizes([2,1,1])', () => withEditor(bundle, async page => {
    await applyOp(page, 'setTrackSizes', 'g1', { widths: [2, 1, 1] })
    const widths = () => page.evaluate(() => ['p2', 'p3', 'p4'].map(id => document.querySelector(`.jsp-card[data-slot-id="${id}"]`)!.getBoundingClientRect().width))
    const uneven = await widths()
    expect(uneven[0]! - uneven[1]!).toBeGreaterThan(50)
    expect(await command(page, ['p2', 'p3', 'p4'], 'equalSizes', 'width')).toEqual({ ok: true, warnings: [] })
    const even = await widths()
    for (const w of even) expect(Math.abs(w - even[0]!)).toBeLessThan(1)
  }))

  it('copies a numeric x range, and refuses category axes with different categories without changing anything', () =>
    withEditor(bundle, async page => {
      const ok = await command(page, ['p2', 'p4'], 'copyRange', 'x')
      expect(ok.ok).toBe(true)
      const live = await page.evaluate(() => [...(document.querySelector('.jsp-plot') as any).layout.xaxis.range])
      expect(await xRange(page, 'p4')).toEqual(live)
      const before = await page.evaluate(() => ({ recipe: JSON.stringify(__editor.recipe), canUndo: __editor.canUndo }))
      const refused = await command(page, ['p2', 'p3'], 'copyRange', 'x')
      expect(refused).toMatchObject({ ok: false, code: 'type-differs' })
      expect(await page.evaluate(() => ({ recipe: JSON.stringify(__editor.recipe), canUndo: __editor.canUndo }))).toEqual(before)
      expect(await command(page, ['p2'], 'copyRange', 'x')).toMatchObject({ ok: false, code: 'need-selection' })
    }))

  it('links x axes so zooming one moves the other, and unlinks them', () => withEditor(bundle, async page => {
    expect((await command(page, ['p2', 'p4'], 'linkAxes', 'x')).ok).toBe(true)
    await zoom(page, 'p2', [0.2, 0.3], [0.6, 0.7])
    const a = await xRange(page, 'p2'), c = await xRange(page, 'p4')
    expect(Array.isArray(a)).toBe(true); expect(c).toEqual(a)
    expect(await page.evaluate(() => (document.querySelector('.jsp-plot') as any).layout.xaxis3.matches)).toBe('x')
    expect((await command(page, ['p2'], 'unlinkAxes', 'x')).ok).toBe(true)
    expect(await page.evaluate(() => __editor.recipe.links)).toBeUndefined()
    await zoom(page, 'p2', [0.3, 0.3], [0.5, 0.6])
    expect(await xRange(page, 'p2')).not.toEqual(a)
    expect(await xRange(page, 'p4')).toEqual(c)
  }))

  it('suspends a three-axis link when a refreshed source becomes incompatible, and restores it', () => withEditor(bundle, async page => {
    await afterRender(page, () => page.evaluate(() => __editor.setRecipe(__api.createRecipe(['a', 'c', 'a']))))
    expect((await command(page, ['p2', 'p3', 'p4'], 'linkAxes', 'x')).ok).toBe(true)
    const matches = () => page.evaluate(() => ['xaxis2', 'xaxis3'].map(k => __editor.figure.layout[k].matches))
    expect(await matches()).toEqual(['x', 'x'])
    const warnings = await page.evaluate(() => { (window as any).__warnings = []; __editor.on('warning', (w: any) => (window as any).__warnings.push(w.code)); return true })
    expect(warnings).toBe(true)
    await afterRender(page, () => page.evaluate(() => __editor.setSources({ ...__sources, c: { figure: __sources.c, revision: 'c2', axisFacts: { x: { type: 'log' } } } })))
    expect(await matches()).toEqual([undefined, undefined])
    expect(await page.evaluate(() => (window as any).__warnings)).toContain('link-skipped')
    await afterRender(page, () => page.evaluate(() => __editor.setSources({ ...__sources, c: { figure: __sources.c, revision: 'c3', axisFacts: { x: { type: 'linear' } } } })))
    expect(await matches()).toEqual(['x', 'x'])
  }))

  it('runs Make uniform as one undoable step', () => withEditor(bundle, async page => {
    await applyOp(page, 'setAxisStyle', ['p2'], 'both', { gridcolor: 'red', showgrid: true })
    await applyOp(page, 'setTrackSizes', 'g1', { widths: [2, 1, 1] })
    const before = await page.evaluate(() => JSON.stringify(__editor.recipe))
    expect((await command(page, ['p2', 'p3', 'p4'], 'makeUniform')).ok).toBe(true)
    const after = await page.evaluate(() => ({ c: __api.findPanel(__editor.recipe, 'p4').axisStyle?.x?.gridcolor, widths: __editor.recipe.root.layout.widths }))
    expect(after).toEqual({ c: 'red', widths: [2, 2, 2] })
    await afterRender(page, () => page.evaluate(() => __editor.undo()))
    expect(await page.evaluate(() => JSON.stringify(__editor.recipe))).toBe(before)
  }))

  it('prefixes a titles-differ warning with the panel and axis', () => withEditor(bundle, async page => {
    await applyOp(page, 'setAxisTitle', 'p2', 'x', 'Time (s)')
    await applyOp(page, 'setAxisTitle', 'p4', 'x', 'Time (ms)')
    const result = await command(page, ['p2', 'p4'], 'copyRange', 'x')
    expect(result.ok).toBe(true)
    expect(result.warnings![0]!.code).toBe('titles-differ')
    expect(result.warnings![0]!.message.startsWith("Panel C's x axis: ")).toBe(true)
  }))
})
