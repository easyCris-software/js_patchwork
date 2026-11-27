import { AxisAllocator, axisIdFromKey, keyFromAxisId, parseAxisLink, parseAxisRef } from './axes'
import { ComposeError, type ComposeErrorCode } from './errors'
import {
  barOf, colourAxisRefs, drawnColourAxes, floatColourBar, normalizeBar, placeColourBars, visibleColourBars, type BarHost, type GuideFrame,
} from './guides'
import { groupId } from './legend'
import type { AnnotationOwner, ComposeWarning, Figure, GuidePosition, Layout, Rect, Trace } from './types'

/** Trace types drawn on x/y axes that v0.1 can place in a cell. */
export const CARTESIAN_TRACE_TYPES: readonly string[] = [
  'scatter', 'scattergl', 'bar', 'histogram', 'histogram2d', 'histogram2dcontour', 'heatmap', 'contour',
  'box', 'violin', 'funnel', 'waterfall', 'candlestick', 'ohlc', 'image',
]
/** Trace types positioned by `trace.domain` in paper space. */
export const DOMAIN_TRACE_TYPES: readonly string[] = [
  'pie', 'sunburst', 'treemap', 'icicle', 'funnelarea', 'sankey', 'parcoords', 'parcats', 'table', 'indicator',
]

export interface RemappedPanel {
  id: string
  traces: Trace[]
  axisLayout: Layout
  annotations: Layout[]
  /** Index-aligned with `annotations`. */
  annotationOwners: AnnotationOwner[]
  shapes: Layout[]
  /** Rendered shape offset to original index when invalid source entries were skipped. */
  shapeSourceIndices?: number[]
  images: Layout[]
  selections: Layout[]
  axes: { x: string[]; y: string[] }
  /** Source axis id to output axis id. */
  axisMap: Record<string, string>
  /** The panel's shared colour axes by output id, their bars placed (guides plan, M4). */
  colourAxes: Record<string, Layout>
  /** Source colour-axis id to output id. */
  colorAxes: Record<string, string>
  /** The colour-bar objects this panel floated at a dragged place (K11): only these are converted to paper coordinates. */
  floated: Set<object>
  title?: string
  titleFont?: Layout
  meta?: unknown
  warnings: ComposeWarning[]
}

type Letter = 'x' | 'y'
type Obj = Record<string, unknown>
const isObj = (value: unknown): value is Obj => typeof value === 'object' && value !== null && !Array.isArray(value)
const list = (value: unknown): Obj[] => (Array.isArray(value) ? value.filter(isObj) : [])
/** Dense lists have identity ownership. Preserve raw indexes across holes or invalid decorations. */
function sourceIndices(value: unknown, placedCount: number): number[] | undefined {
  if (!Array.isArray(value) || value.length === placedCount) return undefined
  const indices: number[] = []
  value.forEach((item, index) => { if (isObj(item)) indices.push(index) })
  return indices
}

export function isAutoAnchor(letter: 'x' | 'y', anchor: unknown): boolean {
  return letter === 'x'
    ? anchor !== 'left' && anchor !== 'center' && anchor !== 'right'
    : anchor !== 'top' && anchor !== 'middle' && anchor !== 'bottom'
}

const nonEmpty = (value: unknown) => Array.isArray(value) && value.length > 0
const isPath = (item: Obj) => item.type === 'path' || (item.type === undefined && typeof item.path === 'string' && item.path.length > 0)
/** Plotly accepts finite numeric strings, but an empty string is not a coordinate. */
function coordinate(value: unknown): number | undefined {
  if (typeof value !== 'number' && !(typeof value === 'string' && value.trim() !== '')) return undefined
  const n = Number(value)
  return Number.isFinite(n) ? n : undefined
}
/**
 * Plotly anchors an auto (or unset) paper annotation without an arrow by the third of the page it sits in:
 * left below 1/3, right above 2/3, else centre (measured from the top for y). Moved into a cell its paper
 * position changes, so `placed` gets the side Plotly picks at the annotation's own position in `source`.
 */
