import type { Trace } from './types'

/**
 * Plotly's typed-array spec (`{ dtype, bdata, shape? }`, base64 or an ArrayBuffer), as plotly.py 6 writes numpy
 * data; Plotly 2.35.2 and 4.3.0 decode it as an array (M2 review fixes, reviewer A I1, measured on both bundles).
 */
const isTypedArraySpec = (v: unknown): v is { dtype: string; bdata: string | ArrayBuffer; shape?: string | number } => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false
  const { dtype, bdata, shape } = v as Record<string, unknown>
  // Plotly takes a shape only as text or a number (T17): an array shape makes the object no spec at all.
  return typeof dtype === 'string' && (typeof bdata === 'string' || bdata instanceof ArrayBuffer) &&
    (shape === undefined || typeof shape === 'string' || typeof shape === 'number')
}
/** Each dtype Plotly decodes, with its nine long aliases (`float64` is `f8`, …). */
const SHORT_ARRAYS: Record<string, new (buffer: ArrayBuffer) => ArrayLike<number>> = {
  i1: Int8Array, u1: Uint8Array, u1c: Uint8ClampedArray, i2: Int16Array, u2: Uint16Array, i4: Int32Array, u4: Uint32Array, f4: Float32Array, f8: Float64Array,
}
const ALIASES: Record<string, string> = { uint8c: 'u1c', uint8: 'u1', int8: 'i1', uint16: 'u2', int16: 'i2', uint32: 'u4', int32: 'i4', float32: 'f4', float64: 'f8' }
const ARRAYS: Record<string, new (buffer: ArrayBuffer) => ArrayLike<number>> = {
  ...SHORT_ARRAYS, ...Object.fromEntries(Object.entries(ALIASES).map(([long, short]) => [long, SHORT_ARRAYS[short]!])),
}
/** The short dtypes whose every value is a number. */
const INTEGER_DTYPES = new Set(['i1', 'u1', 'u1c', 'i2', 'u2', 'i4', 'u4'])
/** Bytes per item of each dtype Plotly decodes; another dtype is read one byte per item. */
const ITEM_BYTES: Record<string, number> = Object.fromEntries(
  Object.entries(ARRAYS).map(([dtype, T]) => [dtype, (T as unknown as { BYTES_PER_ELEMENT: number }).BYTES_PER_ELEMENT]),
)

/**
 * A typed-array spec's values, decoded as Plotly decodes them (little-endian, as typed arrays read on the platforms
 * Plotly runs on), or undefined for anything else or an unknown dtype (M4 gate, reviewer A: plotly.py 6 writes numpy
 * colours this way). Shape is not applied: callers read the values only.
 */
export function decodeTypedArraySpec(v: unknown): ArrayLike<number> | undefined {
  if (!isTypedArraySpec(v)) return undefined
  return cachedFor('decoded', v, () => decode(v))
}
function decode(v: { dtype: string; bdata: string | ArrayBuffer }): ArrayLike<number> | undefined {
  const Array = ARRAYS[v.dtype]
  if (Array === undefined) return undefined
  let buffer: ArrayBuffer
  if (typeof v.bdata === 'string') {
    const text = atob(v.bdata), bytes = new Uint8Array(text.length)
    for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i)
    buffer = bytes.buffer
  } else buffer = v.bdata
  return buffer.byteLength % ITEM_BYTES[v.dtype]! === 0 ? new Array(buffer) : undefined
}
/**
 * A spec's dimensions in numpy order, as Plotly reads them: `String(shape).split(',')` when it has two or more parts,
 * each part that is not a number read as 0; else one dimension of its decoded length (Plotly decodes 1-D data from
 * the whole buffer, whatever its shape).
 */
function specShape(spec: { dtype: string; bdata: string | ArrayBuffer; shape?: string | number }): number[] {
  // Plotly reads each part with +part: a part that is not a number is a dimension of length 0 (M3 gate).
  const shape = spec.shape === undefined ? [] : String(spec.shape).split(',').map(part => { const n = Number(part); return Number.isFinite(n) ? n : 0 })
  if (shape.length > 1) return shape
  const data = spec.bdata
  const bytes = typeof data === 'string' ? Math.floor((data.replace(/=+$/, '').length * 3) / 4) : data.byteLength
  return [Math.floor(bytes / (ITEM_BYTES[spec.dtype] ?? 1))]
}
/**
 * Values computed from source data (a decoded typed-array spec, an extent) reused for one composition (review P2:
 * nine 100k-point plotly.py panels decoded their colours 99 times per compose). Keyed by the source objects, which
 * compose never mutates; outside a composition nothing is kept.
 */
