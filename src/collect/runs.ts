import type { Area } from '../types'

/** A side of a plotting area an axis or its title is drawn on. */
export type Side = 'bottom' | 'top' | 'left' | 'right'

/**
 * One direct child of a group as the run finder sees it: a placed panel, or a barrier (a nested group, or an
 * ambiguous overlapping area) that breaks runs. Spacers and vacancies are left out: they draw no axes.
 */
export interface RunCell { id: string; area: Area; kind: 'panel' | 'barrier' }

/** A run of neighbouring panels whose axes on `side` draw the same; `kept` draws it, the others are collected. */
export interface AxisRun { side: Side; kept: string; members: readonly string[] }

const isX = (side: Side) => side === 'bottom' || side === 'top'

/** A maximal line of one key in the compact grid: rows and columns are compact-grid indices. */
interface Segment { key: string; r0: number; r1: number; c0: number; c1: number }

/**
 * patchwork's compact grid for one side (`grob_layout` in its `collect_axes`): rows and columns are the distinct
 * track endpoints of the cells represented on that side, so a track nothing represents is absent. An x axis sits on
 * its panel's bottom (or top) track across the panel's columns; a y axis on its left (or right) track across its rows.
 * A barrier fills its whole area.
 */
function compactGrid(cells: readonly RunCell[], side: Side) {
  const x = isX(side)
  const rowOf = (a: Area) => (side === 'bottom' ? a.b : a.t), colOf = (a: Area) => (side === 'left' ? a.l : a.r)
  const rowValues = new Set<number>(), colValues = new Set<number>()
  for (const { area: a, kind } of cells) {
    if (kind === 'barrier') { rowValues.add(a.t).add(a.b); colValues.add(a.l).add(a.r); continue }
    if (x) { rowValues.add(rowOf(a)); colValues.add(a.l).add(a.r) } else { rowValues.add(a.t).add(a.b); colValues.add(colOf(a)) }
  }
  const rows = [...rowValues].sort((p, q) => p - q), cols = [...colValues].sort((p, q) => p - q)
  const ids: (string | undefined)[][] = rows.map(() => cols.map(() => undefined))
  const fill = (id: string, inRow: (v: number) => boolean, inCol: (v: number) => boolean) =>
    rows.forEach((rv, i) => { if (inRow(rv)) cols.forEach((cv, j) => { if (inCol(cv)) ids[i]![j] = id }) })
  for (const { id, area: a, kind } of cells) {
    if (kind === 'barrier') fill(id, v => v >= a.t && v <= a.b, v => v >= a.l && v <= a.r)
    else if (x) fill(id, v => v === rowOf(a), v => v >= a.l && v <= a.r)
    else fill(id, v => v >= a.t && v <= a.b, v => v === colOf(a))
  }
  return { rows, cols, ids }
}

/**
 * Maximal lines of equal keys: down each column for x, along each row for y. Lines with the same key and the same
 * endpoints in neighbouring columns (rows for y) are joined, as patchwork's `rle_2d` joins them.
 */
function segments(keys: (string | undefined)[][], x: boolean): Segment[] {
  const nr = keys.length, nc = keys[0]?.length ?? 0
  const lines: Segment[] = []
  const outer = x ? nc : nr, inner = x ? nr : nc
  const at = (o: number, i: number) => (x ? keys[i]![o] : keys[o]![i])
  for (let o = 0; o < outer; o++) {
    for (let i = 0; i < inner;) {
      const key = at(o, i)
      let end = i
      while (end + 1 < inner && key !== undefined && at(o, end + 1) === key) end++
      if (key !== undefined) lines.push(x ? { key, r0: i, r1: end, c0: o, c1: o } : { key, r0: o, r1: o, c0: i, c1: end })
      i = end + 1
    }
  }
  const joined: Segment[] = []
  for (const s of lines) {
    const prev = joined.find(p => p.key === s.key && (x
      ? p.r0 === s.r0 && p.r1 === s.r1 && p.c1 + 1 === s.c0
      : p.c0 === s.c0 && p.c1 === s.c1 && p.r1 + 1 === s.r0))
    if (prev) { if (x) prev.c1 = s.c1; else prev.r1 = s.r1 } else joined.push({ ...s })
  }
  return joined
}

