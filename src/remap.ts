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
  for (const trace of figure.data) {
    if (!CARTESIAN_TRACE_TYPES.includes(traceType(trace))) continue
    add(trace.xaxis ?? 'x'); add(trace.yaxis ?? 'y')
  }
  for (const [key, value] of Object.entries(layout)) {
    const id = axisIdFromKey(key)
    if (!id) continue
    sourceKey.set(id, key); add(id)
    if (isObj(value)) for (const link of ['anchor', 'overlaying', 'matches', 'scaleanchor']) add(value[link])
  }
  const annotations = list(layout.annotations), shapes = list(layout.shapes), images = list(layout.images)
  for (const item of [...annotations, ...shapes, ...images]) {
    for (const k of ['xref', 'yref', 'axref', 'ayref']) add(item[k])
  }
  if (figure.data.length === 0 && ids.x.size === 0 && ids.y.size === 0) { ids.x.add('x'); ids.y.add('y') }
  if (ids.x.size > 0 && ids.y.size === 0) ids.y.add('y')
  if (ids.y.size > 0 && ids.x.size === 0) ids.x.add('x')
  const sorted: Record<Letter, string[]> = { x: [...ids.x].sort(byNumber), y: [...ids.y].sort(byNumber) }

  // Plotly's defaults: annotations and shapes refer to the first axis (else paper), images to paper.
  const resolveRefs = (item: Obj, fallback: 'axis' | 'paper', kind: string, index: number) => {
    const out: Obj = { ...item }
    for (const letter of ['x', 'y'] as const) {
      const key = `${letter}ref`
      const raw = item[key]
      if (raw === 'container') fail('unsupported-feature', `${kind}[${index}].${key}`, 'container references are not supported')
      out[key] = raw ?? (fallback === 'axis' ? (sorted[letter][0] ?? 'paper') : 'paper')
    }
    return out
  }
  const resolvedAnnotations = annotations.map((a, i) => resolveRefs(a, 'axis', 'annotations', i))
  const resolvedShapes = shapes.map((s, i) => resolveRefs(s, 'axis', 'shapes', i))
  const resolvedImages = images.map((m, i) => resolveRefs(m, 'paper', 'images', i))
  resolvedShapes.forEach((shape, i) => {
    for (const letter of ['x', 'y'] as const) {
      if (shape[`${letter}ref`] !== 'paper') continue
      if (shape.type === 'path') fail('unsupported-feature', `shapes[${i}]`, 'SVG paths in paper coordinates cannot be moved into a cell')
      if (shape[`${letter}sizemode`] === 'pixel') fail('unsupported-feature', `shapes[${i}]`, 'pixel-sized shapes anchored in paper space are not supported')
    }
  })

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
    if (CARTESIAN_TRACE_TYPES.includes(traceType(trace))) {
      out.xaxis = map.get(parseAxisRef(trace.xaxis)?.axis ?? 'x')
      out.yaxis = map.get(parseAxisRef(trace.yaxis)?.axis ?? 'y')
    } else {
      const domain = isObj(trace.domain) ? trace.domain : {}
      out.domain = { ...domain, x: mapRange('x', domain.x), y: mapRange('y', domain.y) }
    }
    if (hideLegend) out.showlegend = false
    return out
  })

  const placeDecoration = (item: Obj, defaults: Record<string, number>, lengths: string[] = []) => {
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