let tables: Map<string, WeakMap<object, unknown>> | undefined
/** The data arrays given a `dataId` in this composition, by their length and content hash. */
let interned: { buckets: Map<string, Array<{ values: ArrayLike<unknown>; id: number }>>; next: number } | undefined
/** Runs `fn` as one composition: data computed inside it is computed once. */
export function withDataCache<T>(fn: () => T): T {
  if (tables !== undefined) return fn()
  tables = new Map()
  interned = { buckets: new Map(), next: 0 }
  try { return fn() } finally { tables = undefined; interned = undefined }
}

/**
 * A flat data value as the sample hash reads it: -0 as 0, and NaN and the infinities as text of their own, not the
 * null JSON writes. Text can collide with a string that looks the same, which costs the hash time, never truth: values
 * are compared as they are (second maintainer review P2).
 */
const asJson = (v: unknown) => (typeof v === 'number' ? (Number.isFinite(v) ? v + 0 : `\u0000${v}`) : v)
/** The summary of an array of numbers alone. */
const NUMBERS: Readonly<{ strings: string[]; nested: boolean; dated: boolean }> = Object.freeze({ strings: [], nested: false, dated: false })
/** A date written the way Plotly autotypes as a date: a four-digit year, a dash and a month, at the start. */
const DATE_LIKE = /^\s*-?\d{4}-\d{1,2}/
/**
 * What an array's values hold, read in one pass, once per array in a composition (review: no repeated scans): its
 * distinct strings; whether any value is itself an array (multicategory data); and whether any is a date (a `Date`, or a string
 * Plotly would read as one).
 */
export function valueSummary(values: ArrayLike<unknown>): { strings: string[]; nested: boolean; dated: boolean } {
  return cachedFor('valueSummary', values as unknown as object, () => {
    if (ArrayBuffer.isView(values)) return NUMBERS
    // Most data is all numbers: one cheap pass settles it. The full pass below does more per value, and slows several
    // times over once it has met arrays of other kinds, as any host's figures will feed it (review gate measurement).
    let numbers = true
    for (let i = 0; i < values.length; i++) if (typeof values[i] !== 'number') { numbers = false; break }
    if (numbers) return NUMBERS
    let found: Set<string> | undefined
    let nested = false, dated = false
    for (let i = 0; i < values.length; i++) {
      const v = values[i]
      if (typeof v === 'string') {
        (found ??= new Set()).add(v)
        if (!dated && DATE_LIKE.test(v)) dated = true
      } else if (Array.isArray(v)) nested = true
      else if (v instanceof Date) dated = true
    }
    return { strings: found === undefined ? [] : [...found], nested, dated }
  })
}
const f64 = new Float64Array(1), words = new Uint32Array(f64.buffer)
/** How many values of an array its hash reads: the first, the last and evenly spaced ones between. */
const SAMPLES = 64
/**
 * A hash of an array's length and a fixed sample of its values, as JSON writes them: equal contents hash alike, and
 * arrays that differ at a sampled value (a series with a shared history and its own last sample, say) almost never do.
 * It decides only which arrays are compared; equality is always an exact comparison, so a collision costs time, not
 * truth. Reading every value cost more than the comparisons it saved (maintainer review: 17 and 27 ms on the two
 * nine-panel fixtures).
 */
