import { AxisAllocator } from './axes'
import { ComposeError } from './errors'
import { areaRects, FULL_RECT, resolveGap } from './geometry'
import { barOf, guideStrip, isSourcePositioned, legendAllowance, visibleColourBars, type GuideFrame } from './guides'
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

/** A placed panel: its plotting area (`rect`), its cell (`rect` plus its strips) and the frame its bars use. */
interface Placed { node: PanelNode; occurrence: number; rect: Rect; cell: Rect; frame: GuideFrame; mode: GuidesMode; scope: number | undefined }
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

  // Colour-bar strips (guides plan, Task 5): pixels become paper units of the plot area, which is what paper
  // coordinates measure. A legend at Plotly's default place takes its width from the plot area, so it is
  // allowed for first. The top margin's panel-title room is not known yet and is left out of the estimate.
  const margin0 = (side: 't' | 'r' | 'b' | 'l') => {
    const value = options.margin?.[side]
    return value !== undefined && Number.isFinite(value) && value >= 0 ? value : DEFAULT_MARGIN[side]
  }
  const note0 = top.annotation ?? {}
  const figuresIn = (node: CompositionNode): Figure[] =>
    node.children.flatMap(raw => { const c = toNode(raw); return c.kind === 'panel' ? [c.figure] : c.kind === 'composition' ? figuresIn(c) : [] })
  const plotPx = {
    width: Math.max(1, (options.width ?? 700) - margin0('l') - margin0('r') - legendAllowance(figuresIn(top))),
    height: Math.max(1, (options.height ?? 450) - margin0('t') - margin0('b')
      - (note0.title !== undefined ? TITLE_BAND : 0) - (note0.subtitle !== undefined ? SUBTITLE_BAND : 0) - (note0.caption !== undefined ? CAPTION_BAND : 0)),
  }
  const strips = new Map<Figure, { r: number; b: number }>()
  /** A panel's strips in paper units: right for its vertical bars, bottom for horizontal ones. Floating bars take none. */
  const stripOf = (figure: Figure) => {
    let s = strips.get(figure)
    if (s === undefined) {
      const bars = figure.data.flatMap(t => visibleColourBars(t).map(host => barOf(t, host) ?? {})).filter(bar => !isSourcePositioned(bar))
      s = {
        r: guideStrip(bars.filter(b => b.orientation !== 'h'), 'v', plotPx) / plotPx.width,
        b: guideStrip(bars.filter(b => b.orientation === 'h'), 'h', plotPx) / plotPx.height,
      }
      strips.set(figure, s)
    }
    return s
  }
  const crowded: Array<{ warning: ComposeWarning; placedIndexes: number[] }> = []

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

    // Track strips: a column takes the widest right strip among the direct panel children ending in it, a row the
    // tallest bottom strip. Nested groups keep their strips inside their own tracks. Strips may take at most 35%.
    const cols = new Array<number>(placement.ncol).fill(0), rows = new Array<number>(placement.nrow).fill(0)
    const withBars = new Set<number>()
    node.children.forEach((raw, i) => {
      const child = toNode(raw), area = placement.areas[i]
      if (area === undefined || child.kind !== 'panel') return
      const s = stripOf(child.figure)
      if (s.r > 0 || s.b > 0) withBars.add(i)
      cols[area.r - 1] = Math.max(cols[area.r - 1]!, s.r)
      rows[area.b - 1] = Math.max(rows[area.b - 1]!, s.b)
    })
    const cap = (values: number[], size: number) => {
      const total = values.reduce((sum, v) => sum + v, 0)
      if (total <= 0.35 * size) return false
      values.forEach((v, k) => { values[k] = v * (0.35 * size) / total })
      return true
    }
    const capX = cap(cols, container.x1 - container.x0), capY = cap(rows, container.y1 - container.y0)
    const crowd = capX || capY
      ? { warning: { code: 'guides-crowded' as const, message: 'Colour bars need more room than 35% of their composition; their strips were narrowed and may overlap.', panels: [] as string[] }, placedIndexes: [] as number[] }
      : undefined
    if (crowd) { warnings.push(crowd.warning); crowded.push(crowd) }
    const trackStrips = { cols, rows }

    node.children.forEach((raw, i) => {
      const child = toNode(raw)
      const area = placement.areas[i]
      if (area === undefined) {
        const skipped = child.kind === 'composition' ? panelOccurrences(child) : child.kind === 'panel' ? [child] : []
        for (const panel of skipped) dropped.push({ node: panel, occurrence: occurrence++, warning })
        return
      }
      const { rect, cell } = areaRects(area, tracks, container, gap, trackStrips)
      if (child.kind === 'panel') {
        const frame: GuideFrame = {
          panel: rect,
          right: { x0: rect.x1, x1: cell.x1, y0: rect.y0, y1: rect.y1 },
          bottom: { x0: rect.x0, x1: rect.x1, y0: cell.y0, y1: rect.y0 },
        }
        if (crowd && withBars.has(i)) crowd.placedIndexes.push(placed.length)
        slots.push({ kind: 'panel', id: null, parent, index: i, rect: cell, placed: placed.length })
        placed.push({ node: child, occurrence: occurrence++, rect, cell, frame, mode, scope })
      } else if (child.kind === 'spacer') {
        slots.push({ kind: 'spacer', id: child.id ?? null, parent, index: i, rect: cell, ...addTarget(i) })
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
      slots.push({ kind: 'vacancy', id: null, parent, index: count + k, rect: areaRects(area, tracks, container, gap, trackStrips).cell, ...addTarget(count + k) })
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
  for (const entry of crowded) entry.warning.panels!.push(...entry.placedIndexes.map(i => ids[i] as string))

  // Contents enter the figure in creation order (`panelOrder`); cells and tags follow the tree.
  const order = rankPanels(ids, options.panelOrder)
  const alloc = new AxisAllocator()
  const remapped: RemappedPanel[] = new Array(placed.length)
  for (const i of order) remapped[i] = remapPanel(placed[i]!.node.figure, placed[i]!.rect, alloc, ids[i] as string, placed[i]!.frame)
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
    return { id: ids[i] as string, rect: p.rect, cell: p.cell, axes: r.axes, axisMap: r.axisMap, shapeStart: shapeStart[i]!, shapeCount: r.shapes.length,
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
