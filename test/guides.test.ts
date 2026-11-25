import { describe, expect, it } from 'vitest'
import { barIdentity, barOf, isValidScale, visibleColourBars } from '../src/guides'
import { remapPanel } from '../src/remap'
import { AxisAllocator } from '../src/axes'
import { ComposeError } from '../src/errors'
import { compose } from '../src/index'
import type { Layout, Trace } from '../src/types'
import { TRUTH_TABLE } from './guides.cases'
import { allFinite } from './helpers'

const cell = { x0: 0, y0: 0, x1: 1, y1: 1 }

describe('visibleColourBars', () => {
  it('implements the colour-bar truth table', () => {
    for (const { name, trace, hosts } of TRUTH_TABLE) expect(visibleColourBars(trace), name).toEqual(hosts)
  })
  it('uses the visibility it is given over the trace\'s own', () => {
    expect(visibleColourBars({ type: 'heatmap', z: [[1]] }, 'legendonly')).toEqual([])
    expect(visibleColourBars({ type: 'heatmap', z: [[1]], visible: 'legendonly' }, true)).toEqual([''])
  })
  it('reads the bar of each host', () => {
    expect(barOf({ type: 'heatmap', colorbar: { len: 0.5 } }, '')).toEqual({ len: 0.5 })
    expect(barOf({ type: 'scatter', marker: { colorbar: { x: 1 } } }, 'marker')).toEqual({ x: 1 })
    expect(barOf({ type: 'parcoords', line: {} }, 'line')).toBeUndefined()
  })
})

describe('remapPanel and colour bars', () => {
  const remap = (trace: Record<string, unknown>) => remapPanel({ data: [trace] }, cell, new AxisAllocator(), 'p1')
  it('composes a trace that draws a bar without throwing', () => {
    expect(() => remap({ type: 'scatter', mode: 'markers', x: [1], y: [1], marker: { color: [1], colorbar: {} } })).not.toThrow()
    expect(() => remap({ type: 'heatmap', z: [[1]] })).not.toThrow()
    expect(() => remap({ type: 'scatter', mode: 'markers', x: [1], y: [1], marker: { color: [1], showscale: true } })).not.toThrow()
  })
  it('composes a shared colour axis, and still refuses container-referenced bars', () => {
    const code = (trace: Record<string, unknown>) => { try { remap(trace); return 'composed' } catch (e) { return (e as ComposeError).code } }
    expect(code({ type: 'heatmap', z: [[1]], coloraxis: 'coloraxis' })).toBe('composed') // guides plan, M4
    expect(code({ type: 'heatmap', z: [[1]], colorbar: { xref: 'container' } })).toBe('unsupported-feature')
    expect(code({ type: 'scatter', mode: 'markers', x: [1], y: [1], marker: { color: [1], colorbar: { yref: 'container' } } })).toBe('unsupported-feature')
    expect(code({ type: 'heatmap', z: [[1]], showscale: false, colorbar: { xref: 'container' } })).toBe('composed') // no bar drawn
  })
})

describe('valid colour scales and identity keys (T16, K10)', () => {
  const NAMES = ['Greys', 'YlGnBu', 'Greens', 'YlOrRd', 'Bluered', 'RdBu', 'Reds', 'Blues', 'Picnic', 'Rainbow', 'Portland', 'Jet', 'Hot', 'Blackbody', 'Earth', 'Electric', 'Viridis', 'Cividis']
  const heat = (extra: Partial<Trace> = {}): Trace => ({ type: 'heatmap', z: [[0, 1]], ...extra })

  it('accepts only the colour scales Plotly accepts', () => {
    for (const name of NAMES) expect(isValidScale(name), name).toBe(true)
    expect(isValidScale([[0, 'red'], [1, 'blue']])).toBe(true)
    expect(isValidScale([[0, 'red'], [0.5, 'white'], [0.5, 'grey'], [1, 'blue']])).toBe(true)
    for (const bad of ['viridis', 'constructor', [[0, 'red']], [[0.2, 'red'], [1, 'blue']], [[0, 'red'], [0.9, ''], [1, 'blue']], [[0, 'red'], [0.6, 'x'], [0.5, 'y'], [1, 'b']], 7, undefined]) {
      expect(isValidScale(bad), JSON.stringify(bad)).toBe(false)
    }
  })

  it('gives bars with different invalid scale names the same identity as no scale', () => {
    const id = (colorscale?: string) => barIdentity(heat(colorscale === undefined ? {} : { colorscale }), '')
    expect(id('NotAScale')).toBe(id('AlsoNotAScale'))
    expect(id('NotAScale')).toBe(id())
    expect(id('Viridis')).not.toBe(id('NotAScale'))
  })

  it('never flattens objects in identity keys (K10)', () => {
    const id = (colorbar: Record<string, unknown>) => barIdentity(heat({ colorbar }), '')
    // Plotly draws a non-numeric tick0 from 0.
    expect(id({ tick0: new Date(1) })).toBe(id({ tick0: new Date(2) }))
    expect(id({ tick0: new Date(1) })).toBe(id({ tick0: 0 }))
    expect(id({ tick0: 5 })).not.toBe(id({ tick0: 0 }))
    expect(id({ extra: new Map([['a', 1]]) })).toBeUndefined()
  })
})

describe('source colour bars compose did not move (K11)', () => {
  const heat = (colorbar: Record<string, unknown>, extra: Partial<Trace> = {}): Trace => ({ type: 'heatmap', z: [[0, 1], [2, 3]], colorbar, ...extra })
  const barAfter = (trace: Trace) => {
    const out = compose([{ data: [trace] }], { width: 960, height: 640 })
    expect(allFinite(out.data), 'every number in data is finite').toBe(true)
    expect(allFinite(out.layout), 'every number in layout is finite').toBe(true)
    return out.data[0]!.colorbar as Layout
  }

  it("leaves every source colour bar's place as written (K11)", () => {
    expect(barAfter(heat({ xref: 'container' }, { visible: 'legendonly' }))).toEqual({ xref: 'container' })
    expect(barAfter(heat({ xref: 'container' }, { showscale: false }))).toEqual({ xref: 'container' })
    expect(barAfter(heat({ xref: 'container', x: 0.5, y: 0.5 }, { visible: 'legendonly' }))).toMatchObject({ xref: 'container', x: 0.5, y: 0.5 })
    const axisOnly = compose([{ data: [{ type: 'heatmap', z: [[0, 1]], coloraxis: 'coloraxis', visible: false }], layout: { coloraxis: { colorbar: { xref: 'container', x: 0.5 } } } }])
    expect((axisOnly.layout.coloraxis as Layout).colorbar).toEqual({ xref: 'container', x: 0.5 })
    expect(allFinite(axisOnly.layout)).toBe(true)
  })
})
