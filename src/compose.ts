import { AxisAllocator } from './axes'
import { ComposeError } from './errors'
import { areaRect, FULL_RECT, resolveGap } from './geometry'
import { collectLegends, effectiveGuides, isCollectedGroup, namespaceLegendGroup } from './legend'
import { mergeFigureSettings } from './merge'
import { declaredAreas, placeChildren, trackSizes, type Placement } from './placement'
import { remapPanel, type RemappedPanel } from './remap'
import { assignTags } from './tags'
import { panelOccurrences, toNode, wrap } from './tree'
import type {
  AnnotationOwner, ComposeMeta, ComposeOptions, ComposeResult, ComposeWarning, CompositionNode, Figure, GuidesMode, Layout, Node,
  PanelMeta, PanelNode, Rect, SlotMeta, Trace,
} from './types'

export const DEFAULT_GAP = Object.freeze({ x: 0.08, y: 0.1 })
export const DEFAULT_MARGIN = Object.freeze({ t: 40, r: 20, b: 50, l: 60 })
const TITLE_BAND = 30, SUBTITLE_BAND = 20, CAPTION_BAND = 30
/** Plotly's default annotation font size, and the subtitle's lift above the plot area. */
const DEFAULT_TITLE_SIZE = 12, SUBTITLE_SHIFT = 24

interface Placed { node: PanelNode; occurrence: number; rect: Rect; mode: GuidesMode; scope: number | undefined }
/** A slot as the walk finds it; a panel slot's id is filled in once every panel id is known. */
type PendingSlot = SlotMeta & { placed?: number }

/** Composes the tree (or a figure, or an array of children) into one Plotly figure. */
export function compose(root: Node | Figure | Array<Node | Figure>, options: ComposeOptions = {}): ComposeResult {
  const node = Array.isArray(root) ? wrap(root) : toNode(root)
  return composeTree(node.kind === 'composition' ? node : wrap([node]), options, false)
}

/**
 * Composes a root composition. With `allowEmptyRoot` (recipe mode), empty
 * compositions compose instead of throwing: an empty root gives zero traces
 * with its page text and margins, an empty flowing group keeps its cell as
 * one add-only vacancy carrying its id, and an empty fixed group or root
 * reports its declared cells as vacancies.
 */
