// Guides plan, M2 follow-up review (2026-11-24): each test reproduces a finding of the maintainer's review first.
// Measured values come from scratchpad probes on plotly.js 2.35.2 and 4.3.0 (identical on both), ledgered.
import { describe, expect, it, vi } from 'vitest'
import { barIdentity, legendEntries, legendSize, visibleColourBars } from '../src/guides'
import { compose, DEFAULT_MARGIN, plot, row, wrap } from '../src/index'
import type { ComposeMeta, Figure, Layout, Trace } from '../src/types'

const metaOf = (layout: Layout) => (layout.meta as { compose: ComposeMeta }).compose
const fig = (data: Trace[], layout?: Layout): Figure => ({ data, ...(layout && { layout }) })
const size = { width: 960, height: 640 }
const plotHeight = size.height - DEFAULT_MARGIN.t - DEFAULT_MARGIN.b
const host = (t: Trace): Layout => (t.type === 'heatmap' || t.type === 'histogram2d' || t.type === 'histogram2dcontour' || t.type === 'contour' ? t : (t.marker as Layout | undefined) ?? {})
/** The traces that stand with a placed colour bar (compose places every standing bar; collection turns the others' `showscale` off). */
const standing = (data: Trace[]) => data.filter(t => typeof host(t).colorbar === 'object' && host(t).showscale !== false)
const barTop = (t: Trace) => { const bar = host(t).colorbar as Layout; return (bar.y as number) + (bar.len as number) / 2 }

describe('review F1: binned colour scales', () => {
  const binned = (x: number[], extra: Partial<Trace> = {}): Trace => ({ type: 'histogram2d', x, y: [0, 0, 0, 0], z: [1, 2, 3, 4], histfunc: 'sum', ...extra })
  it('never merges automatic histogram2d scales, whose range comes from the bins', () => {
    // Same raw weights, different bins: Plotly draws 3–7 and 4–6.
    expect(barIdentity(binned([0, 0, 1, 1]), '')).toBeUndefined()
    expect(barIdentity({ ...binned([0, 0, 1, 1]), type: 'histogram2dcontour' }, '')).toBeUndefined()
    const out = compose(wrap([plot(fig([binned([0, 0, 1, 1])])), plot(fig([binned([0, 1, 0, 1])]))], { guides: 'collect' }), size)
    expect(standing(out.data)).toHaveLength(2)
  })
  it('still collects histogram2d scales with the same explicit range', () => {
    const fixed = { zmin: 0, zmax: 8 }
    expect(barIdentity(binned([0, 0, 1, 1], fixed), '')).toBeDefined()
    expect(barIdentity(binned([0, 0, 1, 1], fixed), '')).toBe(barIdentity(binned([0, 1, 0, 1], fixed), ''))
    const out = compose(wrap([plot(fig([binned([0, 0, 1, 1], fixed)])), plot(fig([binned([0, 1, 0, 1], fixed)]))], { guides: 'collect' }), size)
    expect(standing(out.data)).toHaveLength(1)
  })
})

describe('review F2: tick labels that read differently', () => {
  const z = [[0, 1], [2, 3]]
  const heat = (colorbar: Layout): Trace => ({ type: 'heatmap', z, colorbar })
  it('keeps bars whose labelalias renames a tick differently apart', () => {
    expect(barIdentity(heat({ labelalias: { 0: 'Control' } }), '')).not.toBe(barIdentity(heat({ labelalias: { 0: 'Disease' } }), ''))
    const out = compose(wrap([plot(fig([heat({ labelalias: { 0: 'Control' } })])), plot(fig([heat({ labelalias: { 0: 'Disease' } })]))], { guides: 'collect' }), size)
    expect(standing(out.data)).toHaveLength(2)
  })
  it('keeps bars apart on any other colour-bar setting that can change what they read', () => {
    for (const setting of [{ tickformatstops: [{ dtickrange: [null, 1], value: '.2f' }] }, { separatethousands: true }, { showexponent: 'none' },
      { minexponent: 6 }, { ticklabelstep: 2 }, { showtickprefix: 'first' }, { ticklabeloverflow: 'allow' }, { aFutureSetting: 1 }]) {
      expect(barIdentity(heat(setting), ''), JSON.stringify(setting)).not.toBe(barIdentity(heat({}), ''))
    }
  })
  it('still merges bars that rename their ticks the same way, whatever the key order', () => {
    // Keys that are not integers keep their insertion order in JavaScript, so these two really are written in different orders.
    expect(barIdentity(heat({ labelalias: { '0.5': 'Low', '2.5': 'High' } }), '')).toBe(barIdentity(heat({ labelalias: { '2.5': 'High', '0.5': 'Low' } }), ''))
  })
})

