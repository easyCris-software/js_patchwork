import { layoutKeyFor } from '../axes'
import { cachedFor, valueSummary } from '../data'
import { CARTESIAN_TRACE_TYPES, discoverAxes } from '../remap'
import { textWidth } from '../text'
import type { Area, Figure, Trace } from '../types'
import type { Side } from './runs'

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
/** A number as Plotly coerces one: a finite number, or text that reads as one (second review gate); else undefined. */
export const numberOf = (v: unknown): number | undefined => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined
}
const finite = (v: unknown, fallback: number) => numberOf(v) ?? fallback
const fontSize = (font: unknown, fallback: number) => finite(isObj(font) ? font.size : undefined, fallback)
const titleOf = (raw: unknown): Obj => (typeof raw === 'string' ? { text: raw } : isObj(raw) ? raw : {})
const hasText = (title: Obj) => typeof title.text === 'string' && title.text.trim() !== ''

/** The breathing space a shrunk gap keeps beyond what survives in it, about patchwork's 5.5 pt panel spacing. */
export const BREATHING_PX = 8

/** The axes of `figure` drawn on `side`. */
function axesOn(figure: Figure, side: Side): Obj[] {
  const letter = side === 'bottom' || side === 'top' ? 'x' : 'y'
  const layout: Obj = figure.layout ?? {}
  return discoverAxes(figure)[letter].map(id => layout[layoutKeyFor(layout, id)]).map(a => (isObj(a) ? a : {}))
    .filter(a => (letter === 'x' ? (a.side === 'top' ? 'top' : 'bottom') : (a.side === 'right' ? 'right' : 'left')) === side)
}

/** Plotly's axis title size for a figure font of `base` px: round(1.2 × base), 14 for the default 12 (M2 gate). */
export const titleSize = (base: number) => Math.round(1.2 * base)

/**
 * The widest of some labels, in px, each distinct label measured once, in a loop: long data can hold more labels than
 * a spread call takes arguments (final review).
 */
function widest(labels: Iterable<string>, size: number): number {
  let max = 0
  for (const label of new Set(labels)) max = Math.max(max, textWidth(label, size))
  return max
}

/** The summaries of a figure's cartesian traces' `x` or `y` data. */
const dataSummaries = (figure: Figure, key: 'x' | 'y') => figure.data.flatMap(t => {
  const values = (t as Trace)[key]
  return CARTESIAN_TRACE_TYPES.includes(typeof t.type === 'string' ? t.type : 'scatter') && Array.isArray(values) ? [valueSummary(values as unknown[])] : []
})
/** The distinct strings among a figure's cartesian traces' `x` or `y` data. */
function dataStrings(figure: Figure, key: 'x' | 'y'): string[] {
  const all = new Set<string>()
  for (const summary of dataSummaries(figure, key)) for (const s of summary.strings) all.add(s)
  return [...all]
}

/**
 * Number formats that make labels longer than the four-character estimate can know (review gate): a `tickformat`, a
 * prefix or suffix, thousands separators, or exponents drawn other than Plotly's default.
 */
const formatted = (axis: Obj) => axis.tickformat !== undefined || axis.tickprefix !== undefined || axis.ticksuffix !== undefined
  || axis.separatethousands === true || (axis.exponentformat !== undefined && axis.exponentformat !== 'B')
  || (axis.showexponent !== undefined && axis.showexponent !== 'all') || stopFormats(axis).length > 0
/** The formats of an axis's `tickformatstops`, which Plotly uses in place of `tickformat` where a stop matches. */
const stopFormats = (axis: Obj): unknown[] => (Array.isArray(axis.tickformatstops) ? axis.tickformatstops.map(s => (isObj(s) ? s.value : undefined)) : [])
/** An axis whose labels Plotly replaces with aliases (`labelalias`), whose text the estimate does not read. */
const aliases = (axis: Obj): unknown[] => (isObj(axis.labelalias) ? Object.values(axis.labelalias) : [])

/**
 * The widest y tick label, in px: `ticktext` when given, category strings, else four characters at 0.6 em for plain
 * numbers. Undefined for dates (explicit, or inferred from the data), multicategory axes, formatted numbers, aliased
 * labels, labels with a prefix or suffix, and numbers drawn as categories, whose width the estimate cannot know.
 */