export function composeTree(top: CompositionNode, options: ComposeOptions, allowEmptyRoot: boolean): ComposeResult {
  const warnings: ComposeWarning[] = []
  const requestedGap = { x: options.gap?.x ?? DEFAULT_GAP.x, y: options.gap?.y ?? DEFAULT_GAP.y }
  const explicitGap = { x: options.gap?.x !== undefined, y: options.gap?.y !== undefined }

  // Lay out the tree: each placed panel occurrence gets a cell, a guides mode and a collection scope.
  const placed: Placed[] = []
  const slots: PendingSlot[] = []
  const dropped: { node: PanelNode; occurrence: number; warning: ComposeWarning }[] = []
  let occurrence = 0
  let scopes = 0
  const walk = (node: CompositionNode, container: Rect, mode: GuidesMode, scope: number | undefined, at?: { parent: string | null; index: number }) => {
    const count = node.children.length
    const parent = node.id ?? null
    const empty = count === 0 && allowEmptyRoot
    const declared = declaredAreas(node.layout)
    if (empty && declared === undefined) {
      // An empty flowing root has nothing to place; an empty flowing group keeps its cell as one add-only vacancy.
      if (at !== undefined) slots.push({ kind: 'vacancy', id: parent, parent: at.parent, index: at.index, rect: container, ...(parent === null ? {} : { addTarget: { into: parent, at: 0 } }) })
      return
    }
    const placement: Placement = empty
      ? { nrow: declared!.nrow, ncol: declared!.ncol, areas: [], dropped: 0 }
      : placeChildren(node.layout, count)
    const tracks = { widths: trackSizes(node.layout.widths, placement.ncol), heights: trackSizes(node.layout.heights, placement.nrow) }
    const gap = resolveGap(requestedGap, explicitGap, container, placement.ncol, placement.nrow)
    const warning: ComposeWarning = { code: 'dropped-panels', message: `${placement.dropped} child(ren) had no design area and were dropped.`, panels: [] }
    if (placement.dropped > 0) warnings.push(warning)
    const addTarget = (at: number) => (parent === null ? {} : { addTarget: { into: parent, at } })
    node.children.forEach((raw, i) => {
      const child = toNode(raw)
      const area = placement.areas[i]
      if (area === undefined) {
        const skipped = child.kind === 'composition' ? panelOccurrences(child) : child.kind === 'panel' ? [child] : []
        for (const panel of skipped) dropped.push({ node: panel, occurrence: occurrence++, warning })
        return
      }
      const rect = areaRect(area, tracks, container, gap)
      if (child.kind === 'panel') {
        slots.push({ kind: 'panel', id: null, parent, index: i, rect, placed: placed.length })
        placed.push({ node: child, occurrence: occurrence++, rect, mode, scope })
      } else if (child.kind === 'spacer') {
        slots.push({ kind: 'spacer', id: child.id ?? null, parent, index: i, rect, ...addTarget(i) })
      } else {
        if (child.annotation !== undefined) {
          warnings.push({ code: 'nested-annotation-ignored', message: 'Only the root composition\'s annotation is used.' })
        }
        const childMode = effectiveGuides(mode, child.layout.guides)
        const childScope = childMode !== 'collect' ? undefined : mode === 'collect' ? scope : ++scopes
        walk(child, rect, childMode, childScope, { parent, index: i })
      }
    })
    // Declared areas or fixed-grid cells no child occupies are add-only vacancies.
    declared?.areas.slice(count).forEach((area, k) => {
      slots.push({ kind: 'vacancy', id: null, parent, index: count + k, rect: areaRect(area, tracks, container, gap), ...addTarget(count + k) })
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

  // Contents enter the figure in creation order (`panelOrder`); cells and tags follow the tree.
  const order = rankPanels(ids, options.panelOrder)
  const alloc = new AxisAllocator()
  const remapped: RemappedPanel[] = new Array(placed.length)
  for (const i of order) remapped[i] = remapPanel(placed[i]!.node.figure, placed[i]!.rect, alloc, ids[i] as string)
  for (const i of order) warnings.push(...remapped[i]!.warnings)
  const merged = mergeFigureSettings(
    order.map(i => ({
      id: ids[i] as string,
      layout: placed[i]!.node.figure.layout ?? {},
      traceTypes: placed[i]!.node.figure.data.map(t => t.type ?? 'scatter'),
    })),
    options.onModeConflict ?? 'refuse',
  )
  warnings.push(...merged.warnings)
  const traces = collectLegends(order.map(i => ({ traces: remapped[i]!.traces, mode: placed[i]!.mode, scope: placed[i]!.scope })))

  // Decorations: each panel's own, then panel titles, tags, subtitle and caption.
  const tags = assignTags(top, top.annotation)
  const annotations: Layout[] = []
  const owners: AnnotationOwner[] = []
  for (const r of remapped) { annotations.push(...r.annotations); owners.push(...r.annotationOwners) }
  const shapes: Layout[] = []
  const images: Layout[] = []
  const selections: Layout[] = []
  const shapeStart: number[] = new Array(placed.length)
  order.forEach((i, rank) => {
    const r = remapped[i]!
    shapeStart[i] = shapes.length
    for (const shape of r.shapes) shapes.push(namespaceLegendGroup(shape, rank))
    images.push(...r.images)
    selections.push(...r.selections)
  })
  const panels: PanelMeta[] = placed.map((p, i) => {
    const r = remapped[i]!
    return { id: ids[i] as string, rect: p.rect, axes: r.axes, axisMap: r.axisMap, shapeStart: shapeStart[i]!, shapeCount: r.shapes.length,
      ...(r.shapeSourceIndices && { shapeSourceIndices: r.shapeSourceIndices }), meta: r.meta }
  })
  const corner = (rect: Rect) => ({ x: rect.x0, y: rect.y1, xref: 'paper', yref: 'paper', yanchor: 'bottom', showarrow: false })
  placed.forEach((p, i) => {
    const { title, titleFont } = remapped[i]!
    if (title === undefined) return
    annotations.push({ text: title, ...corner(p.rect), xanchor: 'left', ...(titleFont && { font: titleFont }) })
    owners.push({ kind: 'panel-title', panel: ids[i] as string })
  })
  placed.forEach((p, i) => {
    const tag = tags[p.occurrence]
    if (!tag) return
    annotations.push({ text: tag, ...corner(p.rect), xanchor: 'right', xshift: -4, font: { size: 14 } })
    owners.push({ kind: 'tag', panel: ids[i] as string })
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
    owners.push({ kind: 'subtitle' })
  }
  if (note.caption !== undefined) {
    annotations.push({ text: note.caption, x: 1, y: 0, xref: 'paper', yref: 'paper', xanchor: 'right', yanchor: 'top', yshift: -36, showarrow: false })
    owners.push({ kind: 'caption' })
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
  for (const i of order) Object.assign(layout, remapped[i]!.axisLayout)
  Object.assign(layout, { annotations, shapes, images, margin })
  if (selections.length > 0) layout.selections = selections
  if (note.title !== undefined) {
    layout.title = { text: note.title, x: 0, xref: 'paper', xanchor: 'left', y: 1, yref: 'container', yanchor: 'top', pad: { t: 8 } }
  }
  if (options.width !== undefined) layout.width = options.width
  if (options.height !== undefined) layout.height = options.height
  if (placed.some(p => p.node.figure.layout?.showlegend === true) || data.some(t => isCollectedGroup(t.legendgroup))) layout.showlegend = true
  const meta: ComposeMeta = {
    version: '0.2',
    panels,
    traces: order.flatMap(i => remapped[i]!.traces.map((_, index) => ({ panel: ids[i] as string, index }))),
    annotations: owners,
    slots: slots.map(({ placed: at, ...slot }) => (at === undefined ? slot : { ...slot, id: ids[at] as string })),
    activeLinkIds: [],
  }
  layout.meta = { compose: meta }
  return { data, layout, warnings }
}

/** Indices into the placed panels, in `panelOrder` (tree order without it). */
function rankPanels(ids: readonly string[], panelOrder: readonly string[] | undefined): number[] {
  if (panelOrder === undefined) return ids.map((_, i) => i)
  if (!Array.isArray(panelOrder)) throw new ComposeError('invalid-panel-order', 'panelOrder must be an array of panel ids.')
  const position = new Map(ids.map((id, i) => [id, i]))
  const seen = new Set<string>()
  const order: number[] = []
  for (const id of panelOrder) {
    const at = position.get(id)
    if (at === undefined) continue
    if (seen.has(id)) throw new ComposeError('invalid-panel-order', `panelOrder lists panel "${id}" twice.`, [id])
    seen.add(id)
    order.push(at)
  }
  const missing = ids.filter(id => !seen.has(id))
  if (missing.length > 0) throw new ComposeError('invalid-panel-order', `panelOrder misses placed panel(s): ${missing.join(', ')}.`, missing)
  return order
}
