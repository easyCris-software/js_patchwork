import { RecipeError } from './errors'
import type { Recipe, RecipeComposition, RecipeNode, RecipePanel } from './types'

export interface Found { node: RecipeNode; parent: RecipeComposition | null; index: number; path: number[] }

/** The node with `id`, its parent and its child-index path from the root (the root has `[]`). */
export function findNode(r: Recipe, id: string): Found | undefined {
  if (r.root.id === id) return { node: r.root, parent: null, index: -1, path: [] }
  const visit = (comp: RecipeComposition, path: number[]): Found | undefined => {
    for (let i = 0; i < comp.children.length; i++) {
      const child = comp.children[i]!
      if (child.id === id) return { node: child, parent: comp, index: i, path: [...path, i] }
      if (child.kind === 'composition') {
        const found = visit(child, [...path, i])
        if (found) return found
      }
    }
    return undefined
  }
  return visit(r.root, [])
}

/** A copy of `r` with the node at `path` replaced (`null` removes it; `[]` is the root). Unchanged branches are shared. */
export function replaceAt(r: Recipe, path: number[], next: RecipeNode | null): Recipe {
  if (path.length === 0) {
    if (next === null || next.kind !== 'composition') throw new RecipeError('bad-value', 'the root must be a composition')
    return { ...r, root: next }
  }
  const rebuild = (comp: RecipeComposition, depth: number): RecipeComposition => {
    const i = path[depth]!
    const children = comp.children.slice()
    if (depth === path.length - 1) {
      if (next === null) children.splice(i, 1)
      else children[i] = next
    } else {
      children[i] = rebuild(children[i] as RecipeComposition, depth + 1)
    }
    return { ...comp, children }
  }
  return { ...r, root: rebuild(r.root, 0) }
}

/** The panel with `id`; throws `unknown-id` when there is none. */
export function findPanel(r: Recipe, id: string): RecipePanel {
  const found = findNode(r, id)
  if (found?.node.kind !== 'panel') throw new RecipeError('unknown-id', `no panel "${id}"`)
  return found.node
}

/** A copy of `r` with panel `id` replaced by `fn(panel)`. */
export function updatePanel(r: Recipe, id: string, fn: (p: RecipePanel) => RecipePanel): Recipe {
  const found = findNode(r, id)
  if (found?.node.kind !== 'panel') throw new RecipeError('unknown-id', `no panel "${id}"`)
  return replaceAt(r, found.path, fn(found.node))
}

/** A copy of `r` with the panel or composition `id` replaced by `fn(node)`; throws `unknown-id` for anything else. */
export function updateOwner(r: Recipe, id: string, fn: <T extends RecipePanel | RecipeComposition>(n: T) => T): Recipe {
  const found = findNode(r, id)
  if (found === undefined || found.node.kind === 'spacer') throw new RecipeError('unknown-id', `no panel or composition "${id}"`)
  return replaceAt(r, found.path, fn(found.node))
}

/** Every panel, depth-first. */
export function allPanels(r: Recipe): RecipePanel[] {
  const out: RecipePanel[] = []
  const visit = (n: RecipeNode) => {
    if (n.kind === 'panel') out.push(n)
    else if (n.kind === 'composition') n.children.forEach(visit)
  }
  visit(r.root)
  return out
}