function sampleHash(values: ArrayLike<unknown>): string {
  const n = values.length, count = Math.min(n, SAMPLES)
  let h1 = 0x811c9dc5, h2 = 0x9e3779b9
  for (let s = 0; s < count; s++) {
    const v = asJson(values[count === n ? s : Math.round((s * (n - 1)) / (count - 1))])
    let a: number, b: number
    if (typeof v === 'number') { f64[0] = v; a = words[0]!; b = words[1]! } else if (typeof v === 'string') {
      a = 0x73747220
      for (let k = 0; k < v.length; k++) a = Math.imul(a ^ v.charCodeAt(k), 0x01000193)
      b = v.length + 2
    } else { a = 0x6e756c6c; b = 1 }
    h1 = Math.imul(Math.imul(h1 ^ a, 0x01000193) ^ b, 0x01000193)
    h2 = (Math.imul(h2 ^ b, 0x5bd1e995) + a) | 0
  }
  return `${n}:${h1 >>> 0}:${h2 >>> 0}`
}
/**
 * A number standing for a data array's contents within one composition (final review): arrays that are equal value by
 * value get the same number, so traces compare by a short key instead of a serialisation of all their data on every
 * compose. An array object is resolved once: it is compared, exactly, only with the arrays of its length and sample
 * hash, so long series that share a history and differ at their last sample are not compared in full (maintainer
 * review). Two values are equal when they are the same value, or -0 and 0, or both NaN; an object is equal only to
 * itself, so equal numbers never come from different contents. Undefined outside a composition.
 */
export function dataId(values: ArrayLike<unknown>): number | undefined {
  const table = interned
  if (table === undefined) return undefined
  return cachedFor('dataId', values as unknown as object, () => {
    const hash = sampleHash(values)
    const bucket = table.buckets.get(hash) ?? []
    // The values themselves, never a text written for them (second maintainer review P2): the same value (-0 is 0, and
    // an object only itself), or two NaNs, which Plotly draws alike.
    const equal = (other: ArrayLike<unknown>) => {
      for (let i = 0; i < values.length; i++) {
        const v = values[i], w = other[i]
        if (v !== w && !(v !== v && w !== w)) return false
      }
      return true
    }
    const found = bucket.find(entry => equal(entry.values))
    if (found !== undefined) return found.id
    const id = table.next++
    bucket.push({ values, id })
    table.buckets.set(hash, bucket)
    return id
  })
}
/** `compute()` for `key`, once per composition under `table`. */
export function cachedFor<V>(table: string, key: object, compute: () => V): V {
  if (tables === undefined) return compute()
  let entries = tables.get(table)
  if (entries === undefined) tables.set(table, entries = new WeakMap())
  if (entries.has(key)) return entries.get(key) as V
  const value = compute()
  entries.set(key, value)
  return value
}

/** An array's length (typed arrays and typed-array specs included), or undefined for anything else: Plotly ignores a non-array data key. */
export const dataLength = (v: unknown) => length(v)
const length = (v: unknown) => {
  if (Array.isArray(v) || (ArrayBuffer.isView(v) && !(v instanceof DataView))) return (v as ArrayLike<unknown>).length
  return isTypedArraySpec(v) ? specShape(v)[0] : undefined
}
/** Plotly's length of a pair of data arrays: the shorter when both are given, else the one given, else 0. */
const pairLength = (a: unknown, b: unknown) => {
  const la = length(a), lb = length(b)
  return la !== undefined && lb !== undefined ? Math.min(la, lb) : la ?? lb ?? 0
}
/** An array's values (typed arrays included, a typed-array spec decoded), or undefined for anything else. */
export function dataValues(v: unknown): ArrayLike<unknown> | undefined {
  if (Array.isArray(v) || (ArrayBuffer.isView(v) && !(v instanceof DataView))) return v as ArrayLike<unknown>
  return decodeTypedArraySpec(v)
}
/**
 * The [min, max] of a value's finite numbers (nested and typed arrays included; nulls are gaps), in one pass
 * without copying or spreading (data can hold millions of values), or undefined when any entry is not a finite
 * number or there are none.
 */
export function extent(spec: unknown, numericText = false): [number, number] | undefined {
  return typeof spec === 'object' && spec !== null ? cachedFor(numericText ? 'axisExtent' : 'extent', spec, () => extentOf(spec, numericText)) : extentOf(spec, numericText)
}
function extentOf(spec: unknown, numericText: boolean): [number, number] | undefined {
  const value = decodeTypedArraySpec(spec) ?? spec // a base64 typed-array spec is data (M4 gate)
  let min = Infinity, max = -Infinity
  const take = (n: number) => { if (!Number.isFinite(n)) return false; if (n < min) min = n; if (n > max) max = n; return true }
  const visit = (v: unknown): boolean => {
    if (Array.isArray(v)) { for (const item of v) if (!visit(item)) return false; return true }
    if (ArrayBuffer.isView(v) && !(v instanceof DataView)) {
      const view = v as unknown as ArrayLike<number | bigint>
      for (let i = 0; i < view.length; i++) if (!take(Number(view[i]))) return false
      return true
    }
    if (typeof v === 'number') return take(v)
    if (numericText && typeof v === 'string') return take(axisNumber(v))
    return v === null
  }
  return visit(value) && min <= max ? [min, max] : undefined
}

