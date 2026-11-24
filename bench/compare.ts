/** Pure layout comparison for the R patchwork head-to-head (spec §11). Rectangles are pixels, y down. */
export type Rect = { x0: number; y0: number; x1: number; y1: number }
export interface Layout {
  /** Panels in reading order; observation keys `p<k>.…` number them from 1. */
  panels: Rect[]
  titles: Array<{ text: string; x: number; y: number }>
  /** Legend containers. */
  legends: number
  observations: Record<string, string | number | boolean>
}
export type Verdict = 'match' | 'partial' | 'differs' | 'unsupported'
export type Expected = Exclude<Verdict, 'differs'>
export interface ParityRow {
  id: string
  group: 'arithmetic' | 'collect' | 'layout'
  mirrors: string
  required: readonly string[]
  expected: Expected
  verdict: Verdict
  notes: string[]
  /** Same layout with upstream's original continuous guide restored, when the fixture hides it. */
  upstreamGuide?: { verdict: Exclude<Verdict, 'unsupported'>; notes: string[] }
  reason?: string
}

/** The benchmark figure size; band tolerances are 5% of it. */
export const FIGURE = { width: 960, height: 640 } as const
const ROW_TOLERANCE = 0.05 * FIGURE.height
const COLUMN_TOLERANCE = 0.05 * FIGURE.width
const SIZE_TOLERANCE = 0.15

/**
 * Groups values into bands: sorted ascending, a value more than `tolerance` past the first value of the
 * current band starts a new band. Returns each value's band index, in input order.
 */
export function bands(values: readonly number[], tolerance: number): number[] {
  const order = values.map((_, i) => i).sort((a, b) => values[a]! - values[b]!)
  const out = new Array<number>(values.length)
  let band = -1, start = -Infinity
  for (const i of order) {
    if (values[i]! - start > tolerance) { band++; start = values[i]! }
    out[i] = band
  }
  return out
}

const centre = (r: Rect) => ({ x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2 })

/** Indexes of `panels` in reading order: row bands by centre (5% of the height), then by centre x. */
export function readingOrder(panels: readonly Rect[]): number[] {
  const rows = bands(panels.map(p => centre(p).y), ROW_TOLERANCE)
  return panels.map((_, i) => i).sort((a, b) => rows[a]! - rows[b]! || centre(panels[a]!).x - centre(panels[b]!).x)
}

/** Each panel's (row band, column band), in the order given. */
function arrangement(panels: readonly Rect[]): string[] {
  const rows = bands(panels.map(p => centre(p).y), ROW_TOLERANCE)
  const cols = bands(panels.map(p => centre(p).x), COLUMN_TOLERANCE)
  return panels.map((_, i) => `${rows[i]},${cols[i]}`)
}

/** Title texts in reading order. */
function titleOrder(titles: Layout['titles']): string[] {
  const rows = bands(titles.map(t => t.y), ROW_TOLERANCE)
  return titles.map((_, i) => i).sort((a, b) => rows[a]! - rows[b]! || titles[a]!.x - titles[b]!.x).map(i => titles[i]!.text)
}

/** Each panel's width and height relative to the largest panel's. */
function relativeSizes(panels: readonly Rect[]) {
  const widths = panels.map(p => p.x1 - p.x0), heights = panels.map(p => p.y1 - p.y0)
  const mw = Math.max(...widths), mh = Math.max(...heights)
  return panels.map((_, i) => ({ w: widths[i]! / mw, h: heights[i]! / mh }))
}

/** Required keys with `p*.` expanded to every panel p1…pn of the R layout. */
function expand(required: readonly string[], panels: number): string[] {
  return required.flatMap(key => (key.startsWith('p*.') ? Array.from({ length: panels }, (_, i) => `p${i + 1}.${key.slice(3)}`) : [key]))
}

/**
 * Compares a JS layout with the R reference. Structure first: a different panel count, arrangement or
 * title order `differs`, before any observation is read. Then every required observation must be measured
 * on both sides (a missing one throws); a differing observation, legend count or relative panel size beyond
 * 0.15 makes the case `partial`.
 */
export function compareLayouts(r: Layout, js: Layout, required: readonly string[]): { verdict: Exclude<Verdict, 'unsupported'>; notes: string[] } {
  if (r.panels.length !== js.panels.length) return { verdict: 'differs', notes: [`${r.panels.length} panels in R vs ${js.panels.length} in JS`] }
  const ra = arrangement(r.panels), ja = arrangement(js.panels)
  if (ra.some((a, i) => a !== ja[i])) return { verdict: 'differs', notes: [`arrangement (row,column per panel) R ${ra.join(' ')} vs JS ${ja.join(' ')}`] }
  const rt = titleOrder(r.titles), jt = titleOrder(js.titles)
  if (rt.length !== jt.length || rt.some((t, i) => t !== jt[i])) return { verdict: 'differs', notes: [`titles R [${rt.join(', ')}] vs JS [${jt.join(', ')}]`] }

  const notes: string[] = []
  for (const key of expand(required, r.panels.length)) {
    if (!(key in r.observations)) throw new Error(`required observation ${key} was not measured in R`)
    if (!(key in js.observations)) throw new Error(`required observation ${key} was not measured in JS`)
    const a = r.observations[key], b = js.observations[key]
    if (a !== b) notes.push(`${key}: R ${JSON.stringify(a)} vs JS ${JSON.stringify(b)}`)
  }
  if (r.legends !== js.legends) notes.push(`legend containers: R ${r.legends} vs JS ${js.legends}`)
  const rs = relativeSizes(r.panels), js_ = relativeSizes(js.panels)
  rs.forEach((s, i) => {
    const t = js_[i]!
    if (Math.abs(s.w - t.w) > SIZE_TOLERANCE) notes.push(`p${i + 1} relative width: R ${s.w.toFixed(2)} vs JS ${t.w.toFixed(2)}`)
    if (Math.abs(s.h - t.h) > SIZE_TOLERANCE) notes.push(`p${i + 1} relative height: R ${s.h.toFixed(2)} vs JS ${t.h.toFixed(2)}`)
  })
  return { verdict: notes.length > 0 ? 'partial' : 'match', notes }
}

/**
 * Whether a note is one a partial case declared: about one of its required observations (`p*.` matching any
 * panel), or about legend containers when it requires colour bars, since a colour bar is a legend container.
 */
function declaredNote(note: string, required: readonly string[]): boolean {
  const key = note.slice(0, note.indexOf(':'))
  if (key === 'legend containers') return required.includes('guides.colorbars')
  return required.some(r => (r.startsWith('p*.') ? new RegExp(`^p\\d+\\.${r.slice(3).replace(/\./g, '\\.')}$`).test(key) : r === key))
}

/**
 * One message per row whose measured verdict is not its declaration, in row order; and one per note of a
 * matching partial row that its declaration does not cover, so a partial case cannot hide another
 * disagreement (a size or an undeclared observation). Empty passes.
 */
export function checkExpectations(rows: readonly ParityRow[]): string[] {
  return rows.flatMap(row => {
    if (row.verdict !== row.expected) return [`${row.id}: expected ${row.expected}, measured ${row.verdict}${row.notes.length > 0 ? ` (${row.notes.join('; ')})` : ''}`]
    if (row.verdict !== 'partial') return []
    return row.notes.filter(note => !declaredNote(note, row.required)).map(note => `${row.id}: partial for an undeclared reason (${note})`)
  })
}
