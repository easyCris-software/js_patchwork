import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { Page } from 'playwright-core'
import { beforeAll, expect, it } from 'vitest'
import { CASES, type Case } from '../bench/cases'
import { checkExpectations, guideContainers, guideOwners, compareLayouts, readingOrder, type Layout, type ParityRow, type Rect } from '../bench/compare'
import { PICKER_CASES } from '../bench/picker-cases'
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
    const owners = figure.layout.meta.compose.annotations as Array<{ kind: string; run?: string }>
    // Shared axis titles (axis collection): each generated title, with its drawn text and centre. Its span is its run's
    // member plots, as R's stretched title cell spans its columns or rows. Its drawn centre must sit at the middle of that
    // span, or it is given to no plot. Compose centres it on the same members, so this checks the drawing, not the
    // membership; the comparison with R checks which plots show it (M4 gate).
    type Run = { id: string; letter: 'x' | 'y'; side: string; members: Array<{ output: string }> }
    const runs = ((figure.layout.meta.compose.collectedAxes ?? []) as Run[])
    const axisOf = (output: string) => fl[`${output[0]}axis${output.slice(1)}`]
    const drawn = owners.flatMap((o, i) => {
      const run = o.kind === 'axis-title' ? runs.find(r => r.id === o.run) : undefined
      const node = gd.querySelector(`.infolayer .annotation[data-index="${i}"]`)
      const box = node?.querySelector('.annotation-text-g')?.getBoundingClientRect()
      if (!run || !box || text(node.querySelector('.annotation-text')) === '') return []
      const axes = run.members.map(m => axisOf(m.output))
      const lo = Math.min(...axes.map(a => a._offset)), hi = Math.max(...axes.map(a => a._offset + a._length))
      const cx = box.x - svg.x + box.width / 2, cy = box.y - svg.y + box.height / 2
      return [{ text: text(node.querySelector('.annotation-text')), letter: run.letter, side: run.side, lo, hi, cx, cy, centred: Math.abs((run.letter === 'x' ? cx : cy) - (lo + hi) / 2) <= 2 }]
    })
    // A plot shows a shared title when the title spans its edge, lies beyond it, and no other plot overlapping it along
    // that edge lies between them (bench/r/parity.R, `associate`).
    const rects = panels.map(p => p.rect)
    const sharedOf = (r: Rect, letter: 'x' | 'y') => drawn.filter(t => {
      if (t.letter !== letter || !t.centred) return false
      const [a0, a1] = letter === 'x' ? [r.x0, r.x1] : [r.y0, r.y1]
      if (t.lo > a0 + 1 || t.hi < a1 - 1) return false
      const along = (q: Rect) => (letter === 'x' ? q.x0 < r.x1 - 1 && q.x1 > r.x0 + 1 : q.y0 < r.y1 - 1 && q.y1 > r.y0 + 1)
      const others = rects.filter(q => q !== r && along(q))
      switch (t.side) {
        case 'bottom': return t.cy > r.y1 && !others.some(q => q.y0 >= r.y1 - 1 && q.y0 < t.cy)
        case 'top': return t.cy < r.y0 && !others.some(q => q.y1 <= r.y0 + 1 && q.y1 > t.cy)
        case 'left': return t.cx < r.x0 && !others.some(q => q.x1 <= r.x0 + 1 && q.x1 > t.cx)
        default: return t.cx > r.x1 && !others.some(q => q.x0 >= r.x1 - 1 && q.x0 < t.cx)
      }
    }).map(t => t.text)
    // The titles drawn in all, native and generated, by letter: a native title once per axis, however many subplots
    // share that axis (M4 gate).
    const natives = Object.keys(fl).filter(k => /^[xy]axis\d*$/.test(k) && text(gd.querySelector(`.infolayer .g-${fl[k]._id}title`)) !== '')
    const count = (letter: 'x' | 'y') => natives.filter(k => k[0] === letter).length + drawn.filter(t => t.letter === letter).length
    const axisTitles = { x: count('x'), y: count('y') }
    for (const p of panels) {
      p.xTitle = [p.xTitle, ...sharedOf(p.rect, 'x')].filter(t => t !== '').join('|')
      p.yTitle = [p.yTitle, ...sharedOf(p.rect, 'y')].filter(t => t !== '').join('|')
    }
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
    const placedRects = (figure.layout.meta as any).compose.panels.map((p: any) => ({
      x0: size.l + p.rect.x0 * size.w, x1: size.l + p.rect.x1 * size.w, y0: size.t + (1 - p.rect.y1) * size.h, y1: size.t + (1 - p.rect.y0) * size.h,
    }))
    return { panels, titles, bars, legends, cells, rects: placedRects, axisTitles }
  }, figure as any) as { panels: Measured[]; titles: Layout['titles']; bars: Rect[]; legends: Rect[]; cells: Rect[]; rects: Rect[]; axisTitles: { x: number; y: number } }
  const order = readingOrder(raw.panels.map(p => p.rect))
  const panels = order.map(i => raw.panels[i]!)
  // Each composed panel's place in reading order, so a guide's cell names its plot as R numbers it (layout picker, Task 14).
  const rank: number[] = []
  readingOrder(raw.rects).forEach((cell, position) => { rank[cell] = position })
  const observations: Layout['observations'] = {
    'guides.colorbars': raw.bars.length, 'axisTitles.x': raw.axisTitles.x, 'axisTitles.y': raw.axisTitles.y,
    'guides.owners': guideOwners([...raw.legends, ...raw.bars], raw.cells, rank),
  }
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
  // Its one stretched x title shows along the bottom row and its one y title along the left column (spec §7.1).
  expect(each('long-axis-labels', 'xTitle')).toEqual(['', '', 'mpg', 'mpg'])
  expect(each('long-axis-labels', 'yTitle')).toEqual(['disp', '', 'disp', ''])
  // R draws one title per letter in each collecting case: a stretched title is one gtable cell (maintainer review).
  for (const id of ['multi-cell-collect', 'long-axis-labels', 'empty-areas-collect'])
    expect([obs(id, 'axisTitles.x'), obs(id, 'axisTitles.y')], `${id} R axis titles`).toEqual([1, 1])
  const long = r['long-axis-labels']!
  const gutter = long.panels[1]!.x0 - long.panels[0]!.x1
  expect(Math.abs(gutter - Number(long.observations.shortLabelGutterPx))).toBeLessThan(1)
  expect(obs('collect-null-unit', 'guides.colorbars')).toBe(1)
  expect(obs('collect-multiple-null', 'guides.colorbars')).toBe(2)
  for (const c of CASES) if (c.js && !/p3_bar|p_guides/.test(c.r)) expect(obs(c.id, 'guides.colorbars'), `${c.id} colour bars`).toBe(0)
}

