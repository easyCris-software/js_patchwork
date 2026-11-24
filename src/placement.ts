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
  const ncolHint = layout.ncol ?? (layout.widths && layout.widths.length > 1 ? layout.widths.length : undefined)
  const nrowHint = layout.nrow ?? (layout.heights && layout.heights.length > 1 ? layout.heights.length : undefined)
  const { nrow, ncol } = wrapDims(count, nrowHint, ncolHint)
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
 * every cell of a grid whose `nrow` and `ncol` are both given. A flowing
 * layout declares none, so it has no trailing blank cells to fill.
 */
export function declaredAreas(layout: LayoutSpec): { nrow: number; ncol: number; areas: Area[] } | undefined {
  if (layout.design !== undefined) {
    const { nrow, ncol } = placeChildren(layout, 0)
    return { nrow, ncol, areas: typeof layout.design === 'string' ? parseDesign(layout.design) : [...layout.design] }
  }
  if (layout.nrow === undefined || layout.ncol === undefined) return undefined
  const { nrow, ncol } = wrapDims(1, layout.nrow, layout.ncol) // validates both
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