function pinAutoAnchors(source: Obj, placed: Obj): Obj {
  if (source.showarrow !== false) return placed
  const out = { ...placed }
  if (source.xref === 'paper' && isAutoAnchor('x', source.xanchor)) {
    const x = coordinate(source.x) ?? 0.5
    out.xanchor = x < 1 / 3 ? 'left' : x > 2 / 3 ? 'right' : 'center'
  }
  if (source.yref === 'paper' && isAutoAnchor('y', source.yanchor)) {
    const fromTop = 1 - (coordinate(source.y) ?? 0.5)
    out.yanchor = fromTop < 1 / 3 ? 'top' : fromTop > 2 / 3 ? 'bottom' : 'middle'
  }
  return out
}
const axisNumber = (id: string) => (id.length === 1 ? 1 : Number(id.slice(1)))
const byNumber = (a: string, b: string) => axisNumber(a) - axisNumber(b)
const traceType = (trace: Trace) => trace.type ?? 'scatter'
/** A trace's axis on `letter`; Plotly reads a missing or invalid value as the first axis. */
const traceAxis = (value: unknown, letter: Letter) => {
  const parsed = parseAxisRef(value)
  return parsed && !parsed.domain && parsed.axis[0] === letter ? parsed.axis : letter
}
/** Histogram binning links traces across subplots, so bin groups are kept inside their panel. */
const BIN_GROUP_KEYS = ['bingroup', 'xbingroup', 'ybingroup']

/** Every source axis (traces, layout definitions, axis links, decorations), sorted, plus what remapping needs. */
function discover(figure: Figure) {
  const layout: Obj = figure.layout ?? {}
  const ids: Record<Letter, Set<string>> = { x: new Set(), y: new Set() }
  const add = (ref: unknown) => {
    const parsed = parseAxisRef(ref)
    if (parsed) ids[parsed.axis[0] as Letter].add(parsed.axis)
  }
  const sourceKey = new Map<string, string>()
  const traceAxes: Record<Letter, Set<string>> = { x: new Set(), y: new Set() }
  for (const trace of figure.data) {
    if (!CARTESIAN_TRACE_TYPES.includes(traceType(trace))) continue
    for (const letter of ['x', 'y'] as const) {
      const id = traceAxis(trace[`${letter}axis`], letter)
      ids[letter].add(id); traceAxes[letter].add(id)
    }
  }
  for (const [key, value] of Object.entries(layout)) {
    const id = axisIdFromKey(key)
    if (!id) continue
    sourceKey.set(id, key); add(id)
    if (isObj(value)) {
      for (const ref of ['anchor', 'overlaying']) add(value[ref])
      // Plotly checks links strictly: a zero-padded one names no axis (`parseAxisLink`).
      for (const link of ['matches', 'scaleanchor'] as const) if (parseAxisLink(value[link], link)) add(value[link])
    }
  }
  const annotations = list(layout.annotations), shapes = list(layout.shapes)
  const images = list(layout.images), selections = list(layout.selections)
  const decorations = [...annotations, ...shapes, ...images, ...selections]
  for (const item of decorations) {
    for (const k of ['xref', 'yref']) add(item[k])
    for (const k of ['axref', 'ayref'] as const) if (parseAxisLink(item[k], k)) add(item[k])
  }
  if (figure.data.length === 0 && ids.x.size === 0 && ids.y.size === 0) { ids.x.add('x'); ids.y.add('y') }
  if (ids.x.size > 0 && ids.y.size === 0) ids.y.add('y')
  if (ids.y.size > 0 && ids.x.size === 0) ids.x.add('x')
  const sorted: Record<Letter, string[]> = { x: [...ids.x].sort(byNumber), y: [...ids.y].sort(byNumber) }
  return { sorted, sourceKey, traceAxes, annotations, shapes, images, selections, decorations }
}

/** The sorted source axis ids of `figure`, as `remapPanel` allocates them. */
export function discoverAxes(figure: Figure): { x: string[]; y: string[] } {
  const { sorted } = discover(figure)
  return { x: sorted.x, y: sorted.y }
}

/**
 * Moves one panel's figure into `rect`: fresh axis ids from `alloc`, domains
 * and paper-space decorations mapped into the cell, references rewritten.
 * Nothing in `figure` is mutated; data arrays are shared.
 */
