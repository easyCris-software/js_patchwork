import { parseDesign } from '../design'
import { ComposeError } from '../errors'
import { declaredAreas, freeSlots, gridHints, placeChildren, trackSizes } from '../placement'
import type { Area, LayoutSpec } from '../types'
import { RecipeError } from './errors'
import { layoutChoices, layoutFor, type LayoutChoice, type LayoutFamily } from './layouts'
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
  return replaceAt(recipe, found.path, { ...group, layout, children: cells })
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
  if (prefer !== undefined) {
    const preferred = describes(prefer)
    if (preferred !== undefined) return preferred
  }
  for (const family of layoutChoices(n)) {
    for (const variant of variantsOf(family)) {
      const choice = describes(variant)
      if (choice !== undefined) return choice
    }
  }
  return undefined
}
