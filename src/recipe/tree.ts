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

/**
 * The lowest composition holding every node at `paths` (child-index paths from the root, at least one), and the depth
 * of its children on those paths: one path gives its parent, several the deepest common one.
 */
export function lowestComposition(r: Recipe, paths: readonly number[][]): { comp: RecipeComposition; depth: number } {
  const first = paths[0]!
  let depth = 0
  while (depth < first.length - 1 && paths.every(p => p.length > depth + 1 && p[depth] === first[depth])) depth++
  let comp: RecipeComposition = r.root
  for (const i of first.slice(0, depth)) comp = comp.children[i] as RecipeComposition
  return { comp, depth }
}

/**
 * The id of the lowest group holding all of `panels` (axis collection, Task 10): the parent of one panel, the deepest
 * common group of several, the root for none. Throws `unknown-id` for an id that is not a panel.
 */
export function lowestGroup(r: Recipe, panels: readonly string[]): string {
  if (panels.length === 0) return r.root.id
  const paths = panels.map(id => {
    const found = findNode(r, id)
    if (found?.node.kind !== 'panel') throw new RecipeError('unknown-id', `no panel "${id}"`)
    return found.path
  })
  return lowestComposition(r, paths).comp.id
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