const SENTINEL = '\u0000'

/**
 * Runs of neighbouring panels whose axes on `side` draw the same (axis-collection spec §6.1). `identity` gives a
 * panel's drawing key, or `null` for a represented panel that cannot collect; the span (columns for x, rows for y)
 * is added here, so only panels of the same span collect. Barriers and `null` panels break runs, a spanning panel
 * counts once, and only runs of two or more distinct panels are returned. The kept member is the bottommost for
 * `bottom`, the topmost for `top`, the leftmost for `left` and the rightmost for `right`.
 */
export function axisRuns(cells: readonly RunCell[], side: Side, identity: (id: string) => string | null): AxisRun[] {
  const x = isX(side)
  const byId = new Map(cells.map(c => [c.id, c]))
  const keyOf = (id: string) => {
    const c = byId.get(id)!
    if (c.kind === 'barrier') return `${SENTINEL}barrier:${id}`
    const drawn = identity(id)
    if (drawn === null) return `${SENTINEL}null:${id}`
    return `${drawn}${SENTINEL}${x ? `${c.area.l};${c.area.r}` : `${c.area.t};${c.area.b}`}`
  }
  const grid = compactGrid(cells, side)
  const keys = grid.ids.map(row => row.map(id => (id === undefined ? undefined : keyOf(id))))
  const runs: (AxisRun & { order: [number, number] })[] = []
  for (const s of segments(keys, x)) {
    if (s.key.startsWith(SENTINEL)) continue
    const members = new Set<string>()
    for (let i = s.r0; i <= s.r1; i++) for (let j = s.c0; j <= s.c1; j++) members.add(grid.ids[i]![j]!)
    if (members.size < 2) continue
    const keptAt = side === 'bottom' ? grid.ids[s.r1]![s.c0] : side === 'top' ? grid.ids[s.r0]![s.c0]
      : side === 'left' ? grid.ids[s.r0]![s.c0] : grid.ids[s.r0]![s.c1]
    runs.push({ side, kept: keptAt!, members: readingOrder([...members], byId), order: x ? [s.c0, s.r0] : [s.r0, s.c0] })
  }
  return runs.sort((p, q) => p.order[0] - q.order[0] || p.order[1] - q.order[1]).map(({ order: _, ...run }) => run)
}

/** A run of matching axis titles; `tracks` are the physical columns (x) or rows (y) its members span. */
export interface TitleRun extends AxisRun { tracks: { first: number; last: number } }

/**
 * Runs of matching axis titles on `side` (axis-collection spec §4, §6.4), worked out apart from the axes and without
 * the span condition. `identity` gives a title key, or `null` for an explicitly untitled panel.
 *
 * When every represented panel has the same key, with no barrier and no untitled panel, they form one run over the
 * whole grid whatever empty cells lie between (patchwork's single-level shortcut). Otherwise x title runs go down
 * columns and join a neighbouring column only when the key and both row endpoints agree, so an L-shaped region is
 * never one title; y title runs are the transpose. The kept title is the first occupied column on the retained
 * bottom (top) row for x, and the first occupied row on the retained left (right) column for y.
 */
