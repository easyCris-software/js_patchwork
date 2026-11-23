import { ComposeError } from './errors'
import type { Area, Rect } from './types'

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

/** The paper-space rectangle of `area` inside `container`; `gap` is in paper units. */
export function areaRect(
  area: Area,
  tracks: { widths: number[]; heights: number[] },
  container: Rect,
  gap: { x: number; y: number },
): Rect {
  const [x0, x1] = span(tracks.widths, area.l, area.r, container.x1 - container.x0, gap.x)
  const [top, bottom] = span(tracks.heights, area.t, area.b, container.y1 - container.y0, gap.y)
  return { x0: container.x0 + x0, x1: container.x0 + x1, y0: container.y1 - bottom, y1: container.y1 - top }
}

/** Offsets [start, end] of tracks first..last (1-based) along one axis. */
function span(weights: number[], first: number, last: number, size: number, gap: number): [number, number] {
  const usable = size - gap * (weights.length - 1)
  if (usable <= 0) {
    throw new ComposeError('invalid-size', `Gaps of ${gap} leave no room for ${weights.length} tracks.`)
  }
  const total = weights.reduce((sum, w) => sum + w, 0)
  if (total === Infinity) {
    // Ratios survive a common scaling even when the original total overflows.
    const max = weights.reduce((largest, w) => Math.max(largest, w), 0)
    return span(weights.map(w => w / max), first, last, size, gap)
  }
  const before = weights.slice(0, first - 1).reduce((sum, w) => sum + w, 0)
  const inside = weights.slice(first - 1, last).reduce((sum, w) => sum + w, 0)
  const start = (before / total) * usable + gap * (first - 1)
  return [start, start + (inside / total) * usable + gap * (last - first)]
}
