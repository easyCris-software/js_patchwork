import { isFigure, toNode } from '../tree'
import type { Figure, LayoutSpec, Node } from '../types'
import { RecipeError } from './errors'
import { RECIPE_FORMAT, type Recipe, type RecipeComposition, type RecipeNode, type SourceMap } from './types'

/** A wrap of one panel per source key: the root gets the first id, then each panel. */
export function createRecipe(keys: readonly string[], layout: LayoutSpec = {}): Recipe {
  if (!Array.isArray(keys) || keys.some(k => typeof k !== 'string')) throw new RecipeError('bad-value', 'expected an array of source keys')
  let nextId = 1
  const root: RecipeComposition = { kind: 'composition', id: `g${nextId++}`, layout: { ...layout }, children: [] }
  for (const source of keys) root.children.push({ kind: 'panel', id: `p${nextId++}`, source })
  return { format: RECIPE_FORMAT, version: 1, nextId, root }
}

/**
 * Converts a v0.1 builder tree. Each figure maps to the first source key
 * whose entry (or `entry.figure`) is that same object; a figure used twice
 * becomes two panels. Ids are always fresh; only the root annotation is kept.
 */
export function toRecipe(node: Node | Figure, sources: SourceMap): Recipe {
  const keys = Object.keys(sources)
  const keyOf = (figure: Figure, path: string) => {
    const key = keys.find(k => {
      const entry = sources[k]
      return entry === figure || (!isFigure(entry) && entry?.figure === figure)
    })
    if (key === undefined) throw new RecipeError('bad-value', 'this figure is not one of the sources', path)
    return key
  }
  let nextId = 1
  const convert = (raw: Node | Figure, path: string): RecipeNode => {
    const n = toNode(raw)
    if (n.kind === 'panel') return { kind: 'panel', id: `p${nextId++}`, source: keyOf(n.figure, path) }
    if (n.kind === 'spacer') return { kind: 'spacer', id: `s${nextId++}` }
    const id = `g${nextId++}`
    return { kind: 'composition', id, layout: { ...n.layout }, children: n.children.map((c, i) => convert(c, `${path}.children[${i}]`)) }
  }
  const top = toNode(node)
  const root = top.kind === 'composition'
    ? convert(top, 'root') as RecipeComposition
    : { kind: 'composition' as const, id: `g${nextId++}`, layout: {}, children: [convert(top, 'root.children[0]')] }
  const recipe: Recipe = { format: RECIPE_FORMAT, version: 1, nextId, root }
  if (top.kind === 'composition' && top.annotation !== undefined) recipe.annotation = { ...top.annotation }
  return recipe
}
