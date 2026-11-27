import { composeTree, placedPanelIds } from '../compose'
import { colourAxisRefs, isColourAxisId } from '../guides'
import { plot } from '../tree'
import type {
  AnnotationOwner, ComposeMeta, ComposeOptions, ComposeResult, ComposeWarning, CompositionNode, Figure, Layout, Node, Trace,
} from '../types'
import { idNumber } from './ids'
import { validateLinks } from './links'
import { applyOverrides } from './overrides'
import { parseRecipe } from './parse'
import { resolveOwner, resolveSource, type ResolvedSource } from './sources'
import { allPanels } from './tree'
import type { GuidePosition, Note, Recipe, RecipeNode, RecipePanel, SourceMap } from './types'

type Obj = Record<string, unknown>

/** Host options with the recipe's own taking precedence; `gap` and `margin` merge per member. */
function mergeOptions(host: ComposeOptions, own: Recipe['options']): ComposeOptions {
  const out: ComposeOptions = { ...host }
  if (own?.gap !== undefined) out.gap = { ...host.gap, ...own.gap }
  if (own?.margin !== undefined) out.margin = { ...host.margin, ...own.margin }
  if (own?.width !== undefined) out.width = own.width
  if (own?.height !== undefined) out.height = own.height
  return out
}

/** A note as a paper-space annotation. */
/** A note is centred on its point unless it sets its own anchor, so moving its panel never shifts it by its own width. */
function noteAnnotation(note: Note, x: number, y: number): Layout {
  const { id: _, text, x: _x, y: _y, ...style } = note
  return { xanchor: 'center', yanchor: 'middle', ...style, text, x, y, xref: 'paper', yref: 'paper', showarrow: false }
}

/**
 * The figure a recipe describes, built from the current sources. Validates
 * the recipe, applies each panel's edits, composes in creation order, then
 * applies visibility overrides and notes. Neither input is mutated.
 */
export function composeRecipe(recipe: Recipe, sources: SourceMap, options: ComposeOptions = {}): ComposeResult {
  return composeRecipeDrawn(recipe, sources, options)
}

/**
 * `composeRecipe`, placing dragged guides with the margins Plotly drew last (the editor's previous render), so a
 * guide stays where it was dropped when Plotly's automargin widened the composed margins (review P2), and planning
 * each legend whose drawn box the editor measured at that size (Task 18). Internal to the editor; not exported from
 * the package.
 */
