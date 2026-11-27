import { axisIdFromKey, layoutKeyFor } from '../axes'
import { idNumber } from '../recipe/ids'
import {
  removeNote, setAxisRange, setAxisTitle, setColourBarPosition, setFigureText, setLegendPosition, setPanelTitle, setPanelTitlePosition, setShapeVisibility,
  setSliceVisibility, setSourceAnnotation, setTraceVisibility, updateNote,
} from '../recipe/edits'
import { isAutoAnchor } from '../remap'
import { ownerKey, resolveSource, type ResolvedSource } from '../recipe/sources'
import { allPanels, findNode } from '../recipe/tree'
import type { AnnotationPatch, AxisFacts, GuidePosition, Recipe, SourceMap } from '../recipe/types'
import type { ComposeMeta, ComposeResult, ComposeWarning, Layout, PanelMeta } from '../types'

export type PlotlyEvent =
  | { type: 'relayout'; data: Record<string, unknown> }
  | { type: 'restyle'; data: [Record<string, unknown>, number[]] }
  | { type: 'update'; data: { data: [Record<string, unknown>, number[]] | undefined; layout: Record<string, unknown> } }

export interface MapContext {
  recipe: Recipe
  /** The canonical figure the event's render showed; its compose metadata names the active links. */
  figure: ComposeResult
  sources: SourceMap
  /** Live facts of an output axis, measured by the editor. */
  facts(outputAxis: string): AxisFacts | undefined
  /** The drawn size of composed annotation `index`, as fractions of the plotting area; measured by the editor. */
  annotationSize?(index: number): { width: number; height: number } | undefined
  /** The plotting area and figure size in px of the render that emitted the event; a guide drag converts through it (guides plan, M3). */
  pageBounds?(): PageBounds | undefined
}

/** A drawn figure's plotting area (`l`, `t`, `w`, `h`) inside its full size (`width`, `height`), in px. */
export interface PageBounds { l: number; t: number; w: number; h: number; width: number; height: number }

export interface MappedEvent {
  apply: ((r: Recipe) => Recipe) | null
  cause: string
  coalesceKey?: string
  /** True when some part of the event must be undone on screen (a re-render snaps it back). */
  revert: boolean
  warnings: ComposeWarning[]
}

type Op = (r: Recipe) => Recipe
type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const ANNOTATION = /^annotations\[(\d+)\]\.(text|x|y|ax|ay)$/
const SHAPE = /^shapes\[(\d+)\]\.visible$/
const AXIS = /^([xy]axis\d*)\.(range(?:\[([01])\])?|autorange|title\.text|title)$/
const LEGEND = /^(legend\d*)\.(x|y)$/
const BAR = /^(?:(marker|line)\.)?colorbar\.(x|y)$/
const AXIS_BAR = /^(coloraxis\d*)\.colorbar\.(x|y)$/
const X_ANCHORS = ['left', 'center', 'right'], Y_ANCHORS = ['top', 'middle', 'bottom']
/** A double-click autoscale, decided per member of the axes that zoom together. */
const AUTOSCALE = 'autoscale' as const

/**
 * The source axes that zoom with (panel, axis) in the render the event came from (axis collection, Task 11): the
 * members of its active recipe links and of its collected axis runs (`meta.compose.collectedAxes`), joined through any
 * member they share. The axis itself is always first.
 */
export function effectiveComponent(ctx: MapContext, panel: string, axis: string): readonly { panel: string; axis: string }[] {
  const meta = (ctx.figure.layout.meta as { compose: ComposeMeta }).compose
  const active = new Set(meta.activeLinkIds)
  const groups: { panel: string; axis: string }[][] = [
    ...(ctx.recipe.links ?? []).filter(l => active.has(l.id)).map(l => l.members.map(m => ({ panel: m.panel, axis: m.axis }))),
    ...(meta.collectedAxes ?? []).filter(r => r.kind === 'axes').map(r => r.members.map(m => ({ panel: m.panel, axis: m.axis }))),
  ]
  const key = (m: { panel: string; axis: string }) => `${m.panel}|${m.axis}`
  const seen = new Map([[`${panel}|${axis}`, { panel, axis }]])
  for (let grew = true; grew;) {
    grew = false
    for (const group of groups) {
      if (!group.some(m => seen.has(key(m)))) continue
      for (const m of group) if (!seen.has(key(m))) { seen.set(key(m), m); grew = true }
    }
  }
  return [...seen.values()]
}