/**
 * Renders a 2 × 2 composition and reads its interior gutter (the top row's second plot-area left less its first one's
 * right) and every drawn y tick label of an interior plot that lies outside its gutter, between the plot area to its
 * left and its own. The outer labels stand in the figure's margin, which the margin tests check (README, Margins),
 * so they are not read here. `margin` draws all three compositions at one margin, so only the gutter differs.
 */
async function gutterOf(page: Page, built: { recipe: api.Recipe; sources: api.SourceMap }, margin?: { l: number; r: number }): Promise<{ gutter: number; outside: string[]; examined: number }> {
  const figure = api.composeRecipe(built.recipe, built.sources, { width: 960, height: 640, ...(margin && { margin }) })
  return await page.evaluate(async figure => {
    const gd = document.getElementById('chart') as any
    gd.style.width = '960px'; gd.style.height = '640px'
    await (window as any).Plotly.react(gd, figure.data, figure.layout)
    const fl = gd._fullLayout, svg = gd.querySelector('.main-svg').getBoundingClientRect()
    const plots = Object.entries(fl._plots as Record<string, any>).filter(([, p]) => !p.mainplot).map(([id, p]) => ({
      id, y: p.yaxis._id as string, x0: p.xaxis._offset, x1: p.xaxis._offset + p.xaxis._length, y0: p.yaxis._offset, y1: p.yaxis._offset + p.yaxis._length,
    }))
    const top = Math.min(...plots.map(p => p.y0))
    const row = plots.filter(p => Math.abs(p.y0 - top) < 1).sort((a, b) => a.x0 - b.x0)
    const outside: string[] = []
    let examined = 0
    for (const p of plots) {
      const beside = plots.filter(q => q.x1 <= p.x0 && q.y0 < p.y1 && q.y1 > p.y0)
      if (beside.length === 0) continue
      const left = Math.max(...beside.map(q => q.x1))
      for (const t of Array.from(gd.querySelectorAll(`.yaxislayer-above .${p.y}tick text`)) as Element[]) {
        if ((t.textContent ?? '').trim() === '') continue
        examined++
        const b = t.getBoundingClientRect(), x0 = b.x - svg.x, x1 = x0 + b.width
        if (x0 < left - 0.5 || x1 > p.x0 + 0.5) outside.push(`${p.id} "${t.textContent}" at ${x0.toFixed(1)}–${x1.toFixed(1)}, gutter ${left.toFixed(1)}–${p.x0.toFixed(1)}`)
      }
    }
    return { gutter: row[1]!.x0 - row[0]!.x1, outside, examined }
  }, figure as any) as { gutter: number; outside: string[]; examined: number }
}