describe('review F3: pooled entries under groupclick toggleitem', () => {
  const pair = (y: number, layout?: Layout) => plot(fig([
    { type: 'scatter', mode: 'lines', name: 'Treatment', x: [1, 2], y: [y, 2], line: { color: 'red' } },
    { type: 'scatter', mode: 'lines', name: 'Control', x: [1, 2], y: [2, y], line: { color: 'blue' } },
  ], layout))
  it('keeps a separate clickable entry per plot when the legend toggles items one by one', () => {
    const toggle = { legend: { groupclick: 'toggleitem' } }
    const out = compose(wrap([pair(1, toggle), pair(3, toggle)], { guides: 'collect' }), size)
    expect(out.data.map(t => t.showlegend)).toEqual([undefined, undefined, undefined, undefined])
    expect(out.data.every(t => typeof t.legendgroup !== 'string' || !t.legendgroup.startsWith('js-patchwork:collected:'))).toBe(true)
  })
  it('still pools them under the default groupclick', () => {
    const out = compose(wrap([pair(1), pair(3)], { guides: 'collect' }), size)
    expect(out.data.map(t => t.showlegend)).toEqual([undefined, undefined, false, false])
  })
  it("sizes a toggleitem scope's legend for every entry it lists", () => {
    const heat: Trace = { type: 'heatmap', z: [[0, 1]] }
    const withBar = (layout?: Layout) => plot({ ...pair(1, layout).figure, data: [...pair(1, layout).figure.data, heat] })
    const top = (layout?: Layout) => barTop(standing(compose(wrap([withBar(layout), withBar(layout)], { guides: 'collect' }), size).data)[0]!)
    // Pooled: two collected groups, 10 + 2 × 19 + 10 = 58 px; toggleitem: four plain entries, 10 + 4 × 19 = 86 px.
    expect(top() - top({ legend: { groupclick: 'toggleitem' } })).toBeCloseTo(28 / plotHeight, 6)
  })
})

describe('review F4: a shared bar that a legend click could hide', () => {
  const z = [[0, 1], [2, 3]]
  const day = (name: string, extra: Partial<Trace> = {}): Trace => ({ type: 'heatmap', z, name, showlegend: true, ...extra })
  it('keeps a bar for each heatmap a legend click can hide on its own', () => {
    const out = compose(wrap([plot(fig([day('Day 1')])), plot(fig([day('Day 2')]))], { guides: 'collect' }), size)
    expect(standing(out.data)).toHaveLength(2)
  })
  it('still collects bars of traces no legend lists', () => {
    const out = compose(wrap([plot(fig([{ type: 'heatmap', z }])), plot(fig([{ type: 'heatmap', z }]))], { guides: 'collect' }), size)
    expect(standing(out.data)).toHaveLength(1)
  })
  it('keeps a bar whose trace a listed groupmate can hide', () => {
    const mate: Trace = { type: 'scatter', x: [1, 2], y: [1, 2], name: 'mate', legendgroup: 'g' }
    const out = compose(wrap([plot(fig([{ type: 'heatmap', z, legendgroup: 'g' }, mate])), plot(fig([{ type: 'heatmap', z }]))], { guides: 'collect' }), size)
    expect(standing(out.data.filter(t => t.type === 'heatmap'))).toHaveLength(2)
  })
  it('collects a bar whose duplicate is hidden by the same click', () => {
    // One legend group in one plot: clicking either entry hides both heatmaps (groupclick togglegroup).
    const out = compose(wrap([plot(fig([day('Day 1', { legendgroup: 'g' }), day('Day 2', { legendgroup: 'g' })])), plot(fig([{ type: 'scatter', x: [1], y: [1] }]))], { guides: 'collect' }), size)
    expect(standing(out.data.filter(t => t.type === 'heatmap'))).toHaveLength(1)
    const apart = compose(wrap([plot(fig([day('Day 1', { legendgroup: 'g' }), day('Day 2', { legendgroup: 'g' })], { legend: { groupclick: 'toggleitem' } }))], { guides: 'collect' }), size)
    expect(standing(apart.data)).toHaveLength(2)
  })
  it('keeps a bar for each listed coloured scatter', () => {
    const coloured = (): Trace => ({ type: 'scatter', mode: 'markers', x: [1, 2], y: [1, 2], marker: { color: [1, 2], colorbar: {} } })
    const out = compose(wrap([plot(fig([coloured()])), plot(fig([coloured()]))], { guides: 'collect' }), size)
    expect(standing(out.data)).toHaveLength(2)
  })
})

