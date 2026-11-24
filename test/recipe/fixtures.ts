import { createRecipe } from '../../src/recipe/create'
import type { AxisLinkMember, Note, Recipe, RecipeComposition, RecipeNode, RecipePanel, SourceMap } from '../../src/recipe/types'
import type { Figure, Layout, LayoutSpec } from '../../src/types'
import { deepFreeze } from '../helpers'

/** Source A: one scatter titled "Treatment response". */
export const treatment = (): Figure => ({
  data: [{ type: 'scatter', name: 'T1', uid: 'u-t1', x: [1, 2, 3], y: [2, 4, 3] }],
  layout: { title: { text: 'Treatment response' } },
})

/** Source B: bars plus a line on a secondary y axis overlaying y. */
export const dose = (): Figure => ({
  data: [
    { type: 'bar', name: 'D1', x: ['lo', 'mid', 'hi'], y: [1, 3, 2], marker: { color: '#1f77b4' } },
    { type: 'scatter', mode: 'lines', name: 'D2', x: ['lo', 'mid', 'hi'], y: [10, 30, 20], yaxis: 'y2' },
  ],
  layout: { yaxis2: { overlaying: 'y', side: 'right' } },
})

/** Source C: two line traces. */
export const lines = (): Figure => ({
  data: [
    { type: 'scatter', mode: 'lines', name: 'L1', x: [1, 2, 3], y: [1, 2, 3] },
    { type: 'scatter', mode: 'lines', name: 'L2', x: [1, 2, 3], y: [3, 2, 1] },
  ],
})

/** The three acceptance sources, deep-frozen so any write into them fails. */
export const sources = (): SourceMap => deepFreeze({ a: treatment(), b: dose(), c: lines() })

// ---- Tree helpers for Tasks 3–12 ----

type Item = string | RecipePanel | TreeSpec
interface TreeSpec { tree: true; layout: LayoutSpec; items: Item[] }
const spec = (layout: LayoutSpec, items: Item[]): TreeSpec => ({ tree: true, layout, items })
/** Children side by side. */
export const tRow = (...items: Item[]) => spec({ nrow: 1 }, items)
/** Children stacked. */
export const tCol = (...items: Item[]) => spec({ ncol: 1 }, items)
/** Children placed by a design string. */
export const tDesign = (design: string, ...items: Item[]) => spec({ design }, items)

/**
 * A recipe from a tree spec. The root is `g1`; `'p…'` items are panels with
 * source `'a'`, `'s…'` items spacers. Nested compositions are numbered depth
 * first after the largest id number among the items and their notes, and
 * `nextId` is one more than the largest number used.
 */
export function recipeOf(tree: TreeSpec): Recipe {
  let max = 1
  const see = (id: string) => { max = Math.max(max, Number(id.slice(1))) }
  const scan = (item: Item) => {
    if (typeof item === 'string') see(item)
    else if ('tree' in item) item.items.forEach(scan)
    else { see(item.id); item.notes?.forEach(n => see(n.id)) }
  }
  tree.items.forEach(scan)
  let next = max + 1
  const build = (item: Item): RecipeNode => {
    if (typeof item === 'string') return item[0] === 's' ? { kind: 'spacer', id: item } : { kind: 'panel', id: item, source: 'a' }
    if ('tree' in item) return { kind: 'composition', id: `g${next++}`, layout: { ...item.layout }, children: item.items.map(build) }
    return item
  }
  const root: RecipeComposition = { kind: 'composition', id: 'g1', layout: { ...tree.layout }, children: tree.items.map(build) }
  return { format: 'js-patchwork.recipe', version: 1, nextId: next, root }
}

/** The root's child ids and kinds. */
export const ids = (r: Recipe) => r.root.children.map(c => c.id)
export const kinds = (r: Recipe) => r.root.children.map(c => c.kind)
/** A link member with revision 'a' and linear facts. */
export const m = (panel: string, axis = 'x'): AxisLinkMember => ({ panel, axis, revision: 'a', facts: { type: 'linear' } })
export const note = (id: string): Note => ({ id, text: 'Text', x: 0.5, y: 0.5 })
export const catFig = (): Figure => ({ data: [{ type: 'bar', x: ['a'], y: [1] }] })
export const annotationTexts = (layout: Layout): unknown[] => ((layout.annotations as Array<{ text?: unknown }> | undefined) ?? []).map(a => a.text)
/** Two sources with one identical black bar trace, `Ctl`. */
export const collectedBarsSources = (): SourceMap => {
  const bar: Figure = { data: [{ type: 'bar', name: 'Ctl', x: ['a'], y: [1], marker: { color: '#000' } }] }
  return deepFreeze({ k: bar, m: bar })
}
export const collectedBarsRecipe = (): Recipe => createRecipe(['k', 'm'], { guides: 'collect' })
