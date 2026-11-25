// Guides plan, M4 Task 15: shared colour axes (layout.coloraxis*), renamed per panel, placed like trace bars, and
// collected by re-pointing identical axes at the first. Measured on both bundles (probes/probe-coloraxis*.mjs).
import { describe, expect, it } from 'vitest'
import { colourAxisIdentity, drawnColourAxes, visibleColourBars } from '../src/guides'
import { compose, plot, row, wrap } from '../src/index'
import type { ComposeMeta, Figure, Layout, Trace } from '../src/types'
import { COLOUR_AXIS_TABLE } from './guides.cases'

const metaOf = (layout: Layout) => (layout.meta as { compose: ComposeMeta }).compose
const size = { width: 960, height: 640 }
const heat = (z: number[][], extra: Partial<Trace> = {}): Trace => ({ type: 'heatmap', z, coloraxis: 'coloraxis', ...extra })
const onAxis = (data: Trace[], layout: Layout = { coloraxis: { colorscale: 'Viridis' } }): Figure => ({ data, layout })
const plain: Figure = { data: [{ type: 'scatter', x: [1, 2], y: [1, 2] }] }
const strip = (layout: Layout, k: number) => { const p = metaOf(layout).panels[k]!; return p.cell.x1 - p.rect.x1 }

