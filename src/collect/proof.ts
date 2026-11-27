import { layoutKeyFor, parseAxisLink, parseAxisRef } from '../axes'
import { dataId } from '../data'
import { listsEntry, showsLegend, stableJson } from '../guides'
import { groupId } from '../legend'
import type { AxisFacts } from '../recipe/types'
import { CARTESIAN_TRACE_TYPES, discoverAxes } from '../remap'
import type { Figure, Layout, Trace } from '../types'

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

/** One panel's axis as the proofs see it (axis-collection spec §6.2). */
export interface AxisInput {
  panel: string
  /** The panel's figure after the recipe's overrides. */
  figure: Figure
  /** A source axis id, such as `'x'` or `'x2'`. */
  axis: string
  /** Facts the source supplies for this axis at its current revision. */
  facts?: AxisFacts
  /** A trace's final visibility, by its index in `figure.data`. */
  visible: (traceIndex: number) => true | 'legendonly' | false
  /** The id of the active, validated recipe link that holds this axis. */
  link?: string
}

/** How a scale is proven: fixed endpoints, an active link, identical autorange inputs, or not at all. */
export type RangeProof =
  | { kind: 'fixed'; range: readonly [number | string, number | string]; basis?: string }
  | { kind: 'link'; component: string }
  | { kind: 'auto'; key: string }
  | { kind: 'none' }

const axisOf = (figure: Figure, axis: string): Obj => {
  const value = (figure.layout ?? {})[layoutKeyFor(figure.layout, axis)]
  return isObj(value) ? value : {}
}
const traceType = (trace: Trace) => (typeof trace.type === 'string' ? trace.type : 'scatter')
/** A trace's axis on `letter`: Plotly reads a missing or invalid value as the first axis. */
const traceAxis = (trace: Trace, letter: string) => {
  const parsed = parseAxisRef(trace[`${letter}axis`])
  return parsed && !parsed.domain && parsed.axis[0] === letter ? parsed.axis : letter
}
/** The indices of the cartesian traces drawn on `axis`. */
const tracesOn = (figure: Figure, axis: string) =>
  figure.data.flatMap((t, i) => (CARTESIAN_TRACE_TYPES.includes(traceType(t)) && traceAxis(t, axis[0]!) === axis ? [i] : []))

/** Mirror settings that draw ticks on the far side too, which hiding this side's ticks would change (§6.3). */
const MIRRORED_TICKS = new Set(['ticks', 'all', 'allticks'])
/** Keys an axis drawing is compared without: its place, its range, its title, and render-only or link keys. */
const NOT_DRAWING = new Set(['domain', 'anchor', 'position', 'side', 'overlaying', 'range', 'autorange', 'title', 'uirevision', 'matches', 'scaleanchor'])

/** Tick labels drawn inside the plot (`ticklabelposition` 'inside', 'inside top', …). */
const insideLabels = (a: Obj) => typeof a.ticklabelposition === 'string' && a.ticklabelposition.startsWith('inside')

/**
 * Whether a panel can take part in collection at all, axes and titles alike (review P1): exactly one axis of each
 * letter, so no trace or constraint reaches another subplot of the panel; no image trace, which constrains its axes'
 * aspect ratio without saying so; and no tick labels drawn inside the plot, whose padding Plotly works out
 * differently once axes are matched, changing the other axis's range too.
 */
export function collectablePanel(figure: Figure): boolean {
  const ids = discoverAxes(figure)
  if (ids.x.length !== 1 || ids.y.length !== 1) return false
  if (figure.data.some(t => t.type === 'image')) return false
  return ![...ids.x, ...ids.y].some(id => insideLabels(axisOf(figure, id)))
}

/** Trace types whose bins Plotly can share across matched axes. */
const BINNED_ACROSS: ReadonlySet<string> = new Set(['histogram', 'histogram2d', 'histogram2dcontour'])
/** An offset or alignment group Plotly lays out across matched axes: any non-empty name. */
const grouped = (v: unknown) => (typeof v === 'string' || typeof v === 'number') && String(v) !== ''

/**
 * Identify the target using the field's own Plotly rules. Only matches accepts the first-axis alias and domain suffix together.
 */
const constraintOf = (link: 'matches' | 'scaleanchor' | 'overlaying', ref: unknown) => (link === 'overlaying' ? parseAxisRef(ref) : parseAxisLink(ref, link))?.axis

/**
 * Whether `axis` can take part in collection at all (spec §6.1). It cannot when its panel cannot (`collectablePanel`:
 * secondary or overlaying axes of either letter, an image trace, inside tick labels); when the source constrains it
 * or targets it with `matches` or `scaleanchor`; when it is free or explicitly positioned; when it is hidden, already
 * has no tick labels, or is locked (`fixedrange`); or when hiding its ticks would change mirrored or minor ticks.
 */