/**
 * The anchors Plotly draws a guide with when it names none of its own (T22, measured on both bundles). A legend's
 * `auto` anchor resolves by thirds of its position (right from 2/3, left to 1/3, else centre; top from 2/3, bottom to
 * 1/3, else middle); unset, its x anchor is `left`, and its y anchor `auto` when vertical, `top` when horizontal.
 * A bar defaults by orientation and reference: vertical `left` (paper) or `right` (container) and `middle`;
 * horizontal `center` and `bottom` (paper) or `top` (container).
 */
export function resolveAnchors(kind: 'legend' | 'bar', guide: Obj): { xanchor: GuidePosition['xanchor']; yanchor: GuidePosition['yanchor'] } {
  const own = (value: unknown, names: readonly string[]) => (names.includes(value as string) ? value as never : undefined)
  const horizontal = guide.orientation === 'h'
  if (kind === 'bar') {
    const container = (ref: unknown) => ref === 'container'
    return {
      xanchor: own(guide.xanchor, X_ANCHORS) ?? (horizontal ? 'center' : container(guide.xref) ? 'right' : 'left'),
      yanchor: own(guide.yanchor, Y_ANCHORS) ?? (horizontal ? (container(guide.yref) ? 'top' : 'bottom') : 'middle'),
    }
  }
  const at = (value: unknown, fallback: number) => (finiteNumber(value) ? value : fallback)
  const x = at(guide.x, horizontal ? 0 : 1.02), y = at(guide.y, horizontal ? -0.1 : 1)
  const byThirdsX = x >= 2 / 3 ? 'right' : x <= 1 / 3 ? 'left' : 'center'
  const byThirdsY = y >= 2 / 3 ? 'top' : y <= 1 / 3 ? 'bottom' : 'middle'
  const yAuto = guide.yanchor === 'auto' || (guide.yanchor === undefined && !horizontal)
  return {
    xanchor: own(guide.xanchor, X_ANCHORS) ?? (guide.xanchor === 'auto' ? byThirdsX : 'left'),
    yanchor: own(guide.yanchor, Y_ANCHORS) ?? (yAuto ? byThirdsY : 'top'),
  }
}
const finiteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/**
 * Where to store a dropped auto-anchored paper annotation, in cell-local units: its centre when that lies in
 * the middle third, else its edge on that side, so compose's thirds rule (remap's `pinAutoAnchors`) anchors it
 * exactly where it was dropped. `at` is the dropped position of the side `anchor` the render pinned; `size` is
 * the box's local width or height.
 */
function storedAutoPosition(at: number, anchor: unknown, size: number, letter: 'x' | 'y'): number {
  const half = size / 2
  const [low, high] = letter === 'x' ? ['left', 'right'] : ['bottom', 'top']
  const centre = anchor === low ? at + half : anchor === high ? at - half : at
  if (letter === 'x') return centre < 1 / 3 ? centre - half : centre > 2 / 3 ? centre + half : centre
  const fromTop = 1 - centre
  return fromTop < 1 / 3 ? centre + half : fromTop > 2 / 3 ? centre - half : centre
}

/**
 * Turns one Plotly event into one recipe edit, using the owner table and
 * axis maps of the render that emitted it. Position edits on layout-placed
 * text and tag edits are reverted; view-only keys map to nothing.
 */
