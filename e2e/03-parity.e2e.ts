import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { Page } from 'playwright-core'
import { expect, it } from 'vitest'
import { CASES, type Case } from '../bench/cases'
import { checkExpectations, guideContainers, compareLayouts, readingOrder, type Layout, type ParityRow, type Rect } from '../bench/compare'
import { makePlots, type Mtcars } from '../bench/plots'
import * as api from '../src/index'
import { BENCH_OUT as OUT, feature, headed, runR, useHarness } from './harness'

useHarness()


type Measured = { rect: Rect; grid: string; xTicks: boolean; yTicks: boolean; xTitle: string; yTitle: string }

/** Renders a composed case in the page and reads it with the vocabulary's JS column. */
async function measureJs(page: Page, figure: api.ComposeResult): Promise<Layout> {
  const raw = await page.evaluate(async figure => {
    const gd = document.getElementById('chart') as any
    gd.style.width = '960px'; gd.style.height = '640px'
    await (window as any).Plotly.react(gd, figure.data, figure.layout)
    const fl = gd._fullLayout, svg = gd.querySelector('.main-svg').getBoundingClientRect()
    const text = (el: Element | null | undefined) => (el?.textContent ?? '').trim()
    // Panels: subplots that do not overlay another, from their axes' offsets and lengths. Plotly classes grid
    // paths and tick groups by axis id (`x2grid`, `y3tick`), so read the panel's own axes.
    const panels = Object.entries(fl._plots as Record<string, any>).filter(([, p]) => !p.mainplot).map(([id, p]) => {
      const xa = p.xaxis, ya = p.yaxis, group = gd.querySelector(`.cartesianlayer .subplot.${id}`)
      const anyText = (selector: string) => Array.from(group?.querySelectorAll(selector) ?? []).some(t => text(t as Element) !== '')
      return {
        rect: { x0: xa._offset, y0: ya._offset, x1: xa._offset + xa._length, y1: ya._offset + ya._length },
        grid: group?.querySelector(`.gridlayer path.${xa._id}grid, .gridlayer path.${ya._id}grid`) ? 'on' : 'off',
        xTicks: anyText(`.xaxislayer-above .${xa._id}tick text`),
        yTicks: anyText(`.yaxislayer-above .${ya._id}tick text`),
        xTitle: text(gd.querySelector(`.infolayer .g-${xa._id}title`)),
        yTitle: text(gd.querySelector(`.infolayer .g-${ya._id}title`)),
      }
    })
    const owners = figure.layout.meta.compose.annotations as Array<{ kind: string }>
    const titles = owners.flatMap((o, i) => {
      if (o.kind !== 'panel-title') return []
      const box = gd.querySelector(`.infolayer .annotation[data-index="${i}"] .annotation-text-g`)?.getBoundingClientRect()
      return box ? [{ text: text(gd.querySelector(`.infolayer .annotation[data-index="${i}"] .annotation-text`)), x: box.x - svg.x + box.width / 2, y: box.y - svg.y + box.height / 2 }] : []
    })
    // Each drawn colour bar by its fill (the bar itself), so bars stacked in one strip line up exactly.
    const bars = Array.from(gd.querySelectorAll('.infolayer g.colorbar')).map(g => {
      const b = ((g as Element).querySelector('.cbfills') ?? (g as Element)).getBoundingClientRect()
      return { x0: b.x - svg.x, y0: b.y - svg.y, x1: b.x - svg.x + b.width, y1: b.y - svg.y + b.height }
    })
    // Each drawn legend by its background box, and each panel's cell (its plotting area and guide strips) in px.
    const legends = (Array.from(gd.querySelectorAll('.infolayer > g')) as Element[])
      .filter(g => /^legend\d*$/.test((g.getAttribute('class') ?? '').split(' ')[0]!))
      .map(g => { const b = (g.querySelector('.bg') ?? g).getBoundingClientRect(); return { x0: b.x - svg.x, y0: b.y - svg.y, x1: b.x - svg.x + b.width, y1: b.y - svg.y + b.height } })
    const size = fl._size
    const cells = (figure.layout.meta as any).compose.panels.map((p: any) => ({
      x0: size.l + p.cell.x0 * size.w, x1: size.l + p.cell.x1 * size.w, y0: size.t + (1 - p.cell.y1) * size.h, y1: size.t + (1 - p.cell.y0) * size.h,
    }))
    return { panels, titles, bars, legends, cells }
  }, figure as any) as { panels: Measured[]; titles: Layout['titles']; bars: Rect[]; legends: Rect[]; cells: Rect[] }
  const order = readingOrder(raw.panels.map(p => p.rect))
  const panels = order.map(i => raw.panels[i]!)
  const observations: Layout['observations'] = { 'guides.colorbars': raw.bars.length }
  panels.forEach((p, k) => {
    for (const key of ['grid', 'xTicks', 'yTicks', 'xTitle', 'yTitle'] as const) observations[`p${k + 1}.${key}`] = p[key]
  })
  // Guide containers, as R counts guide boxes: the places the legends and bars stand in (guides plan, Task 8).
  return { panels: panels.map(p => p.rect), titles: raw.titles, legends: guideContainers([...raw.legends, ...raw.bars], raw.cells), observations }
}

