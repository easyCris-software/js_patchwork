import { ComposeError } from './errors'
import type { Area, Rect } from './types'

/** A valid track layout can run out of room when margins grow. Other invalid-size errors must propagate. */
export class TrackSpaceError extends ComposeError {
  constructor(message: string) { super('invalid-size', message) }
}

export const FULL_RECT: Rect = { x0: 0, x1: 1, y0: 0, y1: 1 }

/**
 * Gaps as fractions of the whole figure, so axis labels (fixed in pixels)
 * keep the same room at every nesting level. An omitted (default) gap is
 * capped so gaps never take more than half of `container` on that axis.
 */
export function resolveGap(
  requested: { x: number; y: number },
  explicit: { x: boolean; y: boolean },
  container: Rect,
  cols: number,
  rows: number,
): { x: number; y: number } {
  const resolve = (gap: number, isExplicit: boolean, span: number, tracks: number) => {
    if (!Number.isFinite(gap) || gap < 0) {
      throw new ComposeError('invalid-size', `Gaps must be finite and nonnegative, got ${gap}.`)
    }
    if (isExplicit || tracks < 2) return gap
    return Math.min(gap, (0.5 * span) / (tracks - 1))
  }
  return {
    x: resolve(requested.x, explicit.x, container.x1 - container.x0, cols),
    y: resolve(requested.y, explicit.y, container.y1 - container.y0, rows),
  }
}

/** Fixed guide space per track, in paper units: after each column's plotting areas (`cols`), under each row's (`rows`). */
export interface TrackStrips { cols: readonly number[]; rows: readonly number[] }

/**
 * One gap per boundary between tracks, in paper units (axis collection, Task 5): `x[k]` lies between columns k+1 and
 * k+2, `y[k]` between rows k+1 and k+2.
 */
export interface Gaps { x: readonly number[]; y: readonly number[] }
/** A single gap for every boundary, or one gap per boundary. */
export type GapSpec = { x: number | readonly number[]; y: number | readonly number[] }

/** The same gap at every boundary of a `cols` × `rows` grid. */
export function uniformGaps(gap: { x: number; y: number }, cols: number, rows: number): Gaps {
  return { x: Array.from({ length: Math.max(0, cols - 1) }, () => gap.x), y: Array.from({ length: Math.max(0, rows - 1) }, () => gap.y) }
}

/** The paper-space rectangle of `area` inside `container`; `gap` is in paper units. */
export function areaRect(
  area: Area,
  tracks: { widths: number[]; heights: number[] },
  container: Rect,
  gap: GapSpec,
  strips?: TrackStrips,
): Rect {
  return areaRects(area, tracks, container, gap, strips).rect
}

/**
 * The plotting area of `area` (`rect`) and its cell (`cell`: the plotting area plus the strips of its last column
 * and last row). Strips are fixed space taken before the weights are shared out, as patchwork sets guide space
 * aside, so the weights keep sizing the plotting areas. Without strips, `cell` equals `rect`.
 */
export function areaRects(
  area: Area,
  tracks: { widths: number[]; heights: number[] },
  container: Rect,
  gap: GapSpec,
  strips?: TrackStrips,
): { rect: Rect; cell: Rect } {
  const [x0, x1, cx1] = span(tracks.widths, area.l, area.r, container.x1 - container.x0, gap.x, strips?.cols)
  const [top, bottom, cellBottom] = span(tracks.heights, area.t, area.b, container.y1 - container.y0, gap.y, strips?.rows)
  const rect = { x0: container.x0 + x0, x1: container.x0 + x1, y0: container.y1 - bottom, y1: container.y1 - top }
  return { rect, cell: { x0: rect.x0, x1: container.x0 + cx1, y0: container.y1 - cellBottom, y1: rect.y1 } }
}

/**
 * Offsets [start, plotting end, cell end] of tracks first..last (1-based) along one axis. `gap` is one gap for every
 * boundary, or one per boundary; a single gap keeps exactly the arithmetic it always had.
 */
function span(weights: number[], first: number, last: number, size: number, gap: number | readonly number[], strips?: readonly number[]): [number, number, number] {
  const strip = (k: number) => strips?.[k] ?? 0
  const sum = (values: readonly number[]) => values.reduce((total, v) => total + v, 0)
  /** The gaps across boundaries a+1 .. b (between tracks a+1..b+1), as a paper length. */
  const across = (a: number, b: number) => (typeof gap === 'number' ? gap * (b - a) : sum(gap.slice(a, b)))
  const usable = size - across(0, weights.length - 1) - sum(weights.map((_, k) => strip(k)))
  if (usable <= 0) {
    throw new TrackSpaceError(`Gaps of ${typeof gap === 'number' ? gap : gap.join(', ')} leave no room for ${weights.length} tracks.`)
  }
  const total = sum(weights)
  if (total === Infinity) {
    // Ratios survive a common scaling even when the original total overflows.
    const max = weights.reduce((largest, w) => Math.max(largest, w), 0)
    return span(weights.map(w => w / max), first, last, size, gap, strips)
  }
  const share = (k: number) => (weights[k]! / total) * usable
  let start = across(0, first - 1)
  for (let k = 0; k < first - 1; k++) start += share(k) + strip(k)
  let end = start + across(first - 1, last - 1)
  for (let k = first - 1; k < last; k++) end += share(k) + (k < last - 1 ? strip(k) : 0)
  return [start, end, end + strip(last - 1)]
}
