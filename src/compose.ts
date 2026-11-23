import { AxisAllocator } from './axes'
import { ComposeError } from './errors'
import { areaRect, FULL_RECT, resolveGap } from './geometry'
import { collectLegends, effectiveGuides, isCollectedGroup } from './legend'
import { mergeFigureSettings } from './merge'
import { placeChildren, trackSizes } from './placement'
import { remapPanel } from './remap'
import { assignTags } from './tags'
import { countPanels, isFigure, wrap } from './tree'
import type {
  ComposeOptions, ComposeResult, ComposeWarning, CompositionNode, Figure, GuidesMode, Layout, Node, PanelNode, Rect, Trace,
} from './types'

export const DEFAULT_GAP = { x: 0.08, y: 0.1 }
export const DEFAULT_MARGIN = { t: 40, r: 20, b: 50, l: 60 }
const TITLE_BAND = 30, SUBTITLE_BAND = 20, CAPTION_BAND = 30

interface Placed { node: PanelNode; occurrence: number; rect: Rect; mode: GuidesMode; scope: number | undefined }

/** Composes the tree (or a figure, or an array of children) into one Plotly figure. */
export function compose(root: Node | Figure | Array<Node | Figure>, options: ComposeOptions = {}): ComposeResult {
  const top: CompositionNode = Array.isArray(root) ? wrap(root)
    : isFigure(root) ? wrap([root])
      : root.kind === 'composition' ? root : wrap([root])
  const warnings: ComposeWarning[] = []
  const requestedGap = { x: options.gap?.x ?? DEFAULT_GAP.x, y: options.gap?.y ?? DEFAULT_GAP.y }
  const explicitGap = { x: options.gap?.x !== undefined, y: options.gap?.y !== undefined }

  // Lay out the tree: each placed panel occurrence gets a cell, a guides mode and a collection scope.
  const placed: Placed[] = []
  let occurrence = 0
  let scopes = 0
  const walk = (node: CompositionNode, container: Rect, mode: GuidesMode, scope: number | undefined) => {
    const placement = placeChildren(node.layout, node.children.length)
    const tracks = { widths: trackSizes(node.layout.widths, placement.ncol), heights: trackSizes(node.layout.heights, placement.nrow) }
    const gap = resolveGap(requestedGap, explicitGap, container, placement.ncol, placement.nrow)
    if (placement.dropped > 0) {
      warnings.push({ code: 'dropped-panels', message: `${placement.dropped} child(ren) had no design area and were dropped.` })
    }
    node.children.forEach((child, i) => {
      const area = placement.areas[i]
      if (area === undefined) { occurrence += countPanels(child); return }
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
  const ids = placed.map(({ node, occurrence: at }) => {
    if (node.id !== undefined) return node.id
    let n = at + 1
    while (taken.has(`panel-${n}`)) n++
    taken.add(`panel-${n}`)
    return `panel-${n}`
  })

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
    shapes.push(...r.shapes)
    return { id: ids[i] as string, rect: p.rect, axes: r.axes, shapeStart, shapeCount: r.shapes.length, meta: r.meta }
  })
  const corner = (rect: Rect) => ({ x: rect.x0, y: rect.y1, xref: 'paper', yref: 'paper', yanchor: 'bottom', showarrow: false })
  placed.forEach((p, i) => {
    const title = remapped[i]!.title
    if (title !== undefined) annotations.push({ text: title, ...corner(p.rect), xanchor: 'left' })
  })
  placed.forEach(p => {
    const tag = tags[p.occurrence]
    if (tag) annotations.push({ text: tag, ...corner(p.rect), xanchor: 'right', xshift: -4, font: { size: 14 } })
  })
  const note = top.annotation ?? {}
  if (note.subtitle !== undefined) {
    annotations.push({ text: note.subtitle, x: 0, y: 1, xref: 'paper', yref: 'paper', xanchor: 'left', yanchor: 'bottom', yshift: 24, showarrow: false })
  }
  if (note.caption !== undefined) {
    annotations.push({ text: note.caption, x: 1, y: 0, xref: 'paper', yref: 'paper', xanchor: 'right', yanchor: 'top', yshift: -36, showarrow: false })
  }

  const base = { ...DEFAULT_MARGIN, ...options.margin }
  const margin = {
    t: base.t + (note.title !== undefined ? TITLE_BAND : 0) + (note.subtitle !== undefined ? SUBTITLE_BAND : 0),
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
  if (note.title !== undefined) layout.title = { text: note.title, x: 0, xref: 'paper', xanchor: 'left' }
  if (options.width !== undefined) layout.width = options.width
  if (options.height !== undefined) layout.height = options.height
  if (data.some(t => isCollectedGroup(t.legendgroup))) layout.showlegend = true
  layout.meta = { compose: { version: '0.1', panels } }
  return { data, layout, warnings }
}