/**
 * Composes and measures one JS rendering. A compose error becomes that comparison's result (`differs`, with
 * the error's code) instead of aborting the run, so a red run still reports every row.
 */
async function measureCase(page: Page, recipe: api.Recipe, sources: api.SourceMap, shot: string): Promise<Layout | { failed: string }> {
  let figure: api.ComposeResult
  try {
    figure = api.composeRecipe(recipe, sources, { width: 960, height: 640 })
  } catch (error) {
    const e = error as { code?: string; message?: string }
    return { failed: `JS compose failed: ${e.code ?? e.message ?? String(error)}` }
  }
  const layout = await measureJs(page, figure)
  if (headed) await page.waitForTimeout(300)
  await page.locator('#chart').screenshot({ path: shot })
  return layout
}
const compared = (r: Layout, js: Layout | { failed: string }, required: readonly string[]) =>
  'failed' in js ? { verdict: 'differs' as const, notes: [js.failed] } : compareLayouts(r, js, required)

/** The R self-checks: patchwork's own test comments and definitions, asserted on the R measurements alone. */
function rSelfChecks(r: Record<string, Layout>) {
  const obs = (id: string, key: string) => r[id]!.observations[key]
  const each = (id: string, key: string) => r[id]!.panels.map((_, k) => obs(id, `p${k + 1}.${key}`))
  const s = r['standard-addition']!
  expect(s.panels).toHaveLength(3)
  for (const p of s.panels) { expect(p.x0).toBeGreaterThanOrEqual(0); expect(p.y0).toBeGreaterThanOrEqual(0); expect(p.x1).toBeLessThanOrEqual(960); expect(p.y1).toBeLessThanOrEqual(640) }
  for (let i = 1; i < 3; i++) expect(s.panels[i]!.x0, 'standard-addition panels overlap').toBeGreaterThan(s.panels[i - 1]!.x1)
  expect(s.titles.map(t => t.text)).toEqual(['Plot 1', 'Plot 2', 'Plot 3'])
  expect(s.legends).toBe(0)
  expect(each('add-ggplot-elements', 'grid')).toEqual(['off', 'on'])
  // multi-cell-collect, design "12345\n62378": y ticks on areas 1, 2, 4, 6, 7 (columns 1, 2, 4) and x ticks on areas 2, 3, 6, 7, 8 (row 2).
  const m = r['multi-cell-collect']!
  const columns = [...new Set(m.panels.map(p => Math.round(p.x0)))].sort((a, b) => a - b)
  const maxHeight = Math.max(...m.panels.map(p => p.y1 - p.y0))
  const area = (p: Rect) => {
    const column = columns.indexOf(Math.round(p.x0)) + 1
    const spans = p.y1 - p.y0 > 0.6 * maxHeight, top = (p.y0 + p.y1) / 2 < 320
    return ({ 1: top ? 1 : 6, 2: 2, 3: 3, 4: top ? 4 : 7, 5: top ? 5 : 8 } as Record<number, number>)[column] ?? (spans ? -1 : -2)
  }
  const areas = m.panels.map(area)
  expect([...areas].sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
  expect(areas.filter((_, k) => obs('multi-cell-collect', `p${k + 1}.yTicks`) === true).sort()).toEqual([1, 2, 4, 6, 7])
  expect(areas.filter((_, k) => obs('multi-cell-collect', `p${k + 1}.xTicks`) === true).sort()).toEqual([2, 3, 6, 7, 8])
  expect([obs('collect-normal', 'guides.colorbars'), r['collect-normal']!.legends]).toEqual([1, 1])
  expect(each('add-to-all', 'grid')).toEqual(Array(6).fill('on'))
  // add-to-level: grid on exactly p4's three facets, the bottom row.
  const level = r['add-to-level']!, bottom = Math.max(...level.panels.map(p => p.y0))
  expect(level.panels.map((p, k) => [Math.abs(p.y0 - bottom) < 5, obs('add-to-level', `p${k + 1}.grid`) === 'on'])).toEqual(level.panels.map(p => {
    const facet = Math.abs(p.y0 - bottom) < 5; return [facet, facet]
  }))
  expect(level.panels.filter(p => Math.abs(p.y0 - bottom) < 5)).toHaveLength(3)
  // long-axis-labels, 2 × 2: the upper-left panel has no x tick labels and the others do; the upper-right has no y tick labels.
  expect(each('long-axis-labels', 'xTicks')).toEqual([false, true, true, true])
  expect(each('long-axis-labels', 'yTicks')).toEqual([true, false, true, true])
  expect(each('long-axis-labels', 'longYTicks')).toEqual([true, false, true, false])
  const long = r['long-axis-labels']!
  const gutter = long.panels[1]!.x0 - long.panels[0]!.x1
  expect(Math.abs(gutter - Number(long.observations.shortLabelGutterPx))).toBeLessThan(1)
  expect(obs('collect-null-unit', 'guides.colorbars')).toBe(1)
  expect(obs('collect-multiple-null', 'guides.colorbars')).toBe(2)
  for (const c of CASES) if (c.js && !/p3_bar|p_guides/.test(c.r)) expect(obs(c.id, 'guides.colorbars'), `${c.id} colour bars`).toBe(0)
}

it('benchmark-parity: 41 cases against R patchwork, each verdict equal to its declaration', () =>
  feature('benchmark-parity', 'plotly2', 'compose', async page => {
    await mkdir(resolve(OUT, 'js'), { recursive: true })
    runR('bench/r/common.R', OUT)
    await writeFile(resolve(OUT, 'cases.json'), JSON.stringify(CASES.map(c => ({ id: c.id, r: c.r, measure: c.expected !== 'unsupported' }))))
    runR('bench/r/parity.R', OUT)
    const rAll = JSON.parse(await readFile(resolve(OUT, 'r-parity.json'), 'utf8')) as Record<string, Layout & { error?: string; upstreamGuide?: Layout }>
    const plots = makePlots(JSON.parse(await readFile(resolve(OUT, 'mtcars.json'), 'utf8')) as Mtcars)

    const r: Record<string, Layout> = {}, js: Record<string, Layout | { failed: string }> = {}, rows: ParityRow[] = []
    for (const c of CASES as Case[]) {
      const base = {
        id: c.id, group: c.group, mirrors: c.mirrors, required: c.required, expected: c.expected,
        ...(c.reason && { reason: c.reason }), ...(c.expectedUpstream && { expectedUpstream: c.expectedUpstream }),
      }
      if (!c.js) { rows.push({ ...base, verdict: 'unsupported', notes: [] }); continue }
      const measured = rAll[c.id]
      if (!measured || measured.error || !measured.panels) throw new Error(`R did not measure ${c.id}: ${measured?.error ?? 'no entry'}`)
      r[c.id] = measured
      const { recipe, sources } = c.js(plots, api)
      js[c.id] = await measureCase(page, recipe, sources, resolve(OUT, 'js', `${c.id}.png`))
      const { verdict, notes } = compared(r[c.id]!, js[c.id]!, c.required)
      // Upstream's guide: the same recipe with p3 drawing its bar (pw is built from the p3 key, so it follows).
      let upstreamGuide: ParityRow['upstreamGuide']
      if (measured.upstreamGuide) {
        const variant = c.js({ ...plots, p3: plots.p3_bar }, api)
        js[`${c.id}:upstream`] = await measureCase(page, variant.recipe, variant.sources, resolve(OUT, 'js', `${c.id}-upstream-guide.png`))
        upstreamGuide = compared(measured.upstreamGuide, js[`${c.id}:upstream`]!, [...new Set([...c.required, 'guides.colorbars'])])
      }
      rows.push({ ...base, verdict, notes, ...(upstreamGuide && { upstreamGuide }) })
    }
    await writeFile(resolve(OUT, 'parity.json'), JSON.stringify(rows, null, 1))
    await writeFile(resolve(OUT, 'js-parity.json'), JSON.stringify(js, null, 1))

    rSelfChecks(r)
    for (const c of CASES.filter(c => c.js && /\b(p3|pw)\b/.test(c.r))) {
      expect(rAll[c.id]?.upstreamGuide?.observations['guides.colorbars'], c.id).toBeGreaterThan(0)
      expect(rows.find(row => row.id === c.id)?.upstreamGuide, c.id).toBeDefined()
    }
    expect(rows).toHaveLength(41)
    expect(new Set(rows.map(row => row.id)).size).toBe(41)
    for (const row of rows) expect(Boolean(row.reason?.trim()), `${row.id} reason`).toBe(row.expected !== 'match')
    expect(checkExpectations(rows)).toEqual([])
  }))