export function titleRuns(cells: readonly RunCell[], side: Side, identity: (id: string) => string | null): TitleRun[] {
  const x = isX(side)
  const byId = new Map(cells.map(c => [c.id, c]))
  const keyOf = (id: string) => {
    const c = byId.get(id)!
    if (c.kind === 'barrier') return `${SENTINEL}barrier:${id}`
    return identity(id) ?? `${SENTINEL}null:${id}`
  }
  const grid = compactGrid(cells, side)
  const keys = grid.ids.map(row => row.map(id => (id === undefined ? undefined : keyOf(id))))
  const present = new Set(keys.flat().filter((k): k is string => k !== undefined))
  const nr = grid.rows.length, nc = grid.cols.length
  const blocks: Segment[] = present.size === 1 && ![...present][0]!.startsWith(SENTINEL)
    ? [{ key: [...present][0]!, r0: 0, r1: nr - 1, c0: 0, c1: nc - 1 }]
    : segments(keys, x)
  const runs: (TitleRun & { order: [number, number] })[] = []
  for (const s of blocks) {
    if (s.key.startsWith(SENTINEL)) continue
    const members = new Set<string>()
    for (let i = s.r0; i <= s.r1; i++) for (let j = s.c0; j <= s.c1; j++) { const id = grid.ids[i]![j]; if (id !== undefined) members.add(id) }
    if (members.size < 2) continue
    const firstIn = (cellsAlong: (string | undefined)[]) => cellsAlong.find(id => id !== undefined)!
    const column = (j: number) => grid.ids.slice(s.r0, s.r1 + 1).map(row => row[j])
    const kept = side === 'bottom' ? firstIn(grid.ids[s.r1]!.slice(s.c0, s.c1 + 1)) : side === 'top' ? firstIn(grid.ids[s.r0]!.slice(s.c0, s.c1 + 1))
      : side === 'left' ? firstIn(column(s.c0)) : firstIn(column(s.c1))
    const areas = [...members].map(id => byId.get(id)!.area)
    const tracks = x ? { first: Math.min(...areas.map(a => a.l)), last: Math.max(...areas.map(a => a.r)) }
      : { first: Math.min(...areas.map(a => a.t)), last: Math.max(...areas.map(a => a.b)) }
    runs.push({ side, kept, members: readingOrder([...members], byId), tracks, order: x ? [s.c0, s.r0] : [s.r0, s.c0] })
  }
  // A spanning panel can fall in two runs, kept by one and blanked by the other, which would leave its plots with no
  // title (M1 gate, reviewer A). Runs that share a member are dropped, so those panels keep their own titles.
  const count = new Map<string, number>()
  for (const run of runs) for (const m of run.members) count.set(m, (count.get(m) ?? 0) + 1)
  return runs.filter(run => run.members.every(m => count.get(m) === 1))
    .sort((p, q) => p.order[0] - q.order[0] || p.order[1] - q.order[1]).map(({ order: _, ...run }) => run)
}

/**
 * A stretched title run cut back to its tracks, for when its one centred title cannot be drawn (spec §6.4, M4 gate):
 * the members on each single column (x) or row (y) form a single-track run, kept as titleRuns keeps one, so every
 * track still shows one title. A member across tracks, and a track with one member, keep their own titles.
 */
export function trackRuns(cells: readonly RunCell[], run: TitleRun): TitleRun[] {
  const x = isX(run.side)
  const byId = new Map(cells.map(c => [c.id, c]))
  const tracks = new Map<number, RunCell[]>()
  for (const id of run.members) {
    const { area: a } = byId.get(id)!
    if (x ? a.l !== a.r : a.t !== a.b) continue
    const track = x ? a.l : a.t
    tracks.set(track, [...(tracks.get(track) ?? []), byId.get(id)!])
  }
  const keptOf = (along: RunCell[]) => along.reduce((k, c) => {
    const [ka, ca] = [k.area, c.area]
    return (run.side === 'bottom' ? ca.b > ka.b : run.side === 'top' ? ca.t < ka.t : run.side === 'left' ? ca.l < ka.l : ca.r > ka.r) ? c : k
  })
  return [...tracks.entries()].sort(([p], [q]) => p - q).flatMap(([track, along]) => along.length < 2 ? [] : [{
    side: run.side, kept: keptOf(along).id, members: readingOrder(along.map(c => c.id), byId), tracks: { first: track, last: track },
  }])
}

/** Ids by their cell's top, then left track. */
function readingOrder(ids: string[], byId: ReadonlyMap<string, RunCell>) {
  return ids.sort((p, q) => byId.get(p)!.area.t - byId.get(q)!.area.t || byId.get(p)!.area.l - byId.get(q)!.area.l)
}
