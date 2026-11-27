import { axisIdFromKey, layoutKeyFor, parseAxisLink } from '../axes'
import type { LinkInput } from '../collect/ties'
import { discoverAxes } from '../remap'
import type { ComposeWarning, Figure } from '../types'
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
const sameFacts = (a: AxisFacts, b: AxisFacts) =>
  a.type === b.type && a.title === b.title && JSON.stringify(a.categories ?? null) === JSON.stringify(b.categories ?? null)
/** Two member lists that say the same thing, in the same order. */
const sameMembers = (a: readonly AxisLinkMember[], b: readonly AxisLinkMember[]) =>
  a.length === b.length && a.every((m, i) => same(m, b[i]!) && m.revision === b[i]!.revision && sameFacts(m.facts, b[i]!.facts))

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
  // Already linked exactly so (same members, revisions and facts): the same recipe and id, no new id (editor usability, Task 2).
  if (touched.length === 1 && sameMembers(touched[0]!.members, merged)) return { recipe: r, id: touched[0]!.id }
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
 * The recipe links whose members all validate for this composition, judged before compose from the panels' figures
 * (after overrides) and the panels compose places (axis collection, Task 6), so a link can prove a collected run.
 * The rules are the ones `composeRecipe` always applied: every member is placed and has the axis; its facts are known
 * (its own at its revision, else the source's current ones) and compatible with the first member's; and its source
 * neither constrains the axis with `matches` or `scaleanchor` nor points another axis at it. One failing member
 * suspends the whole link with `link-skipped`. Compose writes the ties of the active links; source constraints are
 * never changed. Internal to `composeRecipe`.
 */
export function validateLinks(recipe: Recipe, sources: SourceMap, figures: ReadonlyMap<string, Figure>, placed: ReadonlySet<string>): { active: LinkInput[]; warnings: ComposeWarning[] } {
  const active: LinkInput[] = []
  const warnings: ComposeWarning[] = []
  for (const link of recipe.links ?? []) {
    let first: AxisFacts | undefined
    const failure = link.members.reduce<string | undefined>((why, m) => {
      if (why !== undefined) return why
      const figure = figures.get(m.panel)
      if (!placed.has(m.panel) || figure === undefined) return `${m.panel} is not placed`
      if (!discoverAxes(figure)[m.axis[0] as 'x' | 'y'].includes(m.axis)) return `${m.panel} has no ${m.axis} axis`
      const panel = findNode(recipe, m.panel)?.node
      const source = panel?.kind === 'panel' ? resolveSource(sources, panel.source) : undefined
      const facts = source === undefined ? undefined : source.revision === m.revision ? m.facts : currentFacts(source, m.axis)
      if (facts === undefined) return `the facts of ${m.panel} ${m.axis} are unknown after a refresh`
      if (first === undefined) first = facts
      else if (checkAxisCompatibility(first, facts).some(p => p.blocking)) return `${m.panel} ${m.axis} no longer matches the first member`
      const layout: Obj = figure.layout ?? {}
      const axis = layout[layoutKeyFor(layout, m.axis)]
      // Plotly rejects a zero-padded constraint, so it constrains nothing (`parseAxisLink`).
      if (isObj(axis) && (parseAxisLink(axis.matches, 'matches') || parseAxisLink(axis.scaleanchor, 'scaleanchor'))) return `${m.panel} ${m.axis} already has a source constraint`
      const pointsAt = Object.entries(layout).some(([key, value]) => axisIdFromKey(key) !== null && axisIdFromKey(key) !== m.axis && isObj(value)
        && (['matches', 'scaleanchor'] as const).some(c => parseAxisLink(value[c], c)?.axis === m.axis))
      if (pointsAt) return `another axis already points at ${m.panel} ${m.axis}`
      return undefined
    }, undefined)
    if (failure !== undefined) {
      warnings.push({ code: 'link-skipped', message: `Link ${link.id} is suspended: ${failure}.`, panels: link.members.map(m => m.panel) })
      continue
    }
    active.push({ id: link.id, members: link.members.map(m => ({ panel: m.panel, axis: m.axis })) })
  }
  return { active, warnings }
}
