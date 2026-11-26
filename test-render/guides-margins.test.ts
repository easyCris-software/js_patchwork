// Review P2: a guide dropped inside the figure stays where it was dropped when Plotly's automargin widens the
// margins (long y-axis labels: 60 → hundreds of px), through the drop, a resize and a reopen. Both bundles.
import { describe, expect, it } from 'vitest'
import { dragGuide, exportSvg, saveAndReopen } from './checks/helpers'
import { afterRender, useBrowser, withEditor } from './serve'

useBrowser()

type Page = import('playwright-core').Page
const bar = '.jsp-plot .infolayer g.colorbar .cbfills'
const box = async (page: Page) => (await page.locator(bar).first().boundingBox())!
const figureBox = (page: Page) => page.evaluate(() => { const r = document.querySelector('.jsp-plot .main-svg')!.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } })

describe.each(['plotly2', 'plotly4'])('a dragged guide with automatic margins on %s', bundle => {
  it('stays where it was dropped through the drop, a resize and a reopen', () => withEditor(bundle, async page => {
    const left = await page.evaluate(() => (document.querySelector('.jsp-plot') as any)._fullLayout._size.l)
    expect(left, 'automargin widened the left margin').toBeGreaterThan(150)
    // Drop the bar's centre at the figure's centre.
    const before = await box(page), fig = await figureBox(page)
    const dx = fig.x + fig.width / 2 - (before.x + before.width / 2), dy = fig.y + fig.height / 2 - (before.y + before.height / 2)
    await dragGuide(page, bar, 'centre', dx, dy)
    await settleWithin(page)
    const dropped = await box(page)
    expect(Math.abs(dropped.x - (before.x + dx)), 'dropped x').toBeLessThanOrEqual(6)
    expect(Math.abs(dropped.y - (before.y + dy)), 'dropped y').toBeLessThanOrEqual(6)
    // A resize keeps it at the same fraction of the figure.
    const fraction = (b: { x: number; width: number }, f: { x: number; width: number }) => (b.x + b.width / 2 - f.x) / f.width
    const at = fraction(dropped, fig)
    await afterRender(page, () => page.evaluate(() => { document.getElementById('editor')!.style.width = '800px' }))
    await settleWithin(page)
    expect(Math.abs(fraction(await box(page), await figureBox(page)) - at) * (await figureBox(page)).width, 'after a resize').toBeLessThanOrEqual(6)
    await afterRender(page, () => page.evaluate(() => { document.getElementById('editor')!.style.width = '' }))
    await settleWithin(page)
    // Reopened in a fresh editor, which knows no drawn margins yet: its first render places the guide with the
    // composed ones, and the corrective render puts it back where it was dropped (M4 review fixes, reviewer B).
    await saveAndReopen(page)
    await settleWithin(page)
    const reopened = await box(page)
    expect(Math.abs(reopened.x - dropped.x), 'reopened x').toBeLessThanOrEqual(6)
    expect(Math.abs(reopened.y - dropped.y), 'reopened y').toBeLessThanOrEqual(6)
  }, { recipe: 'margins' }))

  it("keeps a dragged guide's anchor and length at two sizes and in a fresh export with long labels (T22)", () => withEditor(bundle, async page => {
    const before = await box(page), fig = await figureBox(page)
    await dragGuide(page, bar, 'centre', fig.x + fig.width / 2 - (before.x + before.width / 2), fig.y + fig.height / 2 - (before.y + before.height / 2))
    await settleWithin(page)
    const stored = () => page.evaluate(() => Object.values(__api.findPanel(__editor.recipe, 'p2').colorbars ?? {})[0] as { xanchor: string; yanchor: string })
    const drawnAnchors = () => page.evaluate(() => { const b = (document.querySelector('.jsp-plot') as any)._fullData[0].colorbar; return { xanchor: b.xanchor, yanchor: b.yanchor } })
    const kept = await stored()
    expect(await drawnAnchors(), 'drawn with the anchors it was stored with').toEqual({ xanchor: kept.xanchor, yanchor: kept.yanchor })
    const length = (await box(page)).height
    for (const width of ['800px', '']) {
      await afterRender(page, () => page.evaluate(w => { document.getElementById('editor')!.style.width = w }, width))
      await settleWithin(page)
      expect(await stored(), `stored anchors at width ${width || 'default'}`).toEqual(kept)
      expect(await drawnAnchors()).toEqual({ xanchor: kept.xanchor, yanchor: kept.yanchor })
      expect(Math.abs((await box(page)).height - length), `bar length at width ${width || 'default'}`).toBeLessThanOrEqual(1)
    }
    // A fresh export draws the bar once, with the same length.
    const svg = await exportSvg(page)
    const exported = await page.evaluate(s => {
      const doc = new DOMParser().parseFromString(s, 'image/svg+xml'), fills = doc.querySelectorAll('g.colorbar .cbfills rect')
      return { bars: doc.querySelectorAll('g.colorbar').length, height: Array.from(fills).reduce((sum, r) => sum + Number(r.getAttribute('height') ?? 0), 0) }
    }, svg)
    expect(exported.bars).toBe(1)
    expect(Math.abs(exported.height - length), 'exported bar length').toBeLessThanOrEqual(2)
  }, { recipe: 'margins' }))
})