export function remapPanel(
  figure: Figure, rect: Rect, alloc: AxisAllocator, panelId: string, frame?: GuideFrame,
  /** A trace's final visibility (after a recipe's legend clicks), which decides whether its bar draws. */
  visible?: (index: number, trace: Trace) => unknown,
  /** Dragged colour bars by source trace index (guides plan, M3): they float at their stored place, out of the strip's stack. */
  floating?: ReadonlyMap<number, { at: GuidePosition }>,
  /** Dragged shared colour-axis bars by source axis id (guides plan, M4), floating the same way. */
  floatingAxes?: ReadonlyMap<string, { at: GuidePosition }>,
): RemappedPanel {
  const layout: Obj = figure.layout ?? {}
  const fail = (code: ComposeErrorCode, path: string, why: string): never => {
    throw new ComposeError(code, `Panel "${panelId}" ${path}: ${why}`, [panelId])
  }
  validate(figure, layout, fail, visible)
  const { sorted, sourceKey, traceAxes, annotations, shapes, images, selections, decorations } = discover(figure)

  // Plotly's default ref is the figure's first axis that a trace or an explicit
  // decoration ref uses — not an axis the layout merely defines — else paper.
  const refAxis = (value: unknown, letter: Letter) => {
    const parsed = parseAxisRef(value)
    return parsed && parsed.axis[0] === letter ? parsed : null
  }
  const pool: Record<Letter, string[]> = { x: [...traceAxes.x], y: [...traceAxes.y] }
  for (const item of decorations) {
    for (const letter of ['x', 'y'] as const) {
      const parsed = refAxis(item[`${letter}ref`], letter)
      if (parsed) pool[letter].push(parsed.axis)
    }
  }
  if (figure.data.length === 0) { pool.x.push(...sorted.x); pool.y.push(...sorted.y) }
  const defaultRefs = { x: pool.x.sort(byNumber)[0] ?? 'paper', y: pool.y.sort(byNumber)[0] ?? 'paper' }

  // Annotations, shapes and selections default to that axis, images to paper.
  // An invalid ref is read the same way Plotly reads it: as if omitted.
  const resolveRefs = (item: Obj, fallback: 'axis' | 'paper', kind: string, index: number) => {
    const out: Obj = { ...item }
    for (const letter of ['x', 'y'] as const) {
      const key = `${letter}ref`
      const raw = item[key]
      if (raw === 'container') fail('unsupported-feature', `${kind}[${index}].${key}`, 'container references are not supported')
      const valid = raw === 'paper' || refAxis(raw, letter) !== null
      out[key] = valid ? raw : fallback === 'axis' ? defaultRefs[letter] : 'paper'
    }
    return out
  }
  const resolvedAnnotations = annotations.map((a, i) => resolveRefs(a, 'axis', 'annotations', i))
  const resolvedShapes = shapes.map((s, i) => resolveRefs(s, 'axis', 'shapes', i))
  const resolvedImages = images.map((m, i) => resolveRefs(m, 'paper', 'images', i))
  const resolvedSelections = selections.map((s, i) => resolveRefs(s, 'axis', 'selections', i))
  for (const [kind, items] of [['shapes', resolvedShapes], ['selections', resolvedSelections]] as const) {
    items.forEach((item, i) => {
      for (const letter of ['x', 'y'] as const) {
        if (item[`${letter}ref`] !== 'paper') continue
        if (isPath(item)) fail('unsupported-feature', `${kind}[${i}]`, 'SVG paths in paper coordinates cannot be moved into a cell')
        if (item[`${letter}sizemode`] === 'pixel') fail('unsupported-feature', `${kind}[${i}]`, 'pixel-sized shapes anchored in paper space are not supported')
      }
    })
  }

  // Allocate output axes, x ids then y ids, each in ascending order.
  const map = new Map<string, string>()
  for (const letter of ['x', 'y'] as const) for (const id of sorted[letter]) map.set(id, alloc.next(letter))
  const remapRef = (ref: unknown): unknown => {
    const parsed = parseAxisRef(ref)
    if (!parsed) return ref
    return `${map.get(parsed.axis)}${parsed.domain ? ' domain' : ''}`
  }
  const w = rect.x1 - rect.x0, h = rect.y1 - rect.y0
  const along = { x: (v: number) => rect.x0 + v * w, y: (v: number) => rect.y0 + v * h }
  const mapRange = (letter: Letter, range: unknown) => {
    const [a, b] = Array.isArray(range) && range.length === 2 ? (range as number[]) : [0, 1]
    return [along[letter](a as number), along[letter](b as number)]
  }

  const axisLayout: Layout = {}
  for (const letter of ['x', 'y'] as const) {
    const counter: Letter = letter === 'x' ? 'y' : 'x'
    for (const id of sorted[letter]) {
      const key = sourceKey.get(id)
      const source = key !== undefined && isObj(layout[key]) ? (layout[key] as Obj) : {}
      const axis: Obj = { ...source }
      const anchor = parseAxisRef(source.anchor)
      const position = coordinate(source.position)
      if (anchor && anchor.axis[0] === counter && !anchor.domain) axis.anchor = map.get(anchor.axis)
      else if (source.anchor !== 'free') {
        axis.anchor = position !== undefined ? 'free' : map.get(sorted[counter][0] as string)
      }
      if (parseAxisRef(source.overlaying)) axis.overlaying = remapRef(source.overlaying)
      // A link Plotly would reject stays as written, so Plotly ignores it here too (`parseAxisLink`).
      for (const link of ['matches', 'scaleanchor'] as const) if (parseAxisLink(source[link], link)) axis[link] = remapRef(source[link])
      if (!parseAxisRef(source.overlaying)) axis.domain = mapRange(letter, source.domain)
      if (axis.anchor === 'free') {
        axis.position = along[counter](position ?? 0)
      }
      if (letter === 'x' && isObj(source.rangeselector)) {
        const selector = { ...source.rangeselector }
        for (const dim of ['x', 'y'] as const) {
          const value = coordinate(selector[dim])
          if (value !== undefined) selector[dim] = along[dim](value)
        }
        axis.rangeselector = selector
      }
      axisLayout[keyFromAxisId(map.get(id) as string)] = axis
    }
  }

  // Colour bars: every drawn bar of the panel is placed together, so bars of different traces stack in one strip.
  // Without a frame (no room reserved) the strip is empty and bars sit at the panel's right and bottom edges.
  const guideFrame: GuideFrame = frame ?? {
    panel: rect, right: { x0: rect.x1, x1: rect.x1, y0: rect.y0, y1: rect.y1 }, bottom: { x0: rect.x0, x1: rect.x1, y0: rect.y0, y1: rect.y0 },
  }
  const barSlots: Array<{ trace: number; host: BarHost }> = []
  figure.data.forEach((trace, index) => {
    for (const host of visibleColourBars(trace, visible ? visible(index, trace) : trace.visible)) barSlots.push({ trace: index, host })
  })
  const barOfSlot = (s: { trace: number; host: BarHost }) => normalizeBar(barOf(figure.data[s.trace]!, s.host) ?? {})
  // Shared colour axes (guides plan, M4): fresh ids per panel, in order of first use; a drawn axis's bar stacks
  // in the strip after the traces' own bars.
  const colorAxes: Record<string, string> = {}
  figure.data.forEach(trace => { for (const ref of colourAxisRefs(trace)) colorAxes[ref.id] ??= alloc.colourAxis() })
  const colourAxes: Record<string, Obj> = {}
  for (const [source, out] of Object.entries(colorAxes)) colourAxes[out] = isObj(layout[source]) ? { ...(layout[source] as Obj) } : {}
  const axisBars = drawnColourAxes(figure, visible).map(id => ({ id, bar: normalizeBar(isObj(colourAxes[colorAxes[id]!]!.colorbar) ? colourAxes[colorAxes[id]!]!.colorbar as Obj : {}) }))
  const stacked = barSlots.filter(s => floating?.has(s.trace) !== true)
  const stackedAxes = axisBars.filter(a => floatingAxes?.has(a.id) !== true)
  const stackedBars = placeColourBars([...stacked.map(barOfSlot), ...stackedAxes.map(a => a.bar)], guideFrame)
  const floated = new Set<object>()
  const float = (bar: Obj, at: GuidePosition) => { const out = floatColourBar(bar, at, guideFrame.panel); floated.add(out); return out }
  const placedBars = barSlots.map(s => {
    const dragged = floating?.get(s.trace)
    return dragged === undefined ? stackedBars[stacked.indexOf(s)]! : float(barOfSlot(s), dragged.at)
  })
  for (const a of axisBars) {
    const dragged = floatingAxes?.get(a.id)
    const bar = dragged === undefined ? stackedBars[stacked.length + stackedAxes.indexOf(a)] : float(a.bar, dragged.at)
    colourAxes[colorAxes[a.id]!] = { ...colourAxes[colorAxes[a.id]!]!, colorbar: bar }
  }

  const hideLegend = layout.showlegend === false
  const panelGroup = (group: string) => `js-patchwork:${JSON.stringify([panelId, group])}`
  const traces = figure.data.map((trace, index) => {
    const out: Trace = { ...trace }
    for (const key of BIN_GROUP_KEYS) {
      const group = groupId(trace[key])
      if (group !== undefined) out[key] = panelGroup(group)
    }
    const type = traceType(trace)
    if (type === 'violin' && !coordinate(trace.width)) {
      // Plotly defaults violin scalegroup to the display name (including its generated name).
      out.scalegroup = panelGroup(String(trace.scalegroup ?? trace.name ?? `trace ${index}`))
    } else if (type === 'pie' || type === 'funnelarea') {
      const group = groupId(trace.scalegroup)
      if (group !== undefined) out.scalegroup = panelGroup(group)
    }
    if (CARTESIAN_TRACE_TYPES.includes(traceType(trace))) {
      out.xaxis = map.get(traceAxis(trace.xaxis, 'x'))
      out.yaxis = map.get(traceAxis(trace.yaxis, 'y'))
    } else {
      const domain = isObj(trace.domain) ? trace.domain : {}
      out.domain = { ...domain, x: mapRange('x', domain.x), y: mapRange('y', domain.y) }
    }
    barSlots.forEach((slot, k) => {
      if (slot.trace !== index) return
      if (slot.host === '') out.colorbar = placedBars[k]
      else out[slot.host] = { ...(isObj(trace[slot.host]) ? (trace[slot.host] as Obj) : {}), colorbar: placedBars[k] }
    })
    if (hideLegend) out.showlegend = false
    // Its colour-axis references, to the panel's fresh ids.
    for (const ref of colourAxisRefs(trace)) {
      const id = colorAxes[ref.id]!
      if (ref.path === 'trace') out.coloraxis = id
      else if (ref.path === 'line') out.line = { ...(out.line as Obj), coloraxis: id }
      else if (ref.path === 'marker') out.marker = { ...(out.marker as Obj), coloraxis: id }
      else out.marker = { ...(out.marker as Obj), line: { ...((out.marker as Obj).line as Obj), coloraxis: id } }
    }
    return out
  })

  /** `defaults` lists the paper coordinates to map, each with Plotly's default (or undefined for none). */
  const placeDecoration = (item: Obj, defaults: Record<string, number | undefined>, lengths: string[] = []) => {
    const out: Obj = { ...item }
    for (const letter of ['x', 'y'] as const) {
      const ref = item[`${letter}ref`]
      if (ref === 'paper') {
        for (const key of Object.keys(defaults).filter(k => k[0] === letter)) {
          const value = coordinate(item[key]) ?? defaults[key]
          if (value !== undefined) out[key] = along[letter](value)
        }
        for (const key of lengths.filter(k => k.endsWith(letter))) {
          out[key] = (coordinate(item[key]) ?? 0) * (letter === 'x' ? w : h)
        }
      } else {
        out[`${letter}ref`] = remapRef(ref)
      }
    }
    for (const key of ['axref', 'ayref'] as const) if (parseAxisLink(item[key], key)) out[key] = remapRef(item[key])
    return out
  }
  const outAnnotations = resolvedAnnotations.map(a => pinAutoAnchors(a, placeDecoration(a, { x: 0.5, y: 0.5 })))
  const annotationIndices = sourceIndices(layout.annotations, resolvedAnnotations.length)
  const annotationOwners: AnnotationOwner[] = resolvedAnnotations.map((_, i) => ({ kind: 'source', panel: panelId, index: annotationIndices?.[i] ?? i }))
  if (figure.data.length === 0) {
    // Axis layout alone does not register a subplot alongside another panel's data.
    outAnnotations.push({ xref: map.get(sorted.x[0]!), yref: map.get(sorted.y[0]!), visible: false })
    annotationOwners.push({ kind: 'internal' })
  }
  const outShapes = resolvedShapes.map(s => {
    const defaults: Record<string, number> = isPath(s) ? {} : { x0: 0.25, x1: 0.75, y0: 0.25, y1: 0.75 }
    const out = placeDecoration(s, defaults)
    if (hideLegend) out.showlegend = false
    return out
  })
  const outImages = resolvedImages.map(m => placeDecoration(m, { x: 0, y: 0 }, ['sizex', 'sizey']))

  const title = typeof layout.title === 'string' ? layout.title
    : isObj(layout.title) && typeof layout.title.text === 'string' ? layout.title.text : undefined
  return {
    id: panelId,
    traces,
    axisLayout,
    annotations: outAnnotations,
    annotationOwners,
    shapes: outShapes,
    shapeSourceIndices: sourceIndices(layout.shapes, outShapes.length),
    images: outImages,
    selections: resolvedSelections.map(s => placeDecoration(s, { x0: undefined, x1: undefined, y0: undefined, y1: undefined })),
    axes: { x: sorted.x.map(id => map.get(id) as string), y: sorted.y.map(id => map.get(id) as string) },
    axisMap: Object.fromEntries(map),
    colourAxes,
    colorAxes,
    floated,
    ...(title?.trim() ? { title, ...(isObj(layout.title) && isObj(layout.title.font) ? { titleFont: { ...layout.title.font } } : {}) } : {}),
    ...(layout.meta === undefined ? {} : { meta: layout.meta }),
    warnings: [],
  }
}

