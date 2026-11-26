import { describe, expect, it } from 'vitest'
import { AxisAllocator } from '../src/axes'
import { composeRecipe } from '../src/recipe/compose-recipe'
import { createRecipe } from '../src/recipe/create'
import { setTraceVisibility } from '../src/recipe/edits'
import { ownerKey } from '../src/recipe/sources'
import { discoverAxes, remapPanel } from '../src/remap'
import type { Figure, Layout, Trace } from '../src/types'
import { deepFreeze, fig } from './helpers'

const cell = { x0: 0.5, x1: 1, y0: 0, y1: 0.5 }
const used = () => { const a = new AxisAllocator(); a.next('x'); a.next('y'); return a }
const refuses = (f: Figure, code: string) =>
  expect(() => remapPanel(f, cell, used(), 'p2')).toThrow(expect.objectContaining({ code, panels: ['p2'] }))

it('moves a first panel into its cell using axis ids', () => {
  const r = remapPanel(fig(), { x0: 0, x1: 0.5, y0: 0.5, y1: 1 }, new AxisAllocator(), 'p1')
  expect(r.traces[0]).toMatchObject({ xaxis: 'x', yaxis: 'y' })
  expect(r.axisLayout).toMatchObject({ xaxis: { domain: [0, 0.5], anchor: 'y' }, yaxis: { domain: [0.5, 1], anchor: 'x' } })
  expect(r.axes).toEqual({ x: ['x'], y: ['y'] })
})
it('numbers later panels and anchors with ids, never layout keys', () => {
  const r = remapPanel(fig(), cell, used(), 'p2')
  expect(r.traces[0]).toMatchObject({ xaxis: 'x2', yaxis: 'y2' })
  expect(r.axisLayout.xaxis2).toMatchObject({ anchor: 'y2', domain: [0.5, 1] })
})
it('remaps overlaying secondary axes', () => {
  const f: Figure = { data: [{ type: 'scatter', y: [1] }, { type: 'scatter', y: [2], yaxis: 'y2' }],
    layout: { yaxis2: { overlaying: 'y', side: 'right' } } }
  const r = remapPanel(f, cell, used(), 'p2')
  expect(r.traces.map(t => t.yaxis)).toEqual(['y2', 'y3'])
  expect(r.axisLayout.yaxis3).toEqual({ overlaying: 'y2', side: 'right', anchor: 'x2' })
})
it('remaps matches and scaleanchor inside a panel', () => {
  const f: Figure = { data: [{ type: 'bar', x: ['a'] }, { type: 'bar', x: ['a'], xaxis: 'x2' }],
    layout: { xaxis: { categoryarray: ['a', 'b'] }, xaxis2: { matches: 'x' }, yaxis: { scaleanchor: 'x' } } }
  const r = remapPanel(f, cell, used(), 'p2')
  expect(r.axisLayout.xaxis3).toMatchObject({ matches: 'x2' })
  expect(r.axisLayout.xaxis2).toMatchObject({ categoryarray: ['a', 'b'] })
  expect(r.axisLayout.yaxis2).toMatchObject({ scaleanchor: 'x2' })
})
it('keeps a zero-padded link inert, as Plotly does, while cleaning zero-padded trace and decoration refs', () => {
  // Plotly ignores matches 'y01' (both bundles keep the two axes apart) and resets axref 'x01' to 'pixel'; it cleans a
  // trace's yaxis 'y02' to y2 and an annotation's yref 'y02' to y2.
  const f: Figure = {
    data: [{ type: 'scatter', y: [1, 2] }, { type: 'scatter', y: [10, 20], yaxis: 'y02' }],
    layout: {
      yaxis: { domain: [0, 0.45] }, yaxis2: { domain: [0.55, 1], matches: 'y01', scaleanchor: 'x01' },
      annotations: [{ text: 'n', x: 1, y: 15, xref: 'x', yref: 'y02', axref: 'x01', ayref: 'y02', ax: 1, ay: 1 }],
    },
  }
  const r = remapPanel(f, cell, used(), 'p2')
  expect(r.traces.map(t => t.yaxis)).toEqual(['y2', 'y3'])
  expect(r.axisLayout.yaxis3).toMatchObject({ matches: 'y01', scaleanchor: 'x01' }) // as written: Plotly links nothing
  expect(Object.keys(r.axisLayout).filter(k => /^[xy]axis\d*$/.test(k)).sort()).toEqual(['xaxis2', 'yaxis2', 'yaxis3'])
  expect(r.annotations[0]).toMatchObject({ yref: 'y3', axref: 'x01', ayref: 'y02' })
  // Unpadded links still remap: matches 'y1' names y.
  const linked = remapPanel({ ...f, layout: { ...f.layout, yaxis2: { matches: 'y1' } } }, cell, used(), 'p2')
  expect(linked.axisLayout.yaxis3).toMatchObject({ matches: 'y2' })
})
it('transforms paper references into the cell exactly once', () => {
  const f = fig({}, { annotations: [{ xref: 'paper', yref: 'paper', x: 0.5, y: 1, text: 'T' }, { xref: 'x', yref: 'y domain', axref: 'x', x: 2, y: 0.9 }],
    shapes: [{ type: 'line', xref: 'paper', yref: 'y', x0: 0, x1: 1, y0: 5, y1: 5 }],
    images: [{ xref: 'paper', yref: 'paper', x: 0, y: 1, sizex: 0.5, sizey: 0.5 }] })
  const r = remapPanel(f, cell, used(), 'p2')
  expect(r.annotations[0]).toMatchObject({ x: 0.75, y: 0.5, xref: 'paper', yref: 'paper' })
  expect(r.annotations[1]).toMatchObject({ x: 2, y: 0.9, xref: 'x2', yref: 'y2 domain', axref: 'x2' })
  expect(r.shapes[0]).toMatchObject({ x0: 0.5, x1: 1, y0: 5, y1: 5, xref: 'paper', yref: 'y2' })
  expect(r.images[0]).toMatchObject({ x: 0.5, y: 0.5, sizex: 0.25, sizey: 0.25 })
})
it('maps domain traces into the cell without adding axes', () => {
  const r = remapPanel({ data: [{ type: 'pie', values: [1] }, { type: 'pie', values: [2], domain: { x: [0, 0.5] } }] }, cell, used(), 'p2')
  expect(r.traces[0]!.domain).toEqual({ x: [0.5, 1], y: [0, 0.5] })
  expect(r.traces[1]!.domain).toEqual({ x: [0.5, 0.75], y: [0, 0.5] })
  expect(r.axes).toEqual({ x: [], y: [] }); expect(r.axisLayout).toEqual({})
})
it('moves free axis positions and keeps the panel title', () => {
  const r = remapPanel(fig({}, { title: { text: 'Plot 1' }, yaxis: { anchor: 'free', position: 0.2 } }), cell, used(), 'p2')
  expect(r.axisLayout.yaxis2).toMatchObject({ anchor: 'free', position: 0.6 })
  expect(r.title).toBe('Plot 1')
})

