import { isAxisCollection } from '../collect/options'
import { parseDesign } from '../design'
import { ComposeError } from '../errors'
import { gridHints } from '../placement'
import { RecipeError } from './errors'
import { allocateId } from './ids'
import { findNode, replaceAt } from './tree'
import type { AxisCollection } from '../types'
import type { Recipe, RecipeComposition, RecipeNode, RecipePanel } from './types'

/** Slots of a fixed-capacity composition (a design, or row and column counts both given); undefined when it flows. */
function capacity(comp: RecipeComposition): number | undefined {
  const { design } = comp.layout
  if (typeof design === 'string') {
    try { return parseDesign(design).length } catch (e) {
      if (e instanceof ComposeError) throw new RecipeError('bad-value', e.message)
      throw e
    }
  }
  if (design !== undefined) return design.length
  const hints = gridHints(comp.layout)
  return hints.nrow !== undefined && hints.ncol !== undefined ? hints.nrow * hints.ncol : undefined
}

function composition(r: Recipe, id: string) {
  const found = findNode(r, id)
  if (!found) throw new RecipeError('unknown-id', `no composition "${id}"`)
  if (found.node.kind !== 'composition') throw new RecipeError('bad-value', `"${id}" is not a composition`)
  return { node: found.node, path: found.path }
}

/** `r` without `panel`'s link memberships; links left with fewer than two members are dropped. */
function dropMemberships(r: Recipe, panel: string): Recipe {
  if (!r.links?.some(l => l.members.some(m => m.panel === panel))) return r
  const links = r.links
    .map(l => (l.members.some(m => m.panel === panel) ? { ...l, members: l.members.filter(m => m.panel !== panel) } : l))
    .filter(l => l.members.length >= 2)
  const { links: _, ...rest } = r
  return links.length > 0 ? { ...rest, links } : rest
}

/** Exchanges the positions of two panels or spacers, even in different compositions. */
export function swapNodes(r: Recipe, a: string, b: string): Recipe {
  if (a === b) return r
  const [fa, fb] = [a, b].map(id => {
    const found = findNode(r, id)
    if (!found) throw new RecipeError('unknown-id', `no node "${id}"`)
    if (found.node.kind === 'composition') throw new RecipeError('bad-value', `"${id}" is a composition; only panels and spacers can be swapped`)
    return found
  }) as [NonNullable<ReturnType<typeof findNode>>, NonNullable<ReturnType<typeof findNode>>]
  return replaceAt(replaceAt(r, fa.path, fb.node), fb.path, fa.node)
}

/**
 * Adds a panel showing `source`. In a fixed-capacity composition it fills
 * the requested vacant slot (padding with spacers past the children), or the
 * first spacer, or the next free slot; in a flowing one it inserts at `at`
 * or appends.
 */
export function addPanel(r: Recipe, source: string, at: { into?: string; at?: number } = {}): { recipe: Recipe; id: string } {
  if (typeof source !== 'string') throw new RecipeError('bad-value', 'expected a source key')
  const { node: comp, path } = composition(r, at.into ?? r.root.id)
  const index = at.at
  if (index !== undefined && (!Number.isSafeInteger(index) || index < 0)) throw new RecipeError('bad-value', `invalid slot ${String(index)}`)
  const cap = capacity(comp)
  let recipe = r
  const children: RecipeNode[] = comp.children.slice()
  const newPanel = () => {
    const allocated = allocateId(recipe, 'p')
    recipe = allocated.recipe
    return { kind: 'panel', id: allocated.id, source } as RecipePanel
  }
  let panel: RecipePanel
  if (cap === undefined) {
    if (index !== undefined && index > children.length) throw new RecipeError('bad-value', `slot ${index} is past the end of "${comp.id}"`)
    panel = newPanel()
    // A spacer at the requested slot is filled, as its "Add a plot here" button promises; otherwise insert.
    if (index !== undefined && children[index]?.kind === 'spacer') children[index] = panel
    else children.splice(index ?? children.length, 0, panel)
  } else if (index !== undefined) {
    if (index >= cap) throw new RecipeError('bad-value', `"${comp.id}" has ${cap} slots; there is no slot ${index}`)
    if (index < children.length) {
      if (children[index]!.kind !== 'spacer') throw new RecipeError('slot-occupied', `slot ${index} of "${comp.id}" is occupied`)
      panel = newPanel()
      children[index] = panel
    } else {
      while (children.length < index) {
        const allocated = allocateId(recipe, 's')
        recipe = allocated.recipe
        children.push({ kind: 'spacer', id: allocated.id })
      }
      panel = newPanel()
      children.push(panel)
    }
  } else {
    const spacer = children.findIndex(c => c.kind === 'spacer')
    if (spacer >= 0 && spacer < cap) { panel = newPanel(); children[spacer] = panel }
    else if (children.length < cap) { panel = newPanel(); children.push(panel) }
    else throw new RecipeError('grid-full', `"${comp.id}" has no free slot`)
  }
  return { recipe: replaceAt(recipe, path, { ...comp, children }), id: panel.id }
}

/**
 * Moves a panel into an empty cell and leaves a blank where it was (editor usability, Task 10). The cell is slot `at`
 * of composition `into`: an existing spacer is swapped with the panel; a vacant slot past the children of a
 * fixed-capacity group is padded with spacers as `addPanel` pads, then swapped; an empty flowing group admits its
 * only slot, 0. A slot past a fixed-capacity group's capacity is refused, even when a spacer sits there: the layout
 * does not draw it. The panel node keeps its id, edits, notes and links. Everything is checked before an id is
 * allocated.
 */