export function mapEvent(event: PlotlyEvent, ctx: MapContext): MappedEvent {
  const meta = (ctx.figure.layout.meta as { compose: ComposeMeta }).compose
  const ops: Op[] = []
  const warnings: ComposeWarning[] = []
  let cause = ''
  let coalesceKey: string | undefined
  let revert = false
  const note = (c: string) => { if (cause === '') cause = c }
  /** A move a person made that cannot be kept says so, once per event (editor usability, Task 7). */
  const reverted = (message: string) => { if (!warnings.some(w => w.code === 'move-reverted' && w.message === message)) warnings.push({ code: 'move-reverted', message }) }
  const UNSAVED = 'That move could not be saved; drag it again.'

  const layoutChanges = event.type === 'relayout' ? event.data : event.type === 'update' ? event.data.layout ?? {} : {}
  const restyle = event.type === 'restyle' ? event.data : event.type === 'update' ? event.data.data : undefined

  const sourceOf = (panel: string): ResolvedSource | undefined => {
    const node = findNode(ctx.recipe, panel)?.node
    return node?.kind === 'panel' ? resolveSource(ctx.sources, node.source) : undefined
  }
  const panelMeta = (id: string): PanelMeta | undefined => meta.panels.find(p => p.id === id)
  /** The panel and source axis behind an output axis. */
  const ownerOfAxis = (outputAxis: string) => {
    for (const p of meta.panels) {
      const entry = Object.entries(p.axisMap).find(([, out]) => out === outputAxis)
      if (entry) return { panel: p.id, axis: entry[0], output: outputAxis }
    }
    return undefined
  }

  // ---- Annotations, grouped by index.
  const annotationEdits = new Map<number, Obj>()
  const axisEdits = new Map<string, Obj>()
  for (const [key, value] of Object.entries(layoutChanges)) {
    const a = ANNOTATION.exec(key)
    if (a) { const i = Number(a[1]); annotationEdits.set(i, { ...(annotationEdits.get(i) ?? {}), [a[2]!]: value }); continue }
    const x = AXIS.exec(key)
    if (x) { const edits = axisEdits.get(x[1]!) ?? {}; edits[x[3] !== undefined ? `range[${x[3]}]` : x[2]!] = value; axisEdits.set(x[1]!, edits); continue }
    if (key === 'title.subtitle.text') {
      note('figure-title')
      ops.push(r => setFigureText(r, { subtitle: typeof value === 'string' && value.trim() !== '' ? value : null }))
      continue
    }
    if (key === 'title.text' || (key === 'title' && typeof value === 'string')) {
      note('figure-title')
      ops.push(r => setFigureText(r, { title: typeof value === 'string' && value !== '' ? value : null }))
    }
  }
  const composed = Array.isArray(ctx.figure.layout.annotations) ? (ctx.figure.layout.annotations as Obj[]) : []
  for (const [i, edit] of annotationEdits) {
    const owner = meta.annotations[i]
    if (owner === undefined || owner.kind === 'internal') continue
    const text = edit.text
    const moved = ['x', 'y', 'ax', 'ay'].some(k => k in edit)
    const textOrNull = typeof text === 'string' && text !== '' ? text : null
    switch (owner.kind) {
      case 'panel-note': case 'page-note': {
        if (text !== undefined && textOrNull === null) { note('edit-text'); ops.push(r => removeNote(r, owner.note)); break }
        const patch: Obj = {}
        if (text !== undefined) { patch.text = text; note('edit-text') }
        if (moved) {
          note('move-text')
          const rect = owner.kind === 'panel-note' ? panelMeta(owner.panel)?.rect : undefined
          if (typeof edit.x === 'number') patch.x = rect ? (edit.x - rect.x0) / (rect.x1 - rect.x0) : edit.x
          if (typeof edit.y === 'number') patch.y = rect ? (edit.y - rect.y0) / (rect.y1 - rect.y0) : edit.y
        }
        if (Object.keys(patch).length > 0) ops.push(r => updateNote(r, owner.note, patch))
        break
      }
      case 'source': {
        const source = sourceOf(owner.panel)
        const rect = panelMeta(owner.panel)?.rect
        if (!source || !rect) break
        const items = Array.isArray(source.figure.layout?.annotations) ? (source.figure.layout!.annotations as unknown[]) : []
        const key = ownerKey('annotation', items, owner.index, source.revision)
        const shown = composed[i] ?? {}
        const patch: AnnotationPatch = {}
        if (text !== undefined) { patch.text = String(text); note('edit-text') }
        // Paper coordinates were mapped into the cell at compose time; data coordinates and pixel offsets stay as they are.
        if (edit.x !== undefined) patch.x = shown.xref === 'paper' && typeof edit.x === 'number' ? (edit.x - rect.x0) / (rect.x1 - rect.x0) : edit.x
        if (edit.y !== undefined) patch.y = shown.yref === 'paper' && typeof edit.y === 'number' ? (edit.y - rect.y0) / (rect.y1 - rect.y0) : edit.y
        // Compose pins an auto-anchored paper annotation without an arrow to a side by its position; store the
        // dropped box so the next compose picks the side that keeps it where it was dropped.
        const raw = isObj(items[owner.index]) ? (items[owner.index] as Obj) : {}
        const size = moved && raw.showarrow === false ? ctx.annotationSize?.(i) : undefined
        if (size && typeof patch.x === 'number' && shown.xref === 'paper' && isAutoAnchor('x', raw.xanchor)) {
          patch.x = storedAutoPosition(patch.x, shown.xanchor, size.width / (rect.x1 - rect.x0), 'x')
        }
        if (size && typeof patch.y === 'number' && shown.yref === 'paper' && isAutoAnchor('y', raw.yanchor)) {
          patch.y = storedAutoPosition(patch.y, shown.yanchor, size.height / (rect.y1 - rect.y0), 'y')
        }
        if (typeof edit.ax === 'number') patch.ax = edit.ax
        if (typeof edit.ay === 'number') patch.ay = edit.ay
        if (moved) note('move-text')
        ops.push(r => setSourceAnnotation(r, owner.panel, key, patch))
        break
      }
      case 'panel-title': {
        if (text !== undefined) { note('edit-text'); ops.push(r => setPanelTitle(r, owner.panel, textOrNull)) }
        if (!moved) break
        // A dragged title stores its anchor as drawn: kept inside the cell, relative to the plotting area (Task 15). A
        // coordinate the event leaves out is the title's as drawn; a drop where it is drawn changes nothing.
        const placed = panelMeta(owner.panel), shown = composed[i] ?? {}
        const x = typeof edit.x === 'number' ? edit.x : shown.x, y = typeof edit.y === 'number' ? edit.y : shown.y
        const w = placed ? placed.rect.x1 - placed.rect.x0 : 0, h = placed ? placed.rect.y1 - placed.rect.y0 : 0
        if (!placed || !finiteNumber(x) || !finiteNumber(y) || !(w > 0) || !(h > 0)) { revert = true; reverted(UNSAVED); break }
        const { rect, cell } = placed
        const ax = Math.min(cell.x1, Math.max(cell.x0, x)), ay = Math.min(cell.y1, Math.max(cell.y0, y))
        // A drop outside the cell stops at its edge, and says so; one kept where the title already is redraws it
        // there, since Plotly still shows it where it was dropped (M4 gate).
        const kept = ax !== x || ay !== y
        if (kept) reverted("A panel title stays within its plot's area.")
        if (Math.abs(ax - (shown.x as number)) < 1e-12 && Math.abs(ay - (shown.y as number)) < 1e-12) { if (kept) revert = true; break }
        note('move-text')
        const at = { x: (ax - rect.x0) / w, y: (ay - rect.y0) / h }
        ops.push(r => setPanelTitlePosition(r, owner.panel, at))
        break
      }
      case 'subtitle': case 'caption':
        if (moved) { revert = true; reverted(`The ${owner.kind} stays in place.`) }
        if (text !== undefined) { note('edit-text'); ops.push(r => setFigureText(r, { [owner.kind]: textOrNull })) }
        break
      case 'tag':
        revert = true
        if (text !== undefined) warnings.push({ code: 'tags-follow-order', message: 'Tags follow panel order; edit tagLevels to change them.', panels: [owner.panel] })
        break
      case 'axis-title': {
        // A collected run's shared title (axis collection, Task 12): it is placed by compose, so a move snaps back;
        // its text is every member's axis title, edited as one step.
        if (moved) { revert = true; reverted('A shared axis title stays in place.') }
        const run = (meta.collectedAxes ?? []).find(c => c.id === owner.run)
        if (text !== undefined && run) { note('axis-title'); ops.push(r => run.members.reduce((acc, m) => setAxisTitle(acc, m.panel, m.axis, textOrNull), r)) }
        break
      }
    }
  }

  // ---- Axes: titles, then ranges (propagated through the links active in this render).
  const ranges = new Map<string, [number | string, number | string] | typeof AUTOSCALE>() // output axis → value
  for (const [axisKey, edit] of axisEdits) {
    const output = axisIdFromKey(axisKey)
    const owner = output === null ? undefined : ownerOfAxis(output)
    if (!owner) continue
    const title = edit['title.text'] ?? (typeof edit.title === 'string' ? edit.title : undefined)
    if (title !== undefined) {
      note('axis-title')
      // The kept title of a collected title run stands for every member: an edit sets them all (Task 12).
      const run = (meta.collectedAxes ?? []).find(c => c.kind === 'titles' && c.kept.panel === owner.panel && c.kept.axis === owner.axis)
      const members = run ? run.members : [owner]
      const value = typeof title === 'string' && title !== '' ? title : null
      ops.push(r => members.reduce((acc, m) => setAxisTitle(acc, m.panel, m.axis, value), r))
    }
    const shown = isObj(ctx.figure.layout[axisKey]) ? (ctx.figure.layout[axisKey] as Obj) : {}
    const previous = Array.isArray(shown.range) ? shown.range : undefined
    const pair = Array.isArray(edit.range) && edit.range.length === 2 ? edit.range
      : edit['range[0]'] !== undefined || edit['range[1]'] !== undefined
        ? [edit['range[0]'] ?? previous?.[0], edit['range[1]'] ?? previous?.[1]] : undefined
    if (pair && pair[0] !== undefined && pair[1] !== undefined) ranges.set(owner.output, [pair[0] as number, pair[1] as number])
    else if (edit.autorange === true) ranges.set(owner.output, AUTOSCALE)
  }
  if (ranges.size > 0) {
    note('zoom')
    // Every axis that zooms with this one (axis collection, Task 11): its active links and collected runs, joined.
    // A zoom saves its range on each, as one step; an autoscale lets each member's own source decide (spec §6.3):
    // a fixed source range gets an automatic override, an automatic one is cleared.
    const autoscaleOf = (panel: string, axis: string) => {
      const source = sourceOf(panel)
      const definition = source?.figure.layout?.[layoutKeyFor(source.figure.layout, axis)]
      // Fixed exactly as compose reads it (M3 gate): a range with no autorange, or autorange false. A reversed or partly
      // automatic source stays automatic, so clearing the override keeps its direction.
      const fixed = isObj(definition) && Array.isArray(definition.range) && (definition.autorange === undefined || definition.autorange === false)
      return fixed ? 'auto' as const : undefined
    }
    const members = new Map<string, { panel: string; axis: string; output: string; value: [number | string, number | string] | 'auto' | undefined }>()
    for (const [output, value] of ranges) {
      const owner = ownerOfAxis(output)!
      for (const m of effectiveComponent(ctx, owner.panel, owner.axis)) {
        const key = `${m.panel}|${m.axis}`, out = panelMeta(m.panel)?.axisMap[m.axis]
        if (out !== undefined && !members.has(key)) members.set(key, { ...m, output: out, value: value === AUTOSCALE ? autoscaleOf(m.panel, m.axis) : value })
      }
    }
    for (const m of members.values()) {
      const facts = Array.isArray(m.value) ? ctx.facts(m.output) : undefined
      ops.push(r => setAxisRange(r, m.panel, m.axis, m.value, facts))
    }
    coalesceKey = `range:${[...members.keys()].sort().join(',')}`
  }

  // ---- Figure-wide pie labels: diff against what the render showed.
  if ('hiddenlabels' in layoutChanges) {
    const before = new Set(Array.isArray(ctx.figure.layout.hiddenlabels) ? (ctx.figure.layout.hiddenlabels as unknown[]).map(String) : [])
    const after = new Set(Array.isArray(layoutChanges.hiddenlabels) ? (layoutChanges.hiddenlabels as unknown[]).map(String) : [])
    const sourceHidden = new Set(firstSourceHiddenLabels(ctx))
    for (const label of new Set([...before, ...after])) {
      if (before.has(label) === after.has(label)) continue
      note('legend')
      const hidden = after.has(label)
      const value = hidden ? (sourceHidden.has(label) ? undefined : false) : (sourceHidden.has(label) ? true : undefined)
      ops.push(r => setSliceVisibility(r, label, value))
    }
  }

  // ---- Shapes: single-shape keys or a full array replacement, diffed against the render.
  const shownShapes = Array.isArray(ctx.figure.layout.shapes) ? (ctx.figure.layout.shapes as Obj[]) : []
  const shapeValues = new Map<number, unknown>()
  for (const [key, value] of Object.entries(layoutChanges)) {
    const s = SHAPE.exec(key)
    if (s) shapeValues.set(Number(s[1]), value)
  }
  if (Array.isArray(layoutChanges.shapes)) {
    (layoutChanges.shapes as unknown[]).forEach((shape, i) => {
      const visible = isObj(shape) ? shape.visible : undefined
      if (visible !== (shownShapes[i]?.visible)) shapeValues.set(i, visible)
    })
  }
  for (const [i, visible] of shapeValues) {
    const placed = meta.panels.find(p => i >= p.shapeStart && i < p.shapeStart + p.shapeCount)
    const source = placed && sourceOf(placed.id)
    if (!placed || !source) continue
    const items = Array.isArray(source.figure.layout?.shapes) ? (source.figure.layout!.shapes as unknown[]) : []
    const offset = i - placed.shapeStart
    const index = placed.shapeSourceIndices?.[offset] ?? offset
    const original = isObj(items[index]) ? (items[index] as Obj).visible : undefined
    const value = visible === 'legendonly' ? 'legendonly' : visible === true || visible === undefined ? (original === undefined || original === true ? undefined : true) : null
    if (value === null) continue
    note('legend')
    const key = ownerKey('shape', items, index, source.revision)
    ops.push(r => setShapeVisibility(r, placed.id, key, value))
  }

  // ---- Guide drags (guides plan, M3): a dragged legend or colour bar becomes a stored page position. Plotly reports
  // the dropped position in paper fractions of the plotting area the drag was measured against (measured on both
  // bundles), which is the area of the render that emitted the event: by the time the event fires, Plotly has
  // redrawn the guide and may have moved the plotting area. Compose writes guides in paper coordinates.
  const legendDrops = new Map<string, Obj>()
  for (const [key, value] of Object.entries(layoutChanges)) {
    const m = LEGEND.exec(key)
    if (m) legendDrops.set(m[1]!, { ...(legendDrops.get(m[1]!) ?? {}), [m[2]!]: value })
  }
  const barDrops = new Map<string, Obj>() // host ('' | 'marker' | 'line') → reported x, y
  for (const [key, value] of Object.entries(restyle?.[0] ?? {})) {
    const m = BAR.exec(key)
    if (m) barDrops.set(m[1] ?? '', { ...(barDrops.get(m[1] ?? '') ?? {}), [m[2]!]: value })
  }
  const axisDrops = new Map<string, Obj>() // output colour-axis id → reported x, y (guides plan, M4)
  for (const [key, value] of Object.entries(layoutChanges)) {
    const m = AXIS_BAR.exec(key)
    if (m) axisDrops.set(m[1]!, { ...(axisDrops.get(m[1]!) ?? {}), [m[2]!]: value })
  }
  const bounds = legendDrops.size > 0 || barDrops.size > 0 || axisDrops.size > 0 ? ctx.pageBounds?.() : undefined
  const clamp = (v: number) => Math.min(1, Math.max(0, v))
  /** A paper fraction of the live plotting area as a page fraction (y up). */
  const toPage = (letter: 'x' | 'y', paper: number, b: PageBounds) =>
    letter === 'x' ? (b.l + paper * b.w) / b.width : 1 - (b.t + (1 - paper) * b.h) / b.height
  /** Where a drawn guide is now, as a page fraction (compose writes guides in paper coordinates). */
  const shownPage = (letter: 'x' | 'y', shown: Obj, b: PageBounds) => toPage(letter, finiteNumber(shown[letter]) ? shown[letter] : 0.5, b)
  for (const [id, drop] of legendDrops) {
    revert = true
    const owner = meta.legends.find(l => l.id === id)?.owner
    const ownerId = owner === undefined ? undefined : owner.kind === 'panel' ? owner.panel : owner.composition ?? undefined
    if (bounds === undefined || ownerId === undefined) { reverted(UNSAVED); continue }
    const shown = isObj(ctx.figure.layout[id]) ? (ctx.figure.layout[id] as Obj) : {}
    const page = (letter: 'x' | 'y') => clamp(finiteNumber(drop[letter]) ? toPage(letter, drop[letter], bounds) : shownPage(letter, shown, bounds))
    const at: GuidePosition = { x: page('x'), y: page('y'), ...resolveAnchors('legend', shown) }
    note('move-legend')
    ops.push(r => setLegendPosition(r, ownerId, at))
  }
  if (barDrops.size > 0) {
    revert = true
    const indices = restyle?.[1] ?? ctx.figure.data.map((_, i) => i)
    for (const [host, drop] of barDrops) {
      indices.forEach((traceIndex, k) => {
        const owner = meta.traces[traceIndex], source = owner && sourceOf(owner.panel), trace = ctx.figure.data[traceIndex]
        if (bounds === undefined || !owner || !source || !trace) { reverted(UNSAVED); return }
        const container = host === '' ? trace : trace[host]
        const shown = isObj(container) && isObj(container.colorbar) ? (container.colorbar as Obj) : {}
        const reported = (letter: 'x' | 'y') => { const v = drop[letter]; return Array.isArray(v) ? v[k % v.length] : v }
        const page = (letter: 'x' | 'y') => { const now = reported(letter); return clamp(finiteNumber(now) ? toPage(letter, now, bounds) : shownPage(letter, shown, bounds)) }
        const at: GuidePosition = { x: page('x'), y: page('y'), ...resolveAnchors('bar', shown) }
        const key = ownerKey('trace', source.figure.data, owner.index, source.revision)
        note('move-colour-bar')
        ops.push(r => setColourBarPosition(r, owner.panel, key, at))
      })
    }
  }

  // A shared colour axis's bar: stored on the panel and source axis the render records as its owner (review P2).
  for (const [out, drop] of axisDrops) {
    revert = true
    const recorded = meta.colorAxes?.find(a => a.id === out)
    const owner = recorded === undefined ? undefined : { panel: recorded.panel, id: recorded.axis }
    const axis = isObj(ctx.figure.layout[out]) ? (ctx.figure.layout[out] as Obj) : {}
    const shown = isObj(axis.colorbar) ? (axis.colorbar as Obj) : {}
    if (bounds === undefined || owner === undefined) { reverted(UNSAVED); continue }
    const page = (letter: 'x' | 'y') => clamp(finiteNumber(drop[letter]) ? toPage(letter, drop[letter], bounds) : shownPage(letter, shown, bounds))
    const at: GuidePosition = { x: page('x'), y: page('y'), ...resolveAnchors('bar', shown) }
    const { panel, id } = owner
    note('move-colour-bar')
    ops.push(r => setColourBarPosition(r, panel, `coloraxis:${id}`, at))
  }

  // ---- Trace visibility from restyle or update.
  if (restyle && restyle[0] && 'visible' in restyle[0]) {
    const indices = restyle[1] ?? ctx.figure.data.map((_, i) => i)
    const values = restyle[0].visible
    indices.forEach((traceIndex, k) => {
      const visible = Array.isArray(values) ? values[k % values.length] : values
      const owner = meta.traces[traceIndex]
      const source = owner && sourceOf(owner.panel)
      if (!owner || !source) return
      const original = (source.figure.data[owner.index] as Obj | undefined)?.visible
      const value = visible === 'legendonly' ? 'legendonly' : visible === true ? (original === undefined || original === true ? undefined : true) : null
      if (value === null) return
      note('legend')
      const key = ownerKey('trace', source.figure.data, owner.index, source.revision)
      ops.push(r => setTraceVisibility(r, owner.panel, key, value))
    })
  }

  return {
    apply: ops.length > 0 ? (r: Recipe) => ops.reduce((acc, op) => op(acc), r) : null,
    cause: cause || 'none',
    ...(coalesceKey !== undefined && { coalesceKey }),
    revert,
    warnings,
  }
}

/** The pie labels the sources themselves hide: the first source (in creation order) that sets `hiddenlabels`, as `compose` merges them. */
function firstSourceHiddenLabels(ctx: MapContext): string[] {
  const panels = allPanels(ctx.recipe).sort((a, b) => (idNumber(a.id) ?? 0) - (idNumber(b.id) ?? 0))
  for (const p of panels) {
    const layout: Layout | undefined = resolveSource(ctx.sources, p.source)?.figure.layout
    if (Array.isArray(layout?.hiddenlabels)) return (layout!.hiddenlabels as unknown[]).map(String)
  }
  return []
}