it('preserves source title font and skips empty titles', () => {
  const font = { color: 'purple', size: 18 }
  expect(remapPanel(fig({}, { title: { text: 'Title', font } }), cell, used(), 'p2')).toMatchObject({ titleFont: font })
  expect(remapPanel(fig({}, { title: { text: '', font } }), cell, used(), 'p2')).not.toHaveProperty('title')
})

it('maps numeric strings on paper while leaving category strings in data space', () => {
  const r = remapPanel(fig({}, {
    annotations: [{ xref: 'paper', x: '0.8', y: '007' }],
    shapes: [{ type: 'line', xref: 'paper', x0: '0', x1: '0.8' }],
    images: [{ x: '0.8', y: '1', sizex: '0.4', sizey: '0.2' }],
    yaxis: { position: '0.2' },
  }), cell, used(), 'p2')
  expect(r.annotations[0]).toMatchObject({ x: 0.9, y: '007' })
  expect(r.shapes[0]).toMatchObject({ x0: 0.5, x1: 0.9 })
  expect(r.images[0]).toMatchObject({ x: 0.9, y: 0.5, sizex: 0.2, sizey: 0.1 })
  expect(r.axisLayout.yaxis2).toMatchObject({ anchor: 'free', position: 0.6 })
})

it('remaps explicit range-selector positions independently of range sliders', () => {
  const r = remapPanel(fig({}, { xaxis: { type: 'date', rangeselector: { buttons: [{ step: 'all' }], x: '0.4', y: 1.1 } } }), cell, used(), 'p2')
  expect(r.axisLayout.xaxis2).toMatchObject({ rangeselector: { buttons: [{ step: 'all' }], x: 0.7, y: 0.55 } })
})

