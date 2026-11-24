import { axisIdFromKey, keyFromAxisId, parseAxisRef } from '../axes'
import type { ComposeMeta, ComposeResult, ComposeWarning, Layout } from '../types'
import { RecipeError } from './errors'
import { checkAxisCompatibility, currentFacts } from './facts'
import { allocateId, isAxisId } from './ids'
import { checkAxisFacts } from './parse'
import { resolveSource } from './sources'
import { findNode } from './tree'
import type { AxisFacts, AxisLink, AxisLinkMember, AxisMember, Recipe, SourceMap } from './types'

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const same = (a: AxisMember, b: AxisMember) => a.panel === b.panel && a.axis === b.axis

/** The parser's membership rules: canonical axes of one letter, each (panel, axis) once, on existing panels. */
function checkMembers(r: Recipe, members: readonly AxisMember[]) {
  if (!Array.isArray(members) || members.length < 2) throw new RecipeError('bad-value', 'a link needs at least two members')
  const letter = members[0]!.axis?.[0]
  members.forEach((m, i) => {
    if (!isAxisId(m.axis)) throw new RecipeError('bad-value', `"${String(m.axis)}" is not a source axis id such as x, y2`, `members[${i}].axis`)
    if (m.axis[0] !== letter) throw new RecipeError('bad-value', 'every member of a link must be the same axis letter', `members[${i}].axis`)
    if (members.findIndex(o => same(o, m)) !== i) throw new RecipeError('bad-value', `${m.panel} ${m.axis} is listed twice`, `members[${i}].axis`)
    if (findNode(r, m.panel)?.node.kind !== 'panel') throw new RecipeError('unknown-id', `no panel "${m.panel}"`, `members[${i}].panel`)
  })
}

/**
 * Links axes so they zoom together. Members already in links merge with
 * them into one new link. Every member is checked against the first; a
 * blocking problem refuses the whole link (`incompatible-axes`).
 */
export function linkAxes(r: Recipe, members: AxisLinkMember[]): { recipe: Recipe; id: string } {
  checkMembers(r, members)
  members.forEach((m, i) => {
    if (typeof m.revision !== 'string') throw new RecipeError('bad-value', 'a member needs its source revision', `members[${i}].revision`)
    checkAxisFacts(m.facts, `members[${i}].facts`)
  })
  const touched = (r.links ?? []).filter(l => l.members.some(m => members.some(n => same(m, n))))
  // A clean copy of each member: no caller-owned objects or extra keys end up in the recipe.
  const copy = (m: AxisLinkMember): AxisLinkMember => ({
    panel: m.panel, axis: m.axis, revision: m.revision,
    facts: {
      type: m.facts.type,
      ...(m.facts.categories !== undefined && { categories: m.facts.categories.map(c => (Array.isArray(c) ? [...c] : c)) }),
      ...(m.facts.title !== undefined && { title: m.facts.title }),
    },
  })
  const merged: AxisLinkMember[] = []
  for (const m of [...touched.flatMap(l => l.members), ...members.map(copy)]) {
    const fresh = members.some(n => same(n, m)) ? copy(members.find(n => same(n, m))!) : m // the caller's facts and revision are the newest
    if (!merged.some(o => same(o, fresh))) merged.push(fresh)
  }
  checkMembers(r, merged)
  merged.slice(1).forEach(m => {
    const blocking = checkAxisCompatibility(merged[0]!.facts, m.facts).filter(p => p.blocking)
    if (blocking.length > 0) throw new RecipeError('incompatible-axes', `${m.panel} ${m.axis}: ${blocking.map(p => p.message).join(' ')}`)
  })
  const { id, recipe } = allocateId(r, 'l')
  const links: AxisLink[] = [...(r.links ?? []).filter(l => !touched.includes(l)), { id, members: merged }]
  return { recipe: { ...recipe, links }, id }
}

/** Removes members from their links; a link left with fewer than two members is dropped. */
export function unlinkAxes(r: Recipe, members: AxisMember[]): Recipe {
  if (!r.links) return r
  const links = r.links
    .map(l => ({ ...l, members: l.members.filter(m => !members.some(n => same(m, n))) }))
    .filter(l => l.members.length >= 2)
  const { links: _, ...rest } = r
  return links.length > 0 ? { ...rest, links } : rest
}

/**
 * Writes `matches` for every recipe link whose members all validate in this
 * composition, and records those link ids in `meta.compose.activeLinkIds`.
 * One failing member suspends the whole link with `link-skipped`; source
 * constraints are never changed. Internal to `composeRecipe`.
 */
export function applyLinks(recipe: Recipe, sources: SourceMap, result: ComposeResult): ComposeResult {
  const meta = (result.layout.meta as { compose: ComposeMeta }).compose
  const layout: Layout = { ...result.layout }
  const warnings: ComposeWarning[] = [...result.warnings]
  const active: string[] = []
  // Output axes another axis already points at with matches or scaleanchor.
  const pointedAt = new Set<string>()
  for (const [key, value] of Object.entries(result.layout)) {
    if (!axisIdFromKey(key) || !isObj(value)) continue
    for (const link of ['matches', 'scaleanchor']) if (typeof value[link] === 'string') pointedAt.add(value[link] as string)
  }
  for (const link of recipe.links ?? []) {
    const outputs: string[] = []
    let first: AxisFacts | undefined
    const failure = link.members.reduce<string | undefined>((why, m) => {
      if (why !== undefined) return why
      const placed = meta.panels.find(p => p.id === m.panel)
      if (!placed) return `${m.panel} is not placed`
      const out = placed.axisMap[m.axis]
      if (out === undefined) return `${m.panel} has no ${m.axis} axis`
      const panel = findNode(recipe, m.panel)?.node
      const source = panel?.kind === 'panel' ? resolveSource(sources, panel.source) : undefined
      const facts = source === undefined ? undefined : source.revision === m.revision ? m.facts : currentFacts(source, m.axis)
      if (facts === undefined) return `the facts of ${m.panel} ${m.axis} are unknown after a refresh`
      if (first === undefined) first = facts
      else if (checkAxisCompatibility(first, facts).some(p => p.blocking)) return `${m.panel} ${m.axis} no longer matches the first member`
      const axis = layout[keyFromAxisId(out)]
      if (isObj(axis) && (parseAxisRef(axis.matches) || parseAxisRef(axis.scaleanchor))) return `${m.panel} ${m.axis} already has a source constraint`
      if (pointedAt.has(out)) return `another axis already points at ${m.panel} ${m.axis}`
      outputs.push(out)
      return undefined
    }, undefined)
    if (failure !== undefined) {
      warnings.push({ code: 'link-skipped', message: `Link ${link.id} is suspended: ${failure}.`, panels: link.members.map(m => m.panel) })
      continue
    }
    for (const out of outputs.slice(1)) {
      const key = keyFromAxisId(out)
      layout[key] = { ...(isObj(layout[key]) ? (layout[key] as Obj) : {}), matches: outputs[0] }
    }
    active.push(link.id)
  }
  layout.meta = { ...(result.layout.meta as Obj), compose: { ...meta, activeLinkIds: active } }
  return { data: result.data, layout, warnings }
}