function yLabelWidth(figure: Figure, axis: Obj, base: number): number | undefined {
  const size = fontSize(axis.tickfont, base)
  if (aliases(axis).length > 0) return undefined
  if (Array.isArray(axis.ticktext)) {
    // Plotly uses its own formatter for automatic ticks and for array ticks without a corresponding label.
    if ((axis.tickmode !== undefined && axis.tickmode !== 'array') || !Array.isArray(axis.tickvals)) return undefined
    for (let i = 0; i < axis.tickvals.length; i++) if (typeof axis.ticktext[i] !== 'string' || axis.ticktext[i] === '') return undefined
    return widest(axis.ticktext.length > axis.tickvals.length ? axis.ticktext.slice(0, axis.tickvals.length) : axis.ticktext, size)
  }
  if (axis.type === 'date' || axis.type === 'multicategory') return undefined
  // Plotly writes a prefix and suffix on every label but `ticktext`, category text included (second review gate).
  if (axis.tickprefix !== undefined || axis.ticksuffix !== undefined) return undefined
  // Dates inferred from the data are drawn as Plotly formats them, not as written (as on x, `xLabelHeight`).
  if ((axis.type === undefined || axis.type === '-') && dataSummaries(figure, 'y').some(s => s.dated)) return undefined
  const strings = dataStrings(figure, 'y')
  if (axis.type === 'category' || strings.length > 0) {
    // Mixed categories can draw long numeric labels alongside short strings, including across different traces.
    if (strings.length === 0) return undefined
    for (const trace of figure.data) {
      if (!CARTESIAN_TRACE_TYPES.includes(typeof trace.type === 'string' ? trace.type : 'scatter')) continue
      const values = trace.y
      if (!Array.isArray(values) || !cachedFor('stringCategories', values, () => values.every(v => typeof v === 'string'))) return undefined
    }
    return widest(strings, size)
  }
  if (formatted(axis)) return undefined
  return 0.6 * size * 4
}

/** An explicit tick angle, read as Plotly reads it (a numeric string is a number, review gate A3). */
const angleOf = (axis: Obj) => {
  const a = axis.tickangle
  return typeof a === 'string' && a.trim() !== '' && Number.isFinite(Number(a)) ? Number(a) : a
}
/** Labels Plotly draws rotated: an explicit angle off the horizontal. */
const rotated = (axis: Obj) => { const a = angleOf(axis); return typeof a === 'number' && a % 180 !== 0 }
const autoAngle = (axis: Obj) => { const a = angleOf(axis); return a === undefined || a === 'auto' }
/** A line break as Plotly reads one: any br tag, `</br>` and `<br/>` included, or a newline (second review gate). */
const BREAK = /<\/?br\b[^>]*>|\n/i
/** Whether Plotly draws this text on more than one line. */
export const severalLines = (text: string) => BREAK.test(text)

/**
 * The height of x tick labels, in px, when it can be estimated: one line of 1.5 em. Undefined for labels that can draw
 * taller (review P2, review gate A3): several lines (a break in `ticktext`, the format, a prefix or suffix, an alias or
 * the data), multicategory data, labels Plotly may rotate to fit (`ticktext`, a category axis, string data, formatted
 * numbers or aliases at the automatic angle: second maintainer review P2), and date labels, explicit or inferred from
 * the data, without a non-empty `tickformat`, which Plotly can draw on two lines.
 */
function xLabelHeight(figure: Figure, axis: Obj, base: number): number | undefined {
  const summaries = dataSummaries(figure, 'x')
  const lines = [...(Array.isArray(axis.ticktext) ? axis.ticktext : []), axis.tickformat, ...stopFormats(axis), axis.tickprefix, axis.ticksuffix, ...aliases(axis), ...dataStrings(figure, 'x')]
  if (lines.some(t => typeof t === 'string' && BREAK.test(t))) return undefined
  if (axis.type === 'multicategory' || summaries.some(s => s.nested)) return undefined
  const inferred = axis.type === undefined || axis.type === '-'
  const date = axis.type === 'date' || (inferred && summaries.some(s => s.dated))
  if (date && (typeof axis.tickformat !== 'string' || axis.tickformat === '')) return undefined
  if (autoAngle(axis)) {
    if (Array.isArray(axis.ticktext) || axis.type === 'category' || axis.type === 'multicategory') return undefined
    if (formatted(axis) || aliases(axis).length > 0) return undefined
    if (dataStrings(figure, 'x').length > 0) return undefined
  }
  return 1.5 * fontSize(axis.tickfont, base)
}

/**
 * The room, in px, a panel's axis decorations on `side` take outside its plotting area (axis-collection spec §6.5):
 * outside tick marks (their `ticklen`, 5 by default), tick labels (a line of 1.5 em for x; for y the widest label,
 * from `ticktext`, category strings or four characters at 0.6 em) and their explicit `ticklabelstandoff` when positive,
 * the title (1.4 em at the title font plus 4 px) and 6 px of padding; 0 when nothing is drawn there. `hidden.labels`
 * drops the labels and their tick marks, as a collected axis does; `hidden.title` drops the title. Undefined when the
 * labels cannot be estimated (rotated labels, x labels that can draw taller than a line (`xLabelHeight`), or y labels
 * whose width is unknown (`yLabelWidth`)) or a shown title has several lines (second maintainer review P2), so the gap
 * keeps its size. Fonts not set on the axis follow the figure font `base`
 * (12 px by default), as Plotly draws them: tick labels at `base`, titles at `titleSize(base)`.
 */