it('gives Plotly a subplot reference even when an empty panel has no trace', () => {
  const r = remapPanel({ data: [] }, cell, used(), 'p2')
  expect(r.annotations).toContainEqual(expect.objectContaining({ xref: 'x2', yref: 'y2', visible: false }))
  expect(r.traces).toEqual([])
})

it('isolates scaling and bin groups even if panel ids and group names contain separators', () => {
  const run = (id: string, group: string) => remapPanel({ data: [
    { type: 'histogram', x: [0], bingroup: group },
    { type: 'pie', values: [1], scalegroup: group },
    { type: 'violin', y: [1, 2], name: group },
    { type: 'violin', y: [2, 3], scalegroup: group },
  ] }, cell, used(), id).traces
  const left = run('a:b', 'c')
  const right = run('a', 'b:c')
  expect(left[0]!.bingroup).not.toBe(right[0]!.bingroup)
  expect(left[1]!.scalegroup).not.toBe('c')
  expect(left[1]!.scalegroup).not.toBe(right[1]!.scalegroup)
  expect(left[2]!.scalegroup).toBe(left[3]!.scalegroup)
  expect(left[2]!.scalegroup).not.toBe(right[2]!.scalegroup)
})

it('refuses a shape routed to a secondary legend', () => {
  refuses(fig({}, { shapes: [{ type: 'line', legend: 'legend2', showlegend: true }] }), 'unsupported-feature')
})
it('refuses unsupported subplots and panel grids', () => {
  expect(() => remapPanel({ data: [{ type: 'scatterpolar' }] }, cell, used(), 'p2'))
    .toThrow(expect.objectContaining({ code: 'unsupported-subplot', panels: ['p2'] }))
  expect(() => remapPanel(fig({}, { grid: { rows: 2 } }), cell, used(), 'p2')).toThrow(expect.objectContaining({ code: 'panel-grid' }))
})
it('rejects container refs on decorations; empty panels still allocate axes', () => {
  expect(() => remapPanel(fig({}, { annotations: [{ xref: 'container', x: 0, y: 0 }] }), cell, used(), 'p2'))
    .toThrow(expect.objectContaining({ code: 'unsupported-feature', panels: ['p2'] }))
  expect(remapPanel({ data: [] }, cell, used(), 'p2').axes).toEqual({ x: ['x2'], y: ['y2'] })
})
it('never mutates its input and shares data arrays', () => {
  const f = deepFreeze(fig({}, { annotations: [{ xref: 'paper', x: 0.5, y: 0.5 }] })); const before = structuredClone(f)
  const r = remapPanel(f, cell, used(), 'p2')
  expect(f).toEqual(before); expect(r.traces[0]!.x).toBe(f.data[0]!.x)
})

describe('unsupported trace types and features', () => {
  it('refuses unknown and Smith traces', () => {
    refuses({ data: [{ type: 'scattersmith' }] }, 'unsupported-subplot')
    refuses({ data: [{ type: 'not-a-trace' }] }, 'unsupported-subplot')
  })
  it('composes shared colour axes on the layout, a trace, or a nested marker (guides plan, M4)', () => {
    for (const figure of [fig({}, { coloraxis: { colorscale: 'Viridis' } }), fig({ coloraxis: 'coloraxis' }), fig({ marker: { coloraxis: 'coloraxis2' } })]) {
      expect(() => remapPanel(figure, cell, used(), 'p2')).not.toThrow()
    }
  })
  it('refuses a nonempty template but accepts an empty one', () => {
    refuses(fig({}, { template: { layout: { font: { size: 10 } } } }), 'unsupported-feature')
    expect(() => remapPanel(fig({}, { template: {} }), cell, used(), 'p2')).not.toThrow()
  })
  it('refuses secondary legends, frames, transforms and targeted controls', () => {
    refuses(fig({}, { legend2: {} }), 'unsupported-feature')
    refuses(fig({ legend: 'legend2' }), 'unsupported-feature')
    refuses({ ...fig(), frames: [{ data: [] }] } as Figure, 'unsupported-feature')
    refuses(fig({ transforms: [{ type: 'filter' }] }), 'unsupported-feature')
    refuses(fig({}, { updatemenus: [{ buttons: [] }] }), 'unsupported-feature')
    refuses(fig({}, { sliders: [{ steps: [] }] }), 'unsupported-feature')
  })
  it('composes visible colour bars (guides plan, Task 3) and refuses container-referenced ones', () => {
    expect(() => remapPanel({ data: [{ type: 'heatmap', z: [[1]] }] }, cell, used(), 'p2')).not.toThrow()
    expect(() => remapPanel(fig({ marker: { showscale: true } }), cell, used(), 'p2')).not.toThrow()
    expect(() => remapPanel({ data: [{ type: 'heatmap', z: [[1]], showscale: false }] }, cell, used(), 'p2')).not.toThrow()
    refuses({ data: [{ type: 'heatmap', z: [[1]], colorbar: { xref: 'container' } }] }, 'unsupported-feature')
  })
  it('refuses paper-referenced paths and pixel-sized shapes anchored in paper space', () => {
    refuses(fig({}, { shapes: [{ type: 'path', xref: 'paper', yref: 'y', path: 'M 0 0 L 1 1' }] }), 'unsupported-feature')
    refuses(fig({}, { shapes: [{ type: 'rect', xref: 'paper', xsizemode: 'pixel', xanchor: 0.5, x0: -5, x1: 5, y0: 0, y1: 1 }] }), 'unsupported-feature')
  })
  it('recognizes the implicit path type for both shapes and selections', () => {
    const path = { path: 'M 0 0 L 1 1 Z', xref: 'paper', yref: 'paper' }
    for (const key of ['shapes', 'selections']) refuses(fig({}, { [key]: [path] }), 'unsupported-feature')
    const dataPath = { ...path, xref: 'x', yref: 'y' }
    const r = remapPanel(fig({}, { shapes: [dataPath] }), cell, used(), 'p2')
    expect(r.shapes[0]).toEqual({ ...dataPath, xref: 'x2', yref: 'y2' })
  })
})

