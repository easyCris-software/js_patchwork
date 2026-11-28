import { keyFromAxisId } from '../axes'
import { ComposeError } from '../errors'
import { TrackSpaceError } from '../geometry'
import { arrangeGroup, blanksOf, cellsOf, currentChoice, withoutGuides } from '../recipe/arrange'
import { copyRange } from '../recipe/edits'
import { RecipeError } from '../recipe/errors'
import { checkAxisCompatibility } from '../recipe/facts'
import { linkAxes, unlinkAxes } from '../recipe/links'
import { equalSizes } from '../recipe/sizes'
import { resolveSource } from '../recipe/sources'
import { matchAppearance } from '../recipe/style'
import { removePanel, setAxisCollection } from '../recipe/structure'
import { allPanels, findNode, lowestGroup } from '../recipe/tree'
import type { AxisFacts, Recipe, RecipeComposition, RecipeNode, SourceMap } from '../recipe/types'
import { discoverAxes } from '../remap'
import type { AxisCollection, ComposeMeta, ComposeResult, ComposeWarning, Layout, Rect } from '../types'
import { LINE_STYLE_KEYS, TEXT_STYLE_KEYS } from '../recipe/types'
import { drawnAnnotationFont, drawnAxisStyle, liveAxisFacts, liveRange } from './plotly-facts'
import type { LayoutChoice } from '../recipe/layouts'
import type { CommandResult, LayoutTarget, NoChangeCode } from './types'

type Letter = 'x' | 'y'

export interface CommandContext {
  recipe: Recipe
  sources: SourceMap
  /** The canonical figure on screen. */
  figure: ComposeResult
  /** Selected panel ids; the first is the reference. */
  selection: readonly string[]
  /** The live graph div, for facts and ranges. */
  gd: HTMLElement
  /** The figure a proposed recipe will draw at the current size, with the host's compose options (Task 13). */
  project?: (recipe: Recipe) => ComposeResult
}

/**
 * Size warnings judged from the layout the proposed recipe will draw (axis collection, Task 13): collection can free a
 * gap inside one nested group, which the recipe-only estimate cannot see. Replaces the core's `sizes-not-equal`
 * warnings when the editor can project; otherwise keeps them.
 */
type Dimension = 'width' | 'height'
function projectedSizes(ctx: CommandContext, next: Recipe, warnings: ComposeWarning[], dimensions: readonly Dimension[]): { warnings: ComposeWarning[]; differing: Dimension[] } {
  if (ctx.project === undefined) return { warnings, differing: warnings.some(w => w.code === 'sizes-not-equal') ? [...dimensions] : [] }
  const panels = (ctx.project(next).layout.meta as { compose: ComposeMeta }).compose.panels
  const rects = ctx.selection.map(id => panels.find(p => p.id === id)?.rect)
  const out = warnings.filter(w => w.code !== 'sizes-not-equal')
  const differing: Dimension[] = []
  for (const dim of dimensions) {
    if (!rectsAgree(rects, [dim])) {
      differing.push(dim)
      out.push({ code: 'sizes-not-equal', message: `Nesting keeps these panels' ${dim}s apart.`, panels: [...ctx.selection] })
    }
  }
  return { warnings: out, differing }
}

/** A value's JSON with object keys sorted, so equal fonts compare equal whatever their key order. */
const canonical = (value: unknown): string => JSON.stringify(value, (_key, v) =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v) ?? 'undefined'
/**
 * Tick labels and ticks axis collection hides on a run's other members, and the tick styles Plotly then leaves
 * undrawn (it resolves the font and angle only with labels, the length, width and colour only with ticks). The run's
 * kept axis shows them for every member.
 */
const COLLECTED_KEYS: ReadonlySet<string> = new Set(['showticklabels', 'ticks', 'tickfont', 'tickangle', 'ticklen', 'tickwidth', 'tickcolor'])

/**
 * A 'missing-source' warning for each selected panel whose figure is missing (maintainer review, 2026-11-27): nothing
 * is drawn to compare, so Match appearance and Make uniform save the style and say which plot they could not check.
 */
