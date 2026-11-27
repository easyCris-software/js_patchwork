/** Plotly treats `x1` as `x`; output always uses the short form. */
const normalize = (letter: string, digits: string) => (digits === '' || digits === '1' ? letter : letter + digits)

/** `'xaxis2'` → `'x2'`, `'xaxis1'` → `'x'`; null for anything that is not an axis layout key. */
export function axisIdFromKey(key: string): string | null {
  const match = /^([xy])axis([1-9]\d*)?$/.exec(key)
  return match ? normalize(match[1] as string, match[2] ?? '') : null
}

/** `'y2'` → `'yaxis2'`, `'x1'` → `'xaxis'`. */
export function keyFromAxisId(id: string): string {
  const match = /^([xy])(\d*)$/.exec(id)
  if (!match) throw new Error(`Not an axis id: ${id}`)
  const digits = match[2] as string
  return `${match[1]}axis${digits === '' || digits === '1' ? '' : digits}`
}

/**
 * The layout key a figure uses for axis `id`: the last key that names it (as
 * `remapPanel` reads it, so `xaxis1` counts as `x`), else the short form.
 */
export function layoutKeyFor(layout: Record<string, unknown> | undefined, id: string): string {
  let found: string | undefined
  for (const key of Object.keys(layout ?? {})) if (axisIdFromKey(key) === id) found = key
  return found ?? keyFromAxisId(id)
}

/**
 * An axis reference such as `'x2'` or `'y domain'` in a field Plotly cleans before use: a trace's `xaxis` and `yaxis`,
 * an axis's `anchor` and `overlaying`, a decoration's `xref` and `yref`. Plotly's cleanId drops leading zeros there, so
 * `'y02'` is `y2` and `'y01'` is `y`. Null for paper, container, free, pixel and non-strings.
 */
export function parseAxisRef(ref: unknown): { axis: string; domain: boolean } | null {
  if (typeof ref !== 'string') return null
  const match = /^([xy])(\d*)( domain)?$/.exec(ref)
  if (!match) return null
  const digits = (match[2] as string).replace(/^0+/, '')
  return { axis: normalize(match[1] as string, digits), domain: match[3] !== undefined }
}

/**
 * Plotly honours the first-axis alias in matches only. Scale anchors use canonical ids, and arrow tails
 * accept canonical ids of the corresponding letter with an optional domain suffix. None cleans padded ids.
 */
export function parseAxisLink(ref: unknown, field: 'matches' | 'scaleanchor' | 'axref' | 'ayref'): { axis: string; domain: boolean } | null {
  if (typeof ref !== 'string') return null
  const match = /^([xy])([1-9]\d*)?( domain)?$/.exec(ref)
  if (!match || (match[2] === '1' && field !== 'matches')) return null
  if (field === 'scaleanchor' && match[3]) return null
  if ((field === 'axref' && match[1] !== 'x') || (field === 'ayref' && match[1] !== 'y')) return null
  return { axis: normalize(match[1]!, match[2] ?? ''), domain: match[3] !== undefined }
}

/** Hands out fresh axis ids per letter: x, x2, x3, … */
export class AxisAllocator {
  private readonly counts = { x: 0, y: 0 }
  private colourAxes = 0

  next(letter: 'x' | 'y'): string {
    this.counts[letter] += 1
    return normalize(letter, this.counts[letter] === 1 ? '' : String(this.counts[letter]))
  }

  /** The next shared colour-axis id: `coloraxis`, `coloraxis2`, … (guides plan, M4). */
  colourAxis(): string {
    this.colourAxes += 1
    return this.colourAxes === 1 ? 'coloraxis' : `coloraxis${this.colourAxes}`
  }
}