describe('shared colour axes', () => {
  it('implements the colour-axis truth table', () => {
    for (const { name, figure, bars } of COLOUR_AXIS_TABLE) {
      const own = figure.data.reduce((sum, t) => sum + visibleColourBars(t).length, 0)
      expect(own + drawnColourAxes(figure).length, name).toBe(bars)
    }
  })

  it("renames each panel's colour axes and rewrites their references", () => {
    const panel = (scale: string): Figure => ({
      data: [heat([[0, 1]]), { type: 'scatter', mode: 'markers', x: [1, 2], y: [1, 2], marker: { color: [1, 2], coloraxis: 'coloraxis2' } }],
      layout: { coloraxis: { colorscale: scale }, coloraxis2: { colorscale: 'Reds' } },
    })
    const out = compose(row(panel('Viridis'), panel('Blues')), size)
    expect(out.data.map(t => t.coloraxis ?? (t.marker as Layout).coloraxis)).toEqual(['coloraxis', 'coloraxis2', 'coloraxis3', 'coloraxis4'])
    expect([out.layout.coloraxis, out.layout.coloraxis3].map(a => (a as Layout).colorscale)).toEqual(['Viridis', 'Blues'])
    expect(metaOf(out.layout).panels.map(p => p.colorAxes)).toEqual([{ coloraxis: 'coloraxis', coloraxis2: 'coloraxis2' }, { coloraxis: 'coloraxis3', coloraxis2: 'coloraxis4' }])
  })

  it("places a panel's colour-axis bar in its strip beside its trace bars", () => {
    const out = compose(row(onAxis([heat([[0, 1]]), { type: 'heatmap', z: [[5, 9]], colorbar: { title: { text: 'own' } } }]), plain), size)
    const p = metaOf(out.layout).panels[0]!
    expect(strip(out.layout, 0)).toBeGreaterThan(0.02)
    const axisBar = (out.layout.coloraxis as Layout).colorbar as Layout, ownBar = out.data[1]!.colorbar as Layout
    for (const bar of [axisBar, ownBar]) {
      expect(bar).toMatchObject({ xref: 'paper', yref: 'paper' })
      expect(bar.x as number).toBeGreaterThanOrEqual(p.rect.x1)
      expect(bar.x as number).toBeLessThan(p.cell.x1)
    }
    expect(axisBar.y).not.toBeCloseTo(ownBar.y as number, 3) // stacked, not on top of each other
    expect(out.data[0]!.colorbar).toBeUndefined() // a trace on an axis gets no bar of its own
  })

  it('reserves no strip for an axis no drawn trace uses', () => {
    const unused = onAxis([{ type: 'heatmap', z: [[0, 1]], showscale: false }], { coloraxis2: { colorscale: 'Viridis' } })
    const scalar = onAxis([{ type: 'scatter', mode: 'markers', x: [1, 2], y: [1, 2], marker: { color: 'red', coloraxis: 'coloraxis' } }])
    for (const figure of [unused, scalar]) expect(strip(compose(row(figure, plain), size).layout, 0)).toBeCloseTo(0, 9)
  })

  it('merges identical colour axes of a collect scope into the first', () => {
    const out = compose(wrap([onAxis([heat([[0, 1]])]), onAxis([heat([[0, 1]])])], { guides: 'collect' }), size)
    expect(out.data.map(t => t.coloraxis)).toEqual(['coloraxis', 'coloraxis'])
    expect(out.layout.coloraxis2).toBeUndefined()
    expect(metaOf(out.layout).panels.map(p => p.colorAxes)).toEqual([{ coloraxis: 'coloraxis' }, { coloraxis: 'coloraxis' }])
    const right = Math.max(...metaOf(out.layout).panels.map(p => p.rect.x1))
    expect(((out.layout.coloraxis as Layout).colorbar as Layout).x as number).toBeGreaterThanOrEqual(right)
  })

  it('keeps colour axes with different scales or ranges apart', () => {
    const collected = (a: Figure, b: Figure) => compose(wrap([a, b], { guides: 'collect' }), size).data.map(t => t.coloraxis)
    expect(collected(onAxis([heat([[0, 1]])]), onAxis([heat([[0, 1]])], { coloraxis: { colorscale: 'Reds' } }))).toEqual(['coloraxis', 'coloraxis2'])
    expect(collected(onAxis([heat([[0, 1]])]), onAxis([heat([[0, 5]])]))).toEqual(['coloraxis', 'coloraxis2'])
    expect(collected(onAxis([heat([[0, 1]])]), onAxis([heat([[0, 1]])], { coloraxis: { colorscale: 'Viridis', colorbar: { title: { text: 'other' } } } }))).toEqual(['coloraxis', 'coloraxis2'])
    // The same explicit range merges, whatever the data.
    const fixed = { coloraxis: { colorscale: 'Viridis', cmin: 0, cmax: 10 } }
    expect(collected(onAxis([heat([[0, 1]])], fixed), onAxis([heat([[4, 9]])], fixed))).toEqual(['coloraxis', 'coloraxis'])
    // Bounds Plotly does not fix (equal, reversed, or text that sorts the wrong way) leave the range to the data
    // (reviewer A), so different data stays apart.
    for (const [cmin, cmax] of [[5, 5], [10, 0], ['2', '10']]) {
      const loose = { coloraxis: { colorscale: 'Viridis', cmin, cmax } }
      expect(collected(onAxis([heat([[0, 1]])], loose), onAxis([heat([[4, 9]])], loose)), `${cmin}..${cmax}`).toEqual(['coloraxis', 'coloraxis2'])
    }
    // A fixed axis with one bound takes the other from the data.
    const half = { coloraxis: { colorscale: 'Viridis', cauto: false, cmin: 0 } }
    expect(collected(onAxis([heat([[2, 9]])], half), onAxis([heat([[5, 9]])], half))).toEqual(['coloraxis', 'coloraxis'])
  })

  it('never merges a histogram2d axis with an automatic range', () => {
    const binned: Trace = { type: 'histogram2d', x: [0, 0, 1, 1], y: [0, 0, 0, 0], z: [1, 2, 3, 4], histfunc: 'sum', coloraxis: 'coloraxis' }
    expect(colourAxisIdentity({ colorscale: 'Viridis' }, [binned], 'coloraxis')).toBeUndefined()
    const out = compose(wrap([onAxis([binned]), onAxis([{ ...binned, x: [0, 1, 0, 1] }])], { guides: 'collect' }), size)
    expect(out.data.map(t => t.coloraxis)).toEqual(['coloraxis', 'coloraxis2'])
  })

  it('renames and merges plotly.py-style colour axes whose colours are base64 arrays (M4 gate, reviewer A)', () => {
    const f8 = (...values: number[]) => ({ dtype: 'f8', bdata: btoa(String.fromCharCode(...new Uint8Array(new Float64Array(values).buffer))) })
    const px = (): Figure => ({
      data: [{ type: 'scatter', mode: 'markers', x: f8(1, 2, 3), y: f8(1, 2, 3), marker: { color: f8(1, 2, 3), coloraxis: 'coloraxis' } }],
      layout: { coloraxis: { colorscale: 'Viridis', colorbar: { title: { text: 'c' } } } },
    })
    expect(strip(compose(row(px(), plain), size).layout, 0)).toBeGreaterThan(0.02)
    const out = compose(wrap([px(), px()], { guides: 'collect' }), size)
    expect(out.data.map(t => (t.marker as Layout).coloraxis)).toEqual(['coloraxis', 'coloraxis'])
    expect(out.layout.coloraxis2).toBeUndefined()
  })

  it('never merges axes whose drawn ranges can differ (review P1)', () => {
    const marks = (color: number[], extra: Partial<Trace> = {}): Trace => ({ type: 'scatter', mode: 'markers', x: [1, 2], y: [1, 2], marker: { color, coloraxis: 'coloraxis' }, ...extra })
    const axis = { colorscale: 'Viridis' }
    // A shows [0, 1] beside a legend-only trace reaching 100; B shows [0, 100]. Merged, A's 1 would draw near 0.
    const hiddenWide = [marks([0, 1]), marks([0, 100], { visible: 'legendonly' })], wide = [marks([0, 100])]
    expect(colourAxisIdentity(axis, hiddenWide, 'coloraxis')).not.toBe(colourAxisIdentity(axis, wide, 'coloraxis'))
    // Plotly drops an empty trace, so its colours draw nothing and count toward no range.
    const emptyWide = [marks([0, 1]), marks([0, 100], { x: [], y: [] })]
    expect(colourAxisIdentity(axis, emptyWide, 'coloraxis')).toBe(colourAxisIdentity(axis, [marks([0, 1])], 'coloraxis'))
    expect(colourAxisIdentity(axis, emptyWide, 'coloraxis')).not.toBe(colourAxisIdentity(axis, wide, 'coloraxis'))
    const collected = (a: Trace[], b: Trace[]) => compose(wrap([onAxis(a), onAxis(b)], { guides: 'collect' }), size).data.map(t => (t.marker as Layout).coloraxis)
    expect(collected(hiddenWide, wide)).toEqual(['coloraxis', 'coloraxis', 'coloraxis2'])
    // Still merged: one trace each with one range, whichever of them a click hides.
    expect(collected([marks([0, 1], { visible: 'legendonly' })], [marks([0, 1])])).toEqual(['coloraxis', 'coloraxis'])
  })

  it('refuses a colour-axis bar positioned against the container, as for trace bars', () => {
    expect(() => compose(onAxis([heat([[0, 1]])], { coloraxis: { colorbar: { xref: 'container' } } }))).toThrow(expect.objectContaining({ code: 'unsupported-feature' }))
  })
})