export function eligibleAxis(figure: Figure, axis: string): boolean {
  const letter = axis[0] as 'x' | 'y'
  const ids = discoverAxes(figure)
  if (!collectablePanel(figure) || ids[letter][0] !== axis) return false
  const a = axisOf(figure, axis)
  if (a.overlaying !== undefined || constraintOf('matches', a.matches) || constraintOf('scaleanchor', a.scaleanchor)) return false
  for (const other of [...ids.x, ...ids.y]) {
    if (other === axis) continue
    const o = axisOf(figure, other)
    if ((['matches', 'scaleanchor', 'overlaying'] as const).some(link => constraintOf(link, o[link]) === axis)) return false
  }
  // Plotly bins histograms and lays out offset or alignment groups across matched axes, so matching would change the
  // other panels' counts and bars whatever the ranges (review gate A1).
  if (figure.data.some(t => traceAxis(t, letter) === axis && (BINNED_ACROSS.has(traceType(t)) || grouped(t.offsetgroup) || grouped(t.alignmentgroup)))) return false
  if (a.anchor === 'free' || a.position !== undefined) return false
  if (a.visible === false || a.showticklabels === false || a.fixedrange === true) return false
  if (typeof a.mirror === 'string' && MIRRORED_TICKS.has(a.mirror)) return false
  if (isObj(a.minor) && typeof a.minor.ticks === 'string' && a.minor.ticks !== '') return false
  return true
}

const categorical = (type: unknown) => type === 'category' || type === 'multicategory'
/** Plotly's axis types. Anything else, including its autotype `'-'`, is read from the data, so it is not known (M1 gate). */
const AXIS_TYPES: ReadonlySet<unknown> = new Set(['linear', 'log', 'date', 'category', 'multicategory'])
/** The axis's type when it is known: an explicit real type, else the source's facts. */
const knownType = (a: Obj, facts: AxisFacts | undefined) => (AXIS_TYPES.has(a.type) ? (a.type as string) : facts?.type)
const reversed = (autorange: unknown) => typeof autorange === 'string' && autorange.includes('reversed')

/**
 * The key of everything about an axis's drawing except its range and title (spec §6.2): tick mode, values, text and
 * format, prefix and suffix, fonts, steps, range mode, lines and grids, direction, its type and, for a category axis,
 * the category order its facts give. Two axes with equal keys draw alike once their scale is the same. `null` when the
 * axis cannot collect.
 */
export function drawingKey(input: AxisInput): string | null {
  if (!eligibleAxis(input.figure, input.axis)) return null
  const a = axisOf(input.figure, input.axis)
  const own = Object.fromEntries(Object.entries(a).filter(([k]) => !NOT_DRAWING.has(k) && k !== 'type'))
  const type = knownType(a, input.facts) ?? null
  const categories = categorical(type) ? (input.facts?.categories ?? null) : null
  // Exact: Plotly draws a NaN in `categoryarray` as a category of its own, where JSON would write null (second review gate).
  return stableJson([own, type, categories, reversed(a.autorange)], undefined, true) ?? null
}

/**
 * Whether a legend click could show or hide a trace on this axis (M1 gate): the trace is listed at its final
 * visibility, or isolating another entry could hide its group or reveal a legend-only trace. Its legend is drawn because
 * Plotly shows the panel's own legend (`showsLegend`) or because a collect scope pools it (`pooled`). Whatever draws
 * the figure, the editor or a bare Plotly host, such a click changes this plot's traces alone (second maintainer
 * review).
 */
function toggleable(input: AxisInput, indices: readonly number[], pooled: boolean) {
  const { figure } = input
  const reached = (i: number) => {
    const trace = figure.data[i]!, visible = input.visible(i)
    return visible !== false && (visible === 'legendonly' || groupId(trace.legendgroup) !== undefined || listsEntry({ ...trace, visible }))
  }
  if (!indices.some(reached)) return false
  return pooled || showsLegend(figure, i => input.visible(i))
}

/** Lists of decorations, and whether a missing or invalid ref puts one on the first axis (images go to paper). */
const DECORATIONS: ReadonlyArray<readonly [string, boolean]> = [['shapes', true], ['annotations', true], ['selections', true], ['images', false]]

/**
 * Whether a decoration of the figure is placed in data coordinates on `axis` (a domain reference moves no range).
 * Plotly reads a missing or invalid `xref`/`yref` on a shape, annotation or selection as the figure's first axis that
 * a trace uses (as `remap` does), which on an eligible panel is `axis` itself, the panel's only axis of its letter.
 */
