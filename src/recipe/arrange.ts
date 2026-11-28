import { DEFAULT_GAP } from '../compose'
import { parseDesign } from '../design'
import { areaRect, FULL_RECT, resolveGap, TrackSpaceError } from '../geometry'
import { ComposeError } from '../errors'
import { declaredAreas, freeSlots, gridHints, placeChildren, trackSizes } from '../placement'
import type { Area, LayoutSpec, Rect } from '../types'
import { RecipeError } from './errors'
import { layoutChoices, layoutFor, type FeaturedSide, type LayoutChoice, type LayoutFamily } from './layouts'
import { findNode, replaceAt } from './tree'
import type { Recipe, RecipeComposition, RecipeNode } from './types'

/** A group's layout over its children, as `arrangeGroup` compares it. */
interface Laid { layout: LayoutSpec; children: readonly RecipeNode[] }

/**
 * What a layout does with its children (layout picker §3): the grid, each cell's area by id, the fillable blanks
 * (spacers and declared vacancies), the relative track weights and the isolated slots, by area. Labels, other layout
 * keys and the way the layout is written (flowing, fixed, a design) do not count.
 */
interface Arrangement {
  nrow: number
  ncol: number
  cells: Map<string, string>
  /** False when a panel or group has no area (a design that drops it). */
  placedAll: boolean
  fillable: string[]
  widths: number[]
  heights: number[]
  isolated: string[]
}

const MAX_SLOTS = 26
const LAST_ROWS = ['left', 'center', 'right', 'full'] as const
const PROPORTIONS = ['equal', '2:1', '1:2'] as const
const key = (a: Area) => `${a.t},${a.l},${a.b},${a.r}`

/** The group's cells (layout picker §1): its panels and nested groups, in their order; spacers are blanks. */
export function cellsOf(group: RecipeComposition): RecipeNode[] {
  return group.children.filter(child => child.kind !== 'spacer')
}

/**
 * The group's fillable blanks (layout picker §4): its drawn spacers and its declared vacancies, counted without listing
 * a fixed grid's cells. A spacer past a design's capacity is not drawn and does not count; 0 for a layout compose refuses.
 */
export function blanksOf(group: RecipeComposition): number {
  try {
    const capacity = capacityOf(group.layout, group.children.length)
    if (group.children.length === 0) return capacity
    const { areas } = placeChildren(group.layout, group.children.length)
    return capacity - group.children.filter((child, i) => child.kind !== 'spacer' && areas[i] !== undefined).length
  } catch (e) {
    if (e instanceof ComposeError) return 0
    throw e
  }
}

/** Every slot a layout declares, or the children it places when it flows, counted without listing them. */
function capacityOf(layout: LayoutSpec, count: number): number {
  if (layout.design !== undefined) return typeof layout.design === 'string' ? parseDesign(layout.design).length : layout.design.length
  const { nrow, ncol } = gridHints(layout)
  return nrow !== undefined && ncol !== undefined ? nrow * ncol : count
}

/** Weights in proportion to one another: scaled by the largest first, so very large valid weights cannot overflow. */
function relative(weights: number[]): number[] {
  const largest = weights.reduce((m, w) => Math.max(m, w), 0)
  const scaled = weights.map(w => w / largest)
  const total = scaled.reduce((sum, w) => sum + w, 0)
  return scaled.map(w => w / total)
}

/** The arrangement `layout` gives `children`, or undefined for one compose would refuse. */
function arrangementOf({ layout, children }: Laid): Arrangement | undefined {
  try {
    const placement = placeChildren(layout, children.length)
    const cells = new Map<string, string>(), fillable: string[] = []
    let placedAll = true
    children.forEach((child, i) => {
      const area = placement.areas[i]
      if (child.kind === 'spacer') { if (area !== undefined) fillable.push(key(area)); return }
      if (area === undefined) placedAll = false
      else cells.set(child.id, key(area))
    })
    const declared = declaredAreas(layout)
    for (const area of declared?.areas.slice(children.length) ?? []) fillable.push(key(area))
    // freeSlots has checked every slot against the declared areas, so each index names one.
    const isolated = declared === undefined ? [] : [...freeSlots(layout)].map(slot => key(declared.areas[slot]!))
    return {
      nrow: placement.nrow, ncol: placement.ncol, cells, placedAll, fillable: fillable.sort(),
      widths: relative(trackSizes(layout.widths, placement.ncol)), heights: relative(trackSizes(layout.heights, placement.nrow)),
      isolated: isolated.sort(),
    }
  } catch (e) {
    if (e instanceof ComposeError) return undefined
    throw e
  }
}

const close = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]!) <= 1e-9)
const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((v, i) => v === b[i])

function equalArrangements(a: Arrangement | undefined, b: Arrangement | undefined): boolean {
  if (a === undefined || b === undefined || !a.placedAll || !b.placedAll) return false
  if (a.nrow !== b.nrow || a.ncol !== b.ncol || a.cells.size !== b.cells.size) return false
  for (const [id, area] of a.cells) if (b.cells.get(id) !== area) return false
  return same(a.fillable, b.fillable) && same(a.isolated, b.isolated) && close(a.widths, b.widths) && close(a.heights, b.heights)
}

