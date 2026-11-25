import { isAxisCollection } from './collect/options'
import type { AnnotationSpec, CompositionNode, Figure, LayoutSpec, Node, PanelNode, SpacerNode } from './types'

/** True for a plain Plotly figure: an object with a `data` array and no node `kind`. */
export function isFigure(value: unknown): value is Figure {
  return (
    typeof value === 'object' &&
    value !== null &&
    !('kind' in value) &&
    Array.isArray((value as { data?: unknown }).data)
  )
}

export function toNode(child: Node | Figure): Node {
  if (isFigure(child)) return plot(child)
  if (child?.kind === 'spacer' || (child?.kind === 'panel' && isFigure(child.figure))) return child
  if (child?.kind === 'composition' && Array.isArray(child.children) &&
      child.layout !== null && typeof child.layout === 'object' && !Array.isArray(child.layout)) {
    checkCollection(child.layout)
    return child
  }
  throw new TypeError('Expected a Plotly figure with a data array, a panel, a spacer or a composition.')
}

/** Raw layouts take the same collection values a recipe does (axis-collection spec §5). */
function checkCollection(layout: LayoutSpec) {
  for (const key of ['axes', 'axisTitles'] as const) {
    if (layout[key] !== undefined && !isAxisCollection(layout[key])) throw new TypeError(`layout.${key} must be keep, collect, collect_x or collect_y.`)
  }
}

export function plot(figure: Figure, opts: { id?: string } = {}): PanelNode {
  if (!isFigure(figure)) throw new TypeError('plot() expects a Plotly figure with a data array.')
  return opts.id === undefined ? { kind: 'panel', figure } : { kind: 'panel', figure, id: opts.id }
}

export function spacer(): SpacerNode {
  return { kind: 'spacer' }
}

export function wrap(children: Array<Node | Figure>, layout: LayoutSpec = {}): CompositionNode {
  if (!Array.isArray(children)) throw new TypeError('wrap() expects an array of children.')
  checkCollection(layout)
  return { kind: 'composition', children: Array.from(children, toNode), layout: { ...layout } }
}

/** Children side by side (patchwork's `|`). */
export function row(...children: Array<Node | Figure>): CompositionNode {
  return wrap(children, { nrow: 1 })
}

/** Children stacked (patchwork's `/`). */
export function column(...children: Array<Node | Figure>): CompositionNode {
  return wrap(children, { ncol: 1 })
}

/** A copy of `node` carrying the annotation; only the root's annotation is used. */
export function annotate(node: CompositionNode, annotation: AnnotationSpec): CompositionNode {
  return { ...node, annotation: { ...annotation } }
}

/** Every panel occurrence, depth-first, skipping spacers. */
export function panelOccurrences(root: CompositionNode): PanelNode[] {
  const out: PanelNode[] = []
  const visit = (node: Node) => {
    if (node.kind === 'panel') out.push(node)
    else if (node.kind === 'composition') node.children.forEach(visit)
  }
  root.children.forEach(visit)
  return out
}

/** The first node with `id` in `root`'s tree, `root` included, depth-first. */
export function findNodeById(root: CompositionNode, id: string): Node | undefined {
  const visit = (node: Node): Node | undefined => {
    if (node.id === id) return node
    return node.kind === 'composition' ? node.children.map(visit).find(n => n !== undefined) : undefined
  }
  return visit(root)
}

export function countPanels(node: Node): number {
  if (node.kind === 'panel') return 1
  if (node.kind === 'spacer') return 0
  return node.children.reduce((sum, child) => sum + countPanels(child), 0)
}
