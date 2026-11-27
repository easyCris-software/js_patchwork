import { layoutKeyFor, parseAxisRef } from '../axes'
import { axisNumber, cachedFor, extent, valueSummary } from '../data'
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

/** A figure's axes, once per figure in a composition: the gaps, shared titles and margins all ask (Task 4). */
const axesOf = (figure: Figure) => cachedFor('discoverAxes', figure, () => discoverAxes(figure))
/** The axes of `figure` drawn on `side`, with their ids. */
function axesOn(figure: Figure, side: Side): Array<{ id: string; axis: Obj }> {
  const letter = side === 'bottom' || side === 'top' ? 'x' : 'y'
  const layout: Obj = figure.layout ?? {}
  return axesOf(figure)[letter].map(id => {
    const a = layout[layoutKeyFor(layout, id)]
    return { id, axis: isObj(a) ? a : {} }
  }).filter(({ axis: a }) => (letter === 'x' ? (a.side === 'top' ? 'top' : 'bottom') : (a.side === 'right' ? 'right' : 'left')) === side)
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
 * What a composition knows that one panel's source figure may not (auto-margins plan, Task 1): the composed figure's
 * `layout.autotypenumbers`, which is the first one defined in panel order (`mergeFigureSettings`), and each trace's
 * final visibility (a recipe's legend clicks). Without them, the source figure's own settings are read.
 */
export interface RoomContext {
  autotypenumbers?: unknown
  visible?: (index: number) => unknown
}
/** A y tick label width, in px, and whether it measured text Plotly draws or guessed the width of plain numbers. */
export interface LabelEstimate { width: number; kind: 'measured' | 'guess' }

const cartesian = (trace: Trace) => CARTESIAN_TRACE_TYPES.includes(typeof trace.type === 'string' ? trace.type : 'scatter')
/** A trace's axis on `letter`: Plotly reads a missing or invalid value as the first axis. */
const traceAxis = (trace: Trace, letter: string) => {
  const parsed = parseAxisRef(trace[`${letter}axis`])
  return parsed && !parsed.domain && parsed.axis[0] === letter ? parsed.axis : letter
}
/** The data of the cartesian traces drawn on axis `id`, skipping those hidden at their final visibility, as Plotly draws no labels for them. */
function dataOn(figure: Figure, id: string, context: RoomContext): unknown[][] {
  const letter = id[0]!
  const out: unknown[][] = []
  figure.data.forEach((trace, i) => {
    if (!cartesian(trace) || traceAxis(trace, letter) !== id) return
    if ((context.visible === undefined ? trace.visible : context.visible(i)) === false) return
    out.push(trace[letter] as unknown[])
  })
  return out
}
/** Whether some text in `values` reads as a number, and whether some does not (`isNumeric`), once per array per composition. */
const textKinds = (values: unknown[]) => cachedFor('textKinds', values, () => {
  const { strings } = valueSummary(values)
  let numeric = false, other = false
  for (const text of strings) {
    // Plotly's category count also reads formatted numeric strings (clean_number.js).
    if (Number.isFinite(axisNumber(text))) numeric = true
    else other = true
    if (numeric && other) break
  }
  return { numeric, other }
})

/**
 * The widest y tick label of axis `id`, in px, and how it was found (auto-margins plan, Task 1):
 * - measured: `ticktext` on active array ticks, or the category text Plotly draws (the data's strings, with the
 *   `categoryarray` levels where that array sets the order);
 * - guessed: four characters at 0.6 em for plain numbers, numbers written as text included where Plotly reads them as
 *   numbers (an explicit linear or log axis, or an inferred one unless `autotypenumbers` is `'strict'`), and an inferred
 *   axis mixing numeric and other text, whose type Plotly picks by counting (the larger of the two widths).
 *
 * Undefined for dates (explicit, or inferred from the data), multicategory axes, formatted numbers, aliased labels,
 * labels with a prefix or suffix, numbers drawn as categories, and `categoryarray` levels that are not text, whose
 * width the estimate cannot know. Only the traces drawn on that axis count, at their final visibility; a legend-only
 * trace counts, as a click can show it.
 */
export function yLabelEstimate(figure: Figure, id: string, base = 12, context: RoomContext = {}): LabelEstimate | undefined {
  // Once per figure, context, axis and font in a composition: the gaps, a shared title and the margins all ask.
  const byContext = cachedFor('yLabelEstimate', figure, () => new WeakMap<RoomContext, Map<string, LabelEstimate | undefined>>())
  let memo = byContext.get(context)
  if (memo === undefined) byContext.set(context, memo = new Map())
  const key = `${id}|${base}`
  if (memo.has(key)) return memo.get(key)
  const out = estimateY(figure, id, base, context)
  memo.set(key, out)
  return out
}
function estimateY(figure: Figure, id: string, base: number, context: RoomContext): LabelEstimate | undefined {
  const layout: Obj = figure.layout ?? {}
  const raw = layout[layoutKeyFor(layout, id)]
  const axis: Obj = isObj(raw) ? raw : {}
  const size = fontSize(axis.tickfont, base)
  if (aliases(axis).length > 0) return undefined
  if (Array.isArray(axis.ticktext)) {
    // Plotly uses its own formatter for automatic ticks and for array ticks without a corresponding label.
    if ((axis.tickmode !== undefined && axis.tickmode !== 'array') || !Array.isArray(axis.tickvals)) return undefined
    for (let i = 0; i < axis.tickvals.length; i++) if (typeof axis.ticktext[i] !== 'string' || axis.ticktext[i] === '') return undefined
    return { width: widest(axis.ticktext.length > axis.tickvals.length ? axis.ticktext.slice(0, axis.tickvals.length) : axis.ticktext, size), kind: 'measured' }
  }
  if (axis.type === 'date' || axis.type === 'multicategory') return undefined
  // Plotly writes a prefix and suffix on every label but `ticktext`, category text included (second review gate).
  if (axis.tickprefix !== undefined || axis.ticksuffix !== undefined) return undefined
  const data = dataOn(figure, id, context)
  const arrays = data.filter((v): v is unknown[] => Array.isArray(v))
  const inferred = axis.type === undefined || axis.type === '-'
  // Dates inferred from the data are drawn as Plotly formats them, not as written (as on x, `xLabelHeight`); nested
  // data infer a multicategory axis, whose labels and groups the estimate cannot measure (M1 gate, reviewer A 1).
  if (inferred && arrays.some(v => valueSummary(v).dated || valueSummary(v).nested)) return undefined
  const guess = formatted(axis) ? undefined : { width: 0.6 * size * 4, kind: 'guess' as const }
  if (axis.type === 'linear' || axis.type === 'log') return guess
  const strings = new Set<string>()
  for (const v of arrays) for (const s of valueSummary(v).strings) strings.add(s)
  // The axis's own setting wins; otherwise the composition's (the composed figure has one), else the source's.
  const mode = axis.autotypenumbers === 'strict' || axis.autotypenumbers === 'convert types'
    ? axis.autotypenumbers : (context.autotypenumbers ?? layout.autotypenumbers)
  const mixedOrNumeric = inferred && mode !== 'strict' && arrays.some(v => textKinds(v).numeric)
  if (mixedOrNumeric) {
    // Plotly converts numeric text: all of it numeric draws formatted numbers; mixed with other text, Plotly counts.
    if (guess === undefined) return undefined
    if (!arrays.some(v => textKinds(v).other)) return guess
  }
  if (axis.type === 'category' || strings.size > 0) {
    // Mixed categories can draw long numeric labels alongside short strings, including across different traces.
    if (strings.size === 0) return undefined
    for (const values of data) {
      if (!Array.isArray(values) || !cachedFor('stringCategories', values, () => values.every(v => typeof v === 'string'))) return undefined
    }
    // Levels the array lists are drawn in its order, data or not (release review); one that is not text is not dropped.
    if (Array.isArray(axis.categoryarray) && (axis.categoryorder === undefined || axis.categoryorder === 'array')) {
      for (const level of axis.categoryarray) {
        if (typeof level !== 'string') return undefined
        strings.add(level)
      }
    }
    const width = widest(strings, size)
    return mixedOrNumeric && guess ? { width: Math.max(guess.width, width), kind: 'guess' } : { width, kind: 'measured' }
  }
  return guess
}

/** Keep a numeric title native when Plotly may need more space than our four-character estimate.
 * This screens the coordinate span and tick density only when placing a shared title. Axis ranges stay untouched. */
function shortNumericTicks(figure: Figure, id: string, axis: Obj, spanPx: number, context: RoomContext): boolean {
  if (axis.dtick != null || Array.isArray(axis.tickvals) || axis.type === 'log' || (id[0] === 'x' && (numberOf(axis.nticks) ?? 0) > 0)) return false
  const fixed = Array.isArray(axis.range) && axis.range.length === 2 && axis.autorange !== true && typeof axis.autorange !== 'string'
  const ranges = fixed ? [extent(axis.range, true)] : dataOn(figure, id, context).map(values => extent(values, true))
  let low = Infinity, high = -Infinity
  for (const range of ranges) {
    if (!range) return false
    low = Math.min(low, range[0]); high = Math.max(high, range[1])
  }
  if (!(low < high)) return false
  // Plotly normally asks for about one tick per 40 vertical or 80 horizontal pixels, with a minimum of four.
  const ticks = numberOf(axis.nticks) || Math.max(4, Math.ceil(spanPx / (id[0] === 'y' ? 40 : 80)))
  const step = (high - low) / Math.max(1, ticks)
  const decimals = Math.max(0, -Math.floor(Math.log10(step)))
  const digits = Math.max(1, 1 + Math.floor(Math.log10(Math.max(Math.abs(low), Math.abs(high)))))
  return digits + (low < 0 ? 1 : 0) + (decimals ? decimals + 1 : 0) <= 4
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
 * whose width is unknown (`yLabelEstimate`)) or a shown title has several lines (second maintainer review P2), so the gap
 * keeps its size. Fonts not set on the axis follow the figure font `base`
 * (12 px by default), as Plotly draws them: tick labels at `base`, titles at `titleSize(base)`.
 */
export function edgeRoom(figure: Figure, side: Side, hidden: { labels: boolean; title: boolean }, base = 12, context: RoomContext = {}, titleSpanPx?: number): number | undefined {
  let room = 0
  for (const { id, axis } of axesOn(figure, side)) {
    if (axis.visible === false) continue
    const labelsShown = !hidden.labels && axis.showticklabels !== false
    const ticks = !hidden.labels && (axis.ticks === 'outside') ? finite(axis.ticklen, 5) : 0
    let labels = 0
    if (labelsShown) {
      if (rotated(axis)) return undefined
      const x = id[0] === 'x'
      const estimate = x ? undefined : yLabelEstimate(figure, id, base, context)
      const width = x ? xLabelHeight(figure, axis, base) : estimate?.width
      if (width === undefined) return undefined
      const needsNumericCheck = x ? autoAngle(axis) && axis.type !== 'date' && axis.type !== 'category' : estimate?.kind === 'guess'
      if (titleSpanPx !== undefined && needsNumericCheck && !shortNumericTicks(figure, id, axis, titleSpanPx, context)) return undefined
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
 * Where a one-line axis title stands past tick labels that take `labelsRoom` px (`edgeRoom` without the title), as a
 * shared title is placed (axis-collection spec §6.4): 3 px past them (the room's 6 px padding less 3), or an explicit
 * `standoff` past them as a native title does (review P2). It is one line tall: 1.3 em, Plotly's line height, plus its
 * 1 px border padding each side. `font` is the title's own over the figure's title size; undefined when Plotly would not
 * read its size (second review gate). Moved out of compose's `sharedTitle` (auto-margins plan, Task 2).
 */
export function titleClearance(labelsRoom: number, title: Obj, base: number): { offset: number; need: number; font: Obj } | undefined {
  const font = { size: titleSize(base), ...(isObj(title.font) ? title.font : {}) }
  const size = numberOf(font.size)
  if (size === undefined) return undefined
  const standoff = numberOf(title.standoff)
  const offset = standoff === undefined ? Math.max(0, labelsRoom - 3) : Math.max(0, labelsRoom - 6) + standoff
  return { offset, need: offset + 1.3 * size + 2, font }
}

/**
 * What one plot's axis on a left or right edge needs outside its plotting area (auto-margins plan, Task 2):
 * - `none`: no visible axis there (hidden, or a plot with no cartesian axis);
 * - `unknown`: room the estimate cannot know: labels it cannot measure (`edgeRoom`), labels inside the plot, an axis
 *   placed apart from its plot (free, positioned or overlaying), an anchor that names no x axis of the figure, or two
 *   visible axes on that side;
 * - `measured`: the shown labels are text the estimate measured (`yLabelEstimate`);
 * - `guess`: the room is known but no measured text drives it: plain numbers, or ticks and a title without labels.
 *
 * `room` is the larger of `edgeRoom` and, with the title shown, `titleClearance`'s need past the tick-only room, so an
 * explicit standoff counts as the title's placement counts it. `anchor` is the source x axis the y axis is drawn
 * against, whose domain places it.
 */
export type EdgeNeed = { kind: 'none' } | { kind: 'unknown' } | { kind: 'measured' | 'guess'; room: number; anchor: string; axis: string }
export function edgeNeed(figure: Figure, side: 'left' | 'right', hidden: { labels: boolean; title: boolean }, base = 12, context: RoomContext = {}): EdgeNeed {
  const shown = axesOn(figure, side).filter(({ axis }) => axis.visible !== false)
  if (shown.length === 0) return { kind: 'none' }
  if (shown.length > 1) return { kind: 'unknown' }
  const { id, axis } = shown[0]!
  if (typeof axis.ticklabelposition === 'string' && axis.ticklabelposition.includes('inside')) return { kind: 'unknown' }
  if (axis.anchor === 'free' || axis.position !== undefined || axis.overlaying !== undefined) return { kind: 'unknown' }
  // The x axis it is drawn against: one a trace draws on or the layout defines. An axis an anchor alone names is not
  // drawn, so Plotly would place the y axis elsewhere; the estimate abstains rather than guess where.
  const layout: Obj = figure.layout ?? {}
  const drawn = (x: string) => isObj(layout[layoutKeyFor(layout, x)]) || figure.data.some(t => cartesian(t) && traceAxis(t, 'x') === x)
  const xs = axesOf(figure).x.filter(drawn)
  // Unanchored, Plotly draws it against the first x axis a trace pairs it with (measured on both bundles), else the
  // first x axis drawn.
  const pairs = figure.data.filter(t => cartesian(t) && traceAxis(t, 'y') === id).map(t => traceAxis(t, 'x'))
  const anchor = axis.anchor === undefined ? (xs.find(x => pairs.includes(x)) ?? xs[0] ?? 'x') : parseAxisRef(axis.anchor)
  const anchorId = typeof anchor === 'string' ? anchor : anchor !== null && !anchor.domain && anchor.axis[0] === 'x' ? anchor.axis : undefined
  if (anchorId === undefined || !drawn(anchorId)) return { kind: 'unknown' }
  const room = edgeRoom(figure, side, hidden, base, context)
  if (room === undefined) return { kind: 'unknown' }
  let need = room
  const title = titleOf(axis.title)
  if (!hidden.title && hasText(title)) {
    const labels = edgeRoom(figure, side, { ...hidden, title: true }, base, context)
    const clear = labels === undefined ? undefined : titleClearance(labels, title, base)
    if (clear === undefined) return { kind: 'unknown' }
    need = Math.max(need, clear.need)
  }
  const labelled = !hidden.labels && axis.showticklabels !== false
  const kind = labelled && yLabelEstimate(figure, id, base, context)?.kind === 'measured' ? 'measured' : 'guess'
  return { kind, room: need, anchor: anchorId, axis: id }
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
export interface RoomCell { id: string; area: Area; kind: 'panel' | 'barrier'; figure?: Figure; tag?: string; context?: RoomContext }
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
      const out1 = (c: RoomCell, hide: { labels: boolean; title: boolean }) => edgeRoom(c.figure!, letter === 'x' ? 'right' : 'bottom', hide, base, c.context)
      const in1 = (c: RoomCell, hide: { labels: boolean; title: boolean }) => {
        const own = edgeRoom(c.figure!, letter === 'x' ? 'left' : 'top', hide, base, c.context)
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
