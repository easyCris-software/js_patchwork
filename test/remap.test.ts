import { describe, expect, it } from 'vitest'
import { AxisAllocator } from '../src/axes'
import { remapPanel } from '../src/remap'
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
  it('refuses shared colour axes on the layout, a trace, or a nested marker', () => {
    refuses(fig({}, { coloraxis: { colorscale: 'Viridis' } }), 'unsupported-feature')
    refuses(fig({ coloraxis: 'coloraxis' }), 'unsupported-feature')
    refuses(fig({ marker: { coloraxis: 'coloraxis2' } }), 'unsupported-feature')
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
  it('refuses a default heatmap colour bar and allows it hidden', () => {
    refuses({ data: [{ type: 'heatmap', z: [[1]] }] }, 'unsupported-feature')
    refuses(fig({ marker: { showscale: true } }), 'unsupported-feature')
    expect(() => remapPanel({ data: [{ type: 'heatmap', z: [[1]], showscale: false }] }, cell, used(), 'p2')).not.toThrow()
  })
  it('refuses paper-referenced paths and pixel-sized shapes anchored in paper space', () => {
    refuses(fig({}, { shapes: [{ type: 'path', xref: 'paper', yref: 'y', path: 'M 0 0 L 1 1' }] }), 'unsupported-feature')
    refuses(fig({}, { shapes: [{ type: 'rect', xref: 'paper', xsizemode: 'pixel', xanchor: 0.5, x0: -5, x1: 5, y0: 0, y1: 1 }] }), 'unsupported-feature')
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