export function movePanel(r: Recipe, id: string, to: { into: string; at: number }): Recipe {
  const found = findNode(r, id)
  if (!found) throw new RecipeError('unknown-id', `no panel "${id}"`)
  if (found.node.kind !== 'panel') throw new RecipeError('bad-value', `"${id}" is not a panel; only panels move into empty cells`)
  const { node: comp, path } = composition(r, to.into)
  const index = to.at
  if (!Number.isSafeInteger(index) || index < 0) throw new RecipeError('bad-value', `invalid slot ${String(index)}`)
  // A fixed-capacity group draws only its first `cap` children: a blank past them is no cell (maintainer review).
  const cap = capacity(comp)
  if (cap !== undefined && index >= cap) throw new RecipeError('bad-value', `"${comp.id}" has ${cap} slots; there is no slot ${index}`)
  if (index < comp.children.length) {
    const there = comp.children[index]!
    if (there.kind !== 'spacer') throw new RecipeError('slot-occupied', `slot ${index} of "${comp.id}" is occupied`)
    return swapNodes(r, id, there.id)
  }
  if (cap === undefined && !(comp.children.length === 0 && index === 0)) throw new RecipeError('bad-value', `"${comp.id}" has no empty slot ${index}`)
  let recipe = r
  const children: RecipeNode[] = comp.children.slice()
  let target = ''
  while (children.length <= index) {
    const allocated = allocateId(recipe, 's')
    recipe = allocated.recipe
    children.push({ kind: 'spacer', id: allocated.id })
    target = allocated.id
  }
  return swapNodes(replaceAt(recipe, path, { ...comp, children }), id, target)
}

/**
 * Removes a panel with its notes and link memberships. In a design, or with
 * `keepSlot` (editor usability, Task 9), the panel becomes a spacer in its own
 * group so the others keep their places and a plot can be dropped into the
 * blank; otherwise the grid reflows. Empty compositions are kept, and the
 * source key stays in the source map.
 */
export function removePanel(r: Recipe, id: string, opts: { keepSlot?: boolean } = {}): Recipe {
  const found = findNode(r, id)
  if (found?.node.kind !== 'panel') throw new RecipeError('unknown-id', `no panel "${id}"`)
  let recipe = r
  let next: RecipeNode | null = null
  if (opts.keepSlot === true || found.parent!.layout.design !== undefined) {
    const allocated = allocateId(recipe, 's')
    recipe = allocated.recipe
    next = { kind: 'spacer', id: allocated.id }
  }
  return dropMemberships(replaceAt(recipe, found.path, next), id)
}

/** Points a panel at another source: keeps its panel-level edits, clears per-source ones and its link memberships. */
export function replaceSource(r: Recipe, id: string, source: string): Recipe {
  const found = findNode(r, id)
  if (found?.node.kind !== 'panel') throw new RecipeError('unknown-id', `no panel "${id}"`)
  if (typeof source !== 'string') throw new RecipeError('bad-value', 'expected a source key')
  const old = found.node
  if (old.source === source) return r
  const panel: RecipePanel = { kind: 'panel', id: old.id, source }
  if (old.title !== undefined) panel.title = old.title
  if (old.titleFont !== undefined) panel.titleFont = old.titleFont
  if (old.titlePosition !== undefined) panel.titlePosition = old.titlePosition
  if (old.axisStyle !== undefined) panel.axisStyle = old.axisStyle
  if (old.notes !== undefined) panel.notes = old.notes
  return dropMemberships(replaceAt(r, found.path, panel), id)
}

/** Sets (or, with `null`, clears) one composition's track weights. */
export function setTrackSizes(
  r: Recipe,
  id: string,
  sizes: { widths?: number[] | null; heights?: number[] | null },
): Recipe {
  const { node: comp, path } = composition(r, id)
  const layout = { ...comp.layout }
  for (const key of ['widths', 'heights'] as const) {
    const value = sizes[key]
    if (value === undefined) continue
    if (value === null) { delete layout[key]; continue }
    if (!Array.isArray(value) || value.length === 0 || value.some(s => typeof s !== 'number' || !Number.isFinite(s) || s <= 0)) {
      throw new RecipeError('bad-value', `${key} must be positive finite numbers`)
    }
    layout[key] = [...value]
  }
  return replaceAt(r, path, { ...comp, layout })
}

/**
 * Whether the collect scope this composition starts merges identical legend entries (K4). `false` lists them
 * apart; `true` or `undefined` returns to merging, the default, and removes the key.
 */
export function setMergeLegends(r: Recipe, id: string, merge: boolean | undefined): Recipe {
  const { node: comp, path } = composition(r, id)
  if (merge !== undefined && typeof merge !== 'boolean') throw new RecipeError('bad-value', 'mergeLegends must be true or false')
  const { mergeLegends: _, ...layout } = comp.layout
  return replaceAt(r, path, { ...comp, layout: merge === false ? { ...layout, mergeLegends: false } : layout })
}

/**
 * Which axes and axis titles this composition collects (axis-collection spec §5). Each value replaces its option;
 * `undefined` removes it, so titles follow axes again, and both `undefined` restore the defaults. Other layout keys
 * are kept.
 */
export function setAxisCollection(r: Recipe, id: string, axes: AxisCollection | undefined, axisTitles?: AxisCollection | undefined): Recipe {
  const { node: comp, path } = composition(r, id)
  for (const [name, value] of [['axes', axes], ['axisTitles', axisTitles]] as const) {
    if (value !== undefined && !isAxisCollection(value)) throw new RecipeError('bad-value', `${name} must be keep, collect, collect_x or collect_y`)
  }
  const { axes: _a, axisTitles: _t, ...layout } = comp.layout
  return replaceAt(r, path, { ...comp, layout: { ...layout, ...(axes !== undefined && { axes }), ...(axisTitles !== undefined && { axisTitles }) } })
}