function decorated(figure: Figure, axis: string) {
  const layout: Layout = figure.layout ?? {}
  const letter = axis[0]!
  for (const [list, onFirstAxis] of DECORATIONS) {
    const items = layout[list]
    if (!Array.isArray(items)) continue
    for (const item of items) {
      if (!isObj(item)) continue
      const raw = item[`${letter}ref`], parsed = parseAxisRef(raw)
      const valid = raw === 'paper' || (parsed !== null && parsed.axis[0] === letter)
      if (!valid && onFirstAxis) return true
      if (parsed && !parsed.domain && parsed.axis === axis) return true
      for (const arrow of ['axref', 'ayref'] as const) {
        const ref = parseAxisLink(item[arrow], arrow)
        if (ref && !ref.domain && ref.axis === axis) return true
      }
    }
  }
  return false
}

/** A date string read the same way by both Plotly versions: yyyy[-mm[-dd[ hh[:mm[:ss[.s]]]]]], with ' ' or 'T'. */
const DATE = /^(\d{4})(?:-(\d{2})(?:-(\d{2})(?:[ T](\d{2})(?::(\d{2})(?::(\d{2})(?:\.\d+)?)?)?)?)?)?$/
/** Whether a string is such a date with real calendar values (review P1: Plotly ignores an invalid range end). */
function readableDate(s: string): boolean {
  const m = DATE.exec(s)
  if (m === null) return false
  const [y, mo, d, h, mi, se] = [m[1], m[2] ?? '01', m[3] ?? '01', m[4] ?? '00', m[5] ?? '00', m[6] ?? '00'].map(Number) as [number, number, number, number, number, number]
  const t = new Date(Date.UTC(y, mo - 1, d, h, mi, se))
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d && t.getUTCHours() === h && t.getUTCMinutes() === mi && t.getUTCSeconds() === se
}
/**
 * The milliseconds Plotly reads as a date on both bundles (its `ms2DateTimeLocal`): from a day after its first date,
 * -9999-01-01, to a day before its last, 9999-12-31 23:59:59.9999. It ignores a range with a number outside them.
 */
const DAY = 864e5
const FIRST_MS = Date.UTC(-9999, 0, 1) + DAY, LAST_MS = Date.UTC(9999, 11, 31, 23, 59) + 59999.9 - DAY
/**
 * A finite number, or, where the axis may be a date axis (`date`: an explicit or known date type, or identical traces
 * of unknown type), a date string the package can read; anything else proves nothing. There a number must be a date
 * Plotly draws (second maintainer review P1). Plotly reads string ends in the axis's calendar, else the composed
 * figure's. Only Gregorian strings and millisecond endpoints establish an independent fixed date range here.
 */
const endpoint = (v: unknown, date: boolean, gregorian: boolean) => {
  if (typeof v === 'number') return Number.isFinite(v) && (!date || (gregorian && v >= FIRST_MS && v <= LAST_MS))
  return date && gregorian && typeof v === 'string' && readableDate(v)
}
const isGregorian = (calendar: unknown) => calendar === undefined || calendar === 'gregorian'

/**
 * How this axis's scale can be proven equal to another's (spec §6.2, three admissible proofs).
 * - `link`: the axis is in an active, validated recipe link.
 * - `fixed`: an axis of known type with both endpoints fixed (finite numbers, or strings on an explicit date axis)
 *   and no automatic range. A category axis also needs its category order from the source's facts.
 * - `auto`: no fixed range, and every trace on the axis is a simple `scatter` or `scattergl`, with no data-referenced
 *   decoration on the axis, no range breaks, no category axis and no partial autorange. The key is the traces
 *   themselves with their final visibility, so equal keys at equal axis lengths autorange alike. It is declined when
 *   a legend click could change one panel's traces alone, in `compose()`, `composeRecipe()` and the editor alike, so
 *   the figure a recipe rebuilds anywhere collects what the editor drew (second maintainer review).
 * - `none` otherwise: unsure, so the axes keep their own labels.
 */