// ---- Automatic side margins in the editor (auto-margins plan, Task 6). The core-only fixture has Plotly's automargin
// off, so only the margin compose sizes can make room for its long labels; the native-automargin fixture above stays.
const LONG = ['A rather long category label, number one', 'A rather long category label, number two', 'A rather long category label, number three']
const heatmap = (labels: string[]) => ({ m: { data: [{ type: 'heatmap', y: labels, z: [[1, 2, 3], [3, 1, 2], [2, 3, 1]], colorbar: { title: { text: 'Level' }, len: 0.5 } }], layout: { yaxis: { automargin: false } } } })
/** Waits until no render has started for 400 ms, for at most `limit` ms. */
async function settleWithin(page: Page, limit = 10_000) {
  const end = Date.now() + limit
  for (let last = -1; Date.now() < end;) {
    const now = await page.evaluate(() => window.__renderCount)
    if (now === last) return
    last = now
    await page.waitForTimeout(400)
  }
  throw new Error(`renders did not settle within ${limit} ms`)
}
/** The composed margins, and the ones compose gives the same recipe and sources at the editor's figure size in the page. */
const margins = (page: Page, sources: unknown) => page.evaluate(s => {
  const f = __editor.figure, size = { width: f.layout.width, height: f.layout.height }
  return { composed: { ...f.layout.margin }, recomposed: { ...__api.composeRecipe(__editor.recipe, s, size).layout.margin }, drawn: { l: (document.querySelector('.jsp-plot') as any)._fullLayout._size.l }, width: f.layout.width as number }
}, sources)
/** The dragged bar's centre as a fraction of the drawn figure, and how many bars are drawn. */
const guideAt = (page: Page) => page.evaluate(sel => {
  const fig = document.querySelector('.jsp-plot .main-svg')!.getBoundingClientRect(), bars = document.querySelectorAll('.jsp-plot .infolayer g.colorbar')
  const b = document.querySelector(sel)!.getBoundingClientRect()
  return { fx: (b.x + b.width / 2 - fig.x) / fig.width, fy: (b.y + b.height / 2 - fig.y) / fig.height, width: fig.width, height: fig.height, bars: bars.length }
}, bar)

// A guide position refers to the anchored corner/side of the complete colour bar, including ticks and padding.
async function atStoredAnchor(page: Page, label: string, exported = false) {
  const offsets = await page.evaluate(async exported => {
    let host: HTMLDivElement | undefined
    if (exported) {
      const uri = await __editor.exportImage({ format: 'svg' })
      host = document.createElement('div')
      host.innerHTML = decodeURIComponent(uri.slice(uri.indexOf(',') + 1))
      document.body.append(host)
    }
    try {
      const svg = host ? host.querySelector('svg')! : document.querySelector('.jsp-plot .main-svg')!
      const frame = svg.getBoundingClientRect()
      const bars = (host ?? document.querySelector('.jsp-plot')!).querySelectorAll('.infolayer g.colorbar .cbbg')
      const box = bars[0]!.getBoundingClientRect()
      const pos = Object.values(__api.findPanel(__editor.recipe, 'p2').colorbars ?? {})[0] as import('../src/types').GuidePosition
      const x = pos.xanchor === 'left' ? box.left : pos.xanchor === 'right' ? box.right : box.left + box.width / 2
      const y = pos.yanchor === 'top' ? box.top : pos.yanchor === 'bottom' ? box.bottom : box.top + box.height / 2
      return { count: bars.length, x: x - frame.left - pos.x * frame.width, y: y - frame.top - (1 - pos.y) * frame.height }
    } finally { host?.remove() }
  }, exported)
  expect(offsets.count, label).toBe(1)
  expect(Math.abs(offsets.x), label + ' x anchor').toBeLessThanOrEqual(2)
  expect(Math.abs(offsets.y), label + ' y anchor').toBeLessThanOrEqual(2)
}

