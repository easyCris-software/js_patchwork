import { keyFromAxisId } from '../axes'
import type { Layout } from '../types'

/**
 * A recipe link that validated before compose (axis collection, Task 6): its id and its members, each a panel id and
 * a source axis id. Defined here, in the core, so compose needs nothing from the recipe layer.
 */
export interface LinkInput { id: string; members: readonly { panel: string; axis: string }[] }

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

/**
 * Writes Plotly `matches` ties for groups of output axes that zoom together (axis-collection spec §6.3): recipe links
 * and collected runs alike. Each component lists output axis ids with its reference first. Components that share an
 * axis merge into the earliest, which keeps its reference, so an explicit link keeps its own when it is passed first.
 * Every member but the reference gets `matches: <reference>` and the reference gets nothing, so the ties are acyclic
 * with one reference per component. `layout` is changed in place; axis objects are replaced, never mutated.
 */
export function emitTies(layout: Layout, components: readonly (readonly string[])[]): void {
  const groups: { reference: string; members: Set<string> }[] = []
  for (const component of components) {
    if (component.length === 0) continue
    const touching = groups.filter(g => component.some(axis => g.members.has(axis)))
    if (touching.length === 0) { groups.push({ reference: component[0]!, members: new Set(component) }); continue }
    const into = touching[0]!
    for (const axis of component) into.members.add(axis)
    for (const other of touching.slice(1)) {
      for (const axis of other.members) into.members.add(axis)
      groups.splice(groups.indexOf(other), 1)
    }
  }
  for (const { reference, members } of groups) {
    for (const axis of members) {
      if (axis === reference) continue
      const key = keyFromAxisId(axis)
      layout[key] = { ...(isObj(layout[key]) ? (layout[key] as Obj) : {}), matches: reference }
    }
  }
}
