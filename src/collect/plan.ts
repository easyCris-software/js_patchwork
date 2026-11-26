import { layoutKeyFor } from '../axes'
import type { AxisCollection } from '../types'
import { collects } from './options'
import { drawingKey, rangeProof, titleKey, type AxisInput, type RangeProof } from './proof'
import { axisRuns, titleRuns, trackRuns, type AxisRun, type RunCell, type Side, type TitleRun } from './runs'

/** A run with its letter, and each member's source axis id (by cell id). */
export interface PlannedAxisRun extends AxisRun { letter: 'x' | 'y'; axes: Readonly<Record<string, string>> }
export interface PlannedTitleRun extends TitleRun {
  letter: 'x' | 'y'
  axes: Readonly<Record<string, string>>
  /** A stretched run's single-track runs, drawn natively when its shared title has no room (M4 gate). */
  fallback?: PlannedTitleRun[]
}

/** What one group collects (axis-collection spec §6.1-§6.4), by cell id. `kept` lists the cells `axes-kept` names. */
export interface GroupPlan { axes: PlannedAxisRun[]; titles: PlannedTitleRun[]; kept: string[] }

const SIDES: Record<'x' | 'y', readonly Side[]> = { x: ['bottom', 'top'], y: ['left', 'right'] }
type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

/** The source axis object of an input. */
const axisObject = (input: AxisInput): Obj => {
  const value = (input.figure.layout ?? {})[layoutKeyFor(input.figure.layout, input.axis)]
  return isObj(value) ? value : {}
}
/** The side an input's axis is drawn on: an x axis at the bottom unless `side: 'top'`, a y axis left unless `'right'`. */
export const sideOf = (input: AxisInput): Side => {
  const side = axisObject(input).side
  return input.axis[0] === 'x' ? (side === 'top' ? 'top' : 'bottom') : (side === 'right' ? 'right' : 'left')
}
const proofKey = (p: RangeProof) =>
  p.kind === 'fixed' ? `f${JSON.stringify([p.range, p.basis ?? null])}` : p.kind === 'link' ? `l${p.component}` : p.kind === 'auto' ? `a${p.key}` : null

/**
 * One group's collection plan. `inputs` holds each panel cell's primary axes: one per letter, only when the panel
 * has a single axis of that letter (a panel with secondary axes keeps its axes and titles, spec §5).
 * - Axis runs (`settings.axes`): neighbours collect when their drawing keys are equal and their scales are proven
 *   the same (`rangeProof`); a panel with no proof breaks the run.
 * - `axes-kept` (`kept`): the cells of a run of equal drawings whose scales are not all proven the same, when at
 *   least one of them is not a fixed range. Two fixed ranges that differ are unlike, not unproven, and stay silent.
 * - Title runs (`settings.titles`): neighbours collect when their title keys are equal; untitled panels break runs.
 * `pooled` says a cell sits in a collect scope whose pooled legend a click could toggle; `calendar` is a world calendar
 * a panel of the composition sets, which can become every panel's (`rangeProof`).
 */
export function planGroup(
  cells: readonly RunCell[], inputs: ReadonlyMap<string, readonly AxisInput[]>,
  settings: { axes: AxisCollection; titles: AxisCollection }, options: { pooled: (cell: string) => boolean; calendar?: unknown },
): GroupPlan {
  const plan: GroupPlan = { axes: [], titles: [], kept: [] }
  const kept = new Set<string>()
  const on = (cell: string, letter: 'x' | 'y', side: Side) => inputs.get(cell)?.find(i => i.axis[0] === letter && sideOf(i) === side)
  const proofs = new Map<AxisInput, RangeProof>()
  const proofOf = (cell: string, input: AxisInput) => {
    let p = proofs.get(input)
    if (p === undefined) proofs.set(input, p = rangeProof(input, { pooled: options.pooled(cell), calendar: options.calendar }))
    return p
  }
  for (const letter of ['x', 'y'] as const) {
    for (const side of SIDES[letter]) {
      const axesOf = (members: readonly string[]) => Object.fromEntries(members.map(c => [c, on(c, letter, side)!.axis]))
      if (collects(settings.axes, letter)) {
        const drawn = (cell: string) => { const input = on(cell, letter, side); return input === undefined ? null : drawingKey(input) }
        const scaled = (cell: string) => {
          const input = on(cell, letter, side), d = drawn(cell)
          if (input === undefined || d === null) return null
          const p = proofKey(proofOf(cell, input))
          return p === null ? null : `${d}\u0001${p}`
        }
        // Members of one span share their plotting rect, so equal source domains give equal drawn domains (§6.1):
        // a run whose sources draw the axis on different fractions of the panel is dropped before any gap shrinks.
        const domain = (cell: string) => JSON.stringify(axisObject(on(cell, letter, side)!).domain ?? [0, 1])
        for (const run of axisRuns(cells, side, scaled)) {
          if (new Set(run.members.map(domain)).size === 1) plan.axes.push({ ...run, letter, axes: axesOf(run.members) })
        }
        for (const run of axisRuns(cells, side, drawn)) {
          const ps = run.members.map(c => proofOf(c, on(c, letter, side)!))
          const keys = new Set(ps.map(proofKey))
          if ((keys.size > 1 || keys.has(null)) && ps.some(p => p.kind !== 'fixed')) for (const c of run.members) kept.add(c)
        }
      }
      if (collects(settings.titles, letter)) {
        // A hidden axis draws no title, and a free or positioned one draws it elsewhere: neither may keep or join a
        // title run (spec §6.1, M2 gate).
        const titled = (cell: string) => {
          const input = on(cell, letter, side)
          if (input === undefined) return null
          const a = axisObject(input)
          return a.visible === false || a.anchor === 'free' || a.position !== undefined ? null : titleKey(a)
        }
        for (const run of titleRuns(cells, side, titled)) {
          const fallback = run.tracks.first === run.tracks.last ? undefined : trackRuns(cells, run).map(r => ({ ...r, letter, axes: axesOf(r.members) }))
          plan.titles.push({ ...run, letter, axes: axesOf(run.members), ...(fallback && { fallback }) })
        }
      }
    }
  }
  plan.kept = cells.map(c => c.id).filter(id => kept.has(id))
  return plan
}