function missingSources(ctx: CommandContext): ComposeWarning[] {
  return ctx.selection.flatMap(id => {
    const node = findNode(ctx.recipe, id)?.node
    if (node?.kind !== 'panel' || resolveSource(ctx.sources, node.source) !== undefined) return []
    return [{ code: 'missing-source' as const, panels: [id],
      message: `Panel ${tagOf(ctx, id)}'s source "${node.source}" is missing, so its appearance cannot be checked; the style is saved for when it returns.` }]
  })
}

/**
 * Whether every target already draws the reference's appearance on the keys Match appearance copies for `parts`
 * (editor usability, Task 3). It compares what Plotly drew, defaults filled in, so an omitted default equals its
 * explicit value; every target axis of a letter, secondary ones included; and the panel title font for `text`. A
 * hidden member of a collected run is compared as shown: its tick labels and ticks are its run's kept axis's
 * (maintainer review, 2026-11-27). False whenever a match cannot be established: an unplaced panel, a missing source,
 * an undrawn axis or title.
 */
function appearanceMatches(ctx: CommandContext, parts: ReadonlyArray<'text' | 'axes'>): boolean {
  const meta = (ctx.figure.layout.meta as { compose: ComposeMeta }).compose
  const placed = (id: string) => meta.panels.find(p => p.id === id)
  const [from, ...to] = ctx.selection
  const reference = placed(from!), targets = to.map(placed)
  if (reference === undefined || targets.some(t => t === undefined) || missingSources(ctx).length > 0) return false
  const node = findNode(ctx.recipe, from!)?.node
  const source = node?.kind === 'panel' ? resolveSource(ctx.sources, node.source) : undefined
  if (source === undefined) return false
  const keys = [...(parts.includes('text') ? TEXT_STYLE_KEYS : []), ...(parts.includes('axes') ? LINE_STYLE_KEYS : [])]
  const shownBy = new Map((meta.collectedAxes ?? []).filter(run => run.kind === 'axes')
    .flatMap(run => run.members.filter(m => m.output !== run.kept.output).map(m => [m.output, run.kept.output] as const)))
  /** An axis's style as shown, or undefined when Plotly drew no such axis. */
  const shown = (axis: string) => {
    const drawn = drawnAxisStyle(ctx.gd, keyFromAxisId(axis), keys)
    const kept = shownBy.get(axis)
    if (drawn === undefined || kept === undefined) return drawn
    const labels = drawnAxisStyle(ctx.gd, keyFromAxisId(kept), keys)
    return labels === undefined ? undefined : { ...drawn, ...Object.fromEntries(keys.filter(k => COLLECTED_KEYS.has(k)).map(k => [k, labels[k]])) }
  }
  const sourceAxes = discoverAxes(source.figure)
  for (const letter of ['x', 'y'] as const) {
    const first = sourceAxes[letter][0]
    if (first === undefined) continue
    const referenceAxis = reference.axisMap[first]
    const wanted = referenceAxis === undefined ? undefined : shown(referenceAxis)
    if (wanted === undefined) return false
    for (const target of targets) {
      for (const axis of target!.axes[letter]) {
        const drawn = shown(axis)
        if (drawn === undefined || keys.some(key => canonical(drawn[key]) !== canonical(wanted[key]))) return false
      }
    }
  }
  if (parts.includes('text')) {
    // A panel title's font, when the panel draws a title. Where neither draws one there is no font to differ (M1 gate);
    // where only one does, or a drawn title has no drawn font, a match cannot be established.
    const titleOf = (panel: string) => {
      const i = meta.annotations.findIndex(o => o.kind === 'panel-title' && o.panel === panel)
      return i < 0 ? { drawn: false as const } : { drawn: true as const, font: drawnAnnotationFont(ctx.gd, i) }
    }
    const wanted = titleOf(from!)
    if (wanted.drawn && wanted.font === undefined) return false
    for (const id of to) {
      const title = titleOf(id)
      if (title.drawn !== wanted.drawn) return false
      if (title.drawn && (title.font === undefined || canonical(title.font) !== canonical(wanted.drawn ? wanted.font : undefined))) return false
    }
  }
  return true
}

/** Whether the selected panels' drawn plotting areas already agree in `dimensions`, to 1e-9 of the figure. */
function sizesEqual(ctx: CommandContext, dimensions: readonly Dimension[]): boolean {
  const meta = (ctx.figure.layout.meta as { compose: ComposeMeta }).compose
  return rectsAgree(ctx.selection.map(id => meta.panels.find(p => p.id === id)?.rect), dimensions)
}

