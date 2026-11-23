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
  return isFigure(child) ? plot(child) : child
}

export function plot(figure: Figure, opts: { id?: string } = {}): PanelNode {
  return opts.id === undefined ? { kind: 'panel', figure } : { kind: 'panel', figure, id: opts.id }
}

export function spacer(): SpacerNode {
  return { kind: 'spacer' }
}

export function wrap(children: Array<Node | Figure>, layout: LayoutSpec = {}): CompositionNode {
  return { kind: 'composition', children: children.map(toNode), layout: { ...layout } }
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

export function countPanels(node: Node): number {
  if (node.kind === 'panel') return 1
  if (node.kind === 'spacer') return 0
  return node.children.reduce((sum, child) => sum + countPanels(child), 0)
}