describe('axis discovery, defaults and links', () => {
  it('allocates an axis that only a shape references', () => {
    const r = remapPanel(fig({}, { shapes: [{ type: 'line', xref: 'x', yref: 'y2', x0: 0, x1: 1, y0: 0, y1: 0 }] }), cell, used(), 'p2')
    expect(r.axes).toEqual({ x: ['x2'], y: ['y2', 'y3'] })
    expect(r.shapes[0]).toMatchObject({ xref: 'x2', yref: 'y3' })
    expect(r.axisLayout.yaxis3).toMatchObject({ anchor: 'x2', domain: [0, 0.5] })
  })
  it('treats a numeric position without an anchor as a free axis and keeps false links', () => {
    const r = remapPanel(fig({}, { xaxis: { position: 0.5, matches: false }, yaxis: { scaleanchor: false } }), cell, used(), 'p2')
    expect(r.axisLayout.xaxis2).toMatchObject({ anchor: 'free', position: 0.25, matches: false })
    expect(r.axisLayout.yaxis2).toMatchObject({ scaleanchor: false })
  })
  it('resolves omitted refs the way Plotly does before remapping', () => {
    const f = fig({}, {
      annotations: [{ x: 1, y: 2, ax: 20, ay: -30, text: 'a' }],
      shapes: [{ type: 'line', x0: 1, x1: 2, y0: 3, y1: 3 }],
      images: [{ source: 'i.png', sizex: 0.5, sizey: 0.4 }],
    })
    const r = remapPanel(f, cell, used(), 'p2')
    expect(r.annotations[0]).toMatchObject({ xref: 'x2', yref: 'y2', x: 1, y: 2, ax: 20, ay: -30 })
    expect(r.annotations[0]).not.toHaveProperty('axref')
    expect(r.shapes[0]).toMatchObject({ xref: 'x2', yref: 'y2', x0: 1, x1: 2 })
    expect(r.images[0]).toMatchObject({ xref: 'paper', yref: 'paper', x: 0.5, y: 0, sizex: 0.25, sizey: 0.2 })
  })
  it('defaults refs to paper when the panel has no axes', () => {
    const r = remapPanel({ data: [{ type: 'pie', values: [1] }], layout: { annotations: [{ text: 'n' }] } }, cell, used(), 'p2')
    expect(r.annotations[0]).toMatchObject({ xref: 'paper', yref: 'paper', x: 0.75, y: 0.25 })
  })
  it('keeps a data-axis bracket path string and remaps its refs', () => {
    const bracket = { type: 'path', xref: 'x', yref: 'y', path: 'M 0 5 L 0 6 L 1 6 L 1 5', name: 'sig_bracket_0' }
    const r = remapPanel(fig({}, { shapes: [bracket] }), cell, used(), 'p2')
    expect(r.shapes[0]).toEqual({ ...bracket, xref: 'x2', yref: 'y2' })
  })
  it("hides the panel's legend entries, traces and shapes, when its layout hides the legend", () => {
    const r = remapPanel(fig({ name: 'A' }, { showlegend: false, shapes: [{ type: 'line', xref: 'x', yref: 'y', showlegend: true }] }), cell, used(), 'p2')
    expect(r.traces[0]).toMatchObject({ showlegend: false })
    expect((r.shapes[0] as Layout).showlegend).toBe(false)
  })
  it('passes panel meta through', () => {
    expect(remapPanel(fig({}, { meta: { source: 'plot-7' } }), cell, used(), 'p2').meta).toEqual({ source: 'plot-7' })
  })
  it('accepts every listed cartesian and domain trace type', () => {
    const types = ['scatter', 'scattergl', 'bar', 'histogram', 'box', 'violin', 'funnel', 'waterfall', 'candlestick', 'ohlc', 'image']
    const noSlider = { xaxis: { rangeslider: { visible: false } } }
    for (const type of types) expect(() => remapPanel({ data: [{ type } as Trace], layout: noSlider }, cell, used(), 'p2')).not.toThrow()
    expect(() => remapPanel({ data: [{ type: 'sankey' }] }, cell, used(), 'p2')).not.toThrow()
  })
})