/** Plotly strips common currency, grouping and percent characters before typing numeric text on an axis. */
export function axisNumber(text: string): number {
  const value = text.replace(/^['"%,$#\s]+|[, ]|['"%,$#\s]+$/g, '')
  return isNumeric(value) ? Number(value) : NaN
}

/** Plotly's `fast-isnumeric`: a finite number, or text that reads as one. */
export const isNumeric = (v: unknown) => (typeof v === 'number' ? Number.isFinite(v) : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)))

/** A heatmap's `z` as Plotly accepts it: 1-D with nonempty `x` and `y`, else rows of arrays, one nonempty, one number. */
function validZ(trace: Trace): boolean {
  const z = trace.z
  if (length(z) === undefined || length(z) === 0) return false
  if (isTypedArraySpec(z)) {
    // A 1-D spec follows the 1-D rule. A 2-D spec is rows of numbers, valid when it has cells and one is a number:
    // any integer is, and a float spec is scanned once per composition up to its first finite value (T17). A 3-D
    // spec's rows hold arrays, never numbers, so Plotly drops it.
    const shape = specShape(z)
    if (shape.length === 1) return (length(trace.x) ?? 0) > 0 && (length(trace.y) ?? 0) > 0
    const [rows, cols] = shape as [number, number]
    if (shape.length > 2 || !(rows > 0 && cols > 0)) return false
    if (INTEGER_DTYPES.has(ALIASES[z.dtype] ?? z.dtype)) return ARRAYS[z.dtype] !== undefined
    return cachedFor('validZ', z, () => {
      const values = decodeTypedArraySpec(z)
      if (values === undefined) return false
      for (let i = 0; i < Math.min(values.length, rows * cols); i++) if (Number.isFinite(values[i])) return true
      return false
    })
  }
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
    case 'scatter': case 'scattergl': case 'bar': case 'funnel': case 'waterfall':
      return pairLength(trace.x, trace.y) === 0
    case 'histogram': {
      // Plotly samples along x when vertical, along y when horizontal; with one array given, an explicit
      // orientation can name the missing one (K8).
      const lx = length(trace.x), ly = length(trace.y)
      if (lx !== undefined && ly !== undefined) return Math.min(lx, ly) === 0
      const orientation = trace.orientation === 'h' || trace.orientation === 'v' ? trace.orientation : ly !== undefined ? 'h' : 'v'
      return ((orientation === 'v' ? lx : ly) ?? 0) === 0
    }
    case 'sunburst': case 'treemap': case 'icicle':
      return !((length(trace.labels) ?? 0) > 0 && (length(trace.parents) ?? 0) > 0)
    case 'parcoords':
      return !(Array.isArray(trace.dimensions) && trace.dimensions.length > 0)
    case 'box': case 'violin': {
      const quartiles = type === 'box' ? Math.min(length(trace.q1) ?? 0, length(trace.median) ?? 0, length(trace.q3) ?? 0) : 0
      return (length(trace.x) ?? 0) === 0 && (length(trace.y) ?? 0) === 0 && quartiles === 0
    }
    case 'candlestick': case 'ohlc': {
      const prices = Math.min(...['open', 'high', 'low', 'close'].map(k => length(trace[k]) ?? 0))
      return Math.min(prices, length(trace.x) ?? prices) === 0
    }
    case 'pie': case 'funnelarea': {
      // Plotly needs items, and with values given, one of its first `len` values a number above 0 (K5).
      const len = pieLength(trace)
      if (len === 0) return true
      const values = length(trace.values) === undefined ? undefined : dataValues(trace.values)
      if (values === undefined) return false
      for (let i = 0; i < Math.min(len, values.length); i++) if (isNumeric(values[i]) && Number(values[i]) > 0) return false
      return true
    }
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
