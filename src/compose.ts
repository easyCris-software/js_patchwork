import { AxisAllocator } from './axes'
import { ComposeError } from './errors'
import { areaRect, FULL_RECT, resolveGap } from './geometry'
import { collectLegends, effectiveGuides, isCollectedGroup, namespaceLegendGroup } from './legend'
import { mergeFigureSettings } from './merge'
import { placeChildren, trackSizes } from './placement'
import { remapPanel } from './remap'
import { assignTags } from './tags'
import { panelOccurrences, toNode, wrap } from './tree'
import type {
  ComposeOptions, ComposeResult, ComposeWarning, CompositionNode, Figure, GuidesMode, Layout, Node, PanelNode, Rect, Trace,
} from './types'

export const DEFAULT_GAP = Object.freeze({ x: 0.08, y: 0.1 })
export const DEFAULT_MARGIN = Object.freeze({ t: 40, r: 20, b: 50, l: 60 })
const TITLE_BAND = 30, SUBTITLE_BAND = 20, CAPTION_BAND = 30
/** Plotly's default annotation font size, and the subtitle's lift above the plot area. */
const DEFAULT_TITLE_SIZE = 12, SUBTITLE_SHIFT = 24

interface Placed { node: PanelNode; occurrence: number; rect: Rect; mode: GuidesMode; scope: number | undefined }