describe('review L1: legend group titles', () => {
  const T = (text: string, font?: number) => ({ text, ...(font !== undefined && { size: font }) })
  // Measured legend boxes (bg height) on both bundles; widths are estimated at 0.6 em, so only bounded below.
  it('adds a row for each titled group of a vertical legend', () => {
    expect(legendSize(['a', 'b', 'c'], {}, 800, ['g1', 'g2', 'g3'], [T('Group one'), T('Group two'), T('Group three')]).height).toBe(147)
    expect(legendSize(['a', 'b', 'c'], {}, 800, ['g1', 'g1', null], [T('G'), null, null]).height).toBe(97)
    expect(legendSize(['a', 'b', 'c'], {}, 800, ['g1', 'g1', null], [null, T('Late title'), null]).height).toBe(97)
    expect(legendSize(['a', 'b'], {}, 800, [null, null], [T('Lonely'), null]).height).toBe(68)
  })
  it("sizes a group title at its own font, else the legend's grouptitlefont, else 1.1 × the legend font", () => {
    expect(legendSize(['a', 'b'], {}, 800, ['g1', 'g2'], [T('Big', 20), null]).height).toBe(87)
    expect(legendSize(['a', 'b'], { grouptitlefont: { size: 20 } }, 800, ['g1', 'g2'], [T('Big'), null]).height).toBe(87)
  })
  it('puts each titled block of a horizontal legend under its title', () => {
    expect(legendSize(['a', 'b', 'c'], { orientation: 'h' }, 800, ['g1', 'g2', 'g3'], [T('Group one'), T('Group two'), T('Group three')]).height).toBe(49)
    expect(legendSize(['a', 'b', 'c'], { orientation: 'h' }, 800, ['g1', 'g1', null], [T('G'), null, null]).height).toBe(68)
    expect(legendSize(['a', 'b'], { orientation: 'h' }, 800, ['g1', 'g2'], [T('Big', 20), null]).height).toBe(58)
    expect(legendSize(['a', 'b'], { orientation: 'h' }, 800, [null, null], [T('Lonely'), null]).height).toBe(30)
  })
  it('makes a legend at least as wide as its widest group title', () => {
    expect(legendSize(['a', 'b'], {}, 800, ['g1', 'g2'], [T('A much longer group heading'), null]).width).toBeGreaterThanOrEqual(197)
    expect(legendSize(['a', 'b', 'c'], { orientation: 'h' }, 800, ['g1', 'g2', 'g3'], [T('Group one'), T('Group two'), T('Group three')]).width).toBeGreaterThanOrEqual(249)
  })
  it("starts a plot's bar below its legend's group headings", () => {
    const titled = (name: string, group: string, text: string): Trace => ({ type: 'scatter', x: [1, 2], y: [1, 2], name, legendgroup: group, legendgrouptitle: { text } })
    const p = plot(fig([titled('a', 'g1', 'Group one'), titled('b', 'g2', 'Group two'), titled('c', 'g3', 'Group three'), { type: 'heatmap', z: [[0, 1]] }]))
    const out = compose(row(p, plot(fig([{ type: 'scatter', x: [1], y: [1] }]))), size)
    // The legend is 147 px tall (measured); the bar starts a 10 px gap below it, from the plot's top.
    expect(barTop(standing(out.data)[0]!)).toBeCloseTo(1 - (147 + 10) / plotHeight, 6)
  })
  it('reads each entry group title from the figure', () => {
    const entries = legendEntries(fig([
      { type: 'scatter', x: [1], y: [1], name: 'a', legendgroup: 'g1', legendgrouptitle: { text: 'Group one', font: { size: 15 } } },
      { type: 'scatter', x: [1], y: [1], name: 'b', legendgrouptitle: 'plain text is not a title' as unknown as Layout },
      { type: 'scatter', x: [1], y: [1], name: 'c', legendgrouptitle: { text: '' } },
    ]))
    expect(entries.titles).toEqual([{ text: 'Group one', size: 15 }, null, null])
  })
})

