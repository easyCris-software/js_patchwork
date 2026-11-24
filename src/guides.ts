import type { Trace } from './types'

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Where a trace keeps a colour bar: `''` is the trace itself (the heatmap family), else that container. */
export type BarHost = '' | 'marker' | 'line'

/** Types whose own colour bar is on unless `showscale: false`. */
const ON_BY_DEFAULT = new Set(['heatmap', 'contour', 'histogram2d', 'histogram2dcontour'])
/** Types whose `contours.coloring: 'none'` draws no colours, hence no bar. */
const CONTOURS = new Set(['contour', 'histogram2dcontour'])
/** Types whose `marker` can carry a colour bar (treemap, sunburst and icicle colour from `marker.colors`). */
const MARKER_BARS = new Set(['scatter', 'scattergl', 'bar', 'histogram', 'treemap', 'sunburst', 'icicle'])
/** Types whose `line` can carry a colour bar. */
const LINE_BARS = new Set(['parcoords', 'parcats'])
/** Plotly's scatter default: `lines+markers` below this many points, `lines` from it up. */
const PTS_LINESONLY = 20

const length = (v: unknown) => (Array.isArray(v) || ArrayBuffer.isView(v) ? (v as ArrayLike<unknown>).length : undefined)

/** Whether a scatter's markers are drawn: an explicit `mode`, else Plotly's default by point count. */
function drawsMarkers(trace: Trace): boolean {
  if (typeof trace.mode === 'string') return trace.mode.split('+').includes('markers')
  const x = length(trace.x), y = length(trace.y)
  const points = x !== undefined && y !== undefined ? Math.min(x, y) : (y ?? x ?? 0)
  return points < PTS_LINESONLY
}

/**
 * A container's own rule: an explicit `showscale` wins; otherwise Plotly shows the scale when the container
 * has a `colorbar` object, whatever its colours (measured on plotly.js 2.35.2 and 4.3.0).
 */
const containerDraws = (container: unknown) => isObj(container) && (container.showscale !== undefined ? container.showscale === true : isObj(container.colorbar))

/**
 * The containers whose colour bar Plotly draws for this trace, in the order `''`, `'marker'`, `'line'`: the
 * guides plan's truth table for js-patchwork's supported trace types. `visible` is the trace's final
 * visibility (after a recipe's legend clicks); a hidden or legend-only trace draws no bar.
 */
export function visibleColourBars(trace: Trace, visible: unknown = trace.visible): BarHost[] {
  if (visible === false || visible === 'legendonly') return []
  const type = typeof trace.type === 'string' ? trace.type : 'scatter'
  const hosts: BarHost[] = []
  if (ON_BY_DEFAULT.has(type)) {
    const coloring = isObj(trace.contours) ? trace.contours.coloring : undefined
    if (trace.showscale !== false && !(CONTOURS.has(type) && coloring === 'none')) hosts.push('')
  }
  if (MARKER_BARS.has(type) && (type !== 'scatter' && type !== 'scattergl' || drawsMarkers(trace)) && containerDraws(trace.marker)) hosts.push('marker')
  if (LINE_BARS.has(type) && containerDraws(trace.line)) hosts.push('line')
  return hosts
}

/** The colour-bar object of one host, if the source gives one. */
export function barOf(trace: Trace, host: BarHost): Obj | undefined {
  const container = host === '' ? trace : trace[host]
  return isObj(container) && isObj(container.colorbar) ? container.colorbar : undefined
}
