import { DEFAULT_GAP } from '../compose'
import { areaRect, FULL_RECT, resolveGap } from '../geometry'
import { placeChildren, trackSizes } from '../placement'
import type { ComposeWarning, Rect } from '../types'
import { RecipeError } from './errors'
import { findNode, replaceAt } from './tree'
import type { Recipe, RecipeComposition } from './types'

type Dimension = 'width' | 'height'

/**
 * Every placed panel's paper rect, by the same walk `compose` uses, without sources. Colour-bar strips (guides
 * plan, Task 5) are extra space that compose takes before sharing out the weights, so equal weights still give
 * equal plotting areas within a composition, and these source-free rects keep their relative sizes.
 */
function panelRects(r: Recipe): Map<string, Rect> {
  const gap = r.options?.gap ?? {}
  const requested = { x: gap.x ?? DEFAULT_GAP.x, y: gap.y ?? DEFAULT_GAP.y }
  const explicit = { x: gap.x !== undefined, y: gap.y !== undefined }
  const rects = new Map<string, Rect>()
  const walk = (comp: RecipeComposition, container: Rect) => {
    if (comp.children.length === 0) return
    const placement = placeChildren(comp.layout, comp.children.length)
    const tracks = { widths: trackSizes(comp.layout.widths, placement.ncol), heights: trackSizes(comp.layout.heights, placement.nrow) }
    const resolved = resolveGap(requested, explicit, container, placement.ncol, placement.nrow)
    comp.children.forEach((child, i) => {
      const area = placement.areas[i]
      if (area === undefined) return
      const rect = areaRect(area, tracks, container, resolved)
      if (child.kind === 'panel') rects.set(child.id, rect)
      else if (child.kind === 'composition') walk(child, rect)
    })
  }
  walk(r.root, FULL_RECT)
  return rects
}

/**
 * Makes panels the same width, height or both by changing track weights in
 * the lowest composition that holds them all. A holder spanning several
 * tracks throws `spans-tracks`; panels nesting still keeps apart get
 * `sizes-not-equal`.
 */
export function equalSizes(
  r: Recipe,
  { panels, dimension }: { panels: string[]; dimension: Dimension | 'both' },
): { recipe: Recipe; warnings: ComposeWarning[] } {
  if (!Array.isArray(panels) || panels.length < 2) throw new RecipeError('bad-value', 'Equal sizes needs at least two panels')
  if (new Set(panels).size !== panels.length) throw new RecipeError('bad-value', 'a panel is listed twice')
  if (dimension !== 'width' && dimension !== 'height' && dimension !== 'both') throw new RecipeError('bad-value', "dimension is 'width', 'height' or 'both'")
  const paths = panels.map(id => {
    const found = findNode(r, id)
    if (found?.node.kind !== 'panel') throw new RecipeError('unknown-id', `no panel "${id}"`)
    return found.path
  })

  // The lowest common composition and each panel's holder (its child there).
  const first = paths[0]!
  let depth = 0
  while (depth < first.length - 1 && paths.every(p => p.length > depth + 1 && p[depth] === first[depth])) depth++
  const common = first.slice(0, depth)
  let comp: RecipeComposition = r.root
  for (const i of common) comp = comp.children[i] as RecipeComposition
  const holders = paths.map(p => p[depth]!)

  const placement = placeChildren(comp.layout, comp.children.length)
  let layout = comp.layout
  const dimensions: Dimension[] = dimension === 'both' ? ['width', 'height'] : [dimension]
  for (const dim of dimensions) {
    const key = dim === 'width' ? 'widths' : 'heights'
    const tracks = holders.map((h, k) => {
      const area = placement.areas[h]
      if (area === undefined) throw new RecipeError('bad-value', `panel "${panels[k]}" is not placed`)
      const [from, to] = dim === 'width' ? [area.l, area.r] : [area.t, area.b]
      if (from !== to) throw new RecipeError('spans-tracks', `panel "${panels[k]}" spans ${to - from + 1} ${dim === 'width' ? 'columns' : 'rows'}`)
      return from - 1
    })
    const weights = trackSizes(layout[key], dim === 'width' ? placement.ncol : placement.nrow)
    const target = weights[tracks[0]!]!
    if (tracks.every(t => weights[t] === target)) continue
    for (const t of tracks) weights[t] = target
    layout = { ...layout, [key]: weights }
  }
  const recipe = layout === comp.layout ? r : replaceAt(r, common, { ...comp, layout })

  const rects = panelRects(recipe)
  for (const id of panels) {
    if (!rects.has(id)) throw new RecipeError('bad-value', `panel "${id}" is not placed`)
  }
  const warnings: ComposeWarning[] = []
  for (const dim of dimensions) {
    const size = (id: string) => { const q = rects.get(id)!; return dim === 'width' ? q.x1 - q.x0 : q.y1 - q.y0 }
    const reference = size(panels[0]!)
    if (panels.some(id => Math.abs(size(id) - reference) > 1e-9)) {
      warnings.push({ code: 'sizes-not-equal', message: `Nesting keeps these panels' ${dim}s apart.`, panels: [...panels] })
    }
  }
  return { recipe, warnings }
}
