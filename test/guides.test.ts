import { describe, expect, it } from 'vitest'
import { barIdentity, barOf, isValidScale, visibleColourBars } from '../src/guides'
import { remapPanel } from '../src/remap'
import { AxisAllocator } from '../src/axes'
import { ComposeError } from '../src/errors'
import { compose, plot, wrap } from '../src/index'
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

  it("reads a bar's scale as Plotly draws it, automatic scales included (final review I1)", () => {
    const id = (colorscale?: string, extra: Partial<Trace> = {}) => barIdentity(heat({ ...(colorscale === undefined ? {} : { colorscale }), ...extra }), '')
    expect(id('NotAScale')).toBe(id('AlsoNotAScale'))
    expect(id('Viridis')).not.toBe(id('NotAScale'))
    // An invalid scale turns Plotly's automatic scale on; a heatmap without one draws its default (RdBu).
    expect(id('NotAScale')).not.toBe(id())
    expect(id('NotAScale')).toBe(id(undefined, { autocolorscale: true }))
    expect(id('Viridis', { autocolorscale: true }), 'an automatic scale ignores the one given').toBe(id(undefined, { autocolorscale: true }))
    expect(id('NotAScale', { autocolorscale: false })).toBe(id())
    // When automatic selection is off, Plotly can read a stop array or a scale name from JSON text.
    const fixed = { autocolorscale: false }
    const red = ' [[0,"red"],[1,"white"]]', blue = ' [[0,"blue"],[1,"white"]]'
    expect(id(red, fixed)).not.toBe(id(blue, fixed))
    expect(id(red, fixed)).not.toBe(id())
    expect(id('"Viridis"', fixed)).not.toBe(id('"Greys"', fixed))
    // Markers draw an automatic scale by default, so an invalid scale changes nothing there.
    const marker = (colorscale?: string) => barIdentity({ type: 'scatter', mode: 'markers', x: [1, 2], y: [1, 2], marker: { color: [1, 2], colorbar: {}, ...(colorscale === undefined ? {} : { colorscale }) } }, 'marker')
    expect(marker('NotAScale')).toBe(marker())
  })

  // Agent B, verified on both bundles: Plotly takes any given scale that is not valid ('' and null included) as
  // automatic, defaults the automatic scale by trace type and host, and reads numeric text as a number.
  it("reads empty scales, per-type defaults and numeric-text bounds as Plotly does (agent B)", () => {
    const heatId = (extra: Partial<Trace>) => barIdentity({ type: 'heatmap', z: [[1, 2], [3, 4]], ...extra }, '')
    const auto = heatId({ autocolorscale: true })
    expect(heatId({ colorscale: '' }), "'' is a given scale").toBe(auto)
    expect(heatId({ colorscale: null }), 'null is a given scale').toBe(auto)
    expect(heatId({ colorscale: '[[0,"red"],[1,"blue"]]' }), 'JSON text defaults to automatic selection').toBe(auto)
    expect(heatId({}), 'omitted draws RdBu').not.toBe(auto)
    // histogram2dcontour's own scale is automatic by default; heatmap, contour and histogram2d's are not.
    const binned = (type: string, extra: Partial<Trace>) => barIdentity({ type, x: [1, 2], y: [1, 2], zmin: 0, zmax: 2, ...extra }, '')
    expect(binned('histogram2dcontour', {})).toBe(binned('histogram2dcontour', { autocolorscale: true }))
    expect(binned('histogram2d', {})).not.toBe(binned('histogram2d', { autocolorscale: true }))
    // A line's scale: automatic by default for parcats, not for parcoords.
    const line = (type: string, extra: Record<string, unknown>) => barIdentity({ type, dimensions: [{ values: [1, 2] }], line: { color: [0, 1], colorbar: {}, ...extra } }, 'line')
    expect(line('parcats', {})).toBe(line('parcats', { autocolorscale: true }))
    expect(line('parcoords', {})).not.toBe(line('parcoords', { autocolorscale: true }))
    // Numeric text bounds are bounds.
    const bounded = (cmin: unknown, cmax: unknown) => barIdentity({ type: 'scatter', mode: 'markers', x: [1, 2], y: [1, 2], marker: { color: [0, 1], colorscale: 'Viridis', cmin, cmax, colorbar: {} } }, 'marker')
    expect(bounded('0', '100')).not.toBe(bounded('0', '1'))
    expect(bounded('0', '1')).toBe(bounded(0, 1))
    expect(barIdentity({ type: 'heatmap', z: [[1, 2]], zmin: '0', zmax: '9' }, '')).toBe(barIdentity({ type: 'heatmap', z: [[1, 2]], zmin: 0, zmax: 9 }, ''))
  })

  // Reviewer A, measured on both bundles: Plotly fixes a range only when its automatic flag is false, or unset with
  // both bounds numeric and min < max as given (text compares as text: '2' < '10' is false). An automatic range comes
  // from the data; a fixed range takes a missing bound from the data.
  it('takes a range Plotly would not fix as automatic, and fills a missing fixed bound from the data (reviewer A)', () => {
    const heatId = (extra: Partial<Trace>) => barIdentity({ type: 'heatmap', z: [[1, 2], [3, 4]], ...extra }, '')
    const fromData = heatId({})
    expect(heatId({ zmin: 5, zmax: 5 }), 'equal bounds').toBe(fromData)
    expect(heatId({ zmin: 10, zmax: 0 }), 'reversed bounds').toBe(fromData)
    expect(heatId({ zmin: '2', zmax: '10' }), "'2' < '10' is false").toBe(fromData)
    expect(heatId({ zauto: true, zmin: 0, zmax: 9 }), 'automatic on request').toBe(fromData)
    expect(heatId({ zmin: 2, zmax: '10' }), 'a number against text compares as numbers').toBe(heatId({ zmin: 2, zmax: 10 }))
    expect(heatId({ zauto: false, zmin: 0 }), 'fixed, max from the data').toBe(heatId({ zauto: false, zmin: 0, zmax: 4 }))
    expect(heatId({ zauto: false, zmin: 10, zmax: 0 }), 'fixed and reversed').not.toBe(fromData)
    expect(heatId({ zauto: 'false', zmin: 0, zmax: 9 }), 'a flag that is not a boolean is ignored').toBe(heatId({ zmin: 0, zmax: 9 }))
  })

  it('keeps an invalid-scale heatmap bar apart from an unscaled one when collected (final review I1)', () => {
    const plain: Trace = { type: 'heatmap', z: [[1, 2], [3, 4]] }
    const out = compose(wrap([{ data: [plain] }, { data: [{ ...plain, colorscale: 'viridis' }] }].map(f => plot(f)), { guides: 'collect' }))
    expect(out.data.filter(t => t.showscale !== false)).toHaveLength(2)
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