export function composeRecipeDrawn(
  recipe: Recipe, sources: SourceMap, options: ComposeOptions = {}, drawnMargins?: { t: number; r: number; b: number; l: number },
  measuredLegends?: ReadonlyMap<string, { width: number; height: number }>,
): ComposeResult {
  parseRecipe(recipe)
  const warnings: ComposeWarning[] = []
  const resolved = new Map<string, ResolvedSource>()

  const convert = (node: RecipeNode): Node => {
    if (node.kind === 'spacer') return { kind: 'spacer', id: node.id }
    if (node.kind === 'composition') return { kind: 'composition', id: node.id, layout: { ...node.layout }, children: node.children.map(convert) }
    const source = resolveSource(sources, node.source)
    if (source === undefined) {
      warnings.push({ code: 'missing-source', message: `Panel "${node.id}": source "${node.source}" is missing, so the panel is empty.`, panels: [node.id] })
      return plot({ data: [] }, { id: node.id })
    }
    resolved.set(node.id, source)
    const out = applyOverrides(node, source)
    warnings.push(...out.warnings)
    return plot(withShapeVisibility(out.figure, node.shapes, source), { id: node.id })
  }
  /**
   * The panel's figure with the shape visibility the recipe sets (agent B): compose decides its legends from the
   * shapes as they will draw, so a shape the recipe reveals keeps its legend entry. Unresolved keys are left to the
   * stale-shape warnings below.
   */
  const withShapeVisibility = (figure: Figure, overrides: RecipePanel['shapes'], source: ResolvedSource): Figure => {
    const shapes = figure.layout?.shapes
    if (overrides === undefined || !Array.isArray(shapes)) return figure
    const sourceShapes = Array.isArray(source.figure.layout?.shapes) ? (source.figure.layout!.shapes as unknown[]) : []
    const next = shapes.slice()
    for (const [key, { visible }] of Object.entries(overrides)) {
      const index = resolveOwner('shape', sourceShapes, key, source.revision)
      const shape = index === undefined ? undefined : next[index]
      if (shape !== null && typeof shape === 'object') next[index!] = { ...(shape as Record<string, unknown>), visible }
    }
    return { ...figure, layout: { ...figure.layout, shapes: next } }
  }
  const root: CompositionNode = { ...(convert(recipe.root) as CompositionNode) }
  if (recipe.annotation !== undefined) root.annotation = recipe.annotation
  // Recipe links are judged before compose (axis collection, Task 6), so a link can prove a collected run, on the
  // panels' figures after overrides; their link-skipped warnings still come last, as they always did.
  const figures = new Map<string, Figure>()
  const gather = (node: Node) => {
    if (node.kind === 'panel' && node.id !== undefined) figures.set(node.id, node.figure)
    else if (node.kind === 'composition') for (const child of node.children) gather(child as Node)
  }
  gather(root)
  const links = validateLinks(recipe, sources, figures, placedPanelIds(root))

  const panels = allPanels(recipe)
  const panelOrder = panels.map(p => p.id).sort((a, b) => (idNumber(a) ?? 0) - (idNumber(b) ?? 0))
  // Final trace visibility, so compose decides which colour bars draw (and which collected bar stands) as the
  // figure will show them. The overrides themselves are applied below, after legend groups settle.
  const visibility = new Map<string, Map<number, unknown>>()
  for (const panel of panels) {
    const source = resolved.get(panel.id)
    if (source === undefined || panel.traces === undefined) continue
    const byIndex = new Map<number, unknown>()
    for (const [key, { visible }] of Object.entries(panel.traces)) {
      const index = resolveOwner('trace', source.figure.data, key, source.revision)
      if (index !== undefined) byIndex.set(index, visible)
    }
    if (byIndex.size > 0) visibility.set(panel.id, byIndex)
  }
  // Dragged guides (guides plan, M3): legends by owner id, colour bars by panel and resolved trace index.
  const legends = new Map<string, GuidePosition>()
  const visit = (node: RecipeNode) => {
    if (node.kind === 'spacer') return
    if (node.legend !== undefined) legends.set(node.id, node.legend)
    if (node.kind === 'composition') node.children.forEach(visit)
  }
  visit(recipe.root)
  const bars = new Map<string, Map<number, { at: GuidePosition; key: string }>>()
  const axes = new Map<string, Map<string, { at: GuidePosition; key: string }>>()
  for (const panel of panels) {
    if (panel.colorbars === undefined) continue
    const source = resolved.get(panel.id), byIndex = new Map<number, { at: GuidePosition; key: string }>()
    const byAxis = new Map<string, { at: GuidePosition; key: string }>()
    for (const [key, at] of Object.entries(panel.colorbars)) {
      // A shared colour axis's bar is keyed `coloraxis:<source id>` (guides plan, M4); it resolves while a trace uses it.
      if (key.startsWith('coloraxis:')) {
        const id = key.slice('coloraxis:'.length)
        if (source !== undefined && isColourAxisId(id) && source.figure.data.some(t => colourAxisRefs(t).some(ref => ref.id === id))) byAxis.set(id, { at, key })
        else warnings.push({ code: 'stale-override', message: `Panel "${panel.id}": colour bar ${key} no longer resolves; the edit is skipped.`, panels: [panel.id] })
        continue
      }
      const index = source === undefined ? undefined : resolveOwner('trace', source.figure.data, key, source.revision)
      if (index === undefined) {
        warnings.push({ code: 'stale-override', message: `Panel "${panel.id}": colour bar ${key} no longer resolves; the edit is skipped.`, panels: [panel.id] })
        continue
      }
      byIndex.set(index, { at, key })
    }
    if (byIndex.size > 0) bars.set(panel.id, byIndex)
    if (byAxis.size > 0) axes.set(panel.id, byAxis)
  }
  // Dragged panel titles by panel id (editor usability §4); compose converts each with its plotting area.
  const titles = new Map(panels.flatMap(p => (p.titlePosition === undefined ? [] : [[p.id, p.titlePosition] as const])))
  const composed = composeTree(root, { ...mergeOptions(options, recipe.options), panelOrder }, true, { visibility, floating: { legends, bars, axes }, ...(titles.size > 0 && { titles }), links: links.active, axisFacts: new Map([...resolved].map(([id, s]) => [id, s.axisFacts])), ...(drawnMargins && { drawnMargins }), ...(measuredLegends && { measuredLegends }) })
  warnings.push(...composed.warnings)

  const meta = (composed.layout.meta as { compose: ComposeMeta }).compose
  const data: Trace[] = composed.data.slice()
  const shapes = Array.isArray(composed.layout.shapes) ? (composed.layout.shapes as Layout[]).slice() : []
  const stale = (panel: string, what: string) =>
    warnings.push({ code: 'stale-override', message: `Panel "${panel}": ${what}; the edit is skipped.`, panels: [panel] })

  // Visibility by owner, after legend groups and their representatives are settled.
  const byPanel = new Map(panels.map(p => [p.id, p]))
  for (const [id, panel] of byPanel) {
    const source = resolved.get(id)
    if (source === undefined) continue
    for (const [key, { visible }] of Object.entries(panel.traces ?? {})) {
      const index = resolveOwner('trace', source.figure.data, key, source.revision)
      const at = index === undefined ? -1 : meta.traces.findIndex(t => t.panel === id && t.index === index)
      if (at < 0) { stale(id, `trace ${key} no longer resolves`); continue }
      data[at] = { ...data[at]!, visible }
    }
    const placed = meta.panels.find(p => p.id === id)
    const sourceShapes = Array.isArray(source.figure.layout?.shapes) ? (source.figure.layout!.shapes as unknown[]) : []
    for (const [key, { visible }] of Object.entries(panel.shapes ?? {})) {
      const index = resolveOwner('shape', sourceShapes, key, source.revision)
      const offset = index === undefined ? -1 : placed?.shapeSourceIndices?.indexOf(index) ?? index
      if (placed === undefined || offset < 0 || offset >= placed.shapeCount) { stale(id, `shape ${key} no longer resolves`); continue }
      shapes[placed.shapeStart + offset] = { ...shapes[placed.shapeStart + offset]!, visible }
    }
  }

  const layout: Layout = { ...composed.layout }
  if (shapes.length > 0) layout.shapes = shapes

  // Figure-wide pie labels: the merged source list, plus labels set false, minus labels set true.
  if (recipe.sliceVisibility !== undefined) {
    const hidden = Array.isArray(layout.hiddenlabels) ? (layout.hiddenlabels as unknown[]).slice() : []
    for (const [label, visible] of Object.entries(recipe.sliceVisibility)) {
      const i = hidden.indexOf(label)
      if (!visible && i < 0) hidden.push(label)
      if (visible && i >= 0) hidden.splice(i, 1)
    }
    layout.hiddenlabels = hidden
  }

  // Notes: panel notes in their plotting area (panel-local 0..1), then page notes in paper space.
  const annotations = Array.isArray(layout.annotations) ? (layout.annotations as Layout[]).slice() : []
  const owners: AnnotationOwner[] = meta.annotations.slice()
  for (const placed of meta.panels) {
    const panel: RecipePanel | undefined = byPanel.get(placed.id)
    const { x0, x1, y0, y1 } = placed.rect
    for (const note of panel?.notes ?? []) {
      annotations.push(noteAnnotation(note, x0 + note.x * (x1 - x0), y0 + note.y * (y1 - y0)))
      owners.push({ kind: 'panel-note', panel: placed.id, note: note.id })
    }
  }
  for (const note of recipe.pageNotes ?? []) {
    annotations.push(noteAnnotation(note, note.x, note.y))
    owners.push({ kind: 'page-note', note: note.id })
  }
  layout.annotations = annotations
  layout.meta = { ...(composed.layout.meta as Obj), compose: { ...meta, annotations: owners } }
  warnings.push(...links.warnings)
  return { data, layout, warnings }
}