describe('review L2: traces with no data', () => {
  it('adds no legend for a figure Plotly shows without one because a trace is empty', () => {
    const out = compose(fig([{ type: 'scatter', x: [1, 2], y: [1, 2] }, { type: 'scatter', x: [], y: [] }]), size)
    expect(metaOf(out.layout).legends).toEqual([])
    expect(out.layout.showlegend).toBe(false)
    expect(metaOf(out.layout).panels[0]!.rect.x1).toBe(1)
  })
  it('does not pool a visible entry under an empty trace Plotly drops', () => {
    const treatment = (x: number[]): Trace => ({ type: 'scatter', mode: 'lines', name: 'Treatment', x, y: x, line: { color: 'red' } })
    const other: Trace = { type: 'scatter', mode: 'lines', name: 'Control', x: [1, 2], y: [2, 1], line: { color: 'blue' } }
    const out = compose(wrap([plot(fig([treatment([]), other])), plot(fig([treatment([1, 2]), other]))], { guides: 'collect' }), size)
    expect(out.data[2]!.showlegend).not.toBe(false)
  })
  it('reserves no strip for the colour bar of an empty heatmap', () => {
    expect(visibleColourBars({ type: 'heatmap', z: [] })).toEqual([])
    const out = compose(row(plot(fig([{ type: 'heatmap', z: [] }])), plot(fig([{ type: 'scatter', x: [1], y: [1] }]))), size)
    const [a, b] = metaOf(out.layout).panels
    expect(a!.rect.x1 - a!.rect.x0).toBeCloseTo(b!.rect.x1 - b!.rect.x0, 9)
  })
})

describe('review L3: a plot the design has no area for', () => {
  it('takes no guide room in its collect scope', () => {
    const big = fig([
      { type: 'scatter', x: [1, 2], y: [1, 2], name: 'a very long legend entry name' },
      { type: 'scatter', x: [1, 2], y: [2, 1], name: 'another very long legend entry' },
      { type: 'heatmap', z: [[0, 1]] },
    ])
    // The plot that is placed lists nothing (a collect scope shows a legend when any of its plots lists an entry).
    const out = compose(wrap([plot(fig([{ type: 'scatter', x: [1, 2], y: [1, 2], showlegend: false }])), plot(big)], { design: 'A', guides: 'collect' }), size)
    expect(out.warnings.map(w => w.code)).toEqual(['dropped-panels'])
    expect(metaOf(out.layout).legends).toEqual([])
    expect(metaOf(out.layout).panels[0]!.rect.x1).toBe(1)
  })

  it('takes no guide room for a plot dropped inside a nested scope or with only a colour-axis bar (K3)', () => {
    const listed = fig([
      { type: 'scatter', x: [1, 2], y: [1, 2], name: 'first' },
      { type: 'scatter', x: [1, 2], y: [2, 1], name: 'second' },
    ])
    const withBar = fig([{ type: 'heatmap', z: [[0, 1]], colorbar: { title: { text: 'A long colour bar title' } } }])
    const axisOnly = fig([{ type: 'heatmap', z: [[0, 1]], coloraxis: 'coloraxis' }], { coloraxis: { colorbar: { thickness: 80 } } })
    const placeOf = (out: ReturnType<typeof compose>) => ({ rects: metaOf(out.layout).panels.map(p => [p.rect, p.cell]), legend: out.layout.legend })
    for (const extra of [withBar, axisOnly]) {
      const nested = (children: Figure[]) => row(plot(fig([{ type: 'scatter', x: [1], y: [1] }])), wrap(children.map(c => plot(c)), { design: 'A', guides: 'collect' }))
      expect(placeOf(compose(nested([listed, extra]), size))).toEqual(placeOf(compose(nested([listed]), size)))
    }
  })
})