/**
 * Whether two layouts over the same children place, weight, blank and isolate them alike (layout picker §3): the same
 * grid, each panel or group in the same area, the same fillable blanks (a spacer and a declared vacancy count alike),
 * the same relative weights (recycled and scaled alike) and the same isolated slots. A layout that drops a child, or that
 * compose would refuse, matches nothing.
 */
export function sameArrangement(a: Laid, b: Laid): boolean {
  // Two layouts with different capacities cannot match: checked first, so a huge fixed grid is never listed.
  if (capacityOf(a.layout, a.children.length) !== capacityOf(b.layout, b.children.length)) return false
  return equalArrangements(arrangementOf(a), arrangementOf(b))
}

/** The layout keys a picker choice replaces; every other key (guides, tags, axis collection, …) is kept. */
const PLACEMENT_KEYS: ReadonlySet<string> = new Set(['design', 'nrow', 'ncol', 'byrow', 'widths', 'heights', 'free'])

/**
 * Lays out group `groupId`'s cells as `choice` (layout picker §3). Its panels and nested groups keep their ids, order
 * and edits; only the placement keys (`design`, `nrow`, `ncol`, `byrow`, `widths`, `heights`, `free`) are replaced, and
 * the group's old blanks are compacted. A choice that already describes the group (the same areas, blanks, weights and
 * isolated slots) returns `recipe` itself. Allocates no id. Refuses before changing anything: `unknown-id` for no such
 * node, `bad-value` for a panel or spacer or an invalid choice, `need-cells` and `too-many-cells` as `layoutFor`.
 */
export function arrangeGroup(recipe: Recipe, groupId: string, choice: LayoutChoice): Recipe {
  const found = findNode(recipe, groupId)
  if (!found) throw new RecipeError('unknown-id', `no composition "${groupId}"`)
  if (found.node.kind !== 'composition') throw new RecipeError('bad-value', `"${groupId}" is not a composition`)
  const group = found.node, cells = cellsOf(group)
  const { slots: _slots, choice: _choice, ...placement } = layoutFor(choice, cells.length)
  const kept = Object.fromEntries(Object.entries(group.layout).filter(([k]) => !PLACEMENT_KEYS.has(k))) as LayoutSpec
  const layout: LayoutSpec = { ...kept, ...placement }
  if (sameArrangement(group, { layout, children: cells })) return recipe
  const moved = movedCells(recipe, group, { layout, children: cells })
  return replaceAt(recipe, found.path, { ...group, layout, children: cells.map(c => (moved.has(c.id) ? withoutGuides(c) : c)) })
}

/**
 * `node` without stored legend and colour-bar positions (guides plan, M3): a panel's `legend` and `colorbars`, a group's
 * `legend` and its whole subtree's. A node with none is returned as it is.
 */
export function withoutGuides<T extends RecipeNode>(node: T): T {
  const n: RecipeNode = node
  if (n.kind === 'spacer') return node
  if (n.kind === 'panel') {
    if (n.legend === undefined && n.colorbars === undefined) return node
    const { legend: _legend, colorbars: _bars, ...rest } = n
    return rest as T
  }
  const children = n.children.map(child => withoutGuides(child))
  if (n.legend === undefined && children.every((c, i) => c === n.children[i])) return node
  const { legend: _legend, ...rest } = n
  return { ...rest, children } as T
}

/** Each placed cell's slot rectangle in a unit container, with the recipe's gaps (or compose's defaults). */
function slotRects({ layout, children }: Laid, gap: { requested: { x: number; y: number }; explicit: { x: boolean; y: boolean } }): Map<string, Rect> {
  const placement = placeChildren(layout, children.length)
  const tracks = { widths: trackSizes(layout.widths, placement.ncol), heights: trackSizes(layout.heights, placement.nrow) }
  const resolved = resolveGap(gap.requested, gap.explicit, FULL_RECT, placement.ncol, placement.nrow)
  const rects = new Map<string, Rect>()
  children.forEach((child, i) => {
    const area = placement.areas[i]
    if (child.kind !== 'spacer' && area !== undefined) rects.set(child.id, areaRect(area, tracks, FULL_RECT, resolved))
  })
  return rects
}

/** Each placed cell's position as structure: its area on the grid and the relative weights of every track. */
function slotShapes({ layout, children }: Laid): Map<string, string> {
  const placement = placeChildren(layout, children.length)
  const weights = `${relative(trackSizes(layout.widths, placement.ncol)).join(',')}|${relative(trackSizes(layout.heights, placement.nrow)).join(',')}`
  const shapes = new Map<string, string>()
  children.forEach((child, i) => {
    const area = placement.areas[i]
    if (child.kind !== 'spacer' && area !== undefined) shapes.set(child.id, `${placement.ncol}x${placement.nrow}|${key(area)}|${weights}`)
  })
  return shapes
}