describe('final review fixes', () => {
  it('refuses a visible range slider, including the candlestick and OHLC default', () => {
    const candle: Trace = { type: 'candlestick', x: [1, 2], open: [1, 2], high: [2, 3], low: [0, 1], close: [1.5, 2.5] }
    refuses({ data: [candle] }, 'unsupported-feature')
    refuses({ data: [{ ...candle, type: 'ohlc' }] }, 'unsupported-feature')
    refuses(fig({}, { xaxis: { rangeslider: {} } }), 'unsupported-feature')
    expect(() => remapPanel({ data: [candle], layout: { xaxis: { rangeslider: { visible: false } } } }, cell, used(), 'p2')).not.toThrow()
  })
  it('keeps numeric bin groups and pie or funnel-area scale groups inside their panel', () => {
    const binned = remapPanel({ data: [{ type: 'histogram', x: [1], bingroup: 1 }] }, cell, used(), 'p2')
    expect(binned.traces[0]!.bingroup).toEqual(expect.stringContaining('p2'))
    for (const type of ['pie', 'funnelarea']) {
      for (const scalegroup of [1, 'g']) {
        const r = remapPanel({ data: [{ type, values: [1], scalegroup }] }, cell, used(), 'p2')
        expect(r.traces[0]!.scalegroup, `${type} ${scalegroup}`).toEqual(expect.stringContaining('p2'))
      }
    }
  })
  it('keeps histogram bin groups inside their panel', () => {
    const r = remapPanel({ data: [
      { type: 'histogram', x: [1], bingroup: 'a' },
      { type: 'histogram2d', x: [1], y: [1], xbingroup: 'b', ybingroup: 'c', showscale: false },
    ] }, cell, used(), 'p2')
    expect(r.traces[0]!.bingroup).not.toBe('a'); expect(r.traces[0]!.bingroup).toContain('p2')
    expect(r.traces[1]).toMatchObject({ xbingroup: expect.stringContaining('p2'), ybingroup: expect.stringContaining('p2') })
  })
  it('moves selections into the cell like shapes', () => {
    const r = remapPanel(fig({}, { selections: [
      { type: 'rect', xref: 'x', yref: 'y', x0: 0.5, x1: 1.5, y0: 2.5, y1: 3.5 },
      { type: 'rect', xref: 'paper', yref: 'paper', x0: 0, x1: 1, y0: 0, y1: 1 },
    ] }), cell, used(), 'p2')
    expect(r.selections[0]).toMatchObject({ xref: 'x2', yref: 'y2', x0: 0.5, x1: 1.5 })
    expect(r.selections[1]).toMatchObject({ x0: 0.5, x1: 1, y0: 0, y1: 0.5 })
  })
  it('treats invalid decoration refs as omitted, the way Plotly does', () => {
    const r = remapPanel(fig({}, {
      annotations: [{ xref: 'xaxis', yref: 'yaxis', x: 1.5, y: 3.5, text: 'peak' }],
      images: [{ xref: 'bogus', yref: 'paper', x: 0, y: 1, sizex: 1, sizey: 1 }],
    }), cell, used(), 'p2')
    expect(r.annotations[0]).toMatchObject({ xref: 'x2', yref: 'y2', x: 1.5, y: 3.5 })
    expect(r.images[0]).toMatchObject({ xref: 'paper', x: 0.5 })
  })
  it("sends a trace with an invalid axis to its own panel's first axis", () => {
    const r = remapPanel({ data: [{ y: [1], xaxis: 'x2' }, { y: [2], xaxis: 'xaxis2' }] }, cell, used(), 'p2')
    expect(r.traces.map(t => t.xaxis)).toEqual(['x3', 'x2'])
  })
  it('defaults decoration refs to paper on a pie panel whose layout still defines axes', () => {
    const r = remapPanel({ data: [{ type: 'pie', values: [1] }], layout: { xaxis: {}, yaxis: {}, annotations: [{ text: 'n' }] } }, cell, used(), 'p2')
    expect(r.annotations[0]).toMatchObject({ xref: 'paper', yref: 'paper' })
  })
})

