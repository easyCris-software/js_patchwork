import type { Trace } from './types'

/** An array's length (typed arrays included), or undefined for anything else: Plotly ignores a non-array data key. */
const length = (v: unknown) => (Array.isArray(v) || (ArrayBuffer.isView(v) && !(v instanceof DataView)) ? (v as ArrayLike<unknown>).length : undefined)
/** Plotly's length of a pair of data arrays: the shorter when both are given, else the one given, else 0. */
const pairLength = (a: unknown, b: unknown) => {
  const la = length(a), lb = length(b)
  return la !== undefined && lb !== undefined ? Math.min(la, lb) : la ?? lb ?? 0
}
/** Plotly's `fast-isnumeric`: a finite number, or text that reads as one. */
const isNumeric = (v: unknown) => (typeof v === 'number' ? Number.isFinite(v) : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)))

/** A heatmap's `z` as Plotly accepts it: 1-D with nonempty `x` and `y`, else rows of arrays, one nonempty, one number. */
function validZ(trace: Trace): boolean {
  const z = trace.z
  if (length(z) === undefined || length(z) === 0) return false
  const rows = z as ArrayLike<unknown>
  if (length(rows[0]) === undefined) return (length(trace.x) ?? 0) > 0 && (length(trace.y) ?? 0) > 0
  let filled = false, numeric = false
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    if (length(row) === undefined) return false
    const cells = row as ArrayLike<unknown>
    if (cells.length > 0) filled = true
    for (let k = 0; !numeric && k < cells.length; k++) if (isNumeric(cells[k])) numeric = true
  }
  return filled && numeric
}

/**
 * Whether Plotly drops this trace for lack of data: its defaults set `visible: false`, so it draws nothing, lists
 * no legend entry and counts toward no legend (M2 review L2; measured on plotly.js 2.35.2 and 4.3.0, and read from
 * Plotly's heatmap defaults). Arrays holding only nulls are data. Types not named here are taken as drawn.
 */
export function dropsForNoData(trace: Trace): boolean {
  const type = typeof trace.type === 'string' ? trace.type : 'scatter'
  switch (type) {
    case 'scatter': case 'scattergl': case 'bar': case 'funnel': case 'waterfall': case 'histogram':
      return pairLength(trace.x, trace.y) === 0
    case 'box': case 'violin': {
      const quartiles = type === 'box' ? Math.min(length(trace.q1) ?? 0, length(trace.median) ?? 0, length(trace.q3) ?? 0) : 0
      return (length(trace.x) ?? 0) === 0 && (length(trace.y) ?? 0) === 0 && quartiles === 0
    }
    case 'candlestick': case 'ohlc': {
      const prices = Math.min(...['open', 'high', 'low', 'close'].map(k => length(trace[k]) ?? 0))
      return Math.min(prices, length(trace.x) ?? prices) === 0
    }
    case 'pie': case 'funnelarea':
      return pairLength(trace.labels, trace.values) === 0
    case 'heatmap': case 'contour':
      return !validZ(trace)
    case 'histogram2d': case 'histogram2dcontour':
      return Math.min(length(trace.x) ?? 0, length(trace.y) ?? 0) === 0
    default:
      return false
  }
}

/** How many items of a pie's labels Plotly draws: as many as it has values when both are given. */
export const pieLength = (trace: Trace) => pairLength(trace.labels, trace.values)
