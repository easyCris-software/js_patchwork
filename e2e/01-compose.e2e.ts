import type { Page } from 'playwright-core'
import { describe, expect, it } from 'vitest'
import { feature, headed, useHarness } from './harness'

useHarness()

type Box = { left: number; top: number; width: number; height: number }

/**
 * Page-side helpers for the composition walkthroughs. Each check composes with `window.__api`,
 * draws with `Plotly.react` into `#chart` and reads the rendered chart.
 */
const HELPERS = `
window.__e2e = {
  wait: 0,
  rest() { return new Promise(done => setTimeout(done, this.wait)) },
  fig(color) { return { data: [{ type: 'scatter', mode: 'markers', x: [1, 2, 3], y: [1, 3, 2], marker: { color: color || 'rgb(31, 119, 180)', size: 9 } }] } },
  bar(name, color) { return { data: [{ type: 'bar', name, x: ['a'], y: [1], marker: { color } }] } },
  async draw(result) {
    const gd = document.getElementById('chart')
    await window.Plotly.react(gd, result.data, result.layout)
    await this.rest()
    return gd
  },
  panels(gd) { return gd.layout.meta.compose.panels },
  /** Panel k's main axis box in plot pixels (relative to the SVG). */
  axisBox(gd, k) {
    const map = this.panels(gd)[k].axisMap, fl = gd._fullLayout
    const xa = fl['xaxis' + map.x.slice(1)], ya = fl['yaxis' + map.y.slice(1)]
    return { left: xa._offset, top: ya._offset, width: xa._length, height: ya._length }
  },
  /** Panel k's cell (its paper rect) in plot pixels. */
  cellBox(gd, k) {
    const r = this.panels(gd)[k].rect, s = gd._fullLayout._size
    return { left: s.l + r.x0 * s.w, top: s.t + (1 - r.y1) * s.h, width: (r.x1 - r.x0) * s.w, height: (r.y1 - r.y0) * s.h }
  },
  size(gd) { const s = gd._fullLayout._size; return { l: s.l, t: s.t, w: s.w, h: s.h } },
  xAxes(gd) { return Object.keys(gd._fullLayout).filter(k => /^xaxis\\d*$/.test(k)).map(k => gd._fullLayout[k]) },
  yAxes(gd) { return Object.keys(gd._fullLayout).filter(k => /^yaxis\\d*$/.test(k)).map(k => gd._fullLayout[k]) },
  /** An element's box relative to the chart's SVG. */
  box(el) {
    const svg = document.querySelector('#chart .main-svg').getBoundingClientRect(), r = el.getBoundingClientRect()
    return { left: r.left - svg.left, top: r.top - svg.top, width: r.width, height: r.height }
  },
  svgSize() { const r = document.querySelector('#chart .main-svg').getBoundingClientRect(); return { width: r.width, height: r.height } },
  /** Boxes of the figure title and every annotation, by text. */
  labels(gd) {
    const out = {}
    for (const note of gd.querySelectorAll('.annotation')) out[note.querySelector('.annotation-text')?.textContent ?? ''] = this.box(note.querySelector('.annotation-text-g') ?? note)
    const title = gd.querySelector('.gtitle')
    if (title) out.__title = this.box(title)
    return out
  },
}`

async function install(page: Page) {
  await page.addScriptTag({ content: HELPERS })
  await page.evaluate(wait => { (window as any).__e2e.wait = wait }, headed ? 400 : 0)
}
const near = (a: number, b: number, tolerance = 1) => expect(Math.abs(a - b), `${a} vs ${b}`).toBeLessThanOrEqual(tolerance)
const right = (b: Box) => b.left + b.width
const bottom = (b: Box) => b.top + b.height
const overlaps = (p: Box, q: Box) => p.left < right(q) - 1 && q.left < right(p) - 1 && p.top < bottom(q) - 1 && q.top < bottom(p) - 1
const inside = (inner: Box, outer: Box, tolerance = 1) => {
  expect(inner.left).toBeGreaterThanOrEqual(outer.left - tolerance); expect(inner.top).toBeGreaterThanOrEqual(outer.top - tolerance)
  expect(right(inner)).toBeLessThanOrEqual(right(outer) + tolerance); expect(bottom(inner)).toBeLessThanOrEqual(bottom(outer) + tolerance)
}
/** Every named label exists, lies inside the SVG, and no two overlap. */
function apart(labels: Record<string, Box>, names: string[], svg: { width: number; height: number }) {
  for (const name of names) {
    const b = labels[name]
    expect(b, name).toBeDefined()
    inside(b!, { left: 0, top: 0, ...svg }, 0)
  }
  for (const [i, a] of names.entries()) for (const b of names.slice(i + 1)) expect(overlaps(labels[a]!, labels[b]!), `${a} overlaps ${b}`).toBe(false)
}
const W = 900, H = 640