/**
 * The JS self-checks of axis collection (axis-collection spec §7.1): the drawn titles, counted and read per plot as the
 * R observer reads them, and the shortened-label control.
 */
async function jsSelfChecks(page: Page, js: Record<string, Layout | { failed: string }>, plots: ReturnType<typeof makePlots>, r: Record<string, Layout>) {
  const layout = (id: string) => js[id] as Layout
  const each = (id: string, key: string) => layout(id).panels.map((_, k) => layout(id).observations[`p${k + 1}.${key}`])
  expect(each('long-axis-labels', 'xTitle')).toEqual(['', '', 'mpg', 'mpg'])
  // Every plot's ticks agree with R's (review gate).
  const rLong = r['long-axis-labels']!
  for (const key of ['xTicks', 'yTicks']) expect(each('long-axis-labels', key), key).toEqual(rLong.panels.map((_, k) => rLong.observations[`p${k + 1}.${key}`]))
  // R stretches its y title beside the long labels, in a margin sized to them. The automatic left margin is sized to the
  // same labels and one title, so one shared y title stands across both rows at the default margin, as in R
  // (auto-margins plan, Task 7).
  expect(each('long-axis-labels', 'yTitle')).toEqual(['disp', '', 'disp', ''])
  // The titles each collecting case draws in all, native and generated together: one per letter.
  const drawnTitles = { 'multi-cell-collect': [1, 1], 'long-axis-labels': [1, 1], 'empty-areas-collect': [1, 1] }
  for (const [id, counts] of Object.entries(drawnTitles)) {
    expect([layout(id).observations['axisTitles.x'], layout(id).observations['axisTitles.y']], `${id} drawn axis titles`).toEqual(counts)
  }
  // The control, as R's (bench/r/parity.R): the same composition with every long tick label shortened. The labels
  // collection hides take no room in the gutter, so it stays within 1 px, narrower than without collection, and the
  // labels left fit their gutters.
  const c = CASES.find(c => c.id === 'long-axis-labels')!
  const yaxis = plots.p5l.layout!.yaxis as { tickvals: number[] }
  const short = { ...plots.p5l, layout: { ...plots.p5l.layout, yaxis: { ...yaxis, ticktext: yaxis.tickvals.map(v => `a ${v}`) } } }
  const built = c.js!(plots, api)
  // The explicit-margin controls: a caller's margin is kept, so 260 px still draws one y title, and 60 px falls back to
  // one per row because the long labels overflow it.
  const roomy = api.composeRecipe(built.recipe, built.sources, { width: 960, height: 640, margin: { l: 260 } })
  const withRoom = await measureJs(page, roomy)
  expect(withRoom.observations['axisTitles.y']).toBe(1)
  expect(withRoom.panels.map((_, k) => withRoom.observations[`p${k + 1}.yTitle`])).toEqual(['disp', '', 'disp', ''])
  const tight = await measureJs(page, api.composeRecipe(built.recipe, built.sources, { width: 960, height: 640, margin: { l: 60 } }))
  expect(tight.observations['axisTitles.y']).toBe(2)

  // The gutter experiment isolates the gutter: the long, shortened and uncollected compositions are drawn at the long
  // one's own sized margins, so only their labels differ (never the scored case, which keeps its automatic margins).
  const sized = api.composeRecipe(built.recipe, built.sources, { width: 960, height: 640 }).layout.margin as { l: number; r: number }
  const at = { l: sized.l, r: sized.r }
  const long = await gutterOf(page, built, at), control = await gutterOf(page, c.js!({ ...plots, p5l: short }, api), at)
  const apart = await gutterOf(page, { ...built, recipe: api.setAxisCollection(built.recipe, built.recipe.root.id, undefined, undefined) }, at)
  expect(Math.abs(long.gutter - control.gutter), `gutter ${long.gutter.toFixed(1)} px with long labels, ${control.gutter.toFixed(1)} px shortened`).toBeLessThan(1)
  expect(long.gutter, `the gutter gives back room: ${long.gutter.toFixed(1)} px collected, ${apart.gutter.toFixed(1)} px not`).toBeLessThan(apart.gutter - 1)
  expect([long.outside, control.outside]).toEqual([[], []])
  expect(Math.min(long.examined, control.examined), 'interior labels read').toBeGreaterThan(0)
}

