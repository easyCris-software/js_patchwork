import { parseDesign, validateArea } from './design'
import { ComposeError } from './errors'
import { wrapDims } from './grid'
import type { Area, LayoutSpec } from './types'

export interface Placement {
  nrow: number
  ncol: number
  /** One area per placed child, in child order: `min(count, available areas)`. */
  areas: Area[]
  /** Children with no area left (patchwork drops them). */
  dropped: number
}

/**
 * A grid's row and column counts as given: `nrow` and `ncol`, or else (as in patchwork) the number of
 * `heights` and `widths` when there is more than one. Both present fix the grid's capacity.
 */
export function gridHints(layout: LayoutSpec): { nrow?: number; ncol?: number } {
  const ncol = layout.ncol ?? (layout.widths && layout.widths.length > 1 ? layout.widths.length : undefined)
  const nrow = layout.nrow ?? (layout.heights && layout.heights.length > 1 ? layout.heights.length : undefined)
  return { ...(nrow !== undefined && { nrow }), ...(ncol !== undefined && { ncol }) }
}

/** Where each of `count` children goes in a composition's grid. */
export function placeChildren(layout: LayoutSpec, count: number): Placement {
  if (layout.design !== undefined) {
    const design = typeof layout.design === 'string' ? parseDesign(layout.design) : layout.design
    if (!Array.isArray(design)) throw new ComposeError('invalid-area', 'A design must be a string or an array of areas.')
    let nrow = 1, ncol = 1
    for (const entry of design) {
      validateArea(entry)
      nrow = Math.max(nrow, entry.b)
      ncol = Math.max(ncol, entry.r)
    }
    return { nrow, ncol, areas: design.slice(0, count), dropped: Math.max(0, count - design.length) }
  }
  const hints = gridHints(layout)
  const { nrow, ncol } = wrapDims(count, hints.nrow, hints.ncol)
  const byrow = layout.byrow ?? true
  const areas = Array.from({ length: count }, (_, i) => gridCell(i, nrow, ncol, byrow))
  return { nrow, ncol, areas, dropped: 0 }
}

function gridCell(i: number, nrow: number, ncol: number, byrow: boolean): Area {
  const row = byrow ? Math.floor(i / ncol) + 1 : (i % nrow) + 1
  const col = byrow ? (i % ncol) + 1 : Math.floor(i / nrow) + 1
  return { t: row, l: col, b: row, r: col }
}

/**
 * Every area a composition declares, in child order: all design areas, or
 * every cell of a grid whose row and column counts are both given (`gridHints`).
 * A flowing layout declares none, so it has no trailing blank cells to fill.
 */
export function declaredAreas(layout: LayoutSpec): { nrow: number; ncol: number; areas: Area[] } | undefined {
  if (layout.design !== undefined) {
    const { nrow, ncol } = placeChildren(layout, 0)
    return { nrow, ncol, areas: typeof layout.design === 'string' ? parseDesign(layout.design) : [...layout.design] }
  }
  const hints = gridHints(layout)
  if (hints.nrow === undefined || hints.ncol === undefined) return undefined
  const { nrow, ncol } = wrapDims(1, hints.nrow, hints.ncol) // validates both
  const byrow = layout.byrow ?? true
  return { nrow, ncol, areas: Array.from({ length: nrow * ncol }, (_, i) => gridCell(i, nrow, ncol, byrow)) }
}

/** Relative track sizes recycled to `count` tracks; all 1 by default. */
export function trackSizes(sizes: readonly number[] | undefined, count: number): number[] {
  if (sizes === undefined || sizes.length === 0) return Array.from({ length: count }, () => 1)
  for (const size of sizes) {
    if (!Number.isFinite(size) || size <= 0) {
      throw new ComposeError('invalid-size', `Track sizes must be positive finite numbers, got ${size}.`)
    }
  }
  return Array.from({ length: count }, (_, i) => sizes[i % sizes.length] as number)
}

const NONE: ReadonlySet<number> = new Set()

/**
 * Why `layout.free` is invalid (layout picker §7), or undefined when it is valid or absent: `at` is the offending entry's
 * index, absent for the field itself. The slots are the design's areas, vacancies included.
 */
export function checkFree(layout: LayoutSpec): { at?: number; why: string } | undefined {
  const free = layout.free as unknown
  if (free === undefined) return undefined
  if (layout.design === undefined) return { why: 'free needs a design' }
  if (!Array.isArray(free)) return { why: 'expected an array of design slot indices' }
  const slots = typeof layout.design === 'string' ? parseDesign(layout.design).length : Array.isArray(layout.design) ? layout.design.length : 0
  const seen = new Set<number>()
  for (let i = 0; i < free.length; i++) {
    const slot = free[i] as unknown
    if (!Number.isSafeInteger(slot) || (slot as number) < 0 || (slot as number) >= slots) {
      return { at: i, why: slots === 0 ? 'the design declares no slots' : `expected a slot index from 0 to ${slots - 1}` }
    }
    if (seen.has(slot as number)) return { at: i, why: `slot ${slot as number} is listed twice` }
    seen.add(slot as number)
  }
  return undefined
}

/** The validated isolated design slots of `layout`; empty without `free`. Throws `invalid-area` naming the field. */
export function freeSlots(layout: LayoutSpec): ReadonlySet<number> {
  if (layout.free === undefined) return NONE
  const problem = checkFree(layout)
  if (problem) throw new ComposeError('invalid-area', `layout.free${problem.at === undefined ? '' : `[${problem.at}]`}: ${problem.why}`)
  return new Set(layout.free)
}