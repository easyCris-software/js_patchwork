import { emitTies, type LinkInput } from './collect/ties'
import { AxisAllocator, keyFromAxisId } from './axes'
import { ComposeError } from './errors'
import { areaRects, FULL_RECT, resolveGap, TrackSpaceError, type GapSpec } from './geometry'
import { textWidth } from './text'
import {
  axisRoom, barIdentity, barOf, colourAxisIdentity, drawnColourAxes, guideStrip, isSourcePositioned, LEGEND_GAP, legendEntries, legendSize, listsEntry, normalizeBar, PIE_LIKE, placeColourBars, placeLegend,
  showsLegend, visibleColourBars,
  floatAt, floatColourBar, type BarHost, type GroupTitle, type GuideFrame,
} from './guides'
import { withDataCache } from './data'
import { collectLegends, effectiveGuides, groupId, isCollectedGroup, namespaceLegendGroup } from './legend'
import { mergeFigureSettings } from './merge'
import { declaredAreas, freeSlots, placeChildren, trackSizes, type Placement } from './placement'
import { discoverAxes, remapPanel, type RemappedPanel } from './remap'
import { assignTags } from './tags'
import { findNodeById, panelOccurrences, toNode, wrap } from './tree'
import type {
  AnnotationOwner, Area, CollectedAxisRun, ComposeMeta, ComposeOptions, ComposeResult, ComposeWarning, CompositionNode, Figure, GuidePosition, GuidesMode, Layout, LegendMeta, Node,
  PanelMeta, PanelNode, Rect, SlotMeta, Trace,
} from './types'
import type { AxisFacts } from './recipe/types'
import { effectiveCollection } from './collect/options'
import { planGroup, type GroupPlan, type PlannedAxisRun, type PlannedTitleRun } from './collect/plan'
import { collectablePanel, collectableTitle, type AxisInput } from './collect/proof'
import type { RunCell } from './collect/runs'
import { collectedGaps, edgeNeed, edgeRoom, numberOf, severalLines, titleClearance, titleSize, type RoomCell, type RoomContext } from './collect/room'
import { sizeMargins, type MarginCap, type MarginRequest, type SizedMargins } from './collect/margins'

export const DEFAULT_GAP = Object.freeze({ x: 0.08, y: 0.1 })
export const DEFAULT_MARGIN = Object.freeze({ t: 40, r: 20, b: 50, l: 60 })
const TITLE_BAND = 30, SUBTITLE_BAND = 20, CAPTION_BAND = 30
/** The plot height an isolated slot's bottom guides always leave it, in CSS px (layout picker, maintainer review). */
const MIN_ISOLATED_PLOT_PX = 64
/** Plotly's default annotation font size, and the subtitle's lift above the plot area. */
const DEFAULT_TITLE_SIZE = 12, SUBTITLE_SHIFT = 24

/**
 * A placed panel: its plotting area (`rect`), its cell (`rect` plus its strips), the frame its bars use and, when it
 * owns one, its legend's place.
 */
interface Placed { node: PanelNode; occurrence: number; rect: Rect; cell: Rect; frame: GuideFrame; legend?: Layout; mode: GuidesMode; scope: number | undefined }
/** A legend to draw: its style, its estimated size in px, and whether it is horizontal (guides plan, M2). */
interface LegendPlan { style: Layout; size: { width: number; height: number }; horizontal: boolean }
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
/** Inputs only recipe mode supplies; not part of the public `ComposeOptions`. */
export interface ComposeInternal {
  /** Final trace visibility by panel id and source trace index (a recipe's legend clicks); it decides which bars draw. */
  visibility?: ReadonlyMap<string, ReadonlyMap<number, unknown>>
  /**
   * Dragged guides (guides plan, M3). A legend by its owner's id: a panel (its own legend) or the composition that
   * starts a collect scope (the scope's legend). Colour bars by panel id and source trace index, with the trace's
   * owner key for warnings. Each floats at its stored place and takes no strip room; one that no longer draws is
   * skipped with `stale-override`.
   */
  floating?: {
    legends?: ReadonlyMap<string, GuidePosition>
    bars?: ReadonlyMap<string, ReadonlyMap<number, { at: GuidePosition; key: string }>>
    /** Shared colour-axis bars by panel id and source axis id (guides plan, M4). */
    axes?: ReadonlyMap<string, ReadonlyMap<string, { at: GuidePosition; key: string }>>
  }
  /**
   * The margins, in px, Plotly drew this figure with last (the editor's previous render): a dragged guide's page
   * position is converted with them, since Plotly's automargin can widen the composed margins (review P2).
   */
  drawnMargins?: { t: number; r: number; b: number; l: number }
  /**
   * The automatic left and right margins `composeTree` sized for this pass (auto-margins plan, Task 4); a side the
   * caller set in `ComposeOptions.margin` wins over it.
   */
  sizedMargins?: { l?: number; r?: number }
  /**
   * Legend sizes, in px, the editor measured when it drew this recipe last (Task 18), by owner id: a panel (its own
   * legend) or the composition that starts a collect scope. A legend with one is planned at that size.
   */
  measuredLegends?: ReadonlyMap<string, { width: number; height: number }>
  /**
   * The recipe links that validated before compose (axis collection, Task 6), in recipe order. Compose ties each
   * link's members to its first and lists the ids in `meta.compose.activeLinkIds`.
   */
  links?: readonly LinkInput[]
  /**
   * Dragged panel titles by panel id (editor usability §4): each title's left-bottom anchor relative to its plotting
   * rectangle. Compose draws the anchor there, kept inside the panel's cell; the title room above the top row stays.
   */
  titles?: ReadonlyMap<string, { x: number; y: number }>
  /** Each panel's source axis facts at its current revision, by panel id and source axis id (axis collection). */
  axisFacts?: ReadonlyMap<string, Readonly<Record<string, AxisFacts>>>
}

/**
 * The ids of the panels a composition places, without data or geometry: a child with no design area is dropped, as
 * the layout walk drops it (axis collection, Task 6). Recipe links are validated against it before compose.
 */
export function placedPanelIds(top: CompositionNode): Set<string> {
  const out = new Set<string>()
  visitPlacedPanels(top, panel => { if (panel.id !== undefined) out.add(panel.id) })
  return out
}

function visitPlacedPanels(top: CompositionNode, fn: (panel: PanelNode, occurrence: number) => void) {
  let occurrence = 0
  const visit = (node: CompositionNode) => {
    if (node.children.length === 0) return
    const { areas } = placeChildren(node.layout, node.children.length)
    node.children.forEach((raw, i) => {
      const child = toNode(raw)
      if (child.kind === 'panel') {
        if (areas[i] !== undefined) fn(child, occurrence)
        occurrence++
      } else if (child.kind === 'composition') {
        if (areas[i] !== undefined) visit(child)
        else occurrence += panelOccurrences(child).length
      }
    })
  }
  visit(top)
}

/** Both settings lookup and final output allocate anonymous ids in placed occurrence order. */
const panelIdAllocator = (taken: Set<string>) => ({ node, occurrence }: { node: PanelNode; occurrence: number }) => {
  if (node.id !== undefined) return node.id
  let n = occurrence + 1
  while (taken.has(`panel-${n}`)) n++
  const id = `panel-${n}`
  taken.add(id)
  return id
}

export function composeTree(top: CompositionNode, options: ComposeOptions, allowEmptyRoot: boolean, internal: ComposeInternal = {}): ComposeResult {
  return withDataCache(() => {
    // Automatic side margins (auto-margins plan, Task 4; design §5): compose at the caller's margins or the floors,
    // size the sides the caller left open from what that layout's plots ask, and compose again only when a side
    // changed. Each pass is a whole composition; only the returned one's warnings and metadata are kept.
    const width = options.width ?? 700
    const set = { l: options.margin?.l, r: options.margin?.r }
    const solve = (requests: readonly MarginRequest[], floors: { l: number; r: number } = DEFAULT_MARGIN) => sizeMargins(requests, { width, set, floors })
    const at = (pass: Pass) => pass.result.layout.margin as { l: number; r: number }
    const differs = (sized: SizedMargins, pass: Pass) => sized.l !== at(pass).l || sized.r !== at(pass).r
    const again = (sized: SizedMargins) => composeTreeOnce(top, options, allowEmptyRoot, { ...internal, sizedMargins: { l: sized.l, r: sized.r } })
    const first = composeTreeOnce(top, options, allowEmptyRoot, internal)
    const sized = solve(first.requests)
    if (!differs(sized, first)) return withCaps(first.result, shortCaps(first, width, set, new Set()))
    let pass: Pass
    try {
      pass = again(sized)
    } catch (error) {
      // A valid layout stays usable: growth that leaves the tracks no room keeps the first one (design §5).
      if (!(error instanceof TrackSpaceError)) throw error
      return withCaps(first.result, shortCaps(first, width, set, grown(sized, first)))
    }
    // A fixed-pixel strip plus a fractional track gives inset clearance of the form offset + share × plotWidth.
    // Estimate both terms from the two actual placements. This retains the space the inset genuinely provides.
    // If the next layout crosses a strip cap or another breakpoint, one last correction can forgo that credit.
    const plotWidth = (p: Pass) => width - at(p).l - at(p).r
    const w0 = plotWidth(first), w1 = plotWidth(pass)
    for (const useObservedInset of [true, false]) {
      const short = new Set(shortOf(pass, width))
      if (!short.size) break
      const requests = pass.requests.map(q => {
        if (!short.has(q)) return q
        if (useObservedInset && w1 < w0) {
          const before = first.requests.find(p => p.id === q.id && p.side === q.side && p.need === q.need)
          if (before !== undefined) {
            const share = (before.inset * w0 - q.inset * w1) / (w0 - w1)
            if (share >= 0 && share < 1) return { ...q, inset: share, need: q.need - (q.inset - share) * w1 }
          }
        }
        return { ...q, inset: 0 }
      })
      const next = solve(requests, at(pass))
      if (!differs(next, pass)) continue
      try {
        pass = again(next)
      } catch (error) {
        if (!(error instanceof TrackSpaceError)) throw error
        return withCaps(pass.result, shortCaps(pass, width, set, grown(next, pass)))
      }
    }
    // Every automatic side still short at the returned geometry warns once, with what its plots need.
    return withCaps(pass.result, shortCaps(pass, width, set, new Set()))
  })
}

const NOTHING_HIDDEN = { labels: false, title: false } as const
/** One composition pass: its figure and what its plots ask of the automatic side margins. */
interface Pass { result: ComposeResult; requests: MarginRequest[] }
/** The requests a pass's own margins leave short at its own geometry. */
function shortOf(pass: Pass, width: number): MarginRequest[] {
  const m = pass.result.layout.margin as { l: number; r: number }
  return pass.requests.filter(q => (q.side === 'left' ? m.l : m.r) + q.inset * (width - m.l - m.r) < q.need - 1e-9)
}
/** The sides a solve wanted wider than `pass` drew them: growth that the layout then refused. */
const grown = (sized: SizedMargins, pass: Pass) => {
  const m = pass.result.layout.margin as { l: number; r: number }
  return new Set<'left' | 'right'>([...(sized.l > m.l ? ['left' as const] : []), ...(sized.r > m.r ? ['right' as const] : [])])
}
/**
 * One warning per automatic side the returned figure leaves short (M2 gate, reviewers A 4 and B 5): the margin it has,
 * the margin its short plots need (each request's own bound with the other side as drawn), and those plots. `refused`
 * names the sides whose growth the layout refused for lack of room for the tracks.
 */