it('discovers source axes the way remapPanel allocates them', () => {
  expect(discoverAxes({ data: [{ type: 'bar', y: [1], yaxis: 'y2' }], layout: { yaxis2: { overlaying: 'y' } } }))
    .toEqual({ x: ['x'], y: ['y', 'y2'] })
  expect(discoverAxes({ data: [] })).toEqual({ x: ['x'], y: ['y'] })
})

it('M5 fix: pins an auto-anchored paper annotation without an arrow to the side Plotly picks at its own position, so it looks the same in its cell', () => {
  const at = (x: number, y: number, extra: Record<string, unknown> = {}) => ({ xref: 'paper', yref: 'paper', x, y, text: 'T', showarrow: false, ...extra })
  const f = fig({}, { annotations: [
    at(0.5, 0.5), at(0.9, 0.1), at(0.2, 0.8), at(1 / 3, 2 / 3), at(0.9, 0.9, { xanchor: 'auto', yanchor: 'auto' }),
    at(0.9, 0.9, { xanchor: 'left', yanchor: 'bottom' }),
    { xref: 'paper', yref: 'paper', x: 0.9, y: 0.9, text: 'arrow' }, // an arrow keeps Plotly's centre: nothing to pin
    { xref: 'x', yref: 'paper', x: 2, y: 0.9, text: 'data x', showarrow: false },
  ] })
  const r = remapPanel(f, cell, used(), 'p2')
  const anchors = r.annotations.map(a => [a.xanchor, a.yanchor])
  expect(anchors).toEqual([
    ['center', 'middle'], ['right', 'bottom'], ['left', 'top'], ['center', 'middle'], ['right', 'top'],
    ['left', 'bottom'], [undefined, undefined], [undefined, 'top'],
  ])
})

it('uses the automatic anchor for invalid spellings or values', () => {
  for (const [xanchor,yanchor] of [[null,null],['middle','center'],['Left','Top']]) {
    const f = fig({}, { annotations: [{ xref:'paper', yref:'paper', showarrow:false, x:0.1, y:0.9, xanchor,yanchor }] })
    expect(remapPanel(f,cell,used(),'p2').annotations[0]).toMatchObject({xanchor:'left',yanchor:'top'})
  }
})

describe('the container-bar refusal and final visibility', () => {
  const containerHeat = (extra: Partial<Trace> = {}): Figure =>
    ({ data: [{ type: 'heatmap', z: [[0, 1]], colorbar: { xref: 'container', x: 0.9, y: 0.5 }, ...extra }] })
  /** Composes source `a` through a recipe that sets its first trace's visibility. */
  const composeWith = (source: Figure, visible: true | 'legendonly') => () => {
    const r = setTraceVisibility(createRecipe(['a']), 'p2', ownerKey('trace', source.data, 0, 'a'), visible)
    return composeRecipe(r, { a: source }, { width: 640, height: 480 })
  }

  it('refuses container-referenced bars by final visibility (K13)', () => {
    expect(composeWith(containerHeat({ visible: 'legendonly' }), true)).toThrow(expect.objectContaining({ code: 'unsupported-feature' }))
    expect(composeWith(containerHeat(), 'legendonly')).not.toThrow()
    const axisOnly: Figure = {
      data: [{ type: 'heatmap', z: [[0, 1]], coloraxis: 'coloraxis', visible: false }],
      layout: { coloraxis: { colorbar: { xref: 'container' } } },
    }
    expect(composeWith(axisOnly, true)).toThrow(expect.objectContaining({ code: 'unsupported-feature' }))
  })
})