/** Refuses what v0.1 cannot place faithfully (spec §§5–6), before anything is allocated. */
function validate(
  figure: Figure,
  layout: Obj,
  fail: (code: ComposeErrorCode, path: string, why: string) => never,
  /** A trace's final visibility (K13): a bar the recipe reveals is refused, and one it hides is not. */
  visible?: (index: number, trace: Trace) => unknown,
) {
  figure.data.forEach((trace, i) => {
    const type = traceType(trace)
    if (!CARTESIAN_TRACE_TYPES.includes(type) && !DOMAIN_TRACE_TYPES.includes(type)) {
      fail('unsupported-subplot', `data[${i}].type`, `trace type "${type}" is not supported`)
    }
    if (trace.legend !== undefined && trace.legend !== 'legend') {
      fail('unsupported-feature', `data[${i}].legend`, 'secondary legends are not supported')
    }
    if (nonEmpty(trace.transforms)) fail('unsupported-feature', `data[${i}].transforms`, 'transforms are not supported')
    for (const host of visibleColourBars(trace, visible ? visible(i, trace) : trace.visible)) {
      const bar = barOf(trace, host)
      if (bar?.xref === 'container' || bar?.yref === 'container') {
        fail('unsupported-feature', `data[${i}].${host === '' ? '' : `${host}.`}colorbar`, 'colour bars positioned against the container are not supported')
      }
    }
  })
  // A range slider is sized from the whole figure and drawn under its panel, over the next row.
  const sliderByDefault = new Set(
    figure.data.filter(t => t.type === 'candlestick' || t.type === 'ohlc').map(t => traceAxis(t.xaxis, 'x')),
  )
  const xKeys = new Map<string, string>()
  for (const key of Object.keys(layout)) {
    const id = axisIdFromKey(key)
    if (id?.startsWith('x')) xKeys.set(id, key)
  }
  for (const id of new Set([...sliderByDefault, ...xKeys.keys()])) {
    const key = xKeys.get(id) ?? keyFromAxisId(id)
    const axis = layout[key]
    const slider = isObj(axis) ? axis.rangeslider : undefined
    const visible = isObj(slider) ? slider.visible !== false : slider === undefined ? sliderByDefault.has(id) : Boolean(slider)
    if (visible) fail('unsupported-feature', `layout.${key}.rangeslider`, 'range sliders are not supported; set rangeslider: { visible: false }')
  }
  if (layout.grid !== undefined) fail('panel-grid', 'layout.grid', 'panels with their own subplot grid are not supported')
  const template = layout.template
  if ((isObj(template) && Object.keys(template).length > 0) || (typeof template === 'string' && template !== '')) {
    fail('unsupported-feature', 'layout.template', 'nonempty templates are not supported')
  }
  for (const key of Object.keys(layout)) {
    if (/^legend\d+$/.test(key)) fail('unsupported-feature', `layout.${key}`, 'secondary legends are not supported')
  }
  // A shared colour axis's bar is placed like a trace's (guides plan, M4), so the same refusal applies.
  for (const id of drawnColourAxes(figure, visible)) {
    const bar = isObj(layout[id]) && isObj((layout[id] as Obj).colorbar) ? ((layout[id] as Obj).colorbar as Obj) : undefined
    if (bar?.xref === 'container' || bar?.yref === 'container') {
      fail('unsupported-feature', `layout.${id}.colorbar`, 'colour bars positioned against the container are not supported')
    }
  }
  if (nonEmpty((figure as { frames?: unknown }).frames)) fail('unsupported-feature', 'frames', 'animation frames are not supported')
  list(layout.shapes).forEach((shape, i) => {
    if (shape.legend !== undefined && shape.legend !== 'legend') {
      fail('unsupported-feature', `layout.shapes[${i}].legend`, 'secondary legends are not supported')
    }
  })
  for (const key of ['updatemenus', 'sliders']) {
    if (nonEmpty(layout[key])) fail('unsupported-feature', `layout.${key}`, 'update menus and sliders are not supported')
  }
}