function shortCaps(pass: Pass, width: number, set: { l?: number; r?: number }, refused: ReadonlySet<'left' | 'right'>): Array<MarginCap & { tracks?: boolean }> {
  const m = pass.result.layout.margin as { l: number; r: number }
  const short = shortOf(pass, width)
  return (['left', 'right'] as const).flatMap(side => {
    if ((side === 'left' ? set.l : set.r) !== undefined) return []
    const mine = short.filter(q => q.side === side)
    if (mine.length === 0) return []
    const other = side === 'left' ? m.r : m.l
    const requested = Math.ceil(Math.max(...mine.map(q => (q.need - q.inset * (width - other)) / (1 - q.inset))) - 1e-9)
    return [{ side, applied: side === 'left' ? m.l : m.r, requested, panels: [...new Set(mine.map(q => q.id))], ...(refused.has(side) && { tracks: true }) }]
  })
}
/** The figure with one `margin-capped` warning per automatic side growth could not satisfy. */
function withCaps(result: ComposeResult, capped: ReadonlyArray<MarginCap & { tracks?: boolean }>): ComposeResult {
  if (capped.length === 0) return result
  const warnings: ComposeWarning[] = capped.map(c => ({
    code: 'margin-capped',
    message: c.tracks
      ? `The composed ${c.side} margin stays at ${c.applied} px: the outer axis decorations of ${c.panels.join(', ')} need ${c.requested} px, and the proposed margins together leave no room for the tracks.`
      : `The composed ${c.side} margin is capped at ${c.applied} px: the outer axis decorations of ${c.panels.join(', ')} need ${c.requested} px.`,
    panels: c.panels,
  }))
  return { ...result, warnings: [...result.warnings, ...warnings] }
}