export function edgeRoom(figure: Figure, side: Side, hidden: { labels: boolean; title: boolean }, base = 12): number | undefined {
  let room = 0
  for (const axis of axesOn(figure, side)) {
    if (axis.visible === false) continue
    const labelsShown = !hidden.labels && axis.showticklabels !== false
    const ticks = !hidden.labels && (axis.ticks === 'outside') ? finite(axis.ticklen, 5) : 0
    let labels = 0
    if (labelsShown) {
      if (rotated(axis)) return undefined
      const width = side === 'bottom' || side === 'top' ? xLabelHeight(figure, axis, base) : yLabelWidth(figure, axis, base)
      if (width === undefined) return undefined
      labels = width + Math.max(0, finite(axis.ticklabelstandoff, 0))
    }
    const title = titleOf(axis.title)
    const shown = !hidden.title && hasText(title)
    if (shown && severalLines(title.text as string)) return undefined
    const named = shown ? 1.4 * fontSize(title.font, titleSize(base)) + 4 : 0
    if (ticks + labels + named > 0) room = Math.max(room, ticks + labels + named + 6)
  }
  return room
}

/**
 * The room, in px, a panel's heading and tag take outside its plotting area: above it (the panel title at its font,
 * 12 px by default, or the 14 px tag, each 1.2 em) and, for the tag, to its left (its width plus the 4 px shift).
 */
export function headingRoom(figure: Figure, tag?: string, base = 12): { up: number; left: number } {
  const title = titleOf((figure.layout ?? {}).title)
  const up = Math.max(hasText(title) ? 1.2 * fontSize(title.font, base) : 0, tag ? 1.2 * 14 : 0)
  return { up, left: tag ? textWidth(tag, 14) + 4 : 0 }
}

/** A group's direct child as the gap estimate sees it: a panel with its figure and tag, or a barrier. */
export interface RoomCell { id: string; area: Area; kind: 'panel' | 'barrier'; figure?: Figure; tag?: string }
const NOTHING_HIDDEN = { labels: false, title: false }

/**
 * Each boundary's gap after collection (spec §6.5), in paper units, from the decorations that face it before and after
 * collection: for a column boundary, the right-side axes of the panels ending left of it plus the left-side axes and
 * tags of the panels starting right of it; for a row boundary, the bottom axes of the panels ending above it plus the
 * top axes, headings and tags of the panels starting below it. A boundary a barrier touches, or whose estimate is
 * unknown, keeps its gap. Gaps are paper fractions of the plot area, `px` its size. Returns the single gaps unchanged
 * when no boundary shrinks, so the layout is exactly as before.
 */
export function collectedGaps(
  cells: readonly RoomCell[], hidden: (cell: string, side: Side) => { labels: boolean; title: boolean },
  gap: { x: number; y: number }, cols: number, rows: number, px: { width: number; height: number }, base = 12,
): { x: number | number[]; y: number | number[] } {
  const along = (letter: 'x' | 'y') => {
    const count = letter === 'x' ? cols : rows, size = letter === 'x' ? px.width : px.height, g = letter === 'x' ? gap.x : gap.y
    let changed = false
    const out = Array.from({ length: Math.max(0, count - 1) }, (_, k) => {
      const before = cells.filter(c => (letter === 'x' ? c.area.r : c.area.b) === k + 1)
      const after = cells.filter(c => (letter === 'x' ? c.area.l : c.area.t) === k + 2)
      if ([...before, ...after].some(c => c.kind === 'barrier' || c.figure === undefined)) return g
      const out1 = (c: RoomCell, hide: { labels: boolean; title: boolean }) => edgeRoom(c.figure!, letter === 'x' ? 'right' : 'bottom', hide, base)
      const in1 = (c: RoomCell, hide: { labels: boolean; title: boolean }) => {
        const own = edgeRoom(c.figure!, letter === 'x' ? 'left' : 'top', hide, base)
        const heading = headingRoom(c.figure!, c.tag, base)
        return own === undefined ? undefined : Math.max(own, letter === 'x' ? heading.left : heading.up)
      }
      const need = (hiding: boolean) => {
        const a = before.map(c => out1(c, hiding ? hidden(c.id, letter === 'x' ? 'right' : 'bottom') : NOTHING_HIDDEN))
        const b = after.map(c => in1(c, hiding ? hidden(c.id, letter === 'x' ? 'left' : 'top') : NOTHING_HIDDEN))
        if ([...a, ...b].some(v => v === undefined)) return undefined
        return Math.max(0, ...(a as number[])) + Math.max(0, ...(b as number[]))
      }
      const full = need(false), surviving = need(true)
      if (full === undefined || surviving === undefined) return g
      const gapPx = g * size, nextPx = shrunkGap(gapPx, full, surviving)
      if (nextPx === gapPx) return g
      changed = true
      return nextPx / size
    })
    return changed ? out : g
  }
  return { x: along('x'), y: along('y') }
}

/**
 * A boundary's gap after collection (spec §6.5): reduced by at most the positive saving, never below what survives
 * plus 8 px where the gap has room for it, and never above the original, so a zero gap stays zero and a gap with
 * nothing removed keeps its size.
 */
export function shrunkGap(gapPx: number, beforePx: number, survivingPx: number): number {
  if (!(beforePx > survivingPx)) return gapPx
  return Math.min(gapPx, Math.max(0, Math.max(gapPx - (beforePx - survivingPx), survivingPx + BREATHING_PX)))
}