/** Whether plotting areas agree in `dimensions` to 1e-9 of the figure; never for none, or for one that is not drawn. */
function rectsAgree(rects: ReadonlyArray<Rect | undefined>, dimensions: readonly Dimension[]): boolean {
  if (rects.length === 0 || rects.some(r => r === undefined)) return false
  return dimensions.every(dim => {
    const sizes = rects.map(r => (dim === 'width' ? r!.x1 - r!.x0 : r!.y1 - r!.y0))
    return sizes.every(s => Math.abs(s - sizes[0]!) <= 1e-9)
  })
}

/**
 * Whether the selected panels' plotting areas agree in `dimensions` in the figure `next` will draw (layout picker §5):
 * every selected panel must be drawn; without a projection, the current drawing decides.
 */
function projectedEqual(ctx: CommandContext, next: Recipe, dimensions: readonly Dimension[]): boolean {
  if (ctx.project === undefined) return sizesEqual(ctx, dimensions)
  const panels = (ctx.project(next).layout.meta as { compose: ComposeMeta }).compose.panels
  return rectsAgree(ctx.selection.map(id => panels.find(p => p.id === id)?.rect), dimensions)
}

/** "Widths still differ because of the nested layout." for the dimensions nesting keeps apart. */
function stillDiffer(differing: readonly Dimension[]): string {
  const text = differing.map(d => `${d}s`).join(' and ')
  return `${text[0]!.toUpperCase()}${text.slice(1)} still differ because of the nested layout.`
}

/**
 * A command's outcome, and the recipe to commit as one undo step when it succeeded. `unchanged` is what to report
 * when `next` turns out to equal the current recipe: the editor decides that once, in `run` (editor usability §1).
 */
export interface CommandOutcome { result: CommandResult; next?: Recipe; unchanged?: { code: NoChangeCode; message: string } }

const fail = (code: string, reason: string): CommandOutcome => ({ result: { ok: false, code, reason } })
/** A validated edit: `message` if it changes the recipe, `unchanged` if it does not. */
const done = (next: Recipe, message: string, unchanged: { code: NoChangeCode; message: string }, warnings: ComposeWarning[] = []): CommandOutcome =>
  ({ result: { ok: true, changed: true, message, warnings }, next, unchanged })
const caught = (error: unknown): CommandOutcome => {
  if (error instanceof RecipeError) return fail(error.code, error.message)
  throw error
}

/** Every stored legend and colour-bar position removed, so each guide returns to its strip (guides plan, M3). */
export function resetGuides(ctx: CommandContext): CommandOutcome {
  return done({ ...ctx.recipe, root: withoutGuides(ctx.recipe.root) }, 'Legends and colour bars reset.',
    { code: 'nothing-to-reset', message: 'No legend or colour bar was moved.' })
}

/** Every panel or group that stores a dragged legend or colour bar. */
function guideOwners(r: Recipe): Set<string> {
  const owners = new Set<string>()
  const visit = (node: RecipeNode) => {
    if (node.kind === 'panel' && (node.legend !== undefined || node.colorbars !== undefined)) owners.add(node.id)
    if (node.kind === 'composition') { if (node.legend !== undefined) owners.add(node.id); node.children.forEach(visit) }
  }
  visit(r.root)
  return owners
}

/** "A", "A and B", "A, B and C". */
const listed = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)

/**
 * The `guides-reset` warning for an edit that removed stored legend or colour-bar positions (layout picker §3), naming
 * each owner once, a panel by its drawn tag and a group by its id; none when nothing was removed.
 */
function guidesReset(ctx: CommandContext, next: Recipe): ComposeWarning[] {
  const kept = guideOwners(next)
  const reset = [...guideOwners(ctx.recipe)].filter(id => !kept.has(id))
  if (reset.length === 0) return []
  const names = reset.map(id => (findNode(ctx.recipe, id)?.node.kind === 'panel' ? tagOf(ctx, id) : id))
  return [{ code: 'guides-reset', message: `The moved legends and colour bars of ${listed(names)} returned to their automatic places.`, panels: reset }]
}

/**
 * The group `arrange` acts on for `selection` (layout picker §4), its cells and fillable blanks, and the choice that
 * describes it (`prefer` while it still does). Pure; never throws for a selection the recipe no longer holds.
 */