// v0.3 Task 14: each part of a colour axis's identity on its own (the mutation report's survivors).
describe('colour-axis identity, one part at a time', () => {
  const id = (axis: Layout, traces: Trace[] = [heat([[0, 1]])]) => colourAxisIdentity(axis, traces, 'coloraxis')
  const base = id({ colorscale: 'Viridis' })

  it('changes with the scale, range, midpoint and drawing', () => {
    expect(base).toBeDefined()
    expect(id({ colorscale: 'Viridis' })).toBe(base)
    const differs: Array<[string, string | undefined]> = [
      ['an explicit range', id({ colorscale: 'Viridis', cmin: 0, cmax: 5 })],
      ['a reversed scale', id({ colorscale: 'Viridis', reversescale: true })],
      ['an automatic scale', id({ colorscale: 'Viridis', autocolorscale: true })],
      ['a midpoint', id({ colorscale: 'Viridis', cmid: 0.5 })],
      ['another scale', id({ colorscale: 'Reds' })],
      ['contour drawing', id({ colorscale: 'Viridis' }, [{ type: 'contour', z: [[0, 1]], coloraxis: 'coloraxis' }])],
      ['a bar setting', id({ colorscale: 'Viridis', colorbar: { ticklen: 9 } })],
    ]
    for (const [name, other] of differs) expect(other, name).not.toBe(base)
    expect(id({ colorscale: 'Viridis', cmin: 0, cmax: 5 })).not.toBe(id({ colorscale: 'Viridis', cmin: 0, cmax: 6 }))
    expect(id({ colorscale: 'Viridis', cmin: 0, cmax: 5, cauto: true }), 'cauto reads the data range').toBe(base)
    expect(id({ colorscale: 'Viridis', cmin: 0 }), 'one bound alone is no range').toBe(base)
    expect(id({ colorscale: 'NotAScale' }), 'an invalid scale is automatic, as an axis is by default').toBe(id({}))
    // Numeric text bounds are bounds (agent B: "0"-"100" against "0"-"1" recoloured a plot when collected).
    expect(id({ colorscale: 'Viridis', cmin: '0', cmax: '100' })).not.toBe(id({ colorscale: 'Viridis', cmin: '0', cmax: '1' }))
    expect(id({ colorscale: 'Viridis', cmin: '0', cmax: '5' })).toBe(id({ colorscale: 'Viridis', cmin: 0, cmax: 5 }))
  })

  it('reads the range from the traces that can draw on the axis', () => {
    expect(id({ colorscale: 'Viridis' }, [heat([[0, 1]]), heat([[0, 5]], { visible: false })]), 'a removed trace').toBe(base)
    expect(id({ colorscale: 'Viridis' }, [heat([[0, 1]]), heat([])]), 'a trace without data').toBe(base)
    expect(id({ colorscale: 'Viridis' }, [heat([[0, 1]]), heat([[0, 5]], { coloraxis: 'coloraxis2' })]), 'a trace on another axis').toBe(base)
    expect(id({ colorscale: 'Viridis' }, [heat([[0, 1]]), heat([[1, 0]])]), 'traces that agree').toBe(base)
    expect(id({ colorscale: 'Viridis' }, [heat([[0, 1]]), heat([[0, 5]])]), 'traces that disagree').toBeUndefined()
    expect(id({ colorscale: 'Viridis' }, [heat([[0, 1]]), heat([[0, 5]], { visible: 'legendonly' })]), 'a legend-only trace counts').toBeUndefined()
    expect(id({ colorscale: 'Viridis' }, [{ type: 'histogram2d', x: [1, 2], y: [1, 2], coloraxis: 'coloraxis' }]), 'a binned range').toBeUndefined()
    expect(id({ colorscale: 'Viridis' }, []), 'no trace').toBeUndefined()
  })
})
