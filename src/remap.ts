import { AxisAllocator, axisIdFromKey, keyFromAxisId, parseAxisRef } from './axes'
import { ComposeError, type ComposeErrorCode } from './errors'
import type { ComposeWarning, Figure, Layout, Rect, Trace } from './types'

/** Trace types drawn on x/y axes that v0.1 can place in a cell. */
export const CARTESIAN_TRACE_TYPES: readonly string[] = [
  'scatter', 'scattergl', 'bar', 'histogram', 'histogram2d', 'histogram2dcontour', 'heatmap', 'contour',
  'box', 'violin', 'funnel', 'waterfall', 'candlestick', 'ohlc', 'image',
]
/** Trace types positioned by `trace.domain` in paper space. */
export const DOMAIN_TRACE_TYPES: readonly string[] = [
  'pie', 'sunburst', 'treemap', 'icicle', 'funnelarea', 'sankey', 'parcoords', 'parcats', 'table', 'indicator',
]
/** Types whose colour bar is visible unless `showscale: false`. */
const COLOUR_BAR_BY_DEFAULT = new Set(['heatmap', 'contour', 'histogram2d', 'histogram2dcontour'])

export interface RemappedPanel {
  id: string
  traces: Trace[]
  axisLayout: Layout
  annotations: Layout[]
  shapes: Layout[]
  images: Layout[]
  selections: Layout[]
  axes: { x: string[]; y: string[] }
  title?: string
  meta?: unknown
  warnings: ComposeWarning[]
}

type Letter = 'x' | 'y'
type Obj = Record<string, unknown>
const isObj = (value: unknown): value is Obj => typeof value === 'object' && value !== null && !Array.isArray(value)
const list = (value: unknown): Obj[] => (Array.isArray(value) ? value.filter(isObj) : [])
const nonEmpty = (value: unknown) => Array.isArray(value) && value.length > 0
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

/**
 * Moves one panel's figure into `rect`: fresh axis ids from `alloc`, domains
 * and paper-space decorations mapped into the cell, references rewritten.
 * Nothing in `figure` is mutated; data arrays are shared.
 */
export function remapPanel(figure: Figure, rect: Rect, alloc: AxisAllocator, panelId: string): RemappedPanel {
  const layout: Obj = figure.layout ?? {}
  const fail = (code: ComposeErrorCode, path: string, why: string): never => {
    throw new ComposeError(code, `Panel "${panelId}" ${path}: ${why}`, [panelId])
  }
  validate(figure, layout, fail)

  // Discover every source axis: traces, layout definitions, axis links and decorations.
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
    if (isObj(value)) for (const link of ['anchor', 'overlaying', 'matches', 'scaleanchor']) add(value[link])
  }
  const annotations = list(layout.annotations), shapes = list(layout.shapes)
  const images = list(layout.images), selections = list(layout.selections)
  const decorations = [...annotations, ...shapes, ...images, ...selections]
  for (const item of decorations) {
    for (const k of ['xref', 'yref', 'axref', 'ayref']) add(item[k])
  }
  if (figure.data.length === 0 && ids.x.size === 0 && ids.y.size === 0) { ids.x.add('x'); ids.y.add('y') }
  if (ids.x.size > 0 && ids.y.size === 0) ids.y.add('y')
  if (ids.y.size > 0 && ids.x.size === 0) ids.x.add('x')
  const sorted: Record<Letter, string[]> = { x: [...ids.x].sort(byNumber), y: [...ids.y].sort(byNumber) }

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
  const defaultRef = (letter: Letter) => [...pool[letter]].sort(byNumber)[0] ?? 'paper'

  // Annotations, shapes and selections default to that axis, images to paper.
  // An invalid ref is read the same way Plotly reads it: as if omitted.
  const resolveRefs = (item: Obj, fallback: 'axis' | 'paper', kind: string, index: number) => {
    const out: Obj = { ...item }
    for (const letter of ['x', 'y'] as const) {
      const key = `${letter}ref`
      const raw = item[key]
      if (raw === 'container') fail('unsupported-feature', `${kind}[${index}].${key}`, 'container references are not supported')
      const valid = raw === 'paper' || refAxis(raw, letter) !== null
      out[key] = valid ? raw : fallback === 'axis' ? defaultRef(letter) : 'paper'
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
        if (item.type === 'path') fail('unsupported-feature', `${kind}[${i}]`, 'SVG paths in paper coordinates cannot be moved into a cell')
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
      if (anchor && anchor.axis[0] === counter && !anchor.domain) axis.anchor = map.get(anchor.axis)
      else if (source.anchor !== 'free') {
        axis.anchor = typeof source.position === 'number' ? 'free' : map.get(sorted[counter][0] as string)
      }
      for (const link of ['overlaying', 'matches', 'scaleanchor']) {
        if (parseAxisRef(source[link])) axis[link] = remapRef(source[link])
      }
      if (!parseAxisRef(source.overlaying)) axis.domain = mapRange(letter, source.domain)
      if (axis.anchor === 'free') {
        axis.position = along[counter](typeof source.position === 'number' ? source.position : 0)
      }
      axisLayout[keyFromAxisId(map.get(id) as string)] = axis
    }
  }

  const hideLegend = layout.showlegend === false
  const traces = figure.data.map(trace => {
    const out: Trace = { ...trace }
    for (const key of BIN_GROUP_KEYS) {
      const group = trace[key]
      if (typeof group === 'string' && group !== '') out[key] = `plotly-compose:${panelId}:${group}`
    }
    if (CARTESIAN_TRACE_TYPES.includes(traceType(trace))) {
      out.xaxis = map.get(traceAxis(trace.xaxis, 'x'))
      out.yaxis = map.get(traceAxis(trace.yaxis, 'y'))
    } else {
      const domain = isObj(trace.domain) ? trace.domain : {}
      out.domain = { ...domain, x: mapRange('x', domain.x), y: mapRange('y', domain.y) }
    }
    if (hideLegend) out.showlegend = false
    return out
  })

  /** `defaults` lists the paper coordinates to map, each with Plotly's default (or undefined for none). */
  const placeDecoration = (item: Obj, defaults: Record<string, number | undefined>, lengths: string[] = []) => {
    const out: Obj = { ...item }
    for (const letter of ['x', 'y'] as const) {
      const ref = item[`${letter}ref`]
      if (ref === 'paper') {
        for (const key of Object.keys(defaults).filter(k => k[0] === letter)) {
          const value = typeof item[key] === 'number' ? (item[key] as number) : defaults[key]
          if (value !== undefined) out[key] = along[letter](value)
        }
        for (const key of lengths.filter(k => k.endsWith(letter))) {
          if (typeof item[key] === 'number') out[key] = (item[key] as number) * (letter === 'x' ? w : h)
        }
      } else {
        out[`${letter}ref`] = remapRef(ref)
      }
    }
    for (const key of ['axref', 'ayref']) if (parseAxisRef(item[key])) out[key] = remapRef(item[key])
    return out
  }
  const outAnnotations = resolvedAnnotations.map(a => placeDecoration(a, { x: 0.5, y: 0.5 }))
  const outShapes = resolvedShapes.map(s => {
    const defaults: Record<string, number> = s.type === 'path' ? {} : { x0: 0.25, x1: 0.75, y0: 0.25, y1: 0.75 }
    const out = placeDecoration(s, defaults)
    if (hideLegend) out.showlegend = false
    return out
  })
  const outImages = resolvedImages.map(m => {
    const out = placeDecoration(m, { x: 0, y: 0 }, ['sizex', 'sizey'])
    for (const [key, letter] of [['sizex', 'x'], ['sizey', 'y']] as const) {
      if (m[`${letter}ref`] === 'paper' && typeof m[key] !== 'number') out[key] = 0
    }
    return out
  })

  const title = typeof layout.title === 'string' ? layout.title
    : isObj(layout.title) && typeof layout.title.text === 'string' ? layout.title.text : undefined
  return {
    id: panelId,
    traces,
    axisLayout,
    annotations: outAnnotations,
    shapes: outShapes,
    images: outImages,
    selections: resolvedSelections.map(s => placeDecoration(s, { x0: undefined, x1: undefined, y0: undefined, y1: undefined })),
    axes: { x: sorted.x.map(id => map.get(id) as string), y: sorted.y.map(id => map.get(id) as string) },
    ...(title === undefined ? {} : { title }),
    ...(layout.meta === undefined ? {} : { meta: layout.meta }),
    warnings: [],
  }
}

