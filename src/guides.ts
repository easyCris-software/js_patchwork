import { cachedFor, dataLength, dataValues, decodeTypedArraySpec, dropsForNoData, isNumeric, pieLength } from './data'
import { groupId, legendKey } from './legend'
import { textWidth } from './text'
import type { GuidePosition, Rect, Trace } from './types'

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

/** Whether a scatter's markers are drawn: an explicit `mode`, else Plotly's default by point count (base64 points count too, review P2). */
function drawsMarkers(trace: Trace): boolean {
  if (typeof trace.mode === 'string') return trace.mode.split('+').includes('markers')
  const x = dataLength(trace.x), y = dataLength(trace.y)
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
 * visibility (after a recipe's legend clicks); a hidden or legend-only trace draws no bar. A container that uses
 * a shared colour axis draws none of its own: the axis draws it (guides plan, M4, measured).
 */
export function visibleColourBars(trace: Trace, visible: unknown = trace.visible): BarHost[] {
  if (visible === false || visible === 'legendonly' || dropsForNoData(trace)) return []
  const type = typeof trace.type === 'string' ? trace.type : 'scatter'
  const onAxis = new Set(colourAxisRefs(trace).map(r => r.path))
  const hosts: BarHost[] = []
  if (ON_BY_DEFAULT.has(type) && !onAxis.has('trace')) {
    const coloring = isObj(trace.contours) ? trace.contours.coloring : undefined
    if (trace.showscale !== false && !(CONTOURS.has(type) && coloring === 'none')) hosts.push('')
  }
  if (MARKER_BARS.has(type) && !onAxis.has('marker') && (type !== 'scatter' && type !== 'scattergl' || drawsMarkers(trace)) && containerDraws(trace.marker)) hosts.push('marker')
  if (LINE_BARS.has(type) && !onAxis.has('line') && containerDraws(trace.line)) hosts.push('line')
  return hosts
}

/** A colour-axis id as Plotly reads it: `coloraxis`, `coloraxis2`, …; Plotly ignores `coloraxis1` and anything else. */
export const isColourAxisId = (v: unknown): v is string => typeof v === 'string' && /^coloraxis([2-9]|[1-9]\d+)?$/.test(v)
/** Where a trace refers to a colour axis: the trace (heatmap family), its marker, its marker's line, or its line. */
export type ColourAxisPath = 'trace' | 'marker' | 'marker.line' | 'line'
const hasNumber = (spec: unknown) => {
  const v = decodeTypedArraySpec(spec) ?? spec
  if (!Array.isArray(v) && !(ArrayBuffer.isView(v) && !(v instanceof DataView))) return false
  const items = v as ArrayLike<unknown>
  for (let i = 0; i < items.length; i++) { const x = items[i]; if ((typeof x === 'number' && Number.isFinite(x)) || (typeof x === 'string' && x.trim() !== '' && Number.isFinite(Number(x)))) return true }
  return false
}
/** Plotly's named colour scales; names are case-sensitive. */
const SCALE_NAMES = new Set(['Greys', 'YlGnBu', 'Greens', 'YlOrRd', 'Bluered', 'RdBu', 'Reds', 'Blues', 'Picnic', 'Rainbow', 'Portland', 'Jet', 'Hot', 'Blackbody', 'Earth', 'Electric', 'Viridis', 'Cividis'])
/**
 * Whether Plotly accepts `scale` as a colour scale (T16): one of its named scales, or at least two `[stop, colour]`
 * pairs from 0 to 1 whose stops never decrease. Plotly also checks each colour's text; here a colour is any
 * non-empty string, since there is no colour parser in `src/`.
 */
export function isValidScale(scale: unknown): boolean {
  if (typeof scale === 'string') return SCALE_NAMES.has(scale)
  if (!Array.isArray(scale) || scale.length < 2) return false
  let highest = 0
  for (let i = 0; i < scale.length; i++) {
    const pair = scale[i]
    if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[1] !== 'string' || pair[1] === '') return false
    const stop = Number(pair[0])
    if (!(stop >= highest) || (i === 0 && stop !== 0) || (i === scale.length - 1 && stop !== 1)) return false
    highest = stop
  }
  return true
}
/** Plotly's `hasColorscale`: a container coloured from a scale (an array with a number, a valid scale, a range, a bar). */
const hasColourScale = (container: unknown, colours = 'color') => isObj(container) && (hasNumber(container[colours]) || container.showscale === true ||
  (isNumeric(container.cmin) && isNumeric(container.cmax)) || isValidScale(container.colorscale) || isObj(container.colorbar))
/**
 * The scale a container draws, as an identity part (final review I1), as Plotly's colorscale defaults resolve it:
 * `autocolorscale` when set, else on when a scale is given but invalid, else the type's default (`autoByDefault`:
 * off for a heatmap or contour's own scale and a line's, on for markers and colour axes). An automatic scale is drawn
 * from the data's sign, which the range part of the identity holds, so it is `'auto'`; otherwise the container's own
 * scale, or `fallback` (Plotly's default scale).
 */
const scaleOf = (container: Obj, fallback: string, autoDefault: boolean) => {
  const given = container.colorscale
  // Plotly selects the automatic default before it decodes a scale supplied as JSON text.
  const valid = isValidScale(given)
  const auto = typeof container.autocolorscale === 'boolean' ? container.autocolorscale
    : given !== undefined ? !valid : autoDefault
  if (auto) return 'auto'
  // With automatic selection off, Plotly can decode a stop array or a quoted scale name.
  // Keep the exact text in the key so only identical encodings can share a guide.
  if (typeof given === 'string' && /^\s*(?:\[|")/.test(given)) return given
  return valid ? given : fallback
}
/**
 * Whether Plotly draws an automatic scale when none is set (measured on both bundles): a heatmap, contour or
 * histogram2d's own scale and a parcoords line's are not; histogram2dcontour's own, every marker's, a parcats line's
 * and a colour axis's are.
 */
const autoByDefault = (type: string, host: BarHost) => (host === 'marker' ? true : host === 'line' ? type === 'parcats' : type === 'histogram2dcontour')
/** A bound as Plotly reads it: a number or numeric text (agent B), else undefined. */
const bound = (v: unknown) => (isNumeric(v) ? Number(v) : undefined)
/**
 * The range a colour scale is drawn over, as Plotly works it out (colorscale defaults and calc; reviewer A, measured
 * on both bundles), or undefined when it needs data that cannot be known. The range is fixed when the automatic flag
 * is false, or when it is not a boolean and both bounds are numeric with min < max as given (two texts compare as
 * text, so '2' < '10' is false). A fixed range takes a missing bound from the data; an automatic one is the data's,
 * with its mid.
 */
function colourRange(container: Obj, [min, max, mid, auto]: readonly [string, string, string, string], data: () => [number, number] | undefined) {
  const lo = container[min], hi = container[max]
  const fixed = typeof container[auto] === 'boolean' ? container[auto] === false : isNumeric(lo) && isNumeric(hi) && (lo as number) < (hi as number)
  if (fixed && bound(lo) !== undefined && bound(hi) !== undefined) return [bound(lo), bound(hi)]
  const drawn = data()
  if (drawn === undefined) return undefined
  return fixed ? [bound(lo) ?? drawn[0], bound(hi) ?? drawn[1]] : [drawn[0], drawn[1], bound(container[mid]) ?? null]
}
/** Types whose marker (and its line) can use a colour axis; treemap, sunburst and icicle colour from `marker.colors`. */
const MARKER_AXES = new Set(['scatter', 'scattergl', 'bar', 'histogram']), TREE_AXES = new Set(['treemap', 'sunburst', 'icicle'])

/**
 * The colour axes a trace uses, and where it refers to each (guides plan, M4, measured on both bundles): the heatmap
 * family through `coloraxis` (not a contour coloured `'none'`); drawn markers, a marker's line, a treemap's
 * `marker.colors` or a parcoords/parcats line through their `coloraxis`, when they colour from a scale.
 * Visibility is not considered here; `usedColourAxes` does that.
 */
export function colourAxisRefs(trace: Trace): Array<{ path: ColourAxisPath; id: string }> {
  const type = typeof trace.type === 'string' ? trace.type : 'scatter'
  const refs: Array<{ path: ColourAxisPath; id: string }> = []
  if (ON_BY_DEFAULT.has(type) && isColourAxisId(trace.coloraxis)) {
    const coloring = isObj(trace.contours) ? trace.contours.coloring : undefined
    if (!(CONTOURS.has(type) && coloring === 'none')) refs.push({ path: 'trace', id: trace.coloraxis })
  }
  const marker = isObj(trace.marker) ? trace.marker : undefined
  if (marker && MARKER_AXES.has(type) && (type !== 'scatter' && type !== 'scattergl' || drawsMarkers(trace))) {
    if (isColourAxisId(marker.coloraxis) && hasColourScale(marker)) refs.push({ path: 'marker', id: marker.coloraxis })
    if (isObj(marker.line) && isColourAxisId(marker.line.coloraxis) && hasColourScale(marker.line)) refs.push({ path: 'marker.line', id: marker.line.coloraxis })
  }
  if (marker && TREE_AXES.has(type) && isColourAxisId(marker.coloraxis) && hasColourScale(marker, 'colors')) refs.push({ path: 'marker', id: marker.coloraxis })
  if (LINE_BARS.has(type) && isObj(trace.line) && isColourAxisId(trace.line.coloraxis) && hasColourScale(trace.line)) refs.push({ path: 'line', id: trace.line.coloraxis })
  return refs
}

/** The colour axes a drawn trace uses: none when it is `visible: false` or Plotly drops it; `legendonly` keeps them. */
export function usedColourAxes(trace: Trace, visible: unknown = trace.visible): string[] {
  if (visible === false || dropsForNoData(trace)) return []
  return [...new Set(colourAxisRefs(trace).map(r => r.id))]
}

/** The colour axes whose bar Plotly draws for this figure (in order of first use): used, and not `showscale: false`. */
export function drawnColourAxes(figure: { data: readonly Trace[]; layout?: Obj }, visible?: (index: number, trace: Trace) => unknown): string[] {
  const ids: string[] = []
  figure.data.forEach((trace, index) => {
    for (const id of usedColourAxes(trace, visible ? visible(index, trace) : trace.visible)) if (!ids.includes(id)) ids.push(id)
  })
  const layout = figure.layout ?? {}
  return ids.filter(id => !(isObj(layout[id]) && layout[id].showscale === false))
}

/** The colour data a trace gives an axis through `path`. */
function colourData(trace: Trace, path: ColourAxisPath): unknown {
  const type = typeof trace.type === 'string' ? trace.type : 'scatter'
  const marker = isObj(trace.marker) ? trace.marker : {}
  if (path === 'trace') return trace.z
  if (path === 'marker') return TREE_AXES.has(type) ? marker.colors : marker.color
  if (path === 'marker.line') return isObj(marker.line) ? marker.line.color : undefined
  return isObj(trace.line) ? trace.line.color : undefined
}

/** The colour-bar object of one host, if the source gives one. */
export function barOf(trace: Trace, host: BarHost): Obj | undefined {
  const container = host === '' ? trace : trace[host]
  return isObj(container) && isObj(container.colorbar) ? container.colorbar : undefined
}

/**
 * A copy of a colour bar with its legacy title keys in their current form: a string `title` becomes
 * `title.text`, `titlefont` becomes `title.font` and `titleside` becomes `title.side`. R's ggplotly writes the
 * legacy form, which plotly.js 4 no longer draws. Returns the bar itself when there is nothing to convert.
 */
export function normalizeBar(bar: Obj): Obj {
  if (typeof bar.title !== 'string' && bar.titlefont === undefined && bar.titleside === undefined) return bar
  const title: Obj = isObj(bar.title) ? { ...bar.title } : typeof bar.title === 'string' ? { text: bar.title } : {}
  if (bar.titlefont !== undefined && title.font === undefined) title.font = bar.titlefont
  if (bar.titleside !== undefined && title.side === undefined) title.side = bar.titleside
  const { titlefont: _font, titleside: _side, ...rest } = bar
  return { ...rest, title }
}

/**
 * A dragged guide's place (guides plan, M3): its stored page position, clamped to the page, held in container
 * coordinates while the figure is laid out; compose writes it in paper coordinates once its margins are final.
 */
export function floatAt(at: GuidePosition): Obj {
  const clamp = (v: number) => Math.min(1, Math.max(0, v))
  return { x: clamp(at.x), y: clamp(at.y), xanchor: at.xanchor, yanchor: at.yanchor, xref: 'container', yref: 'container' }
}

/**
 * A dragged colour bar: at its stored place, with its automatic length along its plot (or scope) `panel`: a fraction
 * `len` scales to the panel's span, as a bar alone in its strip; `lenmode: 'pixels'` keeps its length.
 */
export function floatColourBar(bar: Obj, at: GuidePosition, panel: Rect): Obj {
  const span = bar.orientation === 'h' ? panel.x1 - panel.x0 : panel.y1 - panel.y0
  const length = bar.lenmode === 'pixels' ? { len: bar.len, lenmode: 'pixels' } : { len: finite(bar.len, 1) * span, lenmode: 'fraction' }
  return { ...bar, ...floatAt(at), ...length }
}

/** A bar its source placed itself (`x` or `y` given): it is mapped into the panel and floats, taking no strip. */
export const isSourcePositioned = (bar: Obj) => bar.x !== undefined || bar.y !== undefined

/** A panel's plotting area and the strips beside it: `right` for vertical bars, `bottom` for horizontal ones. */
export interface GuideFrame { panel: Rect; right: Rect; bottom: Rect }

const lerp = (a: number, b: number, t: number) => a * (1 - t) + b * t
const finite = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)

/**
 * Places a panel's drawn colour bars, in paper coordinates. Vertical bars stand in the right strip, stacked
 * from the top in equal shares of the strip's height and centred in their share; horizontal bars sit under the
 * panel, side by side across the bottom strip's width. Every frame spans its strips along the panel, except where
 * a legend takes part of one (guides plan, M2). A fraction `len` is scaled to the share; `lenmode: 'pixels'` keeps
 * its length. A bar placed by its source is mapped from the source paper into the panel (Plotly defaults fill a
 * missing coordinate). Inputs are never mutated.
 */
export function placeColourBars(bars: readonly Obj[], frame: GuideFrame): Obj[] {
  const { panel, right, bottom } = frame
  const w = panel.x1 - panel.x0, h = panel.y1 - panel.y0
  const horizontal = (bar: Obj) => bar.orientation === 'h'
  const auto = (bar: Obj) => !isSourcePositioned(bar)
  const nv = bars.filter(b => auto(b) && !horizontal(b)).length, nh = bars.filter(b => auto(b) && horizontal(b)).length
  let kv = 0, kh = 0
  const length = (bar: Obj, span: number, n: number) =>
    bar.lenmode === 'pixels' ? { len: bar.len, lenmode: 'pixels' } : { len: finite(bar.len, 1) * span / n, lenmode: 'fraction' }
  return bars.map(bar => {
    const refs = { xref: 'paper', yref: 'paper' }
    if (!auto(bar)) {
      const x = finite(bar.x, horizontal(bar) ? 0.5 : 1.02), y = finite(bar.y, horizontal(bar) ? 1.02 : 0.5)
      return { ...bar, ...refs, x: panel.x0 + x * w, y: panel.y0 + y * h, ...length(bar, horizontal(bar) ? w : h, 1) }
    }
    if (horizontal(bar)) {
      const k = kh++
      return { ...bar, ...refs, x: lerp(bottom.x0, bottom.x1, (k + 0.5) / nh), xanchor: 'center', y: bottom.y1, yanchor: 'top', ...length(bar, bottom.x1 - bottom.x0, nh) }
    }
    const k = kv++
    return { ...bar, ...refs, x: right.x0, xanchor: 'left', y: lerp(right.y0, right.y1, (nv - k - 0.5) / nv), yanchor: 'middle', ...length(bar, right.y1 - right.y0, nv) }
  })
}

/** Types Plotly lists by default (guides plan, M2: measured on plotly.js 2.35.2 and 4.3.0). */
const LISTED = new Set(['scatter', 'scattergl', 'bar', 'histogram', 'box', 'violin', 'funnel', 'waterfall', 'candlestick', 'ohlc', 'pie', 'funnelarea'])
/** Types Plotly lists only when the trace says `showlegend: true`; otherwise they do not count. */
const LISTED_WHEN_ASKED = new Set(['heatmap', 'contour', 'histogram2d', 'histogram2dcontour'])
/** Whether Plotly lists a trace of this type, given its `showlegend`. */
const typeLists = (type: string, showlegend: unknown) => (LISTED.has(type) ? showlegend !== false : LISTED_WHEN_ASKED.has(type) && showlegend === true)

/**
 * Whether a trace has an entry of its own in the legend it is routed to, when that legend is drawn: its type
 * lists it, it is not `visible: false`, and Plotly does not drop it for lack of data.
 */
export function listsEntry(trace: Trace): boolean {
  if (trace.visible === false || dropsForNoData(trace)) return false
  return typeLists(typeof trace.type === 'string' ? trace.type : 'scatter', trace.showlegend)
}

/** Pie-like types: a shown one counts twice, and its legend lists its slice labels. */
export const PIE_LIKE: ReadonlySet<string> = new Set(['pie', 'funnelarea'])

/**
 * The distinct slice labels Plotly draws for a pie or funnel area, in order (K5), as its pie calc does: over the
 * first `pieLength` items, a value that is not a number is skipped; labels come from `labels` (an empty one is its
 * index), else `label0 + i * dlabel`; duplicate labels add up, and a label whose total is below zero is not drawn.
 */
export function pieSlices(trace: Trace): string[] {
  if (dropsForNoData(trace)) return []
  const len = pieLength(trace)
  const values = dataLength(trace.values) === undefined ? undefined : dataValues(trace.values)
  const labels = dataLength(trace.labels) === undefined ? undefined : dataValues(trace.labels)
  const number = (value: unknown, fallback: number) => (typeof value === 'number' && Number.isFinite(value) ? value : fallback)
  const label0 = number(trace.label0, 0), dlabel = number(trace.dlabel, 1)
  const totals = new Map<string, number>()
  for (let i = 0; i < len; i++) {
    let v = 1
    if (values !== undefined) {
      if (!isNumeric(values[i])) continue
      v = Number(values[i])
    }
    const raw = labels !== undefined ? labels[i] : values !== undefined ? label0 + i * dlabel : undefined
    const label = raw === undefined || raw === '' ? String(i) : String(raw)
    totals.set(label, (totals.get(label) ?? 0) + v)
  }
  return [...totals].filter(([, total]) => total >= 0).map(([label]) => label)
}

/** What a figure's legend would list, and Plotly's count toward showing it. */
export interface LegendEntries {
  /** The entries' texts: shown traces' names (`trace <i>` when unnamed), each pie's distinct labels, listed shapes' names. */
  texts: string[]
  /** Plotly's count toward its two-entry threshold. */
  counted: number
  /** Whether any trace or shape is actually shown in the legend. */
  listed: boolean
  /** Per text, what makes it the same entry as another (collected entries and pie labels merge), or null. */
  keys: Array<string | null>
  /** Per text, the source's legend group, or null. */
  groups: Array<string | null>
  /** Per text, its legend group title (`legendgrouptitle` with text), or null. */
  titles: Array<GroupTitle | null>
}

/** A legend group's heading: its text, and its own font size when it sets one. */
export interface GroupTitle { text: string; size?: number }
/** An item's `legendgrouptitle`, when it has text. */
const groupTitleOf = (item: Obj): GroupTitle | null => {
  const heading = item.legendgrouptitle
  if (!isObj(heading) || typeof heading.text !== 'string' || heading.text === '') return null
  const size = isObj(heading.font) ? heading.font.size : undefined
  return typeof size === 'number' && Number.isFinite(size) ? { text: heading.text, size } : { text: heading.text }
}

/**
 * Plotly's legend counting for one figure drawn alone, ported exactly as measured (guides plan, M2). A trace that
 * is not `visible: false` counts 1 when its type is listed by default, whatever its `showlegend`; a type listed
 * only when asked counts 1 with `showlegend: true`. A shown pie-like trace, or one saying `showlegend: true`, counts
 * 1 more. A shape with `showlegend: true` that is not `visible: false` counts 2. `visible` is the final visibility
 * (a recipe's legend clicks); `legendonly` counts. A trace Plotly drops for lack of data neither counts nor lists
 * (M2 review L2). A pie lists as many labels as it has values.
 */
export function legendEntries(figure: { data: readonly Trace[]; layout?: Obj }, visible?: (index: number, trace: Trace) => unknown): LegendEntries {
  const texts: string[] = [], keys: Array<string | null> = [], groups: Array<string | null> = [], titles: Array<GroupTitle | null> = []
  let counted = 0, listed = false
  figure.data.forEach((trace, index) => {
    const final = visible ? visible(index, trace) : trace.visible
    if (final === false || dropsForNoData(trace)) return
    const type = typeof trace.type === 'string' ? trace.type : 'scatter'
    const shown = typeLists(type, trace.showlegend)
    if (LISTED.has(type) || shown) counted++
    if (!shown) return
    listed = true
    if (PIE_LIKE.has(type) || trace.showlegend === true) counted++
    if (!PIE_LIKE.has(type)) {
      texts.push(typeof trace.name === 'string' || typeof trace.name === 'number' ? String(trace.name) : `trace ${index}`)
      keys.push(legendKey(trace, final))
      groups.push(groupId(trace.legendgroup) ?? null)
      titles.push(groupTitleOf(trace))
      return
    }
    for (const label of pieSlices(trace)) { texts.push(label); keys.push(`pie:${label}`); groups.push(groupId(trace.legendgroup) ?? null); titles.push(groupTitleOf(trace)) }
  })
  const shapes = Array.isArray(figure.layout?.shapes) ? figure.layout.shapes : []
  for (const shape of shapes) {
    if (!isObj(shape) || shape.showlegend !== true || shape.visible === false) continue
    counted += 2
    listed = true
    texts.push(typeof shape.name === 'string' ? shape.name : 'shape')
    keys.push(null)
    groups.push(groupId(shape.legendgroup) ?? null)
    titles.push(groupTitleOf(shape))
  }
  return { texts, counted, listed, keys, groups, titles }
}

/**
 * Whether Plotly shows a legend for this figure drawn alone: not with `legend.visible: false`, never with nothing
 * listed, and otherwise `layout.showlegend` when it is set, else two or more counted entries.
 */
export function showsLegend(figure: { data: readonly Trace[]; layout?: Obj }, visible?: (index: number, trace: Trace) => unknown): boolean {
  const layout = figure.layout ?? {}
  if (isObj(layout.legend) && layout.legend.visible === false) return false
  const entries = legendEntries(figure, visible)
  if (!entries.listed) return false
  return typeof layout.showlegend === 'boolean' ? layout.showlegend : entries.counted > 1
}

/** The gap, in px, between a guide strip's edge and a legend, and between a legend and the bars below it. */
export const LEGEND_GAP = 10

/**
 * A legend's drawn box, in px, estimated from Plotly's drawn boxes (guides plan, M2: measured on both bundles).
 * An entry row is `max(19, 1.5 × font)` tall (font: `style.font.size`, 12 by default), and the box is 10 px plus
 * its rows, plus one row for a title. An entry is `46` px plus its text wide, a title `12` px plus its text, each
 * text measured from per-character advance widths (`textWidth`, T1). A horizontal legend
 * (`orientation: 'h'`) lays its entries side by side, after a title, in rows no wider than `maxWidth`.
 *
 * `groups` (aligned with `texts`) gives each entry's legend group in the drawn figure, or null. When any entry
 * has one, Plotly draws the legend grouped (M2 gate, measured on both bundles): every group, and every entry
 * without one, is a block; a vertical legend adds `tracegroupgap` (10 px by default) between blocks, and a
 * horizontal one lays the blocks side by side, each block's entries stacked.
 *
 * `titles` (aligned with `texts`) gives each entry's legend group title, or null (M2 review L1, measured on both
 * bundles). A block with a title on any member, or an entry with one outside any group, gets a heading row of
 * `max(16, 1.3 × size) + 3` px, `18` px plus its text wide, at the title's own size, else
 * `style.grouptitlefont.size`, else Plotly's `round(1.1 × font)`. A vertical legend stacks the headings; a
 * horizontal one puts each block's heading above its entries, or a lone entry's heading beside it as an item of
 * its own. Plotly rounds the box up, and so does this estimate when it holds headings.
 */
export function legendSize(
  texts: readonly string[], style: Obj, maxWidth: number, groups: ReadonlyArray<string | null> = [], titles: ReadonlyArray<GroupTitle | null> = [],
): { width: number; height: number } {
  const font = fontSize(style.font, 12)
  const title = isObj(style.title) ? style.title : typeof style.title === 'string' ? { text: style.title } : {}
  const titleText = typeof title.text === 'string' ? title.text : ''
  const titleSize = fontSize(title.font, font)
  const row = Math.max(19, 1.5 * font)
  const titleWidth = titleText === '' ? 0 : 12 + textWidth(titleText, titleSize)
  const entry = (text: string) => 46 + textWidth(text, font)
  const titleRow = titleText === '' ? 0 : Math.max(19, 1.5 * titleSize)
  const headingSize = (heading: GroupTitle) => heading.size ?? fontSize(style.grouptitlefont, Math.round(1.1 * font))
  const headingRow = (heading: GroupTitle | null | undefined) => (heading ? Math.max(16, 1.3 * headingSize(heading)) + 3 : 0)
  const headingWidth = (heading: GroupTitle | null | undefined) => (heading ? 18 + textWidth(heading.text, headingSize(heading)) : 0)
  const headed = titles.some(t => t)
  const done = (box: { width: number; height: number }) => (headed ? { width: box.width, height: Math.ceil(box.height - 1e-9) } : box)
  if (groups.some(g => g !== null && g !== undefined)) {
    const blocks: Array<{ texts: string[]; title: GroupTitle | null }> = [], byGroup = new Map<string, { texts: string[]; title: GroupTitle | null }>()
    texts.forEach((text, k) => {
      const group = groups[k], heading = titles[k] ?? null
      if (group === null || group === undefined) { blocks.push({ texts: [text], title: heading }); return }
      const block = byGroup.get(group)
      if (block) { block.texts.push(text); block.title ??= heading } else { const fresh = { texts: [text], title: heading }; byGroup.set(group, fresh); blocks.push(fresh) }
    })
    const blockWidth = (block: { texts: string[]; title: GroupTitle | null }) => Math.max(headingWidth(block.title), ...block.texts.map(entry))
    if (style.orientation !== 'h') {
      const gap = finite(style.tracegroupgap, 10)
      const widest = blocks.reduce((most, block) => Math.max(most, blockWidth(block)), 46)
      const headings = blocks.reduce((sum, block) => sum + headingRow(block.title), 0)
      return done({ width: Math.max(widest, titleWidth), height: 10 + texts.length * row + gap * (blocks.length - 1) + titleRow + headings })
    }
    let height = 0, lineWidth = titleWidth, lineHeight = 0, widest = 0
    for (const block of blocks) {
      const w = blockWidth(block), h = headingRow(block.title) + block.texts.length * row
      if (lineWidth > 0 && lineWidth + w > maxWidth) { widest = Math.max(widest, lineWidth); height += lineHeight; lineWidth = 0; lineHeight = 0 }
      lineWidth += w; lineHeight = Math.max(lineHeight, h)
    }
    return done({ width: Math.max(widest, lineWidth), height: 10 + height + Math.max(lineHeight, titleRow) })
  }
  if (style.orientation === 'h') {
    const base = Math.max(row, titleText === '' ? 0 : Math.max(19, 1.5 * titleSize))
    let height = 0, line = titleWidth, lineHeight = base, widest = 0
    const place = (w: number, h: number) => {
      if (line > 0 && line + w > maxWidth) { widest = Math.max(widest, line); height += lineHeight; line = 0; lineHeight = base }
      line += w; lineHeight = Math.max(lineHeight, h)
    }
    texts.forEach((text, k) => {
      const heading = titles[k]
      if (heading) place(headingWidth(heading), headingRow(heading))
      place(entry(text), row)
    })
    return done({ width: Math.max(widest, line), height: 10 + height + lineHeight })
  }
  const widest = texts.reduce((most, text, k) => Math.max(most, entry(text), headingWidth(titles[k])), 46)
  const headings = titles.reduce((sum, heading) => sum + headingRow(heading), 0)
  return done({ width: Math.max(widest, titleWidth), height: 10 + texts.length * row + titleRow + headings })
}

/**
 * Places a legend in its guide strip, in paper coordinates, following R's measured placement (guides plan, M2).
 * A vertical legend starts `LEGEND_GAP` px into the right strip: alone, it is centred on the panel; with bars
 * below it (`barsBelow`), it sits at the panel's top and the bars share the strip below it after a gap. A
 * horizontal legend is centred under the panel, at the top of the bottom strip, with horizontal bars below it.
 * Returns the legend's place, the frame left for the bars, and whether it is crowded: taller than the panel, or
 * leaving the bars less than a quarter of it (then it is anchored at the top and the bars keep a quarter).
 */
export function placeLegend(
  size: { width: number; height: number }, frame: GuideFrame, plot: { width: number; height: number }, horizontal: boolean, barsBelow: boolean,
): { legend: Obj; bars: GuideFrame; crowded: boolean } {
  const { panel, right, bottom } = frame
  const gx = LEGEND_GAP / plot.width, gy = LEGEND_GAP / plot.height, h = size.height / plot.height
  // Each legend is capped at its strip's height (T2): plotly.js 3.1 and later scroll a taller one instead of moving
  // the margins; 2.35.2 has no `maxheight` and ignores it.
  const refs = (strip: number) => ({ xref: 'paper', yref: 'paper', maxheight: Math.max(2, strip * plot.height) })
  if (horizontal) {
    const top = bottom.y1 - gy
    return {
      legend: { ...refs(top - bottom.y0), x: (panel.x0 + panel.x1) / 2, xanchor: 'center', y: top, yanchor: 'top' },
      bars: { ...frame, bottom: { ...bottom, y1: top - h - gy } },
      crowded: false,
    }
  }
  const x = right.x0 + gx, span = panel.y1 - panel.y0
  if (!barsBelow) {
    if (h <= span) return { legend: { ...refs(span), x, xanchor: 'left', y: (panel.y0 + panel.y1) / 2, yanchor: 'middle' }, bars: frame, crowded: false }
    return { legend: { ...refs(span), x, xanchor: 'left', y: panel.y1, yanchor: 'top' }, bars: frame, crowded: true }
  }
  const below = right.y1 - h - gy, least = right.y0 + 0.25 * span
  return {
    legend: { ...refs(span), x, xanchor: 'left', y: panel.y1, yanchor: 'top' },
    bars: { ...frame, right: { ...right, y1: Math.max(below, least) } },
    crowded: below < least,
  }
}

/**
 * The [min, max] of a value's finite numbers (nested and typed arrays included; nulls are gaps), in one pass
 * without copying or spreading (data can hold millions of values), or undefined when any entry is not a finite
 * number or there are none.
 */
function extent(spec: unknown): [number, number] | undefined {
  return typeof spec === 'object' && spec !== null ? cachedFor('extent', spec, () => extentOf(spec)) : extentOf(spec)
}
function extentOf(spec: unknown): [number, number] | undefined {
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
    return v === null
  }
  return visit(value) && min <= max ? [min, max] : undefined
}
const TICK_KEYS = ['tickmode', 'tickvals', 'ticktext', 'tickformat', 'tickprefix', 'ticksuffix', 'nticks', 'dtick', 'tick0', 'exponentformat', 'showticklabels', 'tickangle']
/** A bar's own styling that changes how it looks (M1 gate, reviewer A8). */
const STYLE_KEYS = ['tickfont', 'ticklen', 'tickwidth', 'tickcolor', 'ticks', 'ticklabelposition', 'xpad', 'ypad', 'outlinewidth', 'outlinecolor', 'bgcolor', 'bordercolor', 'borderwidth']
/** How a bar is drawn: contour bars are banded by their levels and lines; the others are gradients (M1 gate, reviewer A3). */
function drawing(trace: Trace, host: BarHost): unknown {
  const type = typeof trace.type === 'string' ? trace.type : 'scatter'
  if (host !== '' || !CONTOURS.has(type)) return 'gradient'
  return ['contour', trace.contours ?? null, trace.ncontours ?? null, trace.autocontour ?? null, trace.line ?? null]
}

/**
 * What a bar draws, as a comparable key, or undefined when that cannot be established (then the bar is unique
 * and never merged). Two bars collect only when they would draw the same guide, in the spirit of patchwork's
 * `all.equal` on guide grobs: orientation, size, the effective colour scale (with `reversescale`), the range
 * Plotly draws (`colourRange`), the tick specification and the title. Every other
 * setting of the bar except its place (`labelalias`, `tickformatstops`, any key added later) must match too,
 * whatever its key order (M2 review F2). A histogram2d's automatic range comes from its bins, not its data, so it
 * is never established (M2 review F1).
 */
export function barIdentity(trace: Trace, host: BarHost): string | undefined {
  const container = host === '' ? trace : trace[host]
  if (!isObj(container)) return undefined
  const bar = normalizeBar(barOf(trace, host) ?? {})
  const type = typeof trace.type === 'string' ? trace.type : 'scatter'
  const range = colourRange(container, host === '' ? ['zmin', 'zmax', 'zmid', 'zauto'] : ['cmin', 'cmax', 'cmid', 'cauto'],
    () => (host === '' && BINNED.has(type) ? undefined : extent(host === '' ? trace.z : container.color ?? container.colors)))
  if (range === undefined) return undefined
  const title = isObj(bar.title) ? bar.title : {}
  return stableJson([drawing(trace, host), scaleOf(container, `default:${type}:${host}`, autoByDefault(type, host)), container.reversescale === true, range, barParts(bar, title)])
}

/** A normalized bar's own settings, as identity parts: its size, ticks, style, title and every other key but its place. */
function barParts(bar: Obj, title: Obj) {
  const rest = Object.keys(bar).filter(k => !IDENTITY_KEYS.has(k)).sort().map(k => [k, bar[k]])
  return [bar.orientation ?? 'v', bar.len ?? 1, bar.lenmode ?? 'fraction', bar.thickness ?? 30, bar.thicknessmode ?? 'pixels',
    TICK_KEYS.map(k => (k === 'tick0' ? tickOrigin(bar.tick0) : bar[k] ?? null)), STYLE_KEYS.map(k => bar[k] ?? null), title.text ?? null, title.font ?? null, title.side ?? null, rest]
}
/** A colour bar's `tick0` as Plotly draws it (K10): a number is kept, anything else set is 0. */
const tickOrigin = (tick0: unknown) => (tick0 === undefined || tick0 === null ? null : isNumeric(tick0) ? Number(tick0) : 0)

/**
 * What a colour axis's bar draws, as a comparable key, or undefined when that cannot be established (guides plan,
 * M4): its scale (with `reversescale`), its range (`colourRange`, where an automatic range is its traces' common
 * colour data range; a histogram2d's automatic range comes from its bins and is never known), how its traces draw,
 * and every setting of its bar except its place.
 *
 * Plotly draws an automatic axis's range from its visible traces, so a merged axis's range follows the union of both
 * axes' visible traces, through every state a legend click can reach. It equals each axis's own range in every such
 * state only when every trace that can be drawn has the same range on its own (review P1: a legend-only trace reaching
 * 100 beside a visible [0, 1] would otherwise recolour the visible points). So the range is known only when all of
 * them agree: legend-only traces count (a click shows them), and traces Plotly drops or never draws do not.
 */
export function colourAxisIdentity(axis: Obj, traces: readonly Trace[], id: string): string | undefined {
  const kinds = new Set<string>()
  for (const trace of traces) for (const ref of colourAxisRefs(trace)) if (ref.id === id) kinds.add(JSON.stringify(drawing(trace, ref.path === 'trace' ? '' : 'marker')))
  const range = colourRange(axis, ['cmin', 'cmax', 'cmid', 'cauto'], () => sharedExtent(traces, id))
  if (range === undefined) return undefined
  const bar = normalizeBar(isObj(axis.colorbar) ? axis.colorbar : {})
  return stableJson(['coloraxis', [...kinds].sort(), scaleOf(axis, 'default', true), axis.reversescale === true, range, barParts(bar, titleOf(bar))])
}

/**
 * The colour data range every trace that can be drawn on axis `id` has on its own, or undefined when they differ or
 * one cannot be known (see `colourAxisIdentity`).
 */
function sharedExtent(traces: readonly Trace[], id: string): [number, number] | undefined {
  let common: [number, number] | undefined
  for (const trace of traces) {
    if (trace.visible === false || dropsForNoData(trace)) continue
    let own: [number, number] | undefined
    for (const ref of colourAxisRefs(trace)) {
      if (ref.id !== id) continue
      if (ref.path === 'trace' && BINNED.has(typeof trace.type === 'string' ? trace.type : 'scatter')) return undefined
      const data = extent(colourData(trace, ref.path))
      if (data === undefined) return undefined
      own = own === undefined ? data : [Math.min(own[0], data[0]), Math.max(own[1], data[1])]
    }
    if (own === undefined) continue
    if (common !== undefined && (common[0] !== own[0] || common[1] !== own[1])) return undefined
    common = own
  }
  return common
}

/** Types whose colour range is computed from their bins. */
const BINNED = new Set(['histogram2d', 'histogram2dcontour'])
/** A bar's keys its identity reads above, and its place, which compose sets. */
const IDENTITY_KEYS = new Set(['orientation', 'len', 'lenmode', 'thickness', 'thicknessmode', ...TICK_KEYS, ...STYLE_KEYS, 'title', 'x', 'y', 'xref', 'yref', 'xanchor', 'yanchor'])
/**
 * JSON with every object's keys sorted, so two settings that differ only in key order compare equal; undefined when a
 * value is an object JSON would flatten (a Date, a Map, a class instance), so its bar is unique and never merges (K10).
 * `token` may give a short string standing for an array's contents, written in its place (final review). A token
 * starts with a NUL. `exact` (always on with a token) writes values as Plotly tells them apart: NaN and the infinities
 * as text of their own, not the null JSON writes, and a string that starts with a NUL with a second one in front, so
 * no string reads as a token or as such a number (second maintainer review P2, second review gate).
 */
export function stableJson(value: unknown, token?: (values: ArrayLike<unknown>) => string | undefined, exact = token !== undefined): string | undefined {
  let flattened = false
  const sorted = (v: unknown): unknown => {
    if (exact && typeof v === 'string' && v.startsWith('\u0000')) return `\u0000${v}`
    if (exact && typeof v === 'number' && !Number.isFinite(v)) return `\u0000${v}`
    const array = Array.isArray(v) || (ArrayBuffer.isView(v) && !(v instanceof DataView))
    const stands = array && token !== undefined ? token(v as ArrayLike<unknown>) : undefined
    if (stands !== undefined) return stands
    if (Array.isArray(v)) return v.map(sorted)
    if (ArrayBuffer.isView(v) && !(v instanceof DataView)) return Array.from(v as unknown as ArrayLike<number>, n => sorted(n))
    if (typeof v !== 'object' || v === null) return v
    const proto = Object.getPrototypeOf(v)
    if (proto !== Object.prototype && proto !== null) { flattened = true; return null }
    return Object.fromEntries(Object.keys(v).sort().map(k => [k, sorted((v as Obj)[k])]))
  }
  const json = JSON.stringify(sorted(value))
  return flattened ? undefined : json
}

const fontSize = (font: unknown, fallback: number) => finite(isObj(font) ? font.size : undefined, fallback)
const titleOf = (bar: Obj) => (isObj(bar.title) ? bar.title : {})

/** Trace types placed by `domain`: they draw no cartesian axes. */
const DOMAIN_TYPES = new Set(['pie', 'sunburst', 'treemap', 'icicle', 'funnelarea', 'sankey', 'parcoords', 'parcats', 'table', 'indicator'])

/**
 * The room, in px, that a panel's own axis labels take outside its plotting area where a colour-bar strip
 * would start (M1 gate, reviewers A2 and B4): below it, its bottom x axes; right of it, any y axis drawn on the
 * right. Each takes its tick length (5 px by default), its tick labels (a line of 1.5 em for x, four characters
 * at 0.6 em for y, at the tick font, 12 px by default), its title when it has one (1.4 em at the title font,
 * 14 px by default, plus 4 px) and 6 px of padding. Domain-only panels have no axes.
 */
export function axisRoom(figure: { data: readonly Trace[]; layout?: Obj }): { right: number; bottom: number } {
  if (!figure.data.some(t => !DOMAIN_TYPES.has(typeof t.type === 'string' ? t.type : 'scatter'))) return { right: 0, bottom: 0 }
  const layout = figure.layout ?? {}
  const axes = (letter: 'x' | 'y') => Object.entries(layout).filter(([key, v]) => new RegExp(`^${letter}axis\\d*$`).test(key) && isObj(v)).map(([, v]) => v as Obj)
  const room = (axis: Obj, letter: 'x' | 'y') => {
    if (axis.visible === false) return 0
    const tick = fontSize(axis.tickfont, 12)
    const title = isObj(axis.title) ? axis.title : typeof axis.title === 'string' ? { text: axis.title } : {}
    const labels = axis.showticklabels === false ? 0 : letter === 'x' ? 1.5 * tick : 0.6 * tick * 4
    const named = typeof title.text === 'string' && title.text !== '' ? 1.4 * fontSize(title.font, 14) + 4 : 0
    return finite(axis.ticklen, 5) + labels + named + 6
  }
  const xs = axes('x')
  const bottom = xs.length === 0 ? room({}, 'x') : Math.max(0, ...xs.filter(a => a.side !== 'top').map(a => room(a, 'x')))
  const right = Math.max(0, ...axes('y').filter(a => a.side === 'right').map(a => room(a, 'y')))
  return { right, bottom }
}

/**
 * The strip, in px, that a panel's bars of one orientation need beside its plotting area. A vertical bar
 * takes its thickness (px, or a fraction of the plot-area width), its padding on both sides (`xpad`, 10 by
 * default) and room for its labels: the widest of four tick characters, its title and its longest `ticktext`,
 * at 0.6 em per character (tick font 12 px, title font 14 px by default). A horizontal bar takes its thickness,
 * both `ypad`s, a tick-label line and, with a title, a title line. Bars in one strip need the widest of them.
 */
export function guideStrip(bars: readonly Obj[], orientation: 'v' | 'h', plot: { width: number; height: number }): number {
  return bars.reduce((widest, raw) => {
    const bar = normalizeBar(raw)
    const tick = fontSize(bar.tickfont, 12), titleSize = fontSize(titleOf(bar).font, 14)
    const text = titleOf(bar).text
    const thickness = finite(bar.thickness, 30) * (bar.thicknessmode === 'fraction' ? (orientation === 'v' ? plot.width : plot.height) : 1)
    if (orientation === 'h') {
      // A horizontal bar's title takes height only above or below it; Plotly's default side, 'right', takes length (T3).
      const side = titleOf(bar).side
      const titled = typeof text === 'string' && text !== '' && (side === 'top' || side === 'bottom')
      return Math.max(widest, thickness + 2 * finite(bar.ypad, 10) + 1.5 * tick + (titled ? 1.4 * titleSize : 0))
    }
    const longestTick = Array.isArray(bar.ticktext) ? Math.max(0, ...bar.ticktext.map(t => String(t).length)) : 0
    const labels = Math.max(0.6 * tick * 4, 0.6 * titleSize * (typeof text === 'string' ? text.length : 0), 0.6 * tick * longestTick)
    return Math.max(widest, thickness + 2 * finite(bar.xpad, 10) + labels)
  }, 0)
}