describe.each(['plotly2', 'plotly4'] as const)('composition walkthroughs with %s', bundle => {
  const walk = (id: string, run: (page: Page) => Promise<void>) => it(id, () => feature(id, bundle, 'compose', async page => { await install(page); await run(page) }))

  walk('compose-grid-defaults', async page => {
    const columns = await page.evaluate(async ({ W, H }) => {
      const { __api: api, __e2e: e } = window as any
      const out: number[] = []
      for (let n = 1; n <= 9; n++) {
        const gd = await e.draw(api.compose(api.wrap(Array.from({ length: n }, () => e.fig())), { width: W, height: H }))
        out.push(new Set(e.xAxes(gd).map((a: any) => Math.round(a._offset))).size)
      }
      return out
    }, { W, H })
    expect(columns).toEqual([1, 2, 3, 2, 3, 3, 3, 3, 3])
  })

  walk('compose-nrow-ncol-byrow', async page => {
    const out = await page.evaluate(async ({ W, H }) => {
      const { __api: api, __e2e: e } = window as any
      const read = async (layout: object) => {
        const gd = await e.draw(api.compose(api.wrap(Array.from({ length: 4 }, () => e.fig()), layout), { width: W, height: H }))
        return { boxes: [0, 1, 2, 3].map(k => e.axisBox(gd, k)) as Box[], size: e.size(gd) }
      }
      return { byRow: await read({ nrow: 3 }), byColumn: await read({ nrow: 3, byrow: false }), gap: api.DEFAULT_GAP }
    }, { W, H })
    for (const { boxes, size } of [out.byRow, out.byColumn]) {
      // Allocated: three row tracks and two column tracks, whichever cells are occupied.
      for (const b of boxes) { near(b.height, (size.h * (1 - 2 * out.gap.y)) / 3); near(b.width, (size.w * (1 - out.gap.x)) / 2) }
    }
    const rows = (boxes: Box[]) => new Set(boxes.map(b => Math.round(b.top))).size
    const cols = (boxes: Box[]) => new Set(boxes.map(b => Math.round(b.left))).size
    // Occupied: row-major fills rows 1 and 2; column-major fills all three rows of column 1.
    expect([rows(out.byRow.boxes), cols(out.byRow.boxes)]).toEqual([2, 2])
    expect([rows(out.byColumn.boxes), cols(out.byColumn.boxes)]).toEqual([3, 2])
    for (const [layout, tracks] of [[out.byRow, [0, 0, 1, 1]], [out.byColumn, [0, 1, 2, 0]]] as const) {
      for (const [i, track] of tracks.entries()) {
        const box = layout.boxes[i]!
        near(box.top, layout.size.t + track * (box.height + out.gap.y * layout.size.h))
      }
    }
    const [a, b] = out.byRow.boxes, [c, d] = out.byColumn.boxes
    near(b!.top, a!.top); expect(b!.left).toBeGreaterThan(right(a!))
    near(d!.left, c!.left); expect(d!.top).toBeGreaterThan(bottom(c!))
  })

  walk('compose-widths-heights', async page => {
    const out = await page.evaluate(async ({ W, H }) => {
      const { __api: api, __e2e: e } = window as any
      const wide = await e.draw(api.compose(api.wrap([e.fig(), e.fig()], { widths: [1, 2] }), { width: W, height: H }))
      const widths = [e.axisBox(wide, 0).width, e.axisBox(wide, 1).width]
      const tall = await e.draw(api.compose(api.wrap([e.fig(), e.fig()], { ncol: 1, heights: [1, 3] }), { width: W, height: H }))
      return { widths, heights: [e.axisBox(tall, 0).height, e.axisBox(tall, 1).height] }
    }, { W, H })
    near(out.widths[1]!, 2 * out.widths[0]!)
    near(out.heights[1]!, 3 * out.heights[0]!)
  })

  walk('compose-design-areas', async page => {
    const out = await page.evaluate(async ({ W, H }) => {
      const { __api: api, __e2e: e } = window as any
      const full = await e.draw(api.compose(api.wrap([e.fig(), e.fig(), e.fig()], { design: 'AB\nCC' }), { width: W, height: H }))
      const wide = { box: e.axisBox(full, 2), size: e.size(full) }
      const holed = await e.draw(api.compose(api.wrap([e.fig(), e.fig()], { design: 'A#\nBB' }), { width: W, height: H }))
      const hole = { boxes: [e.axisBox(holed, 0), e.axisBox(holed, 1)], size: e.size(holed), axes: e.xAxes(holed).length }
      const over = await e.draw(api.compose(api.wrap([e.fig('rgb(220, 0, 0)'), e.fig('rgb(0, 0, 220)')], { design: [api.area(1, 1, 2, 2), api.area(1, 2)] }), { width: W, height: H }))
      const traces = (Array.from(over.querySelectorAll('.scatterlayer .trace')) as Element[]).map(t => t.querySelectorAll('.point').length)
      return { wide, hole, overlap: { boxes: [e.axisBox(over, 0), e.axisBox(over, 1)], traces } }
    }, { W, H })
    near(out.wide.box.left, out.wide.size.l); near(out.wide.box.width, out.wide.size.w)
    const { boxes: [a, b], size } = out.hole
    expect(out.hole.axes).toBe(2)
    near(a!.left, size.l); expect(right(a!)).toBeLessThan(size.l + size.w / 2)
    near(b!.width, size.w); expect(b!.top).toBeGreaterThan(bottom(a!))
    for (const box of out.hole.boxes) expect(box.left > size.l + size.w / 2 && box.top < size.t + size.h / 2, 'the top-right cell is empty').toBe(false)
    const [big, small] = out.overlap.boxes
    inside(small!, big!)
    expect(out.overlap.traces).toEqual([3, 3])
  })

  walk('compose-nesting', async page => {
    const out = await page.evaluate(async ({ W, H }) => {
      const { __api: api, __e2e: e } = window as any
      const gd = await e.draw(api.compose(api.row(api.column(e.fig(), e.fig()), e.fig()), { width: W, height: H }))
      return { boxes: [0, 1, 2].map(k => e.axisBox(gd, k)) as Box[], size: e.size(gd) }
    }, { W, H })
    const [a, b, c] = out.boxes
    near(a!.left, b!.left); near(a!.width, b!.width); expect(b!.top).toBeGreaterThan(bottom(a!))
    expect(c!.left).toBeGreaterThan(right(a!)); near(c!.top, out.size.t); near(c!.height, out.size.h)
  })

  walk('compose-spacers', async page => {
    const out = await page.evaluate(async ({ W, H }) => {
      const { __api: api, __e2e: e } = window as any
      const gd = await e.draw(api.compose(api.wrap([e.fig(), api.spacer(), e.fig()]), { width: W, height: H }))
      return { x: e.xAxes(gd).length, y: e.yAxes(gd).length, boxes: [e.axisBox(gd, 0), e.axisBox(gd, 1)] as Box[], size: e.size(gd), gap: api.DEFAULT_GAP }
    }, { W, H })
    expect([out.x, out.y]).toEqual([2, 2])
    const [a, b] = out.boxes, cell = (out.size.w * (1 - 2 * out.gap.x)) / 3
    near(a!.left, out.size.l); near(right(b!), out.size.l + out.size.w)
    // The middle cell is left blank: the gap between the two panels is one cell and two gaps wide.
    near(b!.left - right(a!), cell + 2 * out.gap.x * out.size.w)
  })

  walk('compose-gaps', async page => {
    const out = await page.evaluate(async ({ W, H }) => {
      const { __api: api, __e2e: e } = window as any
      const gd = await e.draw(api.compose(api.wrap([e.fig(), e.fig()]), { width: W, height: H, gap: { x: 0.2 } }))
      return { boxes: [e.axisBox(gd, 0), e.axisBox(gd, 1)] as Box[], size: e.size(gd) }
    }, { W, H })
    near(out.boxes[1]!.left - right(out.boxes[0]!), 0.2 * out.size.w)
  })

  walk('compose-tags', async page => {
    const out = await page.evaluate(async ({ W, H }) => {
      const { __api: api, __e2e: e } = window as any
      const tree = api.annotate(api.row(api.wrap([e.fig(), e.fig()], { tagLevel: 'new' }), e.fig()), { tagLevels: ['A', '1'], tagPrefix: 'Fig. ', tagSep: '.', tagSuffix: ':' })
      const gd = await e.draw(api.compose(tree, { width: W, height: H }))
      return { labels: e.labels(gd), svg: e.svgSize() }
    }, { W, H })
    apart(out.labels, ['Fig. A.1:', 'Fig. A.2:', 'Fig. B:'], out.svg)
  })

  walk('compose-figure-text', async page => {
    const out = await page.evaluate(async ({ W, H }) => {
      const { __api: api, __e2e: e } = window as any
      const tree = api.annotate(api.row(e.fig(), e.fig()), { title: 'Figure title', subtitle: 'A subtitle', caption: 'Source: example data' })
      const gd = await e.draw(api.compose(tree, { width: W, height: H }))
      return { labels: e.labels(gd), svg: e.svgSize() }
    }, { W, H })
    expect(await page.locator('#chart .gtitle').textContent()).toBe('Figure title')
    apart(out.labels, ['__title', 'A subtitle', 'Source: example data'], out.svg)
  })

  walk('compose-panel-titles', async page => {
    const out = await page.evaluate(async ({ W, H }) => {
      const { __api: api, __e2e: e } = window as any
      const titled = { data: [{ x: [1, 2], y: [1, 2] }], layout: { title: { text: 'Big', font: { size: 30 } } } }
      const gd = await e.draw(api.compose(api.annotate(api.row(titled, e.fig()), { title: 'Figure', subtitle: 'Sub' }), { width: W, height: H }))
      return { labels: e.labels(gd), svg: e.svgSize() }
    }, { W, H })
    apart(out.labels, ['Big', 'Sub', '__title'], out.svg)
  })

  walk('compose-legend-collect', async page => {
    const entries = await page.evaluate(async ({ W, H }) => {
      const { __api: api, __e2e: e } = window as any
      const gd = await e.draw(api.compose(api.wrap([e.bar('Ctl', '#000'), e.bar('Ctl', '#000')], { guides: 'collect' }), { width: W, height: H }))
      return gd.querySelectorAll('.infolayer g.traces').length
    }, { W, H })
    expect(entries).toBe(1)
    await page.locator('#chart .infolayer g.traces > rect[class$="toggle"]').first().click()
    await page.waitForFunction(() => (document.getElementById('chart') as any)._fullData.every((t: any) => t.visible === 'legendonly'), undefined, { timeout: 5000 })
  })

  // Guides plan, Task 7: per-panel colour bars, with room set aside as patchwork does.
  walk('compose-colour-bars', async page => {
    for (const barFirst of [true, false]) {
      const out = await page.evaluate(async ({ W, H, barFirst }) => {
        const { __api: api, __e2e: e } = window as any
        const bar = { data: [{ type: 'scatter', mode: 'markers', x: [110, 93, 175, 62], y: [2.6, 2.3, 3.4, 3.2], marker: { color: [21, 22.8, 18.7, 24.4], showscale: true, colorbar: { title: { text: 'mpg' } } } }] }
        const kids = barFirst ? [bar, e.fig()] : [e.fig(), bar]
        const gd = await e.draw(api.compose(api.row(...kids), { width: W, height: H }))
        const s = gd._fullLayout._size
        const px = (r: any) => ({ left: s.l + r.x0 * s.w, right: s.l + r.x1 * s.w })
        const groups = Array.from(gd.querySelectorAll('.infolayer g.colorbar')) as Element[]
        return {
          plots: [0, 1].map(k => e.axisBox(gd, k)),
          cells: e.panels(gd).map((p: any) => px(p.cell)),
          fills: groups.map(g => e.box(g.querySelector('.cbfills') ?? g)),
        }
      }, { W, H, barFirst })
      const own = barFirst ? 0 : 1
      expect(out.fills).toHaveLength(1)
      near(out.plots[0]!.width, out.plots[1]!.width, 2) // equal plotting areas, as R draws them
      expect(out.fills[0]!.left).toBeGreaterThan(out.plots[own]!.left + out.plots[own]!.width)
      expect(out.fills[0]!.left + out.fills[0]!.width).toBeLessThanOrEqual(out.cells[own]!.right + 1)
    }
  })

  walk('compose-collected-colour-bars', async page => {
    const out = await page.evaluate(async ({ W, H }) => {
      const { __api: api, __e2e: e } = window as any
      // Unlisted, as ggplotly writes colour-mapped traces and as R draws no discrete legend here: a bar a legend click
      // could hide on its own is never shared (M2 review F4).
      const bar = (title: string) => ({ data: [{ type: 'scatter', mode: 'markers', showlegend: false, x: [1, 2, 3], y: [3, 1, 2], marker: { color: [10, 20, 30], showscale: true, colorbar: { title: { text: title }, len: 1 } } }] })
      // As R's collect-multiple-null: two bars titled alike collect into one; a differently titled one stands beside it.
      const gd = await e.draw(api.compose(api.wrap([e.fig(), bar('mpg'), bar('mpg'), bar('another')], { guides: 'collect' }), { width: W, height: H }))
      const groups = Array.from(gd.querySelectorAll('.infolayer g.colorbar')) as Element[]
      return {
        fills: groups.map(g => e.box(g.querySelector('.cbfills') ?? g)),
        titles: groups.map(g => g.querySelector('.cbtitle text')?.textContent ?? ''),
        plotRight: Math.max(...e.panels(gd).map((_: unknown, k: number) => { const b = e.axisBox(gd, k); return b.left + b.width })),
      }
    }, { W, H })
    expect(out.titles.sort()).toEqual(['another', 'mpg'])
    near(out.fills[0]!.left, out.fills[1]!.left, 2) // one strip
    for (const f of out.fills) expect(f.left).toBeGreaterThan(out.plotRight)
  })

  walk('compose-shared-colour-scales', async page => {
    const out = await page.evaluate(async ({ W, H }) => {
      const { __api: api, __e2e: e } = window as any
      const onAxis = (scale: string) => ({ data: [{ type: 'heatmap', z: [[0, 1], [2, 3]], coloraxis: 'coloraxis' }], layout: { coloraxis: { colorscale: scale } } })
      // Two plots on the same shared scale collect into one bar; a third on another scale keeps its own (guides plan, M4).
      const composed = api.compose(api.wrap([e.fig(), onAxis('Viridis'), onAxis('Viridis'), onAxis('Reds')], { guides: 'collect' }), { width: W, height: H })
      const gd = await e.draw(composed)
      const groups = Array.from(gd.querySelectorAll('.infolayer g.colorbar')) as Element[]
      return {
        axes: composed.data.filter((t: any) => t.type === 'heatmap').map((t: any) => t.coloraxis),
        fills: groups.map(g => e.box(g.querySelector('.cbfills') ?? g)),
        plotRight: Math.max(...e.panels(gd).map((_: unknown, k: number) => { const b = e.axisBox(gd, k); return b.left + b.width })),
      }
    }, { W, H })
    // The first two share one axis; the third keeps its own (ids are allocated before merging, so a merged-away id leaves a gap).
    expect(out.axes[1]).toBe(out.axes[0])
    expect(out.axes[2]).not.toBe(out.axes[0])
    expect(out.fills).toHaveLength(2)
    near(out.fills[0]!.left, out.fills[1]!.left, 2) // one strip
    for (const f of out.fills) expect(f.left).toBeGreaterThan(out.plotRight)
  })

  walk('compose-legend-keep', async page => {
    const out = await page.evaluate(async ({ W, H }) => {
      const { __api: api, __e2e: e } = window as any
      // showlegend: true, so the keep child's single bar shows its own legend, as Plotly shows it alone (guides plan, M2).
      const shown = { data: [{ ...e.bar('Ctl', '#000').data[0], showlegend: true }] }
      const gd = await e.draw(api.compose(api.wrap([api.wrap([shown], { guides: 'keep' }), e.bar('Ctl', '#000')], { guides: 'collect' }), { width: W, height: H }))
      return (Array.from(gd.querySelectorAll('.infolayer g.traces > text[class^="legend"]')) as Element[]).map(t => t.textContent)
    }, { W, H })
    expect(out).toEqual(['Ctl', 'Ctl'])
  })

  // Guides plan, M2 (Task 11): each plot keeps its own legend beside it, as R patchwork does; collecting pools them.
  walk('compose-legends-per-panel', async page => {
    const legendsOf = () => page.evaluate(() => {
      const { __e2e: e } = window as any, gd = document.getElementById('chart') as any
      return (Array.from(gd.querySelectorAll('.infolayer > g')) as Element[])
        .map(g => ({ g, id: (g.getAttribute('class') ?? '').split(' ')[0]! }))
        .filter(({ id }) => /^legend\d*$/.test(id))
        .map(({ g, id }) => ({ id, box: e.box(g.querySelector('.bg') ?? g), entries: Array.from(g.querySelectorAll(`.traces text.${id}text`)).map(t => t.textContent) }))
    }) as Promise<Array<{ id: string; box: { left: number; top: number; width: number; height: number }; entries: string[] }>>
    const draw = (collect: boolean) => page.evaluate(async ({ W, H, collect }) => {
      const { __api: api, __e2e: e } = window as any
      const group = (prefix: string, levels: number[]) => ({
        data: levels.map((v, k) => ({ type: 'scatter', mode: 'markers', name: `${prefix} ${v}`, x: [1, 2, 3], y: [k + 1, k + 3, k + 2], marker: { color: ['#F8766D', '#00BA38', '#619CFF'][k] } })),
        layout: { legend: { title: { text: prefix } } },
      })
      const kids = [group('vs', [0, 1]), group('gear', [3, 4, 5])]
      const gd = await e.draw(api.compose(collect ? api.wrap(kids, { guides: 'collect' }) : api.row(...kids), { width: W, height: H }))
      return e.panels(gd).map((_: unknown, k: number) => e.axisBox(gd, k))
    }, { W, H, collect }) as Promise<Array<{ left: number; top: number; width: number; height: number }>>

    const plots = await draw(false)
    const legends = await legendsOf()
    expect(legends.map(l => l.entries)).toEqual([['vs 0', 'vs 1'], ['gear 3', 'gear 4', 'gear 5']])
    legends.forEach((l, k) => {
      expect(l.box.left).toBeGreaterThanOrEqual(plots[k]!.left + plots[k]!.width) // beside its own plot
      near(l.box.top + l.box.height / 2, plots[k]!.top + plots[k]!.height / 2, 2) // centred on it, as R centres it
    })
    expect(legends[0]!.box.left + legends[0]!.box.width).toBeLessThanOrEqual(plots[1]!.left)
    // A click in each plot's legend toggles only that trace.
    for (const [legend, entry] of [['legend', 'vs 1'], ['legend2', 'gear 4']] as const) {
      await page.waitForFunction(() => !document.querySelector('.notifier-note'), undefined, { timeout: 15000 })
      const at = await page.evaluate(([legend, entry]) => {
        const item = Array.from(document.querySelectorAll(`#chart .${legend} .traces`)).find(t => t.textContent === entry)!
        const r = item.querySelector(`.${legend}toggle`)!.getBoundingClientRect()
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
      }, [legend, entry])
      await page.mouse.click(at.x, at.y)
      await page.waitForFunction(entry => (document.getElementById('chart') as any)._fullData.some((t: any) => t.name === entry && t.visible === 'legendonly'), entry, { timeout: 5000 })
    }
    const visible = await page.evaluate(() => (document.getElementById('chart') as any)._fullData.map((t: any) => `${t.name}:${t.visible}`))
    expect(visible).toEqual(['vs 0:true', 'vs 1:legendonly', 'gear 3:true', 'gear 4:legendonly', 'gear 5:true'])

    // The same group, collected: one legend for both plots, right of both.
    const pooled = await draw(true)
    const one = await legendsOf()
    expect(one.map(l => l.entries)).toEqual([['vs 0', 'vs 1', 'gear 3', 'gear 4', 'gear 5']])
    for (const p of pooled) expect(one[0]!.box.left).toBeGreaterThanOrEqual(p.left + p.width)
  })

  // Layout picker §7: a centred last plot's own legend stays in its own cell, so the two plots above stay equal.
  walk('compose-free-guides', async page => {
    const out = await page.evaluate(async ({ W, H }) => {
      const { __api: api, __e2e: e } = window as any
      const legend = { data: [{ type: 'scatter', mode: 'markers', name: 'one', x: [1, 2], y: [1, 2] }, { type: 'scatter', mode: 'markers', name: 'two', x: [1, 2], y: [2, 1] }] }
      const read = async (free?: number[]) => {
        const gd = await e.draw(api.compose(api.wrap([e.fig(), e.fig(), legend], { design: 'AABB\n#CC#', ...(free && { free }) }), { width: W, height: H }))
        const cell = e.panels(gd)[2].cell, s = gd._fullLayout._size
        return {
          a: e.axisBox(gd, 0) as Box, b: e.axisBox(gd, 1) as Box, c: e.axisBox(gd, 2) as Box,
          cell: { left: s.l + cell.x0 * s.w, top: s.t + (1 - cell.y1) * s.h, width: (cell.x1 - cell.x0) * s.w, height: (cell.y1 - cell.y0) * s.h } as Box,
          legend: e.box(gd.querySelector('.infolayer .legend .bg')) as Box,
        }
      }
      return { shared: await read(), freed: await read([2]) }
    }, { W, H })
    expect(out.shared.b.width - out.shared.a.width, 'without free, C\'s legend widens B').toBeGreaterThan(1)
    near(out.freed.a.width, out.freed.b.width)
    inside(out.freed.legend, out.freed.cell)
    expect(out.freed.legend.left).toBeGreaterThanOrEqual(right(out.freed.c) - 1)
  })

  walk('compose-secondary-axis', async page => {
    const out = await page.evaluate(async ({ W, H }) => {
      const { __api: api, __e2e: e } = window as any
      const overlay = {
        data: [{ x: [0, 1], y: [0, 1] }, { x: [0, 1], y: [100, 200], yaxis: 'y2' }],
        layout: { yaxis2: { overlaying: 'y', side: 'right', range: [100, 200] } },
      }
      const gd = await e.draw(api.compose(api.row(overlay, e.fig()), { width: W, height: H }))
      const map = e.panels(gd)[0].axisMap, fl = gd._fullLayout
      const key = 'yaxis' + map.y2.slice(1), axis = fl[key]
      const ticks = Array.from(gd.querySelectorAll(`.${map.y2}tick text`)).map(t => e.box(t)) as Box[]
      return {
        primary: map.y, overlaying: axis.overlaying, side: axis.side, anchor: axis.anchor, x: map.x,
        domains: [axis.domain, fl['yaxis' + map.y.slice(1)].domain], ticks, cells: [e.axisBox(gd, 0), e.axisBox(gd, 1)] as Box[],
      }
    }, { W, H })
    expect([out.overlaying, out.side, out.anchor]).toEqual([out.primary, 'right', out.x])
    expect(out.domains[0]).toEqual(out.domains[1])
    expect(out.ticks.length).toBeGreaterThan(0)
    const [own, next] = out.cells
    for (const t of out.ticks) {
      expect(t.left).toBeGreaterThanOrEqual(right(own!) - 1) // on the right of its own cell
      expect(right(t)).toBeLessThanOrEqual(next!.left + 1) // and clear of the next panel
      expect(t.top).toBeGreaterThanOrEqual(own!.top - 10); expect(bottom(t)).toBeLessThanOrEqual(bottom(own!) + 10)
    }
  })

  walk('compose-domain-traces', async page => {
    const out = await page.evaluate(async ({ W, H }) => {
      const { __api: api, __e2e: e } = window as any
      const pie = { data: [{ type: 'pie', labels: ['Control', 'Dose'], values: [1, 2] }] }
      const gd = await e.draw(api.compose(api.row(e.fig(), pie), { width: W, height: H }))
      return { pie: e.box(gd.querySelector('.pielayer .trace')) as Box, cell: e.cellBox(gd, 1) as Box }
    }, { W, H })
    expect(out.pie.width).toBeGreaterThan(50)
    inside(out.pie, out.cell)
  })

  walk('compose-brackets', async page => {
    const out = await page.evaluate(async ({ W, H }) => {
      const { __api: api, __e2e: e } = window as any
      const decline = {
        data: [{ type: 'scatter', mode: 'markers', x: [1, 2, 3, 4], y: [5, 3, 4, 2] }],
        layout: {
          xaxis: { range: [0, 5] }, yaxis: { range: [0, 6] },
          shapes: [{ type: 'path', xref: 'x', yref: 'y', path: 'M 1 5.3 L 1 5.6 L 3 5.6 L 3 5.3', line: { color: 'black', width: 2 }, name: 'sig_bracket_0' }],
        },
      }
      const gd = await e.draw(api.compose(api.row(e.fig(), decline), { width: W, height: H }))
      return { bracket: e.box(gd.querySelector('.shapelayer path')) as Box, panel: e.axisBox(gd, 1) as Box }
    }, { W, H })
    const { bracket, panel } = out
    // Ranges [0,5] and [0,6]; bracket corners (1, 5.6) and (3, 5.3).
    near(bracket.left, panel.left + panel.width / 5); near(right(bracket), panel.left + (3 * panel.width) / 5)
    near(bracket.top, bottom(panel) - (panel.height * 5.6) / 6); near(bottom(bracket), bottom(panel) - (panel.height * 5.3) / 6)
  })

  walk('compose-paper-annotations', async page => {
    const out = await page.evaluate(async ({ W, H }) => {
      const { __api: api, __e2e: e } = window as any
      const noted = { ...e.fig(), layout: { annotations: [{ xref: 'paper', yref: 'paper', x: 0.5, y: 0.5, text: 'Centre', showarrow: false }] } }
      const gd = await e.draw(api.compose(api.row(e.fig(), noted), { width: W, height: H }))
      return { note: e.labels(gd).Centre as Box, cell: e.cellBox(gd, 1) as Box }
    }, { W, H })
    near(out.note.left + out.note.width / 2, out.cell.left + out.cell.width / 2, 1.5)
    near(out.note.top + out.note.height / 2, out.cell.top + out.cell.height / 2, 1.5)
  })

  walk('compose-empty-panel', async page => {
    const missing = await page.evaluate(async ({ W, H }) => {
      const { __api: api, __e2e: e } = window as any
      const missing: string[] = []
      for (const panels of [[{ data: [] }], [{ data: [] }, e.fig()]]) {
        const gd = await e.draw(api.compose(api.row(...panels), { width: W, height: H }))
        const map = e.panels(gd)[0].axisMap
        for (const axis of [map.x, map.y]) if (!gd.querySelector(`.${axis}tick text`)) missing.push(`${panels.length}:${axis}`)
      }
      return missing
    }, { W, H })
    expect(missing).toEqual([])
  })

  walk('compose-refusals', async page => {
    await page.evaluate(() => {
      const { __api: api, __e2e: e } = window as any
      const attempts: Array<[string, () => unknown]> = [
        ['stacked beside grouped bars', () => api.compose(api.row(
          { data: [{ type: 'bar', x: ['a'], y: [1] }], layout: { barmode: 'stack' } },
          { data: [{ type: 'bar', x: ['a'], y: [2] }], layout: { barmode: 'group' } }))],
        ['a polar panel', () => api.compose(api.row(e.fig(), { data: [{ type: 'scatterpolar', r: [1, 2], theta: [0, 90] }] }))],
      ]
      const lines = attempts.map(([what, attempt]) => {
        try { attempt(); return `${what}: composed` } catch (error: any) { return `${what}: ${error instanceof api.ComposeError ? error.code : 'not a ComposeError'} — ${error.message}` }
      })
      const shown = document.createElement('pre')
      shown.id = 'refusals'
      shown.style.cssText = 'font: 14px system-ui; padding: 8px; white-space: pre-wrap'
      shown.textContent = lines.join('\n')
      document.body.prepend(shown)
    })
    const shown = (await page.locator('#refusals').textContent()) ?? ''
    expect(shown).toMatch(/stacked beside grouped bars: mode-conflict/)
    expect(shown).toMatch(/a polar panel: unsupported-subplot/)
  })

  walk('compose-export', async page => {
    const out = await page.evaluate(async () => {
      const { __api: api, __e2e: e } = window as any
      const colours = ['rgb(220, 0, 0)', 'rgb(0, 0, 220)', 'rgb(0, 170, 0)']
      const counts = { data: [{ type: 'bar', x: ['p', 'q', 'r'], y: [3, 5, 4], marker: { color: colours[2] } }] }
      const gd = await e.draw(api.compose(api.row(e.fig(colours[0]), e.fig(colours[1]), counts), { width: 960, height: 640 }))
      const png = await window.Plotly.toImage(gd, { format: 'png' })
      const image = new Image()
      await new Promise((done, fail) => { image.onload = done; image.onerror = fail; image.src = png })
      image.style.cssText = 'width: 480px; border: 1px solid #ccc'
      document.body.append(image)
      const svg = decodeURIComponent((await window.Plotly.toImage(gd, { format: 'svg' })).replace(/^data:image\/svg\+xml,/, ''))
      const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
      const styles = Array.from(doc.querySelectorAll('.trace *')).map(el => (el.getAttribute('style') ?? '').replace(/\s/g, ''))
      return { size: [image.naturalWidth, image.naturalHeight], marks: colours.map(c => styles.filter(s => s.includes(c.replace(/\s/g, ''))).length) }
    })
    expect(out.size).toEqual([960, 640])
    for (const [i, n] of out.marks.entries()) expect(n, `panel ${i + 1}'s marks in the SVG`).toBeGreaterThanOrEqual(3)
  })
})
