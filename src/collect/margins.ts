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

/** Rounds of the fixed-point solve: the coupling converges geometrically, and the limits bound it either way. */
const ROUNDS = 64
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
  const on = (side: 'left' | 'right') => live.filter(q => q.side === side)
  const grow = (side: 'l' | 'r', other: number) => {
    if (!auto[side]) return start[side]
    const wanted = Math.max(start[side], ...on(side === 'l' ? 'left' : 'right').map(q => required(q, other)))
    return Math.max(start[side], Math.min(wanted, ceiling(side), W - keep - other))
  }
  let l = start.l, r = start.r
  for (let k = 0; k < ROUNDS; k++) {
    const nl = grow('l', r), nr = grow('r', nl)
    const settled = Math.abs(nl - l) < EPS && Math.abs(nr - r) < EPS
    l = nl; r = nr
    if (settled) break
  }
  // Outward to whole pixels, then a pixel more where rounding the other side took a request's last fraction.
  const roundUp = (v: number, side: 'l' | 'r') => (auto[side] && v > start[side] ? Math.ceil(v - EPS) : v)
  l = roundUp(l, 'l'); r = roundUp(r, 'r')
  const room = (q: MarginRequest) => (q.side === 'left' ? l : r) + q.inset * (W - l - r) - q.need
  const fits = (side: 'l' | 'r', v: number) => v + 1 <= ceiling(side) && W - (side === 'l' ? v + 1 + r : l + v + 1) >= keep
  for (let k = 0; k < 4; k++) {
    const short = live.filter(q => room(q) < -EPS)
    if (short.length === 0) break
    let bumped = false
    if (auto.l && short.some(q => q.side === 'left') && fits('l', l)) { l += 1; bumped = true }
    if (auto.r && short.some(q => q.side === 'right') && fits('r', r)) { r += 1; bumped = true }
    if (!bumped) break
  }
  const capped: MarginCap[] = []
  for (const side of ['left', 'right'] as const) {
    const key = side === 'left' ? 'l' : 'r'
    if (!auto[key]) continue
    const unmet = on(side).filter(q => room(q) < -EPS)
    if (unmet.length === 0) continue
    const other = side === 'left' ? r : l
    capped.push({
      side, applied: side === 'left' ? l : r,
      requested: Math.ceil(Math.max(...unmet.map(q => required(q, other))) - EPS),
      panels: [...new Set(unmet.map(q => q.id))],
    })
  }
  return { l, r, capped }
}