describe.each(['plotly2', 'plotly4'])('automatic margins in the editor on %s', bundle => {
  it('the editor composes the sized margin itself, as composeRecipe does; Plotly only draws it', () => withEditor(bundle, async page => {
    const core = await margins(page, await page.evaluate(() => __sources))
    expect(core.composed).toEqual(core.recomposed)
    expect(core.composed.l).toBeGreaterThan(60)
    expect(Math.abs(core.drawn.l - core.composed.l), 'without automargin, Plotly draws the composed left margin').toBeLessThanOrEqual(0.5)
  }, { recipe: 'core-margins' }))

  it('with automargin on, the composed margin is the core sizing and Plotly may widen only the drawn one', () => withEditor(bundle, async page => {
    const native = await margins(page, await page.evaluate(() => __sources))
    expect(native.composed).toEqual(native.recomposed)
    expect(native.composed.l).toBeGreaterThan(60)
    expect(native.drawn.l).toBeGreaterThanOrEqual(native.composed.l - 0.5)
  }, { recipe: 'margins' }))

  it('a dragged guide keeps its figure fraction through a capping resize, a reopen and label edits; short labels drop the margin back', () => withEditor(bundle, async page => {
    const before = await box(page), fig = await figureBox(page)
    await dragGuide(page, bar, 'centre', fig.x + fig.width / 2 - (before.x + before.width / 2), fig.y + fig.height / 2 - (before.y + before.height / 2))
    await settleWithin(page)
    const saved = await guideAt(page)
    expect(saved.bars).toBe(1)
    const stays = async (label: string) => {
      const now = await guideAt(page)
      expect(now.bars, `${label}: one bar`).toBe(1)
      expect(Math.abs(now.fx - saved.fx) * now.width, `${label}: x`).toBeLessThanOrEqual(6)
      expect(Math.abs(now.fy - saved.fy) * now.height, `${label}: y`).toBeLessThanOrEqual(6)
    }
    // Narrow enough that the labels need more than a third of the figure: the composed margin stops at the cap and warns.
    const full = await margins(page, await page.evaluate(() => __sources))
    await afterRender(page, () => page.evaluate(() => { document.getElementById('editor')!.style.width = '780px' }))
    await settleWithin(page)
    const narrow = await margins(page, await page.evaluate(() => __sources))
    expect(narrow.composed.l).toBeLessThan(full.composed.l)
    expect(narrow.composed.l, 'capped at a third of the figure width').toBe(Math.floor(narrow.width / 3))
    expect(await page.evaluate(() => __editor.figure.warnings.map((w: { code: string }) => w.code))).toContain('margin-capped')
    await stays('capped')
    for (const width of [600, 400]) {
      await afterRender(page, () => page.evaluate(w => { document.getElementById('editor')!.style.width = w + 'px' }, width))
      await settleWithin(page)
      await atStoredAnchor(page, 'narrow ' + width)
      if (width === 400) await atStoredAnchor(page, '400 px export', true)
    }
    await afterRender(page, () => page.evaluate(() => { document.getElementById('editor')!.style.width = '' }))
    await settleWithin(page)
    await stays('restored')
    await saveAndReopen(page)
    await settleWithin(page)
    await stays('reopened')
    // Short labels drop the margin to its floor (no stale hint keeps it wide); long ones grow it again; short once more.
    for (const [labels, wide] of [[['one', 'two', 'three'], false], [LONG, true], [['one', 'two', 'three'], false]] as const) {
      const next = heatmap([...labels])
      await afterRender(page, () => page.evaluate(s => __editor.setSources(s), next))
      await settleWithin(page)
      const m = await margins(page, next)
      expect(m.composed).toEqual(m.recomposed)
      if (wide) expect(m.composed.l).toBeGreaterThan(60)
      else expect(m.composed.l).toBe(60)
      await stays(wide ? 'long labels' : 'short labels')
    }
  }, { recipe: 'core-margins' }))

  it('restores the actual saved anchor after removing and undoing a guide that changes the right margin', () => withEditor(bundle, async page => {
    await afterRender(page, () => page.evaluate(() => {
      const { m } = __sources
      __editor.setSources({ m: { ...m, layout: { yaxis: { side: 'right', automargin: false } } }, n: (window as any).__wideLegendSources().n })
      __editor.setRecipe(__api.createRecipe(['m']))
    }))
    await settleWithin(page)
    const boxBefore = await box(page), frame = await figureBox(page)
    await dragGuide(page, bar, 'centre', frame.x + frame.width / 2 - (boxBefore.x + boxBefore.width / 2), frame.y + frame.height / 2 - (boxBefore.y + boxBefore.height / 2))
    await settleWithin(page)
    const right = () => page.evaluate(() => __editor.figure.layout.margin.r)
    const afterDrop = await right()
    await atStoredAnchor(page, 'drop')
    await afterRender(page, () => page.evaluate(() => __editor.resetGuides()))
    await settleWithin(page)
    expect(await right(), 'the restored strip shields the right axis').toBeLessThan(afterDrop)
    await afterRender(page, () => page.evaluate(() => __editor.undo()))
    await settleWithin(page)
    await atStoredAnchor(page, 'undo')
    await atStoredAnchor(page, 'undo export', true)
    await afterRender(page, () => page.evaluate(() => __editor.redo()))
    await afterRender(page, () => page.evaluate(() => __editor.undo()))
    await settleWithin(page)
    await atStoredAnchor(page, 'redo and undo')
    // A recipe edit can change visible labels and introduce a legend that needs browser measurement in the same render.
    const calls = await page.evaluate(() => window.__renderCount)
    await afterRender(page, () => page.evaluate(() => __editor.apply((r: import('../src/recipe/types').Recipe) => {
      const styled = __api.setAxisStyle(r, ['p2'], 'y', { showticklabels: false })
      return __api.addPanel(styled, 'n').recipe
    }, 'hide ticks and add legend')))
    await settleWithin(page)
    const drawn = await page.evaluate(() => {
      const gd = document.querySelector('.jsp-plot') as HTMLElement
      const { m } = __sources
      const sources = { m: { ...m, layout: { yaxis: { side: 'right', automargin: false } } }, n: (window as any).__wideLegendSources().n }
      const unmeasured = __api.composeRecipe(__editor.recipe, sources, { width: gd.clientWidth, height: gd.clientHeight })
      const legend = (f: any) => f.layout.meta.compose.legends[0].estimate.width
      return { draws: window.__renderCount, width: legend(__editor.figure), baseline: legend(unmeasured), labels: Array.from(gd.querySelectorAll('.yaxislayer-above text'), e => e.textContent) }
    })
    for (const label of LONG) expect(drawn.labels, 'source labels are hidden').not.toContain(label)
    expect(await right(), 'hidden ticks give their margin back').toBeLessThan(afterDrop)
    expect(drawn.width, 'legend has its measured width').toBeGreaterThan(drawn.baseline + 1)
    expect(drawn.draws - calls, 'corrections stay bounded').toBeLessThanOrEqual(4)
    await atStoredAnchor(page, 'after measuring the new legend')
    // Change the content box again while Plotly is still rendering the first resize.
    await afterRender(page, () => page.evaluate(async () => {
      const root = document.getElementById('editor')!
      const gate = __armNextRender()
      try {
        root.style.width = '800px'
        await gate.started
        root.style.width = '400px'
      } finally { gate.release() }
    }))
    await settleWithin(page)
    expect((await figureBox(page)).width).toBe(400)
    await atStoredAnchor(page, 'superseded resize')
  }, { recipe: 'core-margins', delay: true }))

  it('a fresh export draws the saved guide where the editor does, and a long-label column with one shared title', () => withEditor(bundle, async page => {
    const before = await box(page), fig = await figureBox(page)
    await dragGuide(page, bar, 'centre', fig.x + fig.width / 2 - (before.x + before.width / 2), fig.y + fig.height / 2 - (before.y + before.height / 2))
    await settleWithin(page)
    const shown = await guideAt(page)
    /** Draws an exported SVG in the page at its own size and reads it like the live figure. */
    const drawExport = () => page.evaluate(async () => {
      const url = await __editor.exportImage({ format: 'svg' })
      const host = document.createElement('div')
      host.innerHTML = decodeURIComponent(url.slice(url.indexOf(',') + 1))
      document.body.append(host)
      const svg = host.querySelector('svg')!, frame = svg.getBoundingClientRect()
      const box = (el: Element) => { const r = el.getBoundingClientRect(); return { l: r.left - frame.left, r: r.right - frame.left, t: r.top - frame.top, b: r.bottom - frame.top, cx: (r.left + r.width / 2 - frame.left) / frame.width, cy: (r.top + r.height / 2 - frame.top) / frame.height } }
      const fills = svg.querySelector('g.colorbar .cbfills')
      const out = {
        width: frame.width, height: frame.height,
        bar: fills ? box(fills) : null, bars: svg.querySelectorAll('g.colorbar').length,
        notes: Array.from(svg.querySelectorAll('.infolayer .annotation')).map(el => ({ text: (el.textContent ?? '').trim(), box: box(el.querySelector('text') ?? el) })),
        natives: Array.from(svg.querySelectorAll('.infolayer g')).filter(el => /^g-y\d*title$/.test(el.getAttribute('class') ?? '') && (el.textContent ?? '').trim() !== '').length,
        ticks: Array.from(svg.querySelectorAll('.yaxislayer-above [class*="tick"] text')).filter(t => (t.textContent ?? '').trim() !== '').map(t => ({ text: (t.textContent ?? '').trim(), box: box(t) })),
      }
      host.remove()
      return out
    })
    const exported = await drawExport()
    expect(exported.bars).toBe(1)
    expect(Math.abs(exported.bar!.cx - shown.fx) * exported.width, 'exported bar x').toBeLessThanOrEqual(6)
    expect(Math.abs(exported.bar!.cy - shown.fy) * exported.height, 'exported bar y').toBeLessThanOrEqual(6)
    // The same editor on a column of two long-label plots sharing one y title.
    const plot = (title: string) => ({ data: [{ type: 'heatmap', y: LONG, z: [[1, 2, 3], [3, 1, 2], [2, 3, 1]], showscale: false }], layout: { yaxis: { automargin: false, title: { text: title } } } })
    await afterRender(page, () => page.evaluate(([a, b]) => {
      __editor.setSources({ a, b })
      __editor.setRecipe(__api.setAxisCollection(__api.createRecipe(['a', 'b'], { ncol: 1 }), 'g1', undefined, 'collect'))
    }, [plot('kind'), plot('kind')] as const))
    await settleWithin(page)
    const column = await drawExport()
    expect(column.notes.filter(n => n.text === 'kind')).toHaveLength(1)
    expect(column.natives).toBe(0)
    const long = column.ticks.filter(t => LONG.includes(t.text))
    for (const label of LONG) expect(long.filter(t => t.text === label), label).toHaveLength(2)
    const title = column.notes.find(n => n.text === 'kind')!.box
    expect(title.l, 'title inside the export').toBeGreaterThanOrEqual(-1)
    expect(title.t).toBeGreaterThanOrEqual(-1)
    expect(title.b).toBeLessThanOrEqual(column.height + 1)
    for (const t of long) {
      expect(t.box.l, t.text + ' inside the export').toBeGreaterThanOrEqual(-1)
      expect(t.box.r).toBeLessThanOrEqual(column.width + 1)
      expect(title.r, 'shared title left of tick ' + t.text).toBeLessThanOrEqual(t.box.l + 1)
    }
  }, { recipe: 'core-margins' }))
})