export function layoutTarget(recipe: Recipe, selection: readonly string[], prefer?: LayoutChoice): LayoutTarget {
  let group: string
  try { group = lowestGroup(recipe, selection) } catch (e) { if (!(e instanceof RecipeError)) throw e; group = recipe.root.id }
  const node = findNode(recipe, group)!.node as RecipeComposition
  const current = currentChoice(recipe, group, prefer)
  return { group, cells: cellsOf(node).length, blanks: blanksOf(node), ...(current !== undefined && { current }) }
}

/** A panel's drawn tag (A, B, …), else its id: how messages name it. */
function tagOf(ctx: CommandContext, panel: string) {
  const meta = (ctx.figure.layout.meta as { compose: ComposeMeta }).compose
  const annotations = (ctx.figure.layout.annotations as Layout[] | undefined) ?? []
  const i = meta.annotations.findIndex(o => o.kind === 'tag' && o.panel === panel)
  return i >= 0 ? String(annotations[i]?.text ?? panel) : panel
}

/** Each selected panel's first source axis of `letter`, its output axis key and its tag, or why it has none. */
function axesOf(ctx: CommandContext, letter: Letter) {
  const meta = (ctx.figure.layout.meta as { compose: ComposeMeta }).compose
  return ctx.selection.map(panel => {
    const node = findNode(ctx.recipe, panel)?.node
    const source = node?.kind === 'panel' ? resolveSource(ctx.sources, node.source) : undefined
    const axis = source ? discoverAxes(source.figure)[letter][0] : undefined
    const output = axis === undefined ? undefined : meta.panels.find(p => p.id === panel)?.axisMap[axis]
    return { panel, axis, revision: source?.revision, key: output === undefined ? undefined : keyFromAxisId(output), label: `Panel ${tagOf(ctx, panel)}'s ${letter} axis` }
  })
}

/** Live facts of every member, checked against the first: all or nothing. */
function checkedMembers(ctx: CommandContext, letter: Letter) {
  const members = axesOf(ctx, letter)
  const missing = members.find(m => m.axis === undefined || m.key === undefined)
  if (missing) return { failure: fail('missing-axis', `${missing.label.replace(/'s \w axis$/, '')} has no ${letter} axis.`) }
  const facts = members.map(m => liveAxisFacts(ctx.gd, m.key!))
  const unknown = facts.findIndex(f => f === undefined)
  if (unknown >= 0) return { failure: fail('missing-axis', `${members[unknown]!.label} is not drawn.`) }
  const warnings: ComposeWarning[] = []
  for (let i = 1; i < members.length; i++) {
    for (const problem of checkAxisCompatibility(facts[0]!, facts[i]!)) {
      const message = `${members[i]!.label}: ${problem.message}`
      if (problem.blocking) return { failure: fail(problem.code, message) }
      warnings.push({ code: 'titles-differ', message, panels: [members[i]!.panel] })
    }
  }
  return { members: members.map((m, i) => ({ ...m, facts: facts[i] as AxisFacts })), warnings }
}

const needs = (ctx: CommandContext, count: number) => ctx.selection.length >= count ? undefined
  : fail('need-selection', count === 1 ? 'Select a plot.' : `Select at least ${count === 2 ? 'two' : count} plots; the first is the reference.`)