function composeTreeOnce(top: CompositionNode, options: ComposeOptions, allowEmptyRoot: boolean, internal: ComposeInternal): Pass {
  const warnings: ComposeWarning[] = []
  const requestedGap = { x: options.gap?.x ?? DEFAULT_GAP.x, y: options.gap?.y ?? DEFAULT_GAP.y }
  const explicitGap = { x: options.gap?.x !== undefined, y: options.gap?.y !== undefined }

  // Guide strips (guides plan, Task 5): pixels become paper units of the plot area, which is what paper
  // coordinates measure. Legends stand in strips inside the plot area (M2), so nothing is taken from it for them.
  // The top margin's panel-title room is not known yet and is left out of the estimate.
  // A side the caller sets wins; else the automatic size `composeTree` worked out for it (Task 4); else the default.
  const marginOf = (side: 't' | 'r' | 'b' | 'l') => options.margin?.[side] ?? (side === 'l' || side === 'r' ? internal.sizedMargins?.[side] : undefined)
  const margin0 = (side: 't' | 'r' | 'b' | 'l') => {
    const value = marginOf(side)
    return value !== undefined && Number.isFinite(value) && value >= 0 ? value : DEFAULT_MARGIN[side]
  }
  /** Reserved strips of collect scopes, in paper units: an axis beyond one does not face the figure's edge (Task 4). */
  const scopeStrips: Rect[] = []
  const note0 = top.annotation ?? {}
  const plotPx = {
    width: Math.max(1, (options.width ?? 700) - margin0('l') - margin0('r')),
    height: Math.max(1, (options.height ?? 450) - margin0('t') - margin0('b')
      - (note0.title !== undefined ? TITLE_BAND : 0) - (note0.subtitle !== undefined ? SUBTITLE_BAND : 0) - (note0.caption !== undefined ? CAPTION_BAND : 0)),
  }
  const finalVisible = (id: string | undefined, index: number, trace: Trace) => {
    const v = id === undefined ? undefined : internal.visibility?.get(id)?.get(index)
    return v === undefined ? trace.visible : v
  }
  /** A panel's drawn bars that take room (floating ones do not), each with its trace, host and normalized bar. */
  const barsOf = (node: PanelNode) => node.figure.data.flatMap((trace, index) =>
    visibleColourBars(trace, finalVisible(node.id, index, trace)).map(host => ({ trace, index, host, bar: normalizeBar(barOf(trace, host) ?? {}) })))
    .filter(e => !isSourcePositioned(e.bar))
  // Dragged guides (guides plan, M3) float at their stored place and give their strip room back.
  const draggedLegend = (id: string | undefined) => (id === undefined ? undefined : internal.floating?.legends?.get(id))
  const draggedBars = (node: PanelNode) => (node.id === undefined ? undefined : internal.floating?.bars?.get(node.id))
  const dragged = (node: PanelNode, index: number) => draggedBars(node)?.has(index) === true
  const draggedAxes = (node: PanelNode) => (node.id === undefined ? undefined : internal.floating?.axes?.get(node.id))
  /** A panel's bars that stand in its own strip: those `barsOf` lists, less the dragged ones. */
  const stripBarsOf = (node: PanelNode) => barsOf(node).filter(e => !dragged(node, e.index))
  /** A panel's drawn shared colour axes that take room, by source id, with their bar (guides plan, M4). */
  const axisBarsOf = (node: PanelNode) => {
    const layout = node.figure.layout ?? {}
    return drawnColourAxes(node.figure, visibleIn(node)).map(id => {
      const axis = isObj(layout[id]) ? (layout[id] as Layout) : {}
      return { id, bar: normalizeBar(isObj(axis.colorbar) ? axis.colorbar : {}), dragged: draggedAxes(node)?.has(id) === true }
    }).filter(a => !isSourcePositioned(a.bar))
  }
  /** What a panel's colour axis draws, computed only where axes can merge: in a collect scope (review P2). */
  const axisIdentities = new Map<PanelNode, Map<string, string | undefined>>()
  const axisIdentityOf = (node: PanelNode, id: string) => {
    let byId = axisIdentities.get(node)
    if (byId === undefined) axisIdentities.set(node, byId = new Map())
    if (!byId.has(id)) {
      const layout = node.figure.layout ?? {}
      const traces = node.figure.data.map((t, k) => ({ ...t, visible: finalVisible(node.id, k, t) }))
      byId.set(id, colourAxisIdentity(isObj(layout[id]) ? (layout[id] as Layout) : {}, traces, id))
    }
    return byId.get(id)
  }

  // Legends (guides plan, M2): a plot's own legend, or a collect scope's pooled one, with its style and size.
  const visibleIn = (node: PanelNode) => (index: number, trace: Trace) => finalVisible(node.id, index, trace)
  /** Whether a plot adds entries to its collect scope's legend: its source shows legends, and it lists something. */
  const contributes = (node: PanelNode) => {
    const layout = node.figure.layout ?? {}
    return layout.showlegend !== false && !(isObj(layout.legend) && layout.legend.visible === false) && legendEntries(node.figure, visibleIn(node)).listed
  }
  /**
   * A legend's style is the first source legend among its plots (tree order), without its place (compose places
   * it) or `visible` (on plotly.js 2.35.2 a hidden secondary legend hides every legend). A scope reads it from the
   * plots that list entries in it (K2), or from all its plots when none does, and keeps a title only when its
   * contributing plots agree on it.
   */
  const legendStyleOf = (nodes: readonly PanelNode[], scope: boolean): Layout => {
    const listing = scope ? nodes.filter(contributes) : []
    const base = (listing.length > 0 ? listing : nodes).map(n => n.figure.layout?.legend).find(isObj)
    const style: Layout = {}
    if (base !== undefined) for (const [k, v] of Object.entries(base)) if (!LEGEND_PLACE_KEYS.includes(k)) style[k] = v
    if (scope && style.title !== undefined) {
      const titles = nodes.filter(contributes).map(n => titleText(n.figure.layout?.legend))
      if (!titles.every(t => t !== undefined && t === titles[0])) delete style.title
    }
    return style
  }
  /**
   * A legend's plan. Its texts merge pie labels, and in a scope also collected entries, as they will draw; each
   * text's group is the one it will have in the composed figure (M2 gate, reviewer A I2): a source group (per
   * plot), the legend's pie group, or a collected group linking duplicates. Groups make Plotly draw it grouped.
   */
  const legendPlan = (nodes: readonly PanelNode[], scope: boolean, merge = true, owner?: string): LegendPlan => {
    const plan = estimatedLegendPlan(nodes, scope, merge)
    // The size the editor measured for this legend's owner when it drew it last (Task 18), else the estimate.
    const measured = owner === undefined ? undefined : internal.measuredLegends?.get(owner)
    return measured === undefined ? plan : { ...plan, size: { width: measured.width, height: measured.height } }
  }
  const estimatedLegendPlan = (nodes: readonly PanelNode[], scope: boolean, merge: boolean): LegendPlan => {
    const style = legendStyleOf(nodes, scope), members = scope ? nodes.filter(contributes) : nodes, pooled = scope && merge && pools(style)
    const lists = members.map(node => legendEntries(node.figure, visibleIn(node)))
    const uses = new Map<string, number>()
    for (const entries of lists) for (const key of entries.keys) if (key != null) uses.set(key, (uses.get(key) ?? 0) + 1)
    const seen = new Set<string>(), texts: string[] = [], groups: Array<string | null> = [], titles: Array<GroupTitle | null> = []
    lists.forEach((entries, m) => entries.texts.forEach((text, k) => {
      const key = entries.keys[k] ?? null, source = entries.groups[k] ?? null, pie = key?.startsWith('pie:') === true
      const group = source !== null ? `source:${m}:${source}` : pie ? 'pie' : pooled && key !== null && uses.get(key)! > 1 ? `collected:${key}` : null
      // Plotly lists a pie label once per legend group, so pies of different groups keep their own entries (K6).
      const once = pie ? `${group}|${key}` : key
      if (once !== null && (pooled || pie)) { if (seen.has(once)) return; seen.add(once) }
      texts.push(text)
      groups.push(group)
      titles.push(entries.titles[k] ?? null)
    }))
    return { style, size: legendSize(texts, style, plotPx.width, groups, titles), horizontal: style.orientation === 'h' }
  }
  /**
   * Whether a legend click can hide this trace of a collect-scope plot on its own (M2 review F4), read from its
   * source as compose routes it: the scope draws a legend, the plot lists entries in it, and the trace has an entry
   * of its own or shares a legend group with an item that has one.
   */
  const hideableInScope = (node: PanelNode, index: number, trace: Trace, scopeLegend: boolean) => {
    if (!scopeLegend || !contributes(node)) return false
    const listed = (t: Trace, k: number) => listsEntry({ ...t, visible: finalVisible(node.id, k, t) })
    if (listed(trace, index)) return true
    const group = groupId(trace.legendgroup)
    if (group === undefined) return false
    const shapes = Array.isArray(node.figure.layout?.shapes) ? (node.figure.layout!.shapes as unknown[]) : []
    return node.figure.data.some((t, k) => k !== index && groupId(t.legendgroup) === group && listed(t, k)) ||
      shapes.some(s => isObj(s) && s.showlegend === true && s.visible !== false && groupId(s.legendgroup) === group)
  }
  /**
   * Which of a collect scope's drawn bars stand (in creation order): a bar merges into an earlier standing bar
   * that draws the same guide and stays drawn whenever its own trace is drawn. That holds when no legend click can
   * hide the earlier bar's trace on its own, or when the same click hides both (one legend group of one plot,
   * toggled as a group). Otherwise a click could leave a drawn trace without its bar (M2 review F4). The strip's
   * room (before layout) and the bars' placement (after it) both use this, so they agree (M3 gate, reviewer A I1).
   */
  const standingOf = (bars: ReadonlyArray<{ node: PanelNode; index: number; trace: Trace; identity: string | undefined }>, scopeLegend: boolean, style: Layout) => {
    const standing: typeof bars[number][] = []
    return bars.map(e => {
      const merges = e.identity !== undefined && standing.some(s => s.identity === e.identity && (!hideableInScope(s.node, s.index, s.trace, scopeLegend) ||
        (s.node === e.node && groupId(s.trace.legendgroup) !== undefined && groupId(s.trace.legendgroup) === groupId(e.trace.legendgroup) && pools(style))))
      if (!merges) standing.push(e)
      return !merges
    })
  }
  const ownLegends = new Map<PanelNode, LegendPlan | null>()
  /** A plot's own legend outside every collect scope: when Plotly would show one for it alone. */
  const ownLegendOf = (node: PanelNode): LegendPlan | undefined => {
    let plan = ownLegends.get(node)
    if (plan === undefined) ownLegends.set(node, plan = showsLegend(node.figure, visibleIn(node)) ? legendPlan([node], false, true, node.id) : null)
    return plan ?? undefined
  }

  /**
   * Strips in paper units for a set of bars and a legend: right for the vertical ones, bottom for the horizontal
   * ones. Each strip first leaves `room` (px) for the panel's own axis labels on that side (`roomR`, `roomB`). A
   * vertical legend and vertical bars share the right strip, so it is as wide as the wider; a horizontal legend
   * stands above horizontal bars in the bottom strip, so their heights add up.
   */
  const stripsFor = (bars: Record<string, unknown>[], room = { right: 0, bottom: 0 }, legend?: LegendPlan) => {
    const v = bars.filter(b => b.orientation !== 'h'), h = bars.filter(b => b.orientation === 'h')
    const right = Math.max(legend !== undefined && !legend.horizontal ? legend.size.width + 2 * LEGEND_GAP : 0, v.length > 0 ? guideStrip(v, 'v', plotPx) : 0)
    const bottom = (legend?.horizontal === true ? legend.size.height + LEGEND_GAP * (h.length > 0 ? 2 : 1) : 0) + (h.length > 0 ? guideStrip(h, 'h', plotPx) : 0)
    const roomR = right > 0 ? room.right / plotPx.width : 0, roomB = bottom > 0 ? room.bottom / plotPx.height : 0
    return { r: right > 0 ? right / plotPx.width + roomR : 0, b: bottom > 0 ? bottom / plotPx.height + roomB : 0, roomR, roomB }
  }
  const strips = new Map<PanelNode, ReturnType<typeof stripsFor>>()
  const stripOf = (node: PanelNode) => {
    let s = strips.get(node)
    if (s === undefined) strips.set(node, s = stripsFor([...stripBarsOf(node).map(e => e.bar), ...axisBarsOf(node).filter(a => !a.dragged).map(a => a.bar)], axisRoom(node.figure), draggedLegend(node.id) ? undefined : ownLegendOf(node)))
    return s
  }
  const crowded: Array<{ warning: ComposeWarning; placedIndexes: number[] }> = []
  const crowdedWarning = () => ({ code: 'guides-crowded' as const, message: 'Legends and colour bars need more room than 35% of their composition; their strips were narrowed and may overlap.', panels: [] as string[] })
  const tallWarning = () => ({ code: 'guides-crowded' as const, message: 'A legend needs more height than its plot leaves it; it is anchored at the plot\'s top and may overlap what is below.', panels: [] as string[] })

  // A collect scope's bars stand in one strip on its right (and bottom), set aside before its children are laid out.
  const scopeFrames = new Map<number, GuideFrame>()
  const scopeCrowds = new Map<number, { warning: ComposeWarning; placedIndexes: number[] }>()
  /** A collect scope's plots: only those its designs give an area (M2 review L3), through nested collecting groups. */
  const scopePanels = (node: CompositionNode): PanelNode[] => {
    const areas = placeChildren(node.layout, node.children.length).areas
    return node.children.flatMap((raw, i) => {
      const c = toNode(raw)
      if (areas[i] === undefined) return []
      return c.kind === 'panel' ? [c] : c.kind === 'composition' && effectiveGuides('collect', c.layout.guides) === 'collect' ? scopePanels(c) : []
    })
  }
  /** A collect scope's guides: its distinct bars, the widest axis labels of its panels, and its pooled legend. */
  const scopeGuides = new Map<CompositionNode, { distinct: Record<string, unknown>[]; room: { right: number; bottom: number }; legend: LegendPlan | undefined }>()
  const scopeGuidesOf = (node: CompositionNode) => {
    let guides = scopeGuides.get(node)
    if (guides !== undefined) return guides
    const distinct: Record<string, unknown>[] = []
    const room = { right: 0, bottom: 0 }
    const panels = scopePanels(node)
    for (const panel of panels) {
      const own = axisRoom(panel.figure)
      room.right = Math.max(room.right, own.right); room.bottom = Math.max(room.bottom, own.bottom)
    }
    // Room for the bars that will stand in the strip: those that stand (in creation order) and were not dragged.
    const legend = panels.some(contributes) ? legendPlan(panels, true, node.layout.mergeLegends !== false, node.id) : undefined
    const rank = (n: PanelNode) => { const k = n.id === undefined ? -1 : options.panelOrder?.indexOf(n.id) ?? -1; return k < 0 ? Infinity : k }
    const ranked = [...panels].sort((a, b) => rank(a) - rank(b))
    const entries = ranked.flatMap(panel => barsOf(panel).map(e => ({ node: panel, index: e.index, trace: e.trace, bar: e.bar, identity: barIdentity(e.trace, e.host) })))
    const stands = standingOf(entries, legend !== undefined, legend?.style ?? {})
    entries.forEach((e, k) => { if (stands[k] && !dragged(e.node, e.index)) distinct.push(e.bar) })
    // Shared colour axes of one identity merge into the first (guides plan, M4), so they take room once.
    const axisSeen = new Set<string>()
    for (const panel of ranked) {
      for (const a of axisBarsOf(panel)) {
        const identity = axisIdentityOf(panel, a.id)
        if (identity !== undefined) { if (axisSeen.has(identity)) continue; axisSeen.add(identity) }
        if (!a.dragged) distinct.push(a.bar) // the first of its identity stands; dragged, the whole group floats with it
      }
    }
    scopeGuides.set(node, guides = { distinct, room, legend })
    return guides
  }
  /** The strips a collect scope needs for its distinct bars and its legend, beyond the widest axis labels of its panels. */
  const scopeStripOf = (node: CompositionNode) => { const g = scopeGuidesOf(node); return stripsFor(g.distinct, g.room, draggedLegend(node.id) ? undefined : g.legend) }
  /** Each collect scope's legend: its plan and its place. */
  const scopeLegends = new Map<number, { plan: LegendPlan; at: Layout }>()
  const ZERO = { r: 0, b: 0 }
  /** Each group's validated isolated design slots (layout picker §7), read once per pass; one shared empty set without `free`. */
  const isolated = new Map<CompositionNode, ReadonlySet<number>>()
  const isolatedOf = (node: CompositionNode): ReadonlySet<number> => {
    if (node.layout.free === undefined) return freeSlots(node.layout) // the shared empty set, without parsing
    let slots = isolated.get(node)
    if (slots === undefined) isolated.set(node, slots = freeSlots(node.layout))
    return slots
  }
  /** Checks `free` on a group and every group inside it, for a group compose does not walk. */
  const checkFreeIn = (node: CompositionNode): void => {
    isolatedOf(node)
    for (const raw of node.children) { const child = toNode(raw); if (child.kind === 'composition') checkFreeIn(child) }
  }
  /**
   * A composition's track strips before capping: each column takes the widest right strip of the children ending
   * in it, each row the tallest bottom strip. A panel brings its own strips (none inside a collect scope, whose
   * bars stand in the scope's strip); a nested group brings its trailing strips, so guide space lines up across
   * nesting levels as patchwork aligns it. An isolated slot (`layout.free`) brings none: its strips come out of its
   * own cell (`isolatedRect`), so they never widen the plots it shares a track with.
   */
  const trackStripsOf = (node: CompositionNode, mode: GuidesMode, placement: Placement) => {
    const cols = new Array<number>(placement.ncol).fill(0), rows = new Array<number>(placement.nrow).fill(0)
    const withBars = new Set<number>()
    // An isolated slot's guides stand in its own cell, so they take no part in its tracks' strips (layout picker §7).
    const isolatedSlots = isolatedOf(node)
    node.children.forEach((raw, i) => {
      const child = toNode(raw), area = placement.areas[i]
      if (area === undefined || child.kind === 'spacer' || isolatedSlots.has(i)) return
      let s = ZERO
      if (child.kind === 'panel') {
        s = mode === 'collect' ? ZERO : stripOf(child)
        if (s.r > 0 || s.b > 0) withBars.add(i)
      } else {
        const childMode = effectiveGuides(mode, child.layout.guides)
        s = trailingOf(child, childMode, childMode === 'collect' && mode !== 'collect')
      }
      cols[area.r - 1] = Math.max(cols[area.r - 1]!, s.r)
      rows[area.b - 1] = Math.max(rows[area.b - 1]!, s.b)
    })
    return { cols, rows, withBars }
  }
  const trailing = new Map<CompositionNode, { r: number; b: number }>()
  /** The strips at a group's right and bottom edges: its scope strip, plus its last column's and last row's track strips. */
  const trailingOf = (node: CompositionNode, mode: GuidesMode, startsScope: boolean): { r: number; b: number } => {
    let t = trailing.get(node)
    if (t !== undefined) return t
    t = ZERO
    if (node.children.length > 0) {
      const own = startsScope ? scopeStripOf(node) : ZERO
      const { cols, rows } = trackStripsOf(node, mode, placeChildren(node.layout, node.children.length))
      t = { r: own.r + (cols[cols.length - 1] ?? 0), b: own.b + (rows[rows.length - 1] ?? 0) }
    }
    trailing.set(node, t)
    return t
  }
  /**
   * An isolated panel's plotting area (layout picker §7): its own strips come out of its own cell, after crediting what
   * its tracks already reserve at its trailing edges, and only the shortfall is taken from the plot. On the right a
   * guide may have up to 35% of the cell; below, up to 35% of the group's height while the plot keeps 64 px (a short row
   * under others has little height of its own). Only a guide given less room than it needs warns (maintainer review).
   */
  const isolatedRect = (rect: Rect, cell: Rect, group: Rect, own: { r: number; b: number }, placedIndex: number): Rect => {
    const creditR = cell.x1 - rect.x1, creditB = rect.y0 - cell.y0
    const roomR = Math.max(creditR, 0.35 * (cell.x1 - cell.x0))
    const spareB = Math.max(0, rect.y1 - rect.y0 - MIN_ISOLATED_PLOT_PX / plotPx.height)
    const roomB = Math.max(creditB, Math.min(0.35 * (group.y1 - group.y0), creditB + spareB))
    const givenR = Math.min(own.r, roomR), givenB = Math.min(own.b, roomB)
    if (givenR < own.r - 1e-12 || givenB < own.b - 1e-12) {
      const crowd = { warning: crowdedWarning(), placedIndexes: [placedIndex] }
      warnings.push(crowd.warning); crowded.push(crowd)
    }
    return { ...rect, x1: rect.x1 - Math.max(0, givenR - creditR), y0: rect.y0 + Math.max(0, givenB - creditB) }
  }
  const reserveScope = (node: CompositionNode, container: Rect, scope: number): Rect => {
    let { r, b } = scopeStripOf(node)
    const { roomR, roomB } = scopeStripOf(node)
    const w = container.x1 - container.x0, h = container.y1 - container.y0
    if (r > 0.35 * w || b > 0.35 * h) {
      r = Math.min(r, 0.35 * w); b = Math.min(b, 0.35 * h)
      const crowd = { warning: crowdedWarning(), placedIndexes: [] as number[] }
      warnings.push(crowd.warning); crowded.push(crowd); scopeCrowds.set(scope, crowd)
    }
    const area = { x0: container.x0, x1: container.x1 - r, y0: container.y0 + b, y1: container.y1 }
    // A collect scope's strips are reserved: an axis beyond them does not stand in the margin (Task 4).
    if (r > 0) scopeStrips.push({ x0: area.x1, x1: container.x1, y0: container.y0, y1: container.y1 })
    if (b > 0) scopeStrips.push({ x0: container.x0, x1: container.x1, y0: container.y0, y1: area.y0 })
    // The guides stand beyond the axis labels of the scope's panels; a legend comes first, its bars below it.
    let frame: GuideFrame = {
      panel: area,
      right: { x0: Math.min(area.x1 + roomR, container.x1), x1: container.x1, y0: area.y0, y1: area.y1 },
      bottom: { x0: area.x0, x1: area.x1, y0: container.y0, y1: Math.max(area.y0 - roomB, container.y0) },
    }
    const { distinct, legend } = scopeGuidesOf(node), drop = draggedLegend(node.id)
    if (legend !== undefined && drop !== undefined) scopeLegends.set(scope, { plan: legend, at: floatAt(drop) })
    else if (legend !== undefined) {
      const placedLegend = placeLegend(legend.size, frame, plotPx, legend.horizontal, distinct.some(bar => (bar.orientation === 'h') === legend.horizontal))
      frame = placedLegend.bars
      scopeLegends.set(scope, { plan: legend, at: placedLegend.legend })
      if (placedLegend.crowded && !scopeCrowds.has(scope)) {
        const crowd = { warning: tallWarning(), placedIndexes: [] as number[] }
        warnings.push(crowd.warning); crowded.push(crowd); scopeCrowds.set(scope, crowd)
      }
    }
    scopeFrames.set(scope, frame)
    return area
  }

  // Axis collection (axis-collection plan, Task 7): each collecting group's plan, by cell id, with the placed index
  // of each panel cell; resolved to panel and output axis ids at assembly.
  const groupPlans: { group: string; plan: GroupPlan; placedOf: Map<string, number> }[] = []
  // Tags by panel occurrence: pure in the tree, so the gap estimate (Task 8) can read them before the walk.
  const tags = assignTags(top, top.annotation)
  // The figure font Plotly will draw axis text with (M2 gate): the composed `layout.font` is a source's, the first
  // defined one in panel order (`mergeFigureSettings`), so its size is known before the walk; 12 px otherwise.
  const ordered = (() => {
    const all = panelOccurrences(top)
    if (!all.some(n => n.figure.layout?.font !== undefined || n.figure.layout?.autotypenumbers !== undefined || n.figure.layout?.calendar !== undefined)) return []
    const panels: PanelNode[] = [], ids: string[] = []
    const allocate = panelIdAllocator(new Set(all.flatMap(n => n.id === undefined ? [] : [n.id])))
    visitPlacedPanels(top, (node, occurrence) => {
      panels.push(node)
      if (options.panelOrder !== undefined) ids.push(allocate({ node, occurrence }))
    })
    return options.panelOrder === undefined ? panels : rankPanels(ids, options.panelOrder).map(i => panels[i]!)
  })()
  const baseFont = (() => {
    for (const n of ordered) {
      const font = n.figure.layout?.font
      const size = isObj(font) ? numberOf(font.size) : undefined // text that reads as a number is one to Plotly
      if (size !== undefined) return size
      if (isObj(font)) break
    }
    return 12
  })()
  // The calendar Plotly reads date strings in where an axis names none (second review gate): the composed
  // `layout.calendar` is one source's (`mergeFigureSettings`), so a world calendar any panel sets may become every
  // panel's. The first one found stands for them all; a proof only needs to know it is not Gregorian.
  const worldCalendar = ordered.map(n => n.figure.layout?.calendar).find(c => c !== undefined && c !== 'gregorian')
  // How Plotly types numeric text on every axis that does not say (auto-margins plan, Task 1): the composed
  // `layout.autotypenumbers` is the first one defined in panel order (`mergeFigureSettings`), read here as `baseFont` is.
  const autotypenumbers = ordered.map(n => n.figure.layout?.autotypenumbers).find(v => v !== undefined)
  /** Each panel occurrence's view for the label estimates, one object per node so its estimates are measured once. */
  const contexts = new Map<PanelNode, RoomContext>()
  const contextOf = (node: PanelNode): RoomContext => {
    let c = contexts.get(node)
    if (c === undefined) contexts.set(node, c = { autotypenumbers, visible: (i: number) => finalVisible(node.id, i, node.figure.data[i]!) })
    return c
  }
  const groupKeys = new Map<CompositionNode, string>([[top, top.id ?? 'root']])
  let collectionSet = false as boolean
  const linkOf = new Map<string, string>()
  for (const link of internal.links ?? []) for (const m of link.members) linkOf.set(`${m.panel}|${m.axis}`, link.id)
  /**
   * A panel's axes as the proofs see them: one per letter, and none at all, axes and titles alike, for a panel that
   * cannot collect (secondary axes of either letter, an image trace, inside tick labels; review P1).
   */
  const axisInputsOf = (node: PanelNode): AxisInput[] => {
    const ids = discoverAxes(node.figure)
    const collectable = collectablePanel(node.figure)
    return (['x', 'y'] as const).flatMap(letter => {
      if (!collectable || ids[letter].length !== 1) return []
      const axis = ids[letter][0]!
      const facts = node.id === undefined ? undefined : internal.axisFacts?.get(node.id)?.[axis]
      const link = node.id === undefined ? undefined : linkOf.get(`${node.id}|${axis}`)
      const visible = (index: number) => {
        const v = finalVisible(node.id, index, node.figure.data[index]!)
        return v === false ? false : v === 'legendonly' ? 'legendonly' as const : true as const
      }
      return [{ panel: node.id ?? '', figure: node.figure, axis, visible, ...(facts && { facts }), ...(link !== undefined && { link }) }]
    })
  }
  const overlaps = (a: Area, b: Area) => a.t <= b.b && b.t <= a.b && a.l <= b.r && b.l <= a.r

  // Lay out the tree: each placed panel occurrence gets a cell, a guides mode and a collection scope.
  const placed: Placed[] = []
  const slots: PendingSlot[] = []
  const dropped: { node: PanelNode; occurrence: number; warning: ComposeWarning }[] = []
  let occurrence = 0
  let scopes = 0
  /** The id of the group that starts each collect scope (null when it has none). */
  const scopeGroups = new Map<number, string | null>()
  /** Placed indexes of plots whose own horizontal legend is wider than their cell (K1). */
  const wideLegends: number[] = []
  /** The group that starts each collect scope, whose `mergeLegends` decides whether the scope pools (K4). */
  const scopeStarts = new Map<number, CompositionNode>()
  const walk = (
    node: CompositionNode, outer: Rect, mode: GuidesMode, scope: number | undefined, at?: { parent: string | null; index: number },
    startsScope = false,
    /** The strips the parent's tracks leave at this group's right and bottom edges: its last strips are at least these. */
    minTrailing = ZERO,
    /** Crowding warnings of the groups above whose capped strips include this group's bars. */
    crowdsAbove: ReadonlyArray<{ warning: ComposeWarning; placedIndexes: number[] }> = [],
  ) => {
    const isolatedSlots = isolatedOf(node) // checked first: an invalid `free` is refused even on an empty group
    const container = startsScope && scope !== undefined && node.children.length > 0 ? reserveScope(node, outer, scope) : outer
    const reserved = { r: outer.x1 - container.x1, b: container.y0 - outer.y0 }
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

    // Axis collection (Task 7): the group's direct, placed children. Nested groups and overlapping areas are
    // barriers; spacers and vacancies draw no axes and are left out (spec §6.1).
    if (node.layout.axes !== undefined || node.layout.axisTitles !== undefined) collectionSet = true
    const settings = effectiveCollection(node.layout)
    let collection: { plan: GroupPlan; placedOf: Map<string, number> } | undefined
    // The gaps this group lays out with: one per axis, or one per boundary once collection frees room (Task 8).
    let gaps: GapSpec = gap
    if ((settings.axes !== 'keep' || settings.titles !== 'keep') && count > 0) {
      const cells: RunCell[] = [], inputs = new Map<string, AxisInput[]>(), rooms: RoomCell[] = []
      let nth = occurrence // each child's first panel occurrence, as the loop below counts them, for its tag
      node.children.forEach((raw, i) => {
        const area = placement.areas[i], child = toNode(raw)
        const first = nth
        nth += child.kind === 'panel' ? 1 : child.kind === 'composition' ? panelOccurrences(child).length : 0
        if (area === undefined || child.kind === 'spacer') return
        cells.push({ id: `c${i}`, area, kind: child.kind === 'panel' ? 'panel' : 'barrier' })
        if (child.kind === 'panel') inputs.set(`c${i}`, axisInputsOf(child))
        rooms.push({ id: `c${i}`, area, kind: child.kind === 'panel' ? 'panel' : 'barrier', ...(child.kind === 'panel' && { figure: child.figure, tag: tags[first] || undefined, context: contextOf(child) }) })
      })
      const barrier = (c: { id: string; area: Area }) => cells.some(o => o.id !== c.id && overlaps(o.area, c.area))
      const plan = planGroup(cells.map(c => (barrier(c) ? { ...c, kind: 'barrier' as const } : c)), inputs, settings,
        { pooled: () => mode === 'collect', calendar: worldCalendar })
      collection = { plan, placedOf: new Map() }
      groupPlans.push({ group: groupKeys.get(node) ?? node.id ?? 'root', ...collection })
      const hidden = new Set<string>()
      for (const run of plan.axes) for (const m of run.members) if (m !== run.kept) hidden.add(`${m}|${run.side}|labels`)
      const areas = new Map(cells.map(c => [c.id, c.area]))
      for (const run of plan.titles) {
        const edge = ({ bottom: 'b', top: 't', left: 'l', right: 'r' } as const)[run.side]
        for (const m of run.members) {
          // A stretched title clears the widest surviving ticks along its entire outer edge.
          const onSharedEdge = run.tracks.first !== run.tracks.last && areas.get(m)![edge] === areas.get(run.kept)![edge]
          if (m !== run.kept && !onSharedEdge) hidden.add(`${m}|${run.side}|title`)
        }
      }
      gaps = collectedGaps(rooms.map(c => (barrier(c) ? { ...c, kind: 'barrier' as const } : c)),
        (c, side) => ({ labels: hidden.has(`${c}|${side}|labels`), title: hidden.has(`${c}|${side}|title`) }), gap, placement.ncol, placement.nrow, plotPx, baseFont)
    }

    // Track strips (guides plan, Task 5; aligned across nesting levels in Task 7). This group's own strips may take
    // at most 35% of it; the floor inherited from the parent was sized and capped there, so it is applied after
    // the cap and never capped again (M1 gate, reviewers A7 and B1).
    const { cols, rows, withBars } = trackStripsOf(node, mode, placement)
    const cap = (values: number[], size: number) => {
      const total = values.reduce((sum, v) => sum + v, 0)
      if (total <= 0.35 * size) return false
      values.forEach((v, k) => { values[k] = v * (0.35 * size) / total })
      return true
    }
    // The last column and row hold at least the inherited floor; only what exceeds it counts toward this cap.
    const floor = { r: Math.max(0, minTrailing.r - reserved.r), b: Math.max(0, minTrailing.b - reserved.b) }
    const last = (values: number[]) => values.length - 1
    if (cols.length > 0) cols[last(cols)] = Math.max(0, cols[last(cols)]! - floor.r)
    if (rows.length > 0) rows[last(rows)] = Math.max(0, rows[last(rows)]! - floor.b)
    const capX = cap(cols, container.x1 - container.x0 - floor.r), capY = cap(rows, container.y1 - container.y0 - floor.b)
    if (cols.length > 0) cols[last(cols)] = cols[last(cols)]! + floor.r
    if (rows.length > 0) rows[last(rows)] = rows[last(rows)]! + floor.b
    const crowd = capX || capY ? { warning: crowdedWarning(), placedIndexes: [] as number[] } : undefined
    if (crowd) { warnings.push(crowd.warning); crowded.push(crowd) }
    const crowds = crowd ? [...crowdsAbove, crowd] : crowdsAbove
    const trackStrips = { cols, rows }

    node.children.forEach((raw, i) => {
      const child = toNode(raw)
      const area = placement.areas[i]
      if (area === undefined) {
        // A dropped group is never walked; its `free` is still checked, as a recipe's is (M2 gate).
        if (child.kind === 'composition') checkFreeIn(child)
        const skipped = child.kind === 'composition' ? panelOccurrences(child) : child.kind === 'panel' ? [child] : []
        for (const panel of skipped) dropped.push({ node: panel, occurrence: occurrence++, warning })
        return
      }
      const slot = areaRects(area, tracks, container, gaps, trackStrips), { cell } = slot
      let { rect } = slot
      if (child.kind === 'panel') {
        // The panel's bars stand beyond its own axis labels on that side (M1 gate, reviewers A2 and B4).
        const own = mode === 'collect' ? undefined : stripOf(child)
        if (own !== undefined && isolatedSlots.has(i)) rect = isolatedRect(rect, cell, container, own, placed.length)
        let frame: GuideFrame = {
          panel: rect,
          right: { x0: Math.min(rect.x1 + (own?.roomR ?? 0), cell.x1), x1: cell.x1, y0: rect.y0, y1: rect.y1 },
          bottom: { x0: rect.x0, x1: rect.x1, y0: cell.y0, y1: Math.max(rect.y0 - (own?.roomB ?? 0), cell.y0) },
        }
        // The plot's own legend stands in its strip, before its bars (guides plan, M2).
        const legendPlanned = mode === 'collect' ? undefined : ownLegendOf(child), drop = legendPlanned && draggedLegend(child.id)
        let legend: Layout | undefined
        if (drop) legend = floatAt(drop)
        else if (legendPlanned !== undefined) {
          const below = [...stripBarsOf(child).map(e => e.bar), ...axisBarsOf(child).filter(a => !a.dragged).map(a => a.bar)].some(bar => (bar.orientation === 'h') === legendPlanned.horizontal)
          const placedLegend = placeLegend(legendPlanned.size, frame, plotPx, legendPlanned.horizontal, below)
          frame = placedLegend.bars
          legend = placedLegend.legend
          // A horizontal legend is centred under its plot: wider than its cell, it spills over a neighbour (K1).
          if (legendPlanned.horizontal && legendPlanned.size.width > (cell.x1 - cell.x0) * plotPx.width) wideLegends.push(placed.length)
          if (placedLegend.crowded) { const crowd = { warning: tallWarning(), placedIndexes: [placed.length] }; warnings.push(crowd.warning); crowded.push(crowd) }
        }
        if (withBars.has(i)) for (const c of crowds) c.placedIndexes.push(placed.length)
        const scopeCrowd = scope === undefined ? undefined : scopeCrowds.get(scope)
        if (scopeCrowd && mode === 'collect' && (barsOf(child).length > 0 || axisBarsOf(child).length > 0 || contributes(child))) scopeCrowd.placedIndexes.push(placed.length)
        slots.push({ kind: 'panel', id: null, parent, index: i, rect: cell, placed: placed.length })
        collection?.placedOf.set(`c${i}`, placed.length)
        placed.push({ node: child, occurrence: occurrence++, rect, cell, frame, ...(legend && { legend }), mode, scope })
      } else if (child.kind === 'spacer') {
        slots.push({ kind: 'spacer', id: child.id ?? null, parent, index: i, rect: cell, ...addTarget(i) })
      } else {
        if (child.annotation !== undefined) {
          warnings.push({ code: 'nested-annotation-ignored', message: 'Only the root composition\'s annotation is used.' })
        }
        const childMode = effectiveGuides(mode, child.layout.guides)
        const childScope = childMode !== 'collect' ? undefined : mode === 'collect' ? scope : ++scopes
        if (childScope !== undefined && mode !== 'collect') { scopeGroups.set(childScope, child.id ?? null); scopeStarts.set(childScope, child) }
        // A nested group fills its whole cell; its last strips line up with this track's strip.
        groupKeys.set(child, child.id ?? `${groupKeys.get(node) ?? 'root'}.${i}`)
        walk(child, cell, childMode, childScope, { parent, index: i }, childMode === 'collect' && mode !== 'collect', { r: cell.x1 - rect.x1, b: rect.y0 - cell.y0 }, crowds)
      }
    })
    // Declared areas or fixed-grid cells no child occupies are add-only vacancies.
    declared?.areas.slice(count).forEach((area, k) => {
      slots.push({ kind: 'vacancy', id: null, parent, index: count + k, rect: areaRects(area, tracks, container, gaps, trackStrips).cell, ...addTarget(count + k) })
    })
  }
  const rootMode = top.layout.guides ?? 'auto'
  if (rootMode === 'collect') { scopeGroups.set(scopes + 1, top.id ?? null); scopeStarts.set(scopes + 1, top) }
  walk(top, FULL_RECT, rootMode, rootMode === 'collect' ? ++scopes : undefined, undefined, rootMode === 'collect')
  // A lone plot has no neighbour to overlap (Review Focus 5).
  if (wideLegends.length > 0 && placed.length > 1) {
    const warning = { code: 'guides-crowded' as const, message: "A horizontal legend is wider than its plot's cell and may overlap its neighbour; widen the figure, shorten its labels, or drag it.", panels: [] as string[] }
    warnings.push(warning); crowded.push({ warning, placedIndexes: wideLegends })
  }

  // Ids: explicit ids are reserved first; the rest are numbered by occurrence, skipping reserved ones.
  const reserved = new Set<string>()
  for (const { node } of placed) {
    if (node.id === undefined) continue
    if (reserved.has(node.id)) throw new ComposeError('duplicate-panel-id', `Panel id "${node.id}" is used twice.`, [node.id])
    reserved.add(node.id)
  }
  const taken = new Set(reserved)
  const panelId = panelIdAllocator(taken)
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
  for (const i of order) {
    const p = placed[i]!
    remapped[i] = remapPanel(p.node.figure, p.rect, alloc, ids[i] as string, p.frame, (index, trace) => finalVisible(p.node.id, index, trace), draggedBars(p.node), draggedAxes(p.node))
  }

  for (const i of order) warnings.push(...remapped[i]!.warnings)

  // Legends (guides plan, M2 Task 9). A plot outside every collect scope owns a legend when Plotly would show one
  // for it alone; a collect scope owns one when any of its plots lists an entry. Ids follow creation order.
  const ownerOf = (i: number) => { const p = placed[i]!; return p.mode === 'collect' && p.scope !== undefined ? `scope:${p.scope}` : `panel:${i}` }
  const drawn = new Map<string, boolean>()
  for (const i of order) {
    const p = placed[i]!, owner = ownerOf(i)
    drawn.set(owner, owner.startsWith('panel:') ? ownLegendOf(p.node) !== undefined : (drawn.get(owner) ?? false) || contributes(p.node))
  }
  const legendIds = new Map<string, string>()
  const legends: LegendMeta[] = []
  for (const i of order) {
    const owner = ownerOf(i), p = placed[i]!
    if (drawn.get(owner) !== true || legendIds.has(owner)) continue
    const id = legends.length === 0 ? 'legend' : `legend${legends.length + 1}`
    legendIds.set(owner, id)
    const plan = owner.startsWith('scope:') ? scopeLegends.get(p.scope!)?.plan : ownLegendOf(p.node)
    legends.push({
      id,
      owner: owner.startsWith('scope:')
        ? { kind: 'scope', composition: scopeGroups.get(p.scope!) ?? null, panels: order.filter(k => ownerOf(k) === owner).map(k => ids[k] as string) }
        : { kind: 'panel', panel: ids[i] as string },
      estimate: plan === undefined ? { width: 0, height: 0 } : { width: plan.size.width, height: plan.size.height },
    })
  }
  // Route each owner's traces and shapes to its legend (`legend` is Plotly's default and is not written). Plots
  // without a legend list nothing; this runs before collection, so a hidden plot never swallows a collected entry.
  for (const i of order) {
    const id = legendIds.get(ownerOf(i)), r = remapped[i]!
    // A collected plot whose source hides its legend (`legend.visible: false`) lists nothing in the scope's legend
    // (M2 gate, reviewers A I1 and B I2); `layout.showlegend: false` is already applied by remapPanel.
    const sourceLegend = placed[i]!.node.figure.layout?.legend
    if (id !== undefined && placed[i]!.mode === 'collect' && isObj(sourceLegend) && sourceLegend.visible === false) {
      r.traces = r.traces.map(t => (t.showlegend === false ? t : { ...t, showlegend: false }))
      r.shapes = r.shapes.map(s => (s.showlegend === true ? { ...s, showlegend: false } : s))
      continue
    }
    if (id !== undefined) {
      if (id !== 'legend') {
        r.traces = r.traces.map(t => ({ ...t, legend: id }))
        r.shapes = r.shapes.map(s => ({ ...s, legend: id }))
      }
    } else if (legends.length > 0) {
      r.traces = r.traces.map(t => (t.showlegend === false ? t : { ...t, showlegend: false }))
      r.shapes = r.shapes.map(s => (s.showlegend === true ? { ...s, showlegend: false } : s))
    }
  }
  const merged = mergeFigureSettings(
    order.map(i => ({
      id: ids[i] as string,
      layout: placed[i]!.node.figure.layout ?? {},
      traceTypes: placed[i]!.node.figure.data.map(t => t.type ?? 'scatter'),
    })),
    options.onModeConflict ?? 'refuse',
  )
  warnings.push(...merged.warnings)
  const pooledScope = (scope: number | undefined) =>
    scope === undefined || (scopeStarts.get(scope)?.layout.mergeLegends !== false && pools(scopeLegends.get(scope)?.plan.style ?? {}))
  const finalOf = (i: number) => (k: number) => finalVisible(placed[i]!.node.id, k, placed[i]!.node.figure.data[k]!)
  const traces = collectLegends(order.map(i => ({ traces: remapped[i]!.traces, mode: placed[i]!.mode, scope: placed[i]!.scope, pool: pooledScope(placed[i]!.scope), visible: finalOf(i) })))
  warnings.push(...mergedEntryWarnings(traces, order.map(i => ({ id: ids[i] as string, visible: finalOf(i), group: scopeGroups.get(placed[i]!.scope!) ?? null }))))
  // Plotly lists a pie label once across every legend of one legend group, so each legend's pies get a group of
  // their own (measured on both bundles); a source's own group is already per panel. Slice clicks stay figure-wide.
  order.forEach((i, rank) => {
    const id = legendIds.get(ownerOf(i)), list = traces[rank]!
    if (id === undefined) return
    list.forEach((t, k) => {
      if (PIE_LIKE.has(t.type ?? 'scatter') && groupId(t.legendgroup) === undefined) list[k] = { ...t, legendgroup: `js-patchwork:legend:${id}` }
    })
  })

  // Collected bars (M1; M2 review F4): per scope, in creation order, the bars `standingOf` keeps stand in the scope
  // strip (or float, when dragged); the others are hidden. A bar whose identity cannot be established always stands.
  const rankOf = new Map(order.map((i, rank) => [i, rank] as const))
  const scopeEntries = new Map<number, Array<{ i: number; node: PanelNode; index: number; trace: Trace; host: BarHost; bar: Record<string, unknown>; identity: string | undefined }>>()
  for (const i of order) {
    const p = placed[i]!
    if (p.mode !== 'collect' || p.scope === undefined) continue
    const list = scopeEntries.get(p.scope) ?? []
    for (const e of barsOf(p.node)) list.push({ i, node: p.node, index: e.index, trace: e.trace, host: e.host, bar: e.bar, identity: barIdentity(e.trace, e.host) })
    scopeEntries.set(p.scope, list)
  }
  // Shared colour axes by output id (guides plan, M4); a collected axis that merges into another is not written.
  // Each output id is allocated to one panel's source axis, recorded before merging re-points any (review P2).
  const axisOwners = new Map<string, { panel: string; axis: string }>()
  for (const i of order) for (const [axis, out] of Object.entries(remapped[i]!.colorAxes)) axisOwners.set(out, { panel: ids[i] as string, axis })
  const colourAxesOut = new Map<string, Layout>()
  for (const i of order) for (const [id, axis] of Object.entries(remapped[i]!.colourAxes)) colourAxesOut.set(id, axis)
  const mergedAxes = new Set<string>()
  const scopeAxes = new Map<number, Array<{ i: number; id: string; out: string; identity: string | undefined; bar: Record<string, unknown>; dragged: boolean }>>()
  /** Collected colour axes that stand, as `placed index|source id`: a dragged one that does not stand is stale. */
  const standingAxisKeys = new Set<string>()
  for (const i of order) {
    const p = placed[i]!
    if (p.mode !== 'collect' || p.scope === undefined) continue
    const list = scopeAxes.get(p.scope) ?? []
    for (const a of axisBarsOf(p.node)) list.push({ i, id: a.id, out: remapped[i]!.colorAxes[a.id]!, identity: axisIdentityOf(p.node, a.id), bar: a.bar, dragged: a.dragged })
    scopeAxes.set(p.scope, list)
  }
  /** Points a panel's traces on colour axis `from` at `to`. */
  const repoint = (i: number, from: string, to: string) => {
    const list = traces[rankOf.get(i)!]!
    list.forEach((t, k) => {
      let out = t
      if (out.coloraxis === from) out = { ...out, coloraxis: to }
      for (const host of ['marker', 'line'] as const) {
        const c = out[host]
        if (isObj(c) && c.coloraxis === from) out = { ...out, [host]: { ...c, coloraxis: to } }
      }
      const marker = out.marker
      if (isObj(marker) && isObj(marker.line) && marker.line.coloraxis === from) out = { ...out, marker: { ...marker, line: { ...marker.line, coloraxis: to } } }
      if (out !== t) list[k] = out
    })
  }
  const patchHost = (e: { i: number; index: number; host: BarHost }, patch: Record<string, unknown>) => {
    const list = traces[rankOf.get(e.i)!]!, trace = list[e.index]!
    const container = e.host === '' ? undefined : trace[e.host]
    list[e.index] = e.host === '' ? { ...trace, ...patch } : { ...trace, [e.host]: { ...(typeof container === 'object' && container !== null ? container : {}), ...patch } }
  }
  /** The colour bars floated at a dragged place, by remap or here (K11): the only bars written in paper coordinates. */
  const floatedBars = new Set<object>(order.flatMap(i => [...remapped[i]!.floated]))
  const float = (bar: Record<string, unknown>, at: GuidePosition, panel: Rect) => { const out = floatColourBar(bar, at, panel); floatedBars.add(out); return out }
  /** Collected bars that stand, as `placed index|trace index`: a dragged one that does not stand is stale. */
  const standingBars = new Set<string>()
  for (const scope of new Set([...scopeEntries.keys(), ...scopeAxes.keys()])) {
    const frame = scopeFrames.get(scope), entries = scopeEntries.get(scope) ?? []
    if (frame === undefined) continue
    const plan = scopeLegends.get(scope)?.plan, stands = standingOf(entries, plan !== undefined, plan?.style ?? {}), standing: typeof entries = []
    entries.forEach((e, k) => {
      if (!stands[k]) { patchHost(e, { showscale: false }); return }
      standing.push(e); standingBars.add(`${e.i}|${e.index}`)
    })
    // A dragged bar that stands floats at its place, with its length along the scope; the others share the strip.
    const inStrip = standing.filter(e => !dragged(placed[e.i]!.node, e.index))
    // Shared colour axes that draw the same guide merge into the first: their traces point at it (guides plan, M4).
    // Plotly draws an axis's bar whatever its traces' visibility, so the merged axis keeps its bar while any is drawn.
    const standingAxes: NonNullable<ReturnType<typeof scopeAxes.get>> = []
    for (const a of scopeAxes.get(scope) ?? []) {
      const into = a.identity === undefined ? undefined : standingAxes.find(s => s.identity === a.identity)
      if (into === undefined) { standingAxes.push(a); standingAxisKeys.add(`${a.i}|${a.id}`); continue }
      repoint(a.i, a.out, into.out)
      mergedAxes.add(a.out)
      remapped[a.i]!.colorAxes[a.id] = into.out
    }
    const axesInStrip = standingAxes.filter(a => !a.dragged)
    const bars = placeColourBars([...inStrip.map(e => e.bar), ...axesInStrip.map(a => a.bar)], frame)
    inStrip.forEach((e, k) => patchHost(e, { colorbar: bars[k] }))
    axesInStrip.forEach((a, k) => colourAxesOut.set(a.out, { ...colourAxesOut.get(a.out)!, colorbar: bars[inStrip.length + k] }))
    for (const a of standingAxes) {
      const drop = draggedAxes(placed[a.i]!.node)?.get(a.id)
      if (drop !== undefined) colourAxesOut.set(a.out, { ...colourAxesOut.get(a.out)!, colorbar: float(a.bar, drop.at, frame.panel) })
    }
    for (const e of standing) {
      const drop = draggedBars(placed[e.i]!.node)?.get(e.index)
      if (drop !== undefined) patchHost(e, { colorbar: float(e.bar, drop.at, frame.panel) })
    }
  }
  // A dragged guide whose owner draws none any more is skipped (guides plan, M3). The warning names the panels a
  // user can see (T23): a placed panel itself, none for a panel the design dropped, a group's placed panels.
  const staleGuide = (id: string, what: string) => {
    const node = findNodeById(top, id)
    const group = node?.kind === 'composition'
    const panels = ids.includes(id) ? [id] : group ? placedUnder(node) : []
    warnings.push({ code: 'stale-override', message: `${group ? 'Group' : 'Panel'} "${id}": ${what}; the edit is skipped.`, panels })
  }
  /** The ids of the placed panel occurrences under `group`, in tree order. */
  const placedUnder = (group: CompositionNode) => {
    const under = new Set(panelOccurrences(group))
    return placed.flatMap((p, i) => (under.has(p.node) ? [ids[i] as string] : []))
  }
  for (const owner of internal.floating?.legends?.keys() ?? []) {
    if (!legends.some(l => (l.owner.kind === 'panel' ? l.owner.panel === owner : l.owner.composition === owner))) staleGuide(owner, 'its dragged legend no longer draws')
  }
  for (const [panelId, bars] of internal.floating?.bars ?? []) {
    const i = ids.indexOf(panelId), p = placed[i]
    for (const [index, { key }] of bars) {
      const trace = p?.node.figure.data[index]
      let drawn = p !== undefined && trace !== undefined && visibleColourBars(trace, finalVisible(p.node.id, index, trace)).length > 0
      if (drawn && p!.mode === 'collect' && p!.scope !== undefined && barsOf(p!.node).some(e => e.index === index)) drawn = standingBars.has(`${i}|${index}`)
      if (!drawn) staleGuide(panelId, `its dragged colour bar ${key} no longer draws`)
    }
  }
  for (const [panelId, axes] of internal.floating?.axes ?? []) {
    const i = ids.indexOf(panelId), p = placed[i]
    for (const [id, { key }] of axes) {
      let drawn = p !== undefined && drawnColourAxes(p.node.figure, visibleIn(p.node)).includes(id)
      if (drawn && p!.mode === 'collect' && p!.scope !== undefined && axisBarsOf(p!.node).some(a => a.id === id)) drawn = standingAxisKeys.has(`${i}|${id}`)
      if (!drawn) staleGuide(panelId, `its dragged colour bar ${key} no longer draws`)
    }
  }

  // Decorations: each panel's own, then panel titles, tags, subtitle and caption.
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
      ...(r.shapeSourceIndices && { shapeSourceIndices: r.shapeSourceIndices }), ...(Object.keys(r.colorAxes).length > 0 && { colorAxes: r.colorAxes }), meta: r.meta }
  })
  const corner = (rect: Rect) => ({ x: rect.x0, y: rect.y1, xref: 'paper', yref: 'paper', yanchor: 'bottom', showarrow: false })
  // A dragged title's anchor converts with its plotting area and stays inside its cell (editor usability §4): at
  // another size the anchor is kept in again, and the recipe keeps what was stored. Long text may run past an anchor
  // at the edge; nothing here measures it.
  const within = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
  const titleAt = (p: { rect: Rect; cell: Rect }, at: { x: number; y: number } | undefined) => at === undefined ? corner(p.rect) : {
    ...corner(p.rect),
    x: within(p.rect.x0 + at.x * (p.rect.x1 - p.rect.x0), p.cell.x0, p.cell.x1),
    y: within(p.rect.y0 + at.y * (p.rect.y1 - p.rect.y0), p.cell.y0, p.cell.y1),
  }
  placed.forEach((p, i) => {
    const { title, titleFont } = remapped[i]!
    if (title === undefined) return
    const id = ids[i]
    annotations.push({ text: title, ...titleAt(p, id === undefined ? undefined : internal.titles?.get(id)), xanchor: 'left', ...(titleFont && { font: titleFont }) })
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
    const value = marginOf(side) ?? DEFAULT_MARGIN[side]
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
  for (const [id, axis] of colourAxesOut) if (!mergedAxes.has(id)) layout[id] = axis
  Object.assign(layout, { annotations, shapes, images, margin })
  if (selections.length > 0) layout.selections = selections
  if (note.title !== undefined) {
    layout.title = { text: note.title, x: 0, xref: 'paper', xanchor: 'left', y: 1, yref: 'container', yanchor: 'top', pad: { t: 8 } }
  }
  if (options.width !== undefined) layout.width = options.width
  if (options.height !== undefined) layout.height = options.height
  layout.showlegend = legends.length > 0
  for (const legend of legends) {
    // Each legend: its style, and the place its strip gives it.
    if (legend.owner.kind === 'panel') {
      const p = placed[ids.indexOf(legend.owner.panel)]!
      layout[legend.id] = { ...ownLegendOf(p.node)?.style, ...p.legend }
    } else {
      const scope = placed[ids.indexOf(legend.owner.panels[0]!)]!.scope!, entry = scopeLegends.get(scope)
      layout[legend.id] = { ...entry?.plan.style, ...entry?.at }
    }
  }
  // Dragged guides were placed at their page positions (container coordinates). They are written in paper
  // coordinates, fractions of the plotting area, converted here with the final margins and size (guides plan, M3):
  // a guide Plotly draws in container coordinates stays put, but Plotly's auto-margin then pushes the plotting area
  // clear of it, so a guide dropped over the plot would squeeze the plot (measured on both bundles).
  const pageWidth = options.width ?? 700, pageHeight = options.height ?? 450
  // The margins Plotly drew last, when the editor knows them; otherwise the composed ones (review P2).
  const at = internal.drawnMargins ?? margin
  const toPaper = (place: Layout): Layout => (place.xref !== 'container' ? place : {
    ...place, xref: 'paper', yref: 'paper',
    x: ((place.x as number) * pageWidth - at.l) / Math.max(1, pageWidth - at.l - at.r),
    y: ((place.y as number) * pageHeight - at.b) / Math.max(1, pageHeight - at.t - at.b),
  })
  // A source legend's place keys are dropped, so only a dragged legend is in container coordinates. A colour bar is
  // converted only when compose floated it (K11): a source's own container-referenced bar stays as written.
  for (const legend of legends) layout[legend.id] = toPaper(layout[legend.id] as Layout)
  // An untitled horizontal bar above the plot pushes the top margin as if it had a title (measured on both
  // bundles: 118 px against 100 px with an empty one), so a floated one gets an empty title (Task 17).
  const floated = (bar: Layout): Layout => {
    const out = toPaper(bar), title = isObj(out.title) ? out.title : {}
    const untitled = title.text === undefined || title.text === null || title.text === ''
    return out.orientation === 'h' && untitled && (out.y as number) >= 1 && out.yanchor === 'bottom' ? { ...out, title: { ...title, text: '' } } : out
  }
  for (const [id, axis] of Object.entries(layout)) {
    if (/^coloraxis\d*$/.test(id) && isObj(axis) && isObj(axis.colorbar) && floatedBars.has(axis.colorbar)) layout[id] = { ...axis, colorbar: floated(axis.colorbar) }
  }
  data.forEach((trace, k) => {
    for (const host of ['', 'marker', 'line'] as const) {
      const container = host === '' ? trace : trace[host]
      if (!isObj(container) || !isObj(container.colorbar) || !floatedBars.has(container.colorbar)) continue
      const bar = floated(container.colorbar)
      data[k] = host === '' ? { ...trace, colorbar: bar } : { ...trace, [host]: { ...container, colorbar: bar } }
    }
  })
  // Axis collection (axis-collection plan, Task 7), per group: each run's members resolved to panel and output axis
  // ids. An axis run whose members' drawn domains along its letter differ after remapping and strips is dropped
  // (spec §6.1); the others hide their repeated labels and tick marks and are tied to the kept axis. A title run
  // blanks every member's title but the kept one's.
  const collected: CollectedAxisRun[] = []
  const runTies: string[][] = []
  const sameDomain = (a: unknown, b: unknown) => Array.isArray(a) && Array.isArray(b) && a.length === 2 && b.length === 2
    && Math.abs((a[0] as number) - (b[0] as number)) <= 1e-9 && Math.abs((a[1] as number) - (b[1] as number)) <= 1e-9
  const axisAt = (output: string) => (isObj(layout[keyFromAxisId(output)]) ? (layout[keyFromAxisId(output)] as Layout) : {})
  const plotW = Math.max(1, pageWidth - margin.l - margin.r), plotH = Math.max(1, pageHeight - margin.t - margin.b)
  /** Shared side titles the automatic margins are sized for, by the kept member's placed index (Task 4). */
  const titleNeeds: Array<{ placed: number; side: 'left' | 'right'; need: number; edge: number; span: [number, number]; members: number[] }> = []
  /**
   * The one annotation a wide title run draws (axis-collection spec §6.4): the kept axis's title, centred across the
   * members' plotting areas at the kept edge, clear of that edge's tick labels (`edgeRoom` without the title), in the
   * title's own font (14 px by default, as Plotly's axis titles). Undefined, so the title stays native, when the tick
   * room cannot be estimated or the title would leave the figure.
   */
  const sharedTitle = (run: PlannedTitleRun, e: { kept: { output: string }; members: { output: string }[] }): Layout | undefined => {
    const own = collectableTitle(axisAt(e.kept.output))
    // A title of several lines needs a clearance the placement below does not work out (second maintainer review P2).
    if (own === undefined || typeof own.text !== 'string' || severalLines(own.text)) return undefined
    // Where the axes are drawn (review P2): each member's span along the run and its edge on the run's side, from its
    // remapped axis domains, so an inset domain moves the title with the plot.
    const kept = drawnAxis(e.kept.output, run.side)
    // The members along the kept edge: those whose cells end where the kept member's does. One title stands on one
    // drawn edge, so when their axes are drawn on different edges each keeps its own (review gate A4).
    const cellEdge = (output: string) => {
      const r = placed[ids.indexOf(panelOfOutput(output))]!.rect
      return run.side === 'bottom' ? r.y0 : run.side === 'top' ? r.y1 : run.side === 'left' ? r.x0 : r.x1
    }
    const along = e.members.filter(m => Math.abs(cellEdge(m.output) - cellEdge(e.kept.output)) <= 1e-9)
    if (along.some(m => Math.abs(drawnAxis(m.output, run.side).edge - kept.edge) > 1e-9)) return undefined
    // It clears the widest tick labels on that edge, every member's as they will draw (M2 gate, both reviewers): a
    // member collection hid draws neither labels nor ticks; one its source hid still draws its ticks (review gate A4).
    const rooms = along.map(m => {
      const out = axisAt(m.output)
      const node = placed[ids.indexOf(panelOfOutput(m.output))]!.node
      const [lo, hi] = domainOf(m.output)
      const spanPx = (hi - lo) * (run.letter === 'x' ? plotW : plotH)
      return edgeRoom(node.figure, run.side, { labels: out.showticklabels === false && out.ticks === '', title: true }, baseFont, contextOf(node), spanPx)
    })
    if (rooms.some(v => v === undefined)) return undefined
    const room = Math.max(0, ...(rooms as number[]))
    // Past the widest labels, at the title's own font and standoff (`titleClearance`); all of it must stay in the figure.
    // A size Plotly would not read keeps the title native (second review gate).
    const clear = titleClearance(room, own, baseFont)
    if (clear === undefined) return undefined
    const { offset, need, font } = clear
    const spans = e.members.map(m => drawnAxis(m.output, run.side).along)
    const mid = (Math.min(...spans.map(s => s[0])) + Math.max(...spans.map(s => s[1]))) / 2, edge = kept.edge
    // The one title the margins are sized for (auto-margins plan, Task 4), kept even when it has no room yet: a wider
    // automatic margin may give it one. While its request stands (`outerRequests`), its members' native titles take no
    // margin room of their own. Only measured labels ask for room: over plain-number guesses alone the title asks
    // nothing (M2 gate).
    const side = run.side
    const measured = (side === 'left' || side === 'right') && along.some(m => {
      const out = axisAt(m.output), node = placed[ids.indexOf(panelOfOutput(m.output))]!.node
      return edgeNeed(node.figure, side, { labels: out.showticklabels === false && out.ticks === '', title: true }, baseFont, contextOf(node)).kind === 'measured'
    })
    if (measured && (run.side === 'left' || run.side === 'right')) {
      titleNeeds.push({
        placed: ids.indexOf(panelOfOutput(e.kept.output)), side: run.side, need, edge,
        span: [Math.min(...spans.map(s => s[0])), Math.max(...spans.map(s => s[1]))],
        members: along.map(m => ids.indexOf(panelOfOutput(m.output))),
      })
    }
    // Interior titles also need room before the next plot. A centred title can cover a panel in a slot
    // between its members even when each member's native title has a clear line of its own.
    const horizontal = run.letter === 'x'
    const halfLength = (textWidth(own.text, Number(font.size)) / 2 + 2) / (horizontal ? plotW : plotH)
    const members = new Set(e.members.map(m => panelOfOutput(m.output)))
    if (placed.some(({ rect }, i) => {
      if (members.has(ids[i]!)) return false
      const start = horizontal ? rect.x0 : rect.y0, end = horizontal ? rect.x1 : rect.y1
      if (end <= mid - halfLength || start >= mid + halfLength) return false
      const gap = side === 'bottom' ? edge - rect.y1 : side === 'top' ? rect.y0 - edge
        : side === 'left' ? edge - rect.x1 : rect.x0 - edge
      return gap >= -1e-9 && gap * (horizontal ? plotH : plotW) < need
    })) return undefined
    const base = { text: own.text, xref: 'paper', yref: 'paper', showarrow: false, font }
    switch (run.side) {
      case 'bottom': return edge * plotH + margin.b < need ? undefined : { ...base, x: mid, y: edge, xanchor: 'center', yanchor: 'top', yshift: -offset }
      case 'top': return (1 - edge) * plotH + margin.t < need ? undefined : { ...base, x: mid, y: edge, xanchor: 'center', yanchor: 'bottom', yshift: offset }
      case 'left': return edge * plotW + margin.l < need ? undefined : { ...base, x: edge, y: mid, xanchor: 'right', yanchor: 'middle', xshift: -offset, textangle: -90 }
      case 'right': return (1 - edge) * plotW + margin.r < need ? undefined : { ...base, x: edge, y: mid, xanchor: 'left', yanchor: 'middle', xshift: offset, textangle: -90 }
    }
  }
  /** An output axis's domain, in paper units. */
  const domainOf = (id: string | undefined): [number, number] => {
    const d = id === undefined ? undefined : axisAt(id).domain
    return Array.isArray(d) && d.length === 2 ? [Number(d[0]), Number(d[1])] : [0, 1]
  }
  /**
   * Where a run member's axis is drawn: its span along the run (its own domain) and its edge on `side` (the domain of
   * its panel's axis of the other letter; a collecting panel has one of each).
   */
  const drawnAxis = (output: string, side: string) => {
    const at = ids.indexOf(panelOfOutput(output))
    const across = domainOf(Object.values(remapped[at]!.axisMap).find(o => o[0] !== output[0]))
    return { along: domainOf(output), edge: side === 'bottom' || side === 'left' ? across[0] : across[1] }
  }
  /** The panel id that owns an output axis. */
  const panelOfOutput = (output: string) => ids[remapped.findIndex(r => Object.values(r.axisMap).includes(output))] as string
  for (const g of groupPlans) {
    const resolve = (cell: string, axis: string) => {
      const at = g.placedOf.get(cell)!
      return { panel: ids[at] as string, axis, output: remapped[at]!.axisMap[axis]! }
    }
    const entry = (kind: 'axes' | 'titles', run: PlannedAxisRun | PlannedTitleRun) => {
      const members = run.members.map(c => resolve(c, run.axes[c]!))
      const kept = members[run.members.indexOf(run.kept)]!
      return { id: `${g.group}|${kind}|${run.side}|${kept.panel}`, kind, letter: run.letter, side: run.side, group: g.group, kept, members }
    }
    for (const run of g.plan.axes) {
      const e = entry('axes', run)
      if (!e.members.every(m => sameDomain(axisAt(m.output).domain, axisAt(e.kept.output).domain))) continue
      for (const m of e.members) if (m !== e.kept) layout[keyFromAxisId(m.output)] = { ...axisAt(m.output), showticklabels: false, ticks: '' }
      runTies.push([e.kept.output, ...e.members.filter(m => m !== e.kept).map(m => m.output)])
      collected.push(e)
    }
    for (const run of g.plan.titles) {
      const e = entry('titles', run)
      const blank = (m: { output: string }) => {
        const axis = axisAt(m.output), title = axis.title
        layout[keyFromAxisId(m.output)] = { ...axis, title: isObj(title) ? { ...title, text: '' } : { text: '' } }
      }
      // A run wider (x) or taller (y) than one track draws its title once, centred across its members (Task 9). With
      // no room for that, each of its tracks keeps one native title, so no track loses its title (M4 gate).
      const shared = run.tracks.first === run.tracks.last ? undefined : sharedTitle(run, e)
      if (shared === undefined) {
        for (const native of run.tracks.first === run.tracks.last ? [run] : run.fallback ?? []) {
          const n = entry('titles', native)
          for (const m of n.members) if (m !== n.kept) blank(m)
          collected.push({ ...n, title: 'native' })
        }
        continue
      }
      for (const m of e.members) blank(m)
      annotations.push(shared)
      owners.push({ kind: 'axis-title', run: e.id })
      collected.push({ ...e, title: 'annotation' })
    }
    if (g.plan.kept.length > 0) {
      const named = g.plan.kept.map(c => ids[g.placedOf.get(c)!] as string)
      warnings.push({ code: 'axes-kept', message: `Axes of ${named.join(', ')} draw alike but their ranges are not provably equal; link their axes, or copy a range from a fixed one, to collect them.`, panels: named })
    }
  }
  // Recipe links validated before compose (Task 6) and collected runs share one emitter: the links go first, so an
  // explicit link keeps its reference (spec §6.3).
  const outputOf = (panel: string, axis: string) => remapped[ids.indexOf(panel)]?.axisMap[axis]
  const links = internal.links ?? []
  emitTies(layout, [...links.map(link => link.members.map(m => outputOf(m.panel, m.axis)).filter((out): out is string => out !== undefined)), ...runTies])
  const meta: ComposeMeta = {
    version: '0.2',
    panels,
    traces: order.flatMap(i => remapped[i]!.traces.map((_, index) => ({ panel: ids[i] as string, index }))),
    annotations: owners,
    slots: slots.map(({ placed: at, ...slot }) => (at === undefined ? slot : { ...slot, id: ids[at] as string })),
    activeLinkIds: links.map(link => link.id),
    legends,
    ...(collectionSet && { collectedAxes: collected }),
  }
  const writtenAxes = [...colourAxesOut.keys()].filter(id => !mergedAxes.has(id)).map(id => ({ id, ...axisOwners.get(id)! }))
  if (writtenAxes.length > 0) meta.colorAxes = writtenAxes
  layout.meta = { compose: meta }
  return { result: { data, layout, warnings }, requests: outerRequests() }

  /**
   * What the automatic side margins must hold (auto-margins plan, Task 4; design §4): each placed plot whose drawn y
   * axis on a side faces the figure's edge asks for the room its measured labels and native title need there, as
   * the final axes draw them (labels collection hid take none; a title a shared one stands for takes none), and each
   * shared side title asks for its clearance at its kept edge. An axis faces the edge when nothing of the figure lies
   * between them over its whole span: no other plot's cell, spacer, collect-scope strip or (on the right) the plot's
   * own guide strip. Empty design cells and an inset domain lend their room (`inset`).
   */
  function outerRequests(): MarginRequest[] {
    const sides = (['left', 'right'] as const).filter(side => options.margin?.[side === 'left' ? 'l' : 'r'] === undefined)
    if (sides.length === 0) return []
    const EPS = 1e-9
    // Everything that can stand between an axis and the figure's edge, once per pass: plot cells (strips included),
    // spacers and collect-scope strips.
    const cells = placed.map(p => p.cell)
    const fixed: Rect[] = [...slots.filter(s => s.kind === 'spacer').map(s => s.rect), ...scopeStrips]
    /**
     * A plot's own right strip blocks only when it fills it with its own legend or bars; a strip its column keeps for
     * another plot's guides is empty beside it (M2 gate, reviewer A 1).
     */
    const fillsStrip = (at: number) => placed[at]!.mode !== 'collect' && stripOf(placed[at]!.node).r > 0
    const blocks = (b: Rect, side: 'left' | 'right', edge: number, span: readonly [number, number]) =>
      b.y0 < span[1] - EPS && b.y1 > span[0] + EPS && (side === 'left' ? b.x0 < edge - EPS : b.x1 > edge + EPS)
    const faces = (side: 'left' | 'right', edge: number, span: readonly [number, number], members: ReadonlySet<number>) => {
      for (let j = 0; j < cells.length; j++) if (!members.has(j) && blocks(cells[j]!, side, edge, span)) return false
      for (const b of fixed) if (blocks(b, side, edge, span)) return false
      if (side === 'right') for (const at of members) {
        const own = placed[at]!
        if (own.cell.x1 - own.rect.x1 > EPS && fillsStrip(at)
          && blocks({ x0: own.rect.x1, x1: own.cell.x1, y0: own.rect.y0, y1: own.rect.y1 }, side, edge, span)) return false
      }
      return true
    }
    /**
     * The common grid case, without estimating anything: something covering the plot's whole height beside it on that
     * side blocks any axis it draws there (an inset domain only moves the axis further in).
     */
    const covers = (b: Rect, r: Rect, side: 'left' | 'right') => b.y0 <= r.y0 + EPS && b.y1 >= r.y1 - EPS && (side === 'left' ? b.x0 < r.x0 - EPS : b.x1 > r.x1 + EPS)
    const interior = (i: number, side: 'left' | 'right') => {
      const r = placed[i]!.rect
      for (let j = 0; j < cells.length; j++) if (j !== i && covers(cells[j]!, r, side)) return true
      for (const b of fixed) if (covers(b, r, side)) return true
      return false
    }
    const out: MarginRequest[] = []
    // A shared title stands past its own run's plots along the kept edge; any other plot in its way blocks it
    // (M2 gate, reviewers A 6 and B 3). Only a title whose request stands speaks for its members' native titles: one
    // that asks nothing leaves them their own room, as they draw when it falls back (final review 1).
    const standing = new Set<string>()
    for (const t of titleNeeds) {
      if (!sides.includes(t.side) || !faces(t.side, t.edge, t.span, new Set(t.members))) continue
      out.push({ id: ids[t.placed]!, side: t.side, need: t.need, inset: t.side === 'left' ? t.edge : 1 - t.edge })
      for (const m of t.members) standing.add(`${m}|${t.side}`)
    }
    placed.forEach((p, i) => {
      for (const side of sides) {
        if (interior(i, side)) continue
        const probe = edgeNeed(p.node.figure, side, NOTHING_HIDDEN, baseFont, contextOf(p.node))
        if (probe.kind !== 'measured' && probe.kind !== 'guess') continue
        const outY = remapped[i]!.axisMap[probe.axis], outX = remapped[i]!.axisMap[probe.anchor]
        if (outY === undefined || outX === undefined) continue
        const drawn = axisAt(outY), title = drawn.title
        const blanked = (isObj(title) ? title.text : title) === ''
        const hidden = { labels: drawn.showticklabels === false && drawn.ticks === '', title: blanked || standing.has(`${i}|${side}`) }
        const need = hidden.labels || hidden.title ? edgeNeed(p.node.figure, side, hidden, baseFont, contextOf(p.node)) : probe
        if (need.kind !== 'measured') continue
        const x = domainOf(outX), edge = side === 'left' ? x[0] : x[1]
        if (!faces(side, edge, domainOf(outY), new Set([i]))) continue
        out.push({ id: ids[i]!, side, need: need.room, inset: side === 'left' ? edge : 1 - edge })
      }
    })
    return out
  }
}

const isObj = (v: unknown): v is Layout => typeof v === 'object' && v !== null && !Array.isArray(v)
/**
 * Whether a scope's legend pools identical entries into one: not when it toggles items one by one
 * (`groupclick: 'toggleitem'`), where one pooled entry would hide only its first plot's trace (M2 review F3).
 */
const pools = (style: Layout) => style.groupclick !== 'toggleitem'
/**
 * One `legends-merged` warning per pooled entry whose traces differ in final visibility (K4): one entry then
 * stands for traces the user set apart, and a click shows or hides them together. `rows` are the collected traces
 * per panel in creation order, with each panel's id, final visibility by trace index and scope group id.
 */
function mergedEntryWarnings(
  rows: ReadonlyArray<readonly Trace[]>,
  panels: ReadonlyArray<{ id: string; visible: (index: number) => unknown; group: string | null }>,
): ComposeWarning[] {
  const byGroup = new Map<string, { name: string; group: string | null; members: Array<{ panel: string; hidden: boolean }> }>()
  rows.forEach((row, p) => row.forEach((trace, k) => {
    if (!isCollectedGroup(trace.legendgroup)) return
    const key = trace.legendgroup as string, panel = panels[p]!
    let entry = byGroup.get(key)
    if (!entry) byGroup.set(key, entry = { name: String(trace.name), group: panel.group, members: [] })
    entry.members.push({ panel: panel.id, hidden: panel.visible(k) === 'legendonly' })
  }))
  const warnings: ComposeWarning[] = []
  const quoted = (ids: string[]) => [...new Set(ids)].map(id => `"${id}"`).join(', ')
  for (const { name, group, members } of byGroup.values()) {
    const shown = members.filter(m => !m.hidden).map(m => m.panel), hidden = members.filter(m => m.hidden).map(m => m.panel)
    if (shown.length === 0 || hidden.length === 0) continue
    const where = group === null ? 'the group that collects them' : `group "${group}"`
    warnings.push({
      code: 'legends-merged',
      message: `Legend entry "${name}" stands for traces shown in ${quoted(shown)} and hidden in ${quoted(hidden)}; clicking it shows or hides them together. Set mergeLegends: false on ${where} to list them apart.`,
      panels: [...new Set(members.map(m => m.panel))],
    })
  }
  return warnings
}

/** A source legend's keys that compose decides itself: its place, and `visible`. */
const LEGEND_PLACE_KEYS = ['x', 'y', 'xref', 'yref', 'xanchor', 'yanchor', 'visible']
/** A legend style's title text, whether written as `{ text }` or as a string. */
const titleText = (style: unknown) => {
  if (!isObj(style)) return undefined
  const title = style.title
  return isObj(title) ? (typeof title.text === 'string' ? title.text : undefined) : typeof title === 'string' ? title : undefined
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