/** Composes the tree (or a figure, or an array of children) into one Plotly figure. */
export function compose(root: Node | Figure | Array<Node | Figure>, options: ComposeOptions = {}): ComposeResult {
  const node = Array.isArray(root) ? wrap(root) : toNode(root)
  const top = node.kind === 'composition' ? node : wrap([node])
  const warnings: ComposeWarning[] = []
  const requestedGap = { x: options.gap?.x ?? DEFAULT_GAP.x, y: options.gap?.y ?? DEFAULT_GAP.y }
  const explicitGap = { x: options.gap?.x !== undefined, y: options.gap?.y !== undefined }

  // Lay out the tree: each placed panel occurrence gets a cell, a guides mode and a collection scope.
  const placed: Placed[] = []
  const dropped: { node: PanelNode; occurrence: number; warning: ComposeWarning }[] = []
  let occurrence = 0
  let scopes = 0
  const walk = (node: CompositionNode, container: Rect, mode: GuidesMode, scope: number | undefined) => {
    const placement = placeChildren(node.layout, node.children.length)
    const tracks = { widths: trackSizes(node.layout.widths, placement.ncol), heights: trackSizes(node.layout.heights, placement.nrow) }
    const gap = resolveGap(requestedGap, explicitGap, container, placement.ncol, placement.nrow)
    const warning: ComposeWarning = { code: 'dropped-panels', message: `${placement.dropped} child(ren) had no design area and were dropped.`, panels: [] }
    if (placement.dropped > 0) warnings.push(warning)
    node.children.forEach((raw, i) => {
      const child = toNode(raw)
      const area = placement.areas[i]
      if (area === undefined) {
        const skipped = child.kind === 'composition' ? panelOccurrences(child) : child.kind === 'panel' ? [child] : []
        for (const panel of skipped) dropped.push({ node: panel, occurrence: occurrence++, warning })
        return
      }
      const rect = areaRect(area, tracks, container, gap)
      if (child.kind === 'panel') placed.push({ node: child, occurrence: occurrence++, rect, mode, scope })
      else if (child.kind === 'composition') {
        if (child.annotation !== undefined) {
          warnings.push({ code: 'nested-annotation-ignored', message: 'Only the root composition\'s annotation is used.' })
        }
        const childMode = effectiveGuides(mode, child.layout.guides)
        const childScope = childMode !== 'collect' ? undefined : mode === 'collect' ? scope : ++scopes
        walk(child, rect, childMode, childScope)
      }
    })
  }
  const rootMode = top.layout.guides ?? 'auto'
  walk(top, FULL_RECT, rootMode, rootMode === 'collect' ? ++scopes : undefined)

  // Ids: explicit ids are reserved first; the rest are numbered by occurrence, skipping reserved ones.
  const reserved = new Set<string>()
  for (const { node } of placed) {
    if (node.id === undefined) continue
    if (reserved.has(node.id)) throw new ComposeError('duplicate-panel-id', `Panel id "${node.id}" is used twice.`, [node.id])
    reserved.add(node.id)
  }
  const taken = new Set(reserved)
  const panelId = ({ node, occurrence: at }: { node: PanelNode; occurrence: number }) => {
    if (node.id !== undefined) return node.id
    let n = at + 1
    while (taken.has(`panel-${n}`)) n++
    taken.add(`panel-${n}`)
    return `panel-${n}`
  }
  for (const entry of dropped) {
    if (entry.node.id !== undefined) taken.add(entry.node.id)
  }
  const ids = placed.map(panelId)
  for (const entry of dropped) entry.warning.panels!.push(panelId(entry))

  const alloc = new AxisAllocator()
  const remapped = placed.map((p, i) => remapPanel(p.node.figure, p.rect, alloc, ids[i] as string))
  remapped.forEach(r => warnings.push(...r.warnings))
  const merged = mergeFigureSettings(
    placed.map((p, i) => ({
      id: ids[i] as string,
      layout: p.node.figure.layout ?? {},
      traceTypes: p.node.figure.data.map(t => t.type ?? 'scatter'),
    })),
    options.onModeConflict ?? 'refuse',
  )
  warnings.push(...merged.warnings)
  const traces = collectLegends(placed.map((p, i) => ({ traces: remapped[i]!.traces, mode: p.mode, scope: p.scope })))

  // Decorations: each panel's own, then panel titles, tags, subtitle and caption.
  const tags = assignTags(top, top.annotation)
  const annotations: Layout[] = remapped.flatMap(r => r.annotations)
  const shapes: Layout[] = []
  const images: Layout[] = remapped.flatMap(r => r.images)
  const panels = placed.map((p, i) => {
    const r = remapped[i]!
    const shapeStart = shapes.length
    for (const shape of r.shapes) shapes.push(namespaceLegendGroup(shape, i))
    return { id: ids[i] as string, rect: p.rect, axes: r.axes, shapeStart, shapeCount: r.shapes.length, meta: r.meta }
  })
  const corner = (rect: Rect) => ({ x: rect.x0, y: rect.y1, xref: 'paper', yref: 'paper', yanchor: 'bottom', showarrow: false })
  placed.forEach((p, i) => {
    const { title, titleFont } = remapped[i]!
    if (title !== undefined) annotations.push({ text: title, ...corner(p.rect), xanchor: 'left', ...(titleFont && { font: titleFont }) })
  })
  placed.forEach(p => {
    const tag = tags[p.occurrence]
    if (tag) annotations.push({ text: tag, ...corner(p.rect), xanchor: 'right', xshift: -4, font: { size: 14 } })
  })
  // Panel titles in the top row sit just above the plot area. A font larger
  // than the default needs more than the 24 px the subtitle normally leaves.
  const topY = Math.max(...placed.map(p => p.rect.y1))
  const topTitleSize = Math.max(DEFAULT_TITLE_SIZE, ...placed.flatMap((p, i) => {
    const { title, titleFont } = remapped[i]!
    const size = (titleFont as { size?: unknown } | undefined)?.size
    return title !== undefined && Math.abs(p.rect.y1 - topY) < 1e-9 && typeof size === 'number' && Number.isFinite(size) ? [size] : []
  }))
  const titleRoom = Math.max(0, Math.ceil(1.3 * topTitleSize) + 4 - SUBTITLE_SHIFT)
  const note = top.annotation ?? {}
  if (note.subtitle !== undefined) {
    annotations.push({ text: note.subtitle, x: 0, y: 1, xref: 'paper', yref: 'paper', xanchor: 'left', yanchor: 'bottom', yshift: SUBTITLE_SHIFT + titleRoom, showarrow: false })
  }
  if (note.caption !== undefined) {
    annotations.push({ text: note.caption, x: 1, y: 0, xref: 'paper', yref: 'paper', xanchor: 'right', yanchor: 'top', yshift: -36, showarrow: false })
  }

  const base = { ...DEFAULT_MARGIN } as Record<keyof typeof DEFAULT_MARGIN, number>
  for (const side of ['t', 'r', 'b', 'l'] as const) {
    const value = options.margin?.[side] ?? DEFAULT_MARGIN[side]
    if (!Number.isFinite(value) || value < 0) throw new ComposeError('invalid-size', `Invalid ${side} margin: ${value}`)
    base[side] = value
  }
  const margin = {
    t: base.t + titleRoom + (note.title !== undefined ? TITLE_BAND : 0) + (note.subtitle !== undefined ? SUBTITLE_BAND : 0),
    r: base.r,
    b: base.b + (note.caption !== undefined ? CAPTION_BAND : 0),
    l: base.l,
  }
  const data: Trace[] = traces.flat()
  const layout: Layout = { ...merged.settings }
  for (const r of remapped) Object.assign(layout, r.axisLayout)
  Object.assign(layout, { annotations, shapes, images, margin })
  const selections = remapped.flatMap(r => r.selections)
  if (selections.length > 0) layout.selections = selections
  if (note.title !== undefined) {
    layout.title = { text: note.title, x: 0, xref: 'paper', xanchor: 'left', y: 1, yref: 'container', yanchor: 'top', pad: { t: 8 } }
  }
  if (options.width !== undefined) layout.width = options.width
  if (options.height !== undefined) layout.height = options.height
  if (placed.some(p => p.node.figure.layout?.showlegend === true) || data.some(t => isCollectedGroup(t.legendgroup))) layout.showlegend = true
  layout.meta = { compose: { version: '0.1', panels } }
  return { data, layout, warnings }
}