export function rangeProof(input: AxisInput, options: { pooled?: boolean; calendar?: unknown } = {}): RangeProof {
  if (input.link !== undefined) return { kind: 'link', component: input.link }
  const { figure, axis } = input
  const a = axisOf(figure, axis)
  const type = knownType(a, input.facts)
  const auto = a.autorange
  const range = a.range
  if (Array.isArray(range) && (auto === undefined || auto === false)) {
    if (range.length !== 2) return { kind: 'none' }
    // An axis of unknown type is proven only by identical traces, which Plotly autotypes alike (Task 11): a zoom the
    // editor saves on every member of a collected run of bare figures keeps the run collected.
    const basis = type === undefined ? tracesKey(input, options, auto) : undefined
    if (type === undefined && basis === undefined) return { kind: 'none' }
    if (categorical(type) && input.facts?.categories === undefined) return { kind: 'none' }
    // String ends are dates: on a date axis (explicit, or from the facts), or between identical traces (M3 gate), which
    // Plotly reads alike, as it saves a date zoom as strings.
    const date = type === 'date' || basis !== undefined
    // An axis without its own calendar reads the figure's, which compose takes from one source for all panels
    // (`options.calendar`: a world calendar any panel of the composition sets), else this panel's (second review gate).
    const gregorian = isGregorian(a.calendar ?? options.calendar ?? (figure.layout ?? {}).calendar)
    if (!endpoint(range[0], date, gregorian) || !endpoint(range[1], date, gregorian)) return { kind: 'none' }
    return { kind: 'fixed', range: [range[0] as number | string, range[1] as number | string], ...(basis !== undefined && { basis }) }
  }
  if (auto !== undefined && auto !== true && auto !== 'reversed') return { kind: 'none' }
  if (categorical(type)) return { kind: 'none' }
  const key = tracesKey(input, options, auto)
  return key === undefined ? { kind: 'none' } : { kind: 'auto', key }
}

/**
 * The traces on an axis with their final visibility, as one key, when two equal keys must draw alike (spec §6.2):
 * every trace is a simple `scatter` or `scattergl`, no data-referenced decoration sits on the axis, it has no range
 * breaks, and no trace a legend click could toggle. Undefined otherwise.
 */
function tracesKey(input: AxisInput, options: { pooled?: boolean; calendar?: unknown }, auto: unknown): string | undefined {
  const { figure, axis } = input
  const a = axisOf(figure, axis)
  if (Array.isArray(a.rangebreaks) && a.rangebreaks.length > 0) return undefined
  const indices = tracesOn(figure, axis)
  if (indices.length === 0) return undefined
  if (indices.some(i => !['scatter', 'scattergl'].includes(traceType(figure.data[i]!)))) return undefined
  if (decorated(figure, axis)) return undefined
  if (toggleable(input, indices, options.pooled === true)) return undefined
  // In a composition a data array is written as its contents' number, so equal data gives equal keys without a
  // serialisation of all of it on every compose (final review), and NaN is not taken for null, as JSON would take it
  // (review gate A5). A token starts with a NUL, and `stableJson` escapes a trace's own strings that do, so no value of
  // the trace reads as one (second maintainer review P2). Each trace is written on its own, so the token sees the
  // traces' own arrays and not the key's lists of traces.
  const token = (values: ArrayLike<unknown>) => {
    const id = dataId(values)
    return id === undefined ? undefined : `\u0000data:${id}`
  }
  const traces: string[] = []
  for (const i of indices) {
    const { uid: _u, xaxis: _x, yaxis: _y, ...rest } = figure.data[i]!
    const json = stableJson(rest, token)
    if (json === undefined) return undefined
    traces.push(`${json}\u0001${String(input.visible(i))}`)
  }
  return `${reversed(auto)}\u0002${traces.join('\u0002')}`
}

/** Whether two proofs show the same scale. */
export function sameScale(a: RangeProof, b: RangeProof): boolean {
  if (a.kind === 'fixed' && b.kind === 'fixed') return a.range[0] === b.range[0] && a.range[1] === b.range[1] && a.basis === b.basis
  if (a.kind === 'link' && b.kind === 'link') return a.component === b.component
  if (a.kind === 'auto' && b.kind === 'auto') return a.key === b.key
  return false
}

/**
 * A title's drawing key (spec §6.4): the whole title object, a string read as `{ text }`, so text, font, standoff
 * and every other setting must match. `null` when there is no title text.
 */
export function titleKey(axisObject: unknown): string | null {
  const title = collectableTitle(axisObject)
  return title ? stableJson(title) ?? null : null
}

/** The font a native title inherits. Plotly 2 and 4 differ on legacy titlefont, so leave those titles native. */
export function collectableTitle(axisObject: unknown): Obj | undefined {
  if (!isObj(axisObject) || axisObject.titlefont != null) return undefined
  const raw = axisObject.title
  const title = typeof raw === 'string' ? { text: raw } : isObj(raw) ? raw : undefined
  if (title === undefined || typeof title.text !== 'string' || title.text.trim() === '') return undefined
  const font = isObj(title.font) ? title.font : {}
  if (font.color != null || typeof axisObject.color !== 'string' || axisObject.color === '#444') return title
  return { ...title, font: { ...font, color: axisObject.color } }
}
