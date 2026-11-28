/** Pure layout comparison for the R patchwork head-to-head (spec §11). Rectangles are pixels, y down. */
export type Rect = { x0: number; y0: number; x1: number; y1: number }
export interface Layout {
  /** Panels in reading order; observation keys `p<k>.…` number them from 1. */
  panels: Rect[]
  titles: Array<{ text: string; x: number; y: number }>
  /** Guide containers: guide boxes holding at least one guide, colour bars included. JS counts them with `guideContainers`. */
  legends: number
  observations: Record<string, string | number | boolean>
}
export type Verdict = 'match' | 'partial' | 'differs' | 'unsupported'
export type Expected = Exclude<Verdict, 'differs'>
export interface ParityRow {
  id: string
  group: 'arithmetic' | 'collect' | 'layout' | 'picker'
  mirrors: string
  required: readonly string[]
  expected: Expected
  verdict: Verdict
  notes: string[]
  /** Same layout with upstream's original continuous guide restored, when the fixture hides it. */
  upstreamGuide?: { verdict: Exclude<Verdict, 'unsupported'>; notes: string[] }
  /** The declared verdict of the upstream-guide comparison, present exactly when R renders that variant. */
  expectedUpstream?: Exclude<Verdict, 'unsupported'>
  reason?: string
  /** Note keys (before the colon) a partial case declares as its accepted difference, e.g. `p3 relative height`. */
  allowed?: readonly string[]
}

/**
 * The number of guide containers a set of drawn guides occupies, as R counts guide boxes (guides plan, Task 8).
 * Guides are legend boxes and colour-bar fills. Two guides share a container when their top-left corners fall in the
 * same panel cell, or both in none (a collect scope's strip), and they stand in one strip: left edges within 2 px and
 * apart vertically (stacked), or top edges within 2 px and apart horizontally (side by side). Guides of stacked
 * panels line up too, but stand in different cells, so they stay apart, as R's boxes do.
 */
export function guideContainers(boxes: readonly Rect[], cells: readonly Rect[]): number {
  return containersOf(boxes, cells).length
}

/**
 * Who owns each guide container (layout picker, Task 14): the reading-order number of the panel whose cell holds it,
 * or `scope` when it stands in no cell (a collect scope's strip). `rank[i]` is cell i's 0-based reading-order position.
 * Sorted and comma-joined, one entry per container: `3`, `4,5`.
 */
export function guideOwners(boxes: readonly Rect[], cells: readonly Rect[], rank: readonly number[]): string {
  return containersOf(boxes, cells).map(cell => (cell < 0 ? 'scope' : String(rank[cell]! + 1))).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).join(',')
}

/** The guide containers' cells (-1 for none), one per container, by the grouping `guideContainers` describes. */
function containersOf(boxes: readonly Rect[], cells: readonly Rect[]): number[] {
  const parent = boxes.map((_, i) => i)
  const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i]!)))
  // A guide starts inside its own strip, even when a crowded one runs past its cell.
  const cellOf = (r: Rect) => cells.findIndex(c => r.x0 + 0.5 >= c.x0 && r.x0 + 0.5 <= c.x1 && r.y0 + 0.5 >= c.y0 && r.y0 + 0.5 <= c.y1)
  const owner = boxes.map(cellOf)
  const apart = (a0: number, a1: number, b0: number, b1: number) => a1 <= b0 || b1 <= a0
  boxes.forEach((a, i) => boxes.forEach((b, j) => {
    if (j <= i || owner[i] !== owner[j]) return
    const stacked = Math.abs(a.x0 - b.x0) <= 2 && apart(a.y0, a.y1, b.y0, b.y1)
    const sideBySide = Math.abs(a.y0 - b.y0) <= 2 && apart(a.x0, a.x1, b.x0, b.x1)
    if (stacked || sideBySide) parent[root(j)] = root(i)
  }))
  return [...new Set(boxes.map((_, i) => root(i)))].map(i => owner[i]!)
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
function declaredNote(note: string, required: readonly string[], allowed: readonly string[] = []): boolean {
  const key = note.slice(0, note.indexOf(':'))
  if (allowed.includes(key)) return true
  if (key === 'legend containers') return required.includes('guides.colorbars')
  return required.some(r => (r.startsWith('p*.') ? new RegExp(`^p\\d+\\.${r.slice(3).replace(/\./g, '\\.')}$`).test(key) : r === key))
}

/**
 * One message per row whose measured verdict is not its declaration, in row order; and one per note of a
 * matching partial row that its declaration does not cover, so a partial case cannot hide another
 * disagreement (a size or an undeclared observation). Empty passes.
 */
export function checkExpectations(rows: readonly ParityRow[]): string[] {
  const notes = (n: string[]) => (n.length > 0 ? ` (${n.join('; ')})` : '')
  return rows.flatMap(row => {
    const upstream = upstreamMessages(row, notes)
    if (row.verdict !== row.expected) return [`${row.id}: expected ${row.expected}, measured ${row.verdict}${notes(row.notes)}`, ...upstream]
    if (row.verdict !== 'partial') return upstream
    return [...row.notes.filter(note => !declaredNote(note, row.required, row.allowed)).map(note => `${row.id}: partial for an undeclared reason (${note})`), ...upstream]
  })
}

/** The upstream-guide comparison against its own declaration (guides plan, Task 2). */
function upstreamMessages(row: ParityRow, notes: (n: string[]) => string): string[] {
  const measured = row.upstreamGuide, declared = row.expectedUpstream
  if (!measured && !declared) return []
  if (!measured) return [`${row.id}: upstream guide declared ${declared}, not measured`]
  if (!declared) return [`${row.id}: upstream guide measured ${measured.verdict}, declared nothing`]
  if (measured.verdict !== declared) return [`${row.id}: upstream guide measured ${measured.verdict}, declared ${declared}${notes(measured.notes)}`]
  if (measured.verdict !== 'partial') return []
  const required = [...new Set([...row.required, 'guides.colorbars'])]
  return measured.notes.filter(note => !declaredNote(note, required)).map(note => `${row.id}: upstream guide partial for an undeclared reason (${note})`)
}
