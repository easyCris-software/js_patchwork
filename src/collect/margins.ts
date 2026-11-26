// The automatic left and right margins, sized together from measured outer-label requests (auto-margins plan, Task 3;
// design §5). Pure arithmetic: which plots may ask, and what they need, is the placement walk's to decide.

/**
 * One exposed edge's request: its occurrence id, the side, the room it needs outside its plotting area in px, and the
 * usable room already inside the plotting area as a fraction of the final plotting width (`inset`, 0 for a plot flush
 * with the boundary). With margins `l` and `r` at width `W`, it fits when `margin + inset × (W − l − r) ≥ need`.
 */
export interface MarginRequest { id: string; side: 'left' | 'right'; need: number; inset: number }
/** A side growth could not satisfy: the margin applied, the margin its unmet requests asked for, and their ids. */
export interface MarginCap { side: 'left' | 'right'; applied: number; requested: number; panels: string[] }
export interface SizedMargins { l: number; r: number; capped: MarginCap[] }

const EPS = 1e-9

/**
 * The smallest automatic margins that fit every feasible request (design §5). A side the caller set (`set`) is used as
 * given, invalid values included, which compose refuses as before. An automatic side starts at its floor and grows to at
 * most the greater of its floor and a third of the width; together the sides never take plotting room a drawable
 * baseline had: the plotting width stays at least the smaller of the baseline's and a third of the width. Grown sides
 * round outward to whole pixels and are checked against every request at the returned margins. Each automatic side
 * left short of a request reports one `MarginCap`; a feasible result reports none.
 */
export function sizeMargins(
  requests: readonly MarginRequest[],
  limits: { width: number; set: { l?: number; r?: number }; floors: { l: number; r: number } },
): SizedMargins {
  const W = limits.width
  const start = { l: limits.set.l ?? limits.floors.l, r: limits.set.r ?? limits.floors.r }
  const auto = { l: limits.set.l === undefined, r: limits.set.r === undefined }
  const live = requests.filter(q => Number.isFinite(q.need) && q.inset >= 0 && q.inset < 1)
  const baseline = W - start.l - start.r
  if (live.length === 0 || !(baseline > 0) || (!auto.l && !auto.r)) return { ...start, capped: [] }
  const keep = Math.min(baseline, W / 3)
  const ceiling = (side: 'l' | 'r') => Math.max(start[side], Math.floor(W / 3))
  /** The margin one request needs on its side, with the other side at `other`. */
  const required = (q: MarginRequest, other: number) => (q.need - q.inset * (W - other)) / (1 - q.inset)
  const left = live.filter(q => q.side === 'left'), right = live.filter(q => q.side === 'right')
  const highest = (qs: readonly MarginRequest[], other: number) =>
    qs.reduce((need, q) => Math.max(need, required(q, other)), 0)
  const grow = (side: 'l' | 'r', qs: readonly MarginRequest[], other: number) => {
    if (!auto[side]) return start[side]
    const wanted = Math.ceil(highest(qs, other) - EPS)
    return Math.max(start[side], Math.min(wanted, ceiling(side), Math.floor(W - keep - other + EPS)))
  }
  // Iterate in whole pixels from the floors. A changed round gains at least one pixel, and both ceilings are finite.
  // Rounding after a fixed number of fractional rounds can falsely reject a feasible pair of near-half-width insets.
  let l = start.l, r = start.r
  const availableGrowth = Math.max(0, Math.floor(baseline - keep + EPS))
  for (let k = 0; k <= availableGrowth; k++) {
    const nl = grow('l', left, r), nr = grow('r', right, nl)
    if (nl === l && nr === r) break
    l = nl; r = nr
  }
  const room = (q: MarginRequest) => (q.side === 'left' ? l : r) + q.inset * (W - l - r) - q.need
  const capped: MarginCap[] = []
  for (const side of ['left', 'right'] as const) {
    const key = side === 'left' ? 'l' : 'r'
    if (!auto[key]) continue
    const unmet = (side === 'left' ? left : right).filter(q => room(q) < -EPS)
    if (unmet.length === 0) continue
    const other = side === 'left' ? r : l
    capped.push({
      side, applied: side === 'left' ? l : r,
      requested: Math.ceil(highest(unmet, other) - EPS),
      panels: [...new Set(unmet.map(q => q.id))],
    })
  }
  return { l, r, capped }
}