beforeAll(async () => {
  runR('bench/r/common.R', OUT)
  await writeFile(resolve(OUT, 'cases.json'), JSON.stringify([
    ...CASES.map(c => ({ id: c.id, r: c.r, measure: c.expected !== 'unsupported' })),
    // The layout picker's cases, measured apart from the 41 (Task 14); guide owners only where a case requires them.
    ...PICKER_CASES.map(c => ({ id: c.id, r: c.r, measure: true, owners: c.required.includes('guides.owners') })),
  ]))
  runR('bench/r/parity.R', OUT)
}, 600_000)

it.each(['plotly2', 'plotly4'] as const)('benchmark-parity: 41 cases against R patchwork on %s', bundle =>
  feature('benchmark-parity', bundle, 'compose', async page => {
    const dir = bundle === 'plotly2' ? OUT : resolve(OUT, bundle)
    const screenshots = resolve(dir, 'js')
    await mkdir(screenshots, { recursive: true })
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
      js[c.id] = await measureCase(page, recipe, sources, resolve(screenshots, `${c.id}.png`))
      const { verdict, notes } = compared(r[c.id]!, js[c.id]!, c.required)
      // Upstream's guide: the same recipe with p3 drawing its bar (pw is built from the p3 key, so it follows).
      let upstreamGuide: ParityRow['upstreamGuide']
      if (measured.upstreamGuide) {
        const variant = c.js({ ...plots, p3: plots.p3_bar }, api)
        js[`${c.id}:upstream`] = await measureCase(page, variant.recipe, variant.sources, resolve(screenshots, `${c.id}-upstream-guide.png`))
        upstreamGuide = compared(measured.upstreamGuide, js[`${c.id}:upstream`]!, [...new Set([...c.required, 'guides.colorbars'])])
      }
      rows.push({ ...base, verdict, notes, ...(upstreamGuide && { upstreamGuide }) })
    }
    await writeFile(resolve(dir, 'parity.json'), JSON.stringify(rows, null, 1))
    await writeFile(resolve(dir, 'js-parity.json'), JSON.stringify(js, null, 1))

    rSelfChecks(r)
    await jsSelfChecks(page, js, plots, r)
    for (const c of CASES.filter(c => c.js && /\b(p3|pw)\b/.test(c.r))) {
      expect(rAll[c.id]?.upstreamGuide?.observations['guides.colorbars'], c.id).toBeGreaterThan(0)
      expect(rows.find(row => row.id === c.id)?.upstreamGuide, c.id).toBeDefined()
    }
    expect(rows).toHaveLength(41)
    expect(new Set(rows.map(row => row.id)).size).toBe(41)
    for (const row of rows) expect(Boolean(row.reason?.trim()), `${row.id} reason`).toBe(row.expected !== 'match')
    expect(checkExpectations(rows)).toEqual([])
  }))

/** The owners each isolated case must show, pinned from the designs, not from either renderer (Task 14). */
const PINNED_OWNERS: Record<string, string> = { 'picker-centre-legend': '3', 'picker-centre-5': '4,5' }