/**
 * The cells whose stored guide positions no longer fit (layout picker §3): those whose slot rectangle changed (compared
 * in a unit container with the same gaps on both sides, so fonts and figure size never count), those placed only now,
 * and those whose isolation changed. When the gaps leave no room on either side, positions are compared as structure.
 */
function movedCells(r: Recipe, before: Laid, after: Laid): Set<string> {
  const gap = r.options?.gap ?? {}
  const spec = { requested: { x: gap.x ?? DEFAULT_GAP.x, y: gap.y ?? DEFAULT_GAP.y }, explicit: { x: gap.x !== undefined, y: gap.y !== undefined } }
  const moved = new Set<string>()
  try {
    // An old layout compose cannot place at all says nothing about where its guides belong: every cell has moved.
    placeChildren(before.layout, before.children.length)
    freeSlots(before.layout)
  } catch (e) {
    if (e instanceof ComposeError) return new Set(after.children.map(c => c.id))
    throw e
  }
  try {
    const old = slotRects(before, spec), next = slotRects(after, spec)
    for (const [id, now] of next) {
      const then = old.get(id)
      if (then === undefined || [then.x0 - now.x0, then.x1 - now.x1, then.y0 - now.y0, then.y1 - now.y1].some(d => Math.abs(d) > 1e-9)) moved.add(id)
    }
  } catch (e) {
    if (!(e instanceof TrackSpaceError)) throw e
    const old = slotShapes(before), next = slotShapes(after)
    for (const [id, now] of next) if (old.get(id) !== now) moved.add(id)
  }
  const isolatedIn = ({ layout, children }: Laid) => { const slots = freeSlots(layout); return new Set(children.filter((_, i) => slots.has(i)).map(c => c.id)) }
  const wasIsolated = isolatedIn(before), isIsolated = isolatedIn(after)
  for (const { id } of after.children) if (wasIsolated.has(id) !== isIsolated.has(id)) moved.add(id)
  return moved
}

/** The family a host's preferred choice belongs to, or undefined for anything that is not a choice's shape. */
function familyOf(prefer: unknown): LayoutFamily | undefined {
  if (typeof prefer !== 'object' || prefer === null) return undefined
  const p = prefer as { kind?: unknown; columns?: unknown; side?: unknown }
  if (p.kind === 'grid' && Number.isSafeInteger(p.columns)) return { kind: 'grid', columns: p.columns as number }
  if (p.kind === 'featured' && typeof p.side === 'string') return { kind: 'featured', side: p.side as FeaturedSide }
  return undefined
}

/** A family's variants in canonical order: last rows left, center, right, full; proportions equal, 2:1, 1:2. */
function variantsOf(family: LayoutFamily): LayoutChoice[] {
  if (family.kind === 'featured') return PROPORTIONS.map(proportion => ({ ...family, proportion }))
  return LAST_ROWS.flatMap(lastRow => PROPORTIONS.map(proportion => ({ ...family, lastRow, proportion })))
}

/**
 * The picker choice that describes group `groupId`'s layout now (layout picker §2–§3), complete and normalised: `prefer`
 * when it does, else the first catalogue variant that does, else undefined (a custom layout). Never throws for a stale or
 * invalid `prefer`, an unknown id, a panel id, or a group of zero or more than 26 cells.
 */
export function currentChoice(r: Recipe, groupId: string, prefer?: LayoutChoice): LayoutChoice | undefined {
  const found = findNode(r, groupId)
  if (found?.node.kind !== 'composition') return undefined
  const group = found.node, cells = cellsOf(group), n = cells.length
  if (n < 1 || n > MAX_SLOTS) return undefined
  let capacity: number
  try { capacity = capacityOf(group.layout, group.children.length) } catch (e) { if (e instanceof ComposeError) return undefined; throw e }
  if (capacity > MAX_SLOTS) return undefined // no preset has more than 26 slots
  const actual = arrangementOf(group)
  if (actual === undefined || !actual.placedAll) return undefined
  const describes = (choice: LayoutChoice): LayoutChoice | undefined => {
    let preset
    try { preset = layoutFor(choice, n) } catch (e) { if (e instanceof RecipeError) return undefined; throw e }
    const { slots, choice: normal, ...layout } = preset
    return slots === capacity && equalArrangements(actual, arrangementOf({ layout, children: cells })) ? normal : undefined
  }
  // A preference resolves an alias among the catalogue's shapes only: a shape the picker does not offer for this many
  // plots (seven in five columns, say) stays custom, whatever a host prefers (spec §3).
  const offered = familyOf(prefer)
  if (prefer !== undefined && offered !== undefined && layoutChoices(n).some(f => JSON.stringify(f) === JSON.stringify(offered))) {
    const preferred = describes(prefer)
    if (preferred !== undefined) return preferred
    // The preferred family at another ratio or last row (an undo, say): the host keeps the shape the person chose (§2).
    for (const variant of variantsOf(offered)) {
      const choice = describes(variant)
      if (choice !== undefined) return choice
    }
  }
  for (const family of layoutChoices(n)) {
    for (const variant of variantsOf(family)) {
      const choice = describes(variant)
      if (choice !== undefined) return choice
    }
  }
  return undefined
}