export const commands = {
  matchAppearance(ctx: CommandContext, parts?: Array<'text' | 'axes'>): CommandOutcome {
    const missing = needs(ctx, 2)
    if (missing) return missing
    try {
      const next = matchAppearance(ctx.recipe, ctx.sources, { from: ctx.selection[0]!, to: ctx.selection.slice(1), ...(parts && { parts }) })
      // Plots that already draw alike need no explicit overrides (Task 3).
      return done(appearanceMatches(ctx, parts ?? ['text', 'axes']) ? ctx.recipe : next,
        `Appearance matched to ${tagOf(ctx, ctx.selection[0]!)}.`, { code: 'already-matched', message: 'Appearance already matches.' }, missingSources(ctx))
    } catch (e) { return caught(e) }
  },

  equalSizes(ctx: CommandContext, dimension: 'width' | 'height' | 'both'): CommandOutcome {
    const missing = needs(ctx, 2)
    if (missing) return missing
    if (dimension !== 'width' && dimension !== 'height' && dimension !== 'both') return fail('bad-value', "dimension is 'width', 'height' or 'both'")
    if (new Set(ctx.selection).size !== ctx.selection.length) return fail('bad-value', 'a panel is listed twice')
    const dimensions: Dimension[] = dimension === 'both' ? ['width', 'height'] : [dimension]
    // Plotting areas that already agree need no new weights (Task 3), even when a plot spans several tracks: what is
    // drawn is checked before the weight edit, which refuses spanning holders (layout picker §5).
    if (sizesEqual(ctx, dimensions)) return done(ctx.recipe, 'Sizes evened.', { code: 'already-equal', message: 'Sizes are already equal.' })
    try {
      const { recipe, warnings } = equalSizes(ctx.recipe, { panels: [...ctx.selection], dimension })
      const sized = projectedSizes(ctx, recipe, warnings, dimensions)
      if (sized.differing.length === 0) return done(recipe, 'Sizes evened.', { code: 'already-equal', message: 'Sizes are already equal.' }, sized.warnings)
      const why = stillDiffer(sized.differing)
      return done(recipe, `Sizes changed; ${why[0]!.toLowerCase()}${why.slice(1)}`, { code: 'layout-limited', message: why }, sized.warnings)
    } catch (e) { return caught(e) }
  },

  /**
   * Which axes and axis titles the lowest group holding the selection collects (the root with nothing selected;
   * axis collection, Task 10): one undo step, and nothing when it changes nothing.
   */
  collectAxes(ctx: CommandContext, axes: AxisCollection | undefined, axisTitles: AxisCollection | undefined): CommandOutcome {
    try {
      // The axis setting is reported on its own; titles are named when they stay shared without the axes (maintainer
      // review, 2026-11-27). Absent titles follow the axes.
      const axesOn = axes !== undefined && axes !== 'keep'
      const titlesOn = axisTitles === undefined ? axesOn : axisTitles !== 'keep'
      const message = axesOn ? 'Axes collected.' : titlesOn ? 'Axes no longer collected. Axis titles collected.' : 'Axes no longer collected.'
      return done(setAxisCollection(ctx.recipe, lowestGroup(ctx.recipe, ctx.selection), axes, axisTitles),
        message, { code: 'already-collected', message: 'Axes are already set that way.' })
    } catch (e) { return caught(e) }
  },

  /**
   * Lays out the lowest group holding the selection as `choice` (layout picker §4). The complete edit is drawn at the
   * current size first: explicit gaps that leave it no room refuse it, and nothing is recorded.
   */
  arrange(ctx: CommandContext, choice: LayoutChoice): CommandOutcome {
    const unchanged = { code: 'already-arranged', message: 'The plots are already laid out that way.' } as const
    try {
      const groupId = lowestGroup(ctx.recipe, ctx.selection)
      const next = arrangeGroup(ctx.recipe, groupId, choice)
      if (next === ctx.recipe) return done(next, 'Layout changed.', unchanged)
      try {
        ctx.project?.(next)
      } catch (e) {
        if (e instanceof TrackSpaceError) return fail('invalid-size', "The figure's gaps leave no room for this layout; reduce the gap or pick fewer columns.")
        if (e instanceof ComposeError) return fail(e.code, e.message)
        throw e
      }
      const groupOf = (r: Recipe) => findNode(r, groupId)!.node as RecipeComposition
      const before = blanksOf(groupOf(ctx.recipe)), after = blanksOf(groupOf(next))
      const removed = Math.max(0, before - after)
      const message = removed === 0 ? 'Layout changed.' : `Layout changed. ${removed} empty ${removed === 1 ? 'slot was' : 'slots were'} removed.`
      return done(next, message, unchanged, guidesReset(ctx, next))
    } catch (e) { return caught(e) }
  },

  /** Match appearance, then equal sizes in both dimensions: validated together, one undo step. */
  makeUniform(ctx: CommandContext): CommandOutcome {
    const missing = needs(ctx, 2)
    if (missing) return missing
    try {
      // Validate both halves, then write only the half that differs (Task 3).
      const matched = matchAppearance(ctx.recipe, ctx.sources, { from: ctx.selection[0]!, to: ctx.selection.slice(1) })
      const styled = appearanceMatches(ctx, ['text', 'axes']) ? ctx.recipe : matched
      const absent = missingSources(ctx)
      // Uniform only when it can be checked: a missing plot's appearance cannot be, so nothing to do says so (maintainer review).
      const uniform = absent.length === 0
        ? { code: 'already-uniform' as const, message: 'Plots are already uniform.' }
        : { code: 'appearance-unchecked' as const, message: `Sizes match. Appearance could not be checked for ${absent.length === 1 ? 'this plot' : 'these plots'}.` }
      // Sizes are judged on what the styled plots will draw: matching a font can change tick-label room, and so the
      // sizes (layout picker §5). Only a size change still needed runs Equal sizes, which refuses a spanning holder.
      const equalNow = styled === ctx.recipe ? sizesEqual(ctx, ['width', 'height']) : projectedEqual(ctx, styled, ['width', 'height'])
      if (equalNow) return done(styled, 'Plots made uniform.', uniform, absent)
      const { recipe, warnings } = equalSizes(styled, { panels: [...ctx.selection], dimension: 'both' })
      const sized = projectedSizes(ctx, recipe, warnings, ['width', 'height'])
      if (sized.differing.length === 0) return done(recipe, 'Plots made uniform.', uniform, [...sized.warnings, ...absent])
      const why = stillDiffer(sized.differing)
      return done(recipe, `Plots made as uniform as the layout allows; ${why[0]!.toLowerCase()}${why.slice(1)}`, { code: 'layout-limited', message: why }, [...sized.warnings, ...absent])
    } catch (e) { return caught(e) }
  },

  /** Copies the reference's live range to every other selected panel. */
  copyRange(ctx: CommandContext, letter: Letter): CommandOutcome {
    const missing = needs(ctx, 2)
    if (missing) return missing
    const checked = checkedMembers(ctx, letter)
    if (checked.failure) return checked.failure
    const [reference, ...targets] = checked.members
    const range = liveRange(ctx.gd, reference!.key!)
    if (range === undefined) return fail('missing-axis', `${reference!.label} has no range yet.`)
    try {
      return done(copyRange(ctx.recipe, { to: targets.map(t => ({ panel: t.panel, axis: t.axis!, facts: t.facts })), range }),
        `${letter} range copied from ${tagOf(ctx, reference!.panel)}.`, { code: 'already-ranged', message: `The ${letter} range is already saved on the targets.` }, checked.warnings)
    } catch (e) { return caught(e) }
  },

  /** Links every selected panel's axis to the reference's. */
  linkAxes(ctx: CommandContext, letter: Letter): CommandOutcome {
    const missing = needs(ctx, 2)
    if (missing) return missing
    const checked = checkedMembers(ctx, letter)
    if (checked.failure) return checked.failure
    try {
      const members = checked.members.map(m => ({ panel: m.panel, axis: m.axis!, revision: m.revision!, facts: m.facts }))
      return done(linkAxes(ctx.recipe, members).recipe, `${letter} axes linked.`,
        { code: 'already-linked', message: `These ${letter} axes are already linked.` }, checked.warnings)
    } catch (e) { return caught(e) }
  },

  /** Removes the selected panels still in the recipe, each keeping its slot as a blank (Task 11). */
  remove(ctx: CommandContext): CommandOutcome {
    const placed = new Set(allPanels(ctx.recipe).map(p => p.id))
    const chosen = ctx.selection.filter(id => placed.has(id))
    if (chosen.length === 0) return fail('need-selection', 'Select a plot to remove.')
    try {
      const next = chosen.reduce((r, id) => removePanel(r, id, { keepSlot: true }), ctx.recipe)
      // Named by their tags before removal retags the rest.
      const message = chosen.length === 1 ? `Removed ${tagOf(ctx, chosen[0]!)}.` : `Removed ${chosen.length} plots.`
      return { result: { ok: true, changed: true, message, warnings: [] }, next }
    } catch (e) { return caught(e) }
  },

  unlinkAxes(ctx: CommandContext, letter: Letter): CommandOutcome {
    const missing = needs(ctx, 1)
    if (missing) return missing
    const members = axesOf(ctx, letter).filter(m => m.axis !== undefined).map(m => ({ panel: m.panel, axis: m.axis! }))
    try {
      return done(unlinkAxes(ctx.recipe, members), `${letter} axes unlinked.`, { code: 'not-linked', message: `These ${letter} axes are not linked.` })
    } catch (e) { return caught(e) }
  },
}
