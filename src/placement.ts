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
  const areas = Array.from({ length: count }, (_, i) => {
    const row = byrow ? Math.floor(i / ncol) + 1 : (i % nrow) + 1
    const col = byrow ? (i % ncol) + 1 : Math.floor(i / nrow) + 1
    return { t: row, l: col, b: row, r: col }
  })
  return { nrow, ncol, areas, dropped: 0 }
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