describe('review P2: base64 data', () => {
  const f8 = (values: number[]) => ({ dtype: 'f8', bdata: btoa(String.fromCharCode(...new Uint8Array(new Float64Array(values).buffer))) })
  const points = Array.from({ length: 30 }, (_, i) => i)
  it('reads the point count of base64 coordinates, as Plotly does, so it reserves no room for a bar never drawn', () => {
    const scatter = (x: unknown, y: unknown): Trace => ({ type: 'scatter', x, y, marker: { color: points, colorbar: {} } })
    expect(visibleColourBars(scatter(f8(points), f8(points)))).toEqual([])
    const panels = (x: unknown, y: unknown) => metaOf(compose(row(plot(fig([scatter(x, y)])), plot(fig([{ type: 'scatter', x: [1], y: [1] }]))), size).layout).panels
    expect(panels(f8(points), f8(points))).toEqual(panels(points, points))
  })
  it('decodes each base64 colour array at most once per composition', () => {
    const plotlyPy = (k: number): Figure => ({
      data: [{ type: 'scatter', mode: 'markers', x: f8(points), y: f8(points), marker: { color: f8(points.map(v => v + k)), coloraxis: 'coloraxis' } }],
      layout: { coloraxis: { colorscale: 'Viridis' } },
    })
    const ownBar = (k: number): Figure => ({ data: [{ type: 'scatter', mode: 'markers', x: points, y: points, marker: { color: f8(points.map(v => v + k)), colorbar: {} } }] })
    const decodes = (figures: Figure[], guides: 'keep' | 'collect') => {
      const decode = vi.spyOn(globalThis, 'atob')
      try {
        compose(wrap(figures.map(f => plot(f)), { ncol: 3, guides }), size)
        return decode.mock.calls.map(call => call[0])
      } finally {
        decode.mockRestore()
      }
    }
    for (const [name, make] of [['colour axes', plotlyPy], ['own bars', ownBar]] as const) {
      for (const guides of ['keep', 'collect'] as const) {
        const nine = Array.from({ length: 9 }, (_, k) => make(k))
        const colours = new Set(nine.map(f => ((f.data[0]!.marker as Layout).color as { bdata: string }).bdata))
        const args = decodes(nine, guides)
        // Collecting reads the colours (to compare bars); a plot that keeps its own guides never needs them.
        if (guides === 'collect') expect(args.length, `${name}, ${guides}: the colour arrays are decoded`).toBeGreaterThan(0)
        expect(new Set(args).size, `${name}, ${guides}: no colour array decoded twice`).toBe(args.length)
        expect(args.filter(a => !colours.has(a)), `${name}, ${guides}: only colour arrays are decoded`).toEqual([])
      }
    }
    // The same nine panels with plain-array colours decode nothing.
    const plain = (k: number): Figure => ({ data: [{ type: 'scatter', mode: 'markers', x: points, y: points, marker: { color: points.map(v => v + k), colorbar: {} } }] })
    expect(decodes(Array.from({ length: 9 }, (_, k) => plain(k)), 'collect')).toEqual([])
  })
})