/** Refuses what v0.1 cannot place faithfully (spec §§5–6), before anything is allocated. */
function validate(
  figure: Figure,
  layout: Obj,
  fail: (code: ComposeErrorCode, path: string, why: string) => never,
) {
  figure.data.forEach((trace, i) => {
    const type = traceType(trace)
    if (!CARTESIAN_TRACE_TYPES.includes(type) && !DOMAIN_TRACE_TYPES.includes(type)) {
      fail('unsupported-subplot', `data[${i}].type`, `trace type "${type}" is not supported`)
    }
    const marker = isObj(trace.marker) ? trace.marker : {}
    const line = isObj(trace.line) ? trace.line : {}
    const markerLine = isObj(marker.line) ? marker.line : {}
    if ([trace.coloraxis, marker.coloraxis, line.coloraxis, markerLine.coloraxis].some(v => v !== undefined)) {
      fail('unsupported-feature', `data[${i}].coloraxis`, 'shared colour axes are not supported')
    }
    if (trace.legend !== undefined && trace.legend !== 'legend') {
      fail('unsupported-feature', `data[${i}].legend`, 'secondary legends are not supported')
    }
    if (nonEmpty(trace.transforms)) fail('unsupported-feature', `data[${i}].transforms`, 'transforms are not supported')
    const showscale = trace.showscale ?? COLOUR_BAR_BY_DEFAULT.has(type)
    if (showscale === true || marker.showscale === true || line.showscale === true) {
      fail('unsupported-feature', `data[${i}].showscale`, 'visible colour bars are not supported; set showscale: false')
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
    if (/^coloraxis\d*$/.test(key)) fail('unsupported-feature', `layout.${key}`, 'shared colour axes are not supported')
    if (/^legend\d+$/.test(key)) fail('unsupported-feature', `layout.${key}`, 'secondary legends are not supported')
  }
  if (nonEmpty((figure as { frames?: unknown }).frames)) fail('unsupported-feature', 'frames', 'animation frames are not supported')
  for (const key of ['updatemenus', 'sliders']) {
    if (nonEmpty(layout[key])) fail('unsupported-feature', `layout.${key}`, 'update menus and sliders are not supported')
  }
}