it.each(['plotly2', 'plotly4'] as const)('benchmark-picker-parity: the layout picker against R free() on %s', bundle =>
  feature('benchmark-picker-parity', bundle, 'compose', async page => {
    const dir = bundle === 'plotly2' ? OUT : resolve(OUT, bundle)
    const screenshots = resolve(dir, 'js')
    await mkdir(screenshots, { recursive: true })
    const rAll = JSON.parse(await readFile(resolve(OUT, 'r-parity.json'), 'utf8')) as Record<string, Layout & { error?: string }>
    const plots = makePlots(JSON.parse(await readFile(resolve(OUT, 'mtcars.json'), 'utf8')) as Mtcars)
    const width = (r: Rect) => r.x1 - r.x0
    const rows: ParityRow[] = [], problems: string[] = [], measuredJs: Record<string, Layout> = {}
    for (const c of PICKER_CASES) {
      const r = rAll[c.id]
      if (!r || r.error || !r.panels) throw new Error(`R did not measure ${c.id}: ${r?.error ?? 'no entry'}`)
      const { recipe, sources } = c.js!(plots, api)
      const js = await measureCase(page, recipe, sources, resolve(screenshots, `${c.id}.png`))
      if ('failed' in js) throw new Error(`${c.id}: ${js.failed}`)
      measuredJs[c.id] = js
      if (js.panels.length !== r.panels.length) problems.push(`${c.id}: ${r.panels.length} panels in R, ${js.panels.length} in JS`)
      // The isolated peers: JS promises equal widths within 1 px (a failure is a problem); R's own unevenness is a
      // measured difference that makes the verdict partial and appears in the published row (maintainer review).
      const peersOf = (layout: Layout) => c.peers.map(k => width(layout.panels[k - 1]!))
      const uneven = (peers: number[]) => peers.length > 0 && Math.max(...peers) - Math.min(...peers) > 1
      const px = (peers: number[]) => peers.map(w => w.toFixed(1)).join(' / ')
      if (uneven(peersOf(js))) problems.push(`${c.id}: JS peers ${c.peers.join(',')} are ${px(peersOf(js))} px`)
      const peerNote = uneven(peersOf(r)) ? `peers: R ${px(peersOf(r))} px vs JS ${px(peersOf(js))} px` : undefined
      // The Full case accepts R's shorter bottom panel only: JS still promises three equal heights (pre-merge review).
      if (c.id === 'picker-full-3in2') {
        const heights = js.panels.map(p => p.y1 - p.y0)
        if (uneven(heights)) problems.push(`${c.id}: JS heights are ${px(heights)} px`)
      }
      for (const [side, layout] of [['R', r], ['JS', js]] as const) {
        // The guides belong to the plots that own them.
        const owners = PINNED_OWNERS[c.id]
        if (owners !== undefined && layout.observations['guides.owners'] !== owners) problems.push(`${c.id}: ${side} guide owners ${String(layout.observations['guides.owners'])}, expected ${owners}`)
        if (c.id === 'picker-featured-1to2') {
          // Reading order is A, the tall C, then B: C is twice A's width and spans both rows.
          const [a, tall, b] = layout.panels as [Rect, Rect, Rect]
          if (Math.abs(width(tall) / width(a) - 2) > 0.05) problems.push(`${c.id}: ${side} featured column ${width(tall).toFixed(1)} px vs ${width(a).toFixed(1)} px`)
          if (Math.abs(tall.y0 - a.y0) > 5 || Math.abs(tall.y1 - b.y1) > 5) problems.push(`${c.id}: ${side} featured plot does not span both rows`)
        }
      }
      if (c.id === 'picker-centre-legend') {
        // The unfreed control: without isolation C's legend widens B in both renderers, so the observer sees the guide.
        const rGap = r.observations.unfreedPeerGapPx as number
        const unfreed = await measureCase(page, { ...recipe, root: { ...recipe.root, layout: { design: 'AABB\n#CC#' } } }, sources, resolve(screenshots, 'picker-centre-control.png'))
        const jsGap = 'failed' in unfreed ? NaN : width(unfreed.panels[1]!) - width(unfreed.panels[0]!)
        if (!(rGap > 20) || !(jsGap > 20)) problems.push(`${c.id}: unfreed control gap R ${rGap?.toFixed(1)} px, JS ${jsGap.toFixed(1)} px (each must exceed 20)`)
      }
      const compared = compareLayouts(r, js, c.required)
      const notes = peerNote === undefined ? compared.notes : [...compared.notes, peerNote]
      const verdict = peerNote !== undefined && compared.verdict === 'match' ? 'partial' : compared.verdict
      rows.push({ id: c.id, group: c.group, mirrors: c.mirrors, required: c.required, expected: c.expected, verdict, notes, ...(c.reason && { reason: c.reason }), ...(c.allowed && { allowed: c.allowed }) })
    }
    // The evidence is written before the gate, so a failing run still shows what was measured.
    await writeFile(resolve(dir, 'picker-parity.json'), JSON.stringify(rows, null, 1))
    await writeFile(resolve(dir, 'picker-js.json'), JSON.stringify(measuredJs, null, 1))
    await writeFile(resolve(dir, 'picker-problems.json'), JSON.stringify(problems, null, 1))
    expect(rows.map(row => row.id)).toEqual(PICKER_CASES.map(c => c.id))
    expect(problems).toEqual([])
    expect(checkExpectations(rows)).toEqual([])
  }))
