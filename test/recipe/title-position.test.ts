// Editor usability, Task 13: a panel title's stored position. `titlePosition` is the title's left-bottom anchor,
// relative to that occurrence's plotting rectangle, x rightwards and y upwards (spec §4).
import { describe, expect, it } from 'vitest'
import * as api from '../../src/index'
import { composeRecipe } from '../../src/recipe/compose-recipe'
import { createRecipe } from '../../src/recipe/create'
import { setPanelTitle, setPanelTitlePosition } from '../../src/recipe/edits'
import { parseRecipe } from '../../src/recipe/parse'
import { replaceSource, swapNodes } from '../../src/recipe/structure'
import { findPanel } from '../../src/recipe/tree'
import type { Recipe } from '../../src/recipe/types'
import type { ComposeMeta, Figure, Layout } from '../../src/types'
import { deepFreeze } from '../helpers'

const two = () => deepFreeze(createRecipe(['a', 'b'], { design: 'AB\nC#' }))
/** The recipe with child 0 (`p2`) patched, for the parser. */
const withFirst = (r: Recipe, patch: Record<string, unknown>) => ({ ...r, root: { ...r.root, children: [{ ...r.root.children[0]!, ...patch }, ...r.root.children.slice(1)] } })

describe('a panel title position in the recipe', () => {
  it('parses a finite x and y and rejects anything else with its path', () => {
    const r = two()
    const good = withFirst(r, { titlePosition: { x: 0.5, y: 1.02 } })
    expect(parseRecipe(JSON.parse(JSON.stringify(good)))).toEqual(good)
    const bad = (titlePosition: unknown, path: string) =>
      expect(() => parseRecipe(withFirst(r, { titlePosition }))).toThrow(expect.objectContaining({ code: 'bad-value', path }))
    bad({ x: Number.NaN, y: 0 }, 'root.children[0].titlePosition.x')
    bad({ x: 0, y: Infinity }, 'root.children[0].titlePosition.y')
    bad({ x: 0 }, 'root.children[0].titlePosition.y')
    bad({ y: 0 }, 'root.children[0].titlePosition.x')
    bad({ x: '0', y: 0 }, 'root.children[0].titlePosition.x')
    bad({ x: 0, y: 0, xanchor: 'left' }, 'root.children[0].titlePosition.xanchor')
    bad([0, 0], 'root.children[0].titlePosition')
    bad(null, 'root.children[0].titlePosition')
  })

  it('setPanelTitlePosition stores a copy and clears to the recipe it started from', () => {
    const r = two()
    const at = { x: 0.25, y: 0.9 }
    const set = setPanelTitlePosition(r, 'p2', at)
    expect(findPanel(set, 'p2').titlePosition).toEqual({ x: 0.25, y: 0.9 })
    expect(findPanel(set, 'p2').titlePosition).not.toBe(at)
    expect(findPanel(set, 'p3')).toEqual(findPanel(r, 'p3'))
    expect(setPanelTitlePosition(set, 'p2', undefined)).toStrictEqual(r)
    expect(JSON.stringify(setPanelTitlePosition(set, 'p2', undefined))).toBe(JSON.stringify(r))
  })

  it('refuses an unknown panel, a spacer or a composition, and a bad position', () => {
    const r = two()
    expect(() => setPanelTitlePosition(r, 'p9', { x: 0, y: 0 })).toThrow(expect.objectContaining({ code: 'unknown-id' }))
    expect(() => setPanelTitlePosition(r, 'g1', { x: 0, y: 0 })).toThrow(expect.objectContaining({ code: 'unknown-id' }))
    expect(() => setPanelTitlePosition(r, 'p2', { x: 0, y: Number.NaN })).toThrow(expect.objectContaining({ code: 'bad-value', path: 'titlePosition.y' }))
    expect(() => setPanelTitlePosition(r, 'p2', { x: 0, y: 0, extra: 1 } as never)).toThrow(expect.objectContaining({ code: 'bad-value', path: 'titlePosition.extra' }))
  })

  it('an old recipe without a title position reads and writes exactly as before', () => {
    const old = JSON.stringify(two())
    expect(JSON.stringify(parseRecipe(JSON.parse(old)))).toBe(old)
    expect(old).not.toContain('titlePosition')
  })

  it('survives a source replacement, beside the title text and font', () => {
    let r: Recipe = setPanelTitlePosition(two(), 'p2', { x: 0.1, y: 0.95 })
    r = setPanelTitle(r, 'p2', 'Moved')
    const replaced = replaceSource(r, 'p2', 'b')
    expect(findPanel(replaced, 'p2')).toEqual({ kind: 'panel', id: 'p2', source: 'b', title: 'Moved', titlePosition: { x: 0.1, y: 0.95 } })
  })

  it('stays while the title is hidden and is there when it is shown again', () => {
    let r: Recipe = setPanelTitlePosition(two(), 'p2', { x: 0.6, y: 1.05 })
    r = setPanelTitle(r, 'p2', null)
    expect(findPanel(r, 'p2').titlePosition).toEqual({ x: 0.6, y: 1.05 })
    r = setPanelTitle(r, 'p2', undefined)
    expect(findPanel(r, 'p2')).toEqual({ kind: 'panel', id: 'p2', source: 'a', titlePosition: { x: 0.6, y: 1.05 } })
  })

  it('is in the public API', () => {
    expect(api.setPanelTitlePosition).toBeTypeOf('function')
    expect(api.setPanelTitlePosition).toBe(setPanelTitlePosition)
  })
})

// Task 14: compose draws a stored title at its anchor, converted with the plotting rectangle and kept inside the cell.
const titledSources = (): Record<string, Figure> => deepFreeze({
  a: { data: [{ type: 'scatter', x: [1, 2], y: [1, 2] }], layout: { title: { text: 'Big', font: { size: 22, color: '#a00' } } } },
  b: { data: [{ type: 'bar', x: ['u', 'v'], y: [2, 1] }], layout: { title: { text: 'Plain' } } },
  // Two listed traces: a legend strip of its own, so the cell is wider than the plotting area.
  c: { data: [{ type: 'scatter', name: 'n1', x: [1, 2], y: [1, 2] }, { type: 'scatter', name: 'n2', x: [1, 2], y: [2, 1] }], layout: { title: { text: 'Strip' } } },
})
const size = { width: 960, height: 640 }
const metaOf = (layout: Layout) => (layout.meta as { compose: ComposeMeta }).compose
const panelOf = (layout: Layout, id: string) => metaOf(layout).panels.find(p => p.id === id)!
/** The drawn title annotation of panel `id`, if any. */
const titleOf = (layout: Layout, id: string) => {
  const i = metaOf(layout).annotations.findIndex(o => o.kind === 'panel-title' && o.panel === id)
  return i < 0 ? undefined : (layout.annotations as Layout[])[i]!
}
/** Where the drawn anchor sits relative to the plotting rectangle, as the recipe stores it. */
const relative = (layout: Layout, id: string) => {
  const t = titleOf(layout, id)!, { rect } = panelOf(layout, id)
  return { x: ((t.x as number) - rect.x0) / (rect.x1 - rect.x0), y: ((t.y as number) - rect.y0) / (rect.y1 - rect.y0) }
}
const near = (actual: { x: number; y: number }, expected: { x: number; y: number }) =>
  expect(actual).toEqual({ x: expect.closeTo(expected.x, 9), y: expect.closeTo(expected.y, 9) })

describe('composing a moved panel title', () => {
  it('draws the anchor at .5, 1 (the top edge, halfway) with the source title font and the corner title anchors', () => {
    const out = composeRecipe(setPanelTitlePosition(createRecipe(['a', 'b']), 'p2', { x: 0.5, y: 1 }), titledSources(), size)
    const { rect } = panelOf(out.layout, 'p2')
    expect(titleOf(out.layout, 'p2')).toEqual({
      text: 'Big', x: expect.closeTo(rect.x0 + 0.5 * (rect.x1 - rect.x0), 9), y: expect.closeTo(rect.y1, 9),
      xref: 'paper', yref: 'paper', xanchor: 'left', yanchor: 'bottom', showarrow: false, font: { size: 22, color: '#a00' },
    })
    // The other panel's title keeps its corner.
    const other = panelOf(out.layout, 'p3').rect
    expect(titleOf(out.layout, 'p3')).toMatchObject({ x: other.x0, y: other.y1, xanchor: 'left', yanchor: 'bottom' })
  })

  it('keeps an anchor outside the cell at the cell edge, without rewriting the recipe', () => {
    const r = setPanelTitlePosition(createRecipe(['a', 'b']), 'p2', { x: 5, y: -3 })
    const out = composeRecipe(r, titledSources(), size)
    const { cell } = panelOf(out.layout, 'p2')
    expect(titleOf(out.layout, 'p2')).toMatchObject({ x: expect.closeTo(cell.x1, 9), y: expect.closeTo(cell.y0, 9) })
    expect(findPanel(r, 'p2').titlePosition).toEqual({ x: 5, y: -3 })
  })

  it('may sit over its guide strip, inside the cell but right of the plotting area', () => {
    const out = composeRecipe(setPanelTitlePosition(createRecipe(['c', 'b']), 'p2', { x: 1.05, y: 0.5 }), titledSources(), size)
    const { rect, cell } = panelOf(out.layout, 'p2')
    expect(cell.x1 - rect.x1, 'the legend strip').toBeGreaterThan(0.05 * (rect.x1 - rect.x0))
    near(relative(out.layout, 'p2'), { x: 1.05, y: 0.5 })
  })

  it('follows its panel through a swap', () => {
    const r = setPanelTitlePosition(createRecipe(['a', 'b', 'c']), 'p2', { x: 0.2, y: 0.8 })
    const out = composeRecipe(swapNodes(r, 'p2', 'p4'), titledSources(), size)
    near(relative(out.layout, 'p2'), { x: 0.2, y: 0.8 })
    expect(titleOf(out.layout, 'p2')!.text).toBe('Big')
  })

  it('is placed again, from the same recipe, at another output size', () => {
    const r = setPanelTitlePosition(setPanelTitlePosition(createRecipe(['a', 'b']), 'p2', { x: 0.3, y: 0.6 }), 'p3', { x: -2, y: 9 })
    for (const at of [size, { width: 600, height: 900 }]) {
      const out = composeRecipe(r, titledSources(), at)
      near(relative(out.layout, 'p2'), { x: 0.3, y: 0.6 })
      const { cell } = panelOf(out.layout, 'p3')
      expect(titleOf(out.layout, 'p3')).toMatchObject({ x: expect.closeTo(cell.x0, 9), y: expect.closeTo(cell.y1, 9) })
    }
  })

  it('a hidden title draws nothing, and new text or a new source keeps the place', () => {
    const r = setPanelTitlePosition(createRecipe(['a', 'b']), 'p2', { x: 0.4, y: 0.7 })
    expect(titleOf(composeRecipe(setPanelTitle(r, 'p2', null), titledSources(), size).layout, 'p2')).toBeUndefined()
    const renamed = composeRecipe(setPanelTitle(r, 'p2', 'Renamed'), titledSources(), size).layout
    expect(titleOf(renamed, 'p2')!.text).toBe('Renamed')
    near(relative(renamed, 'p2'), { x: 0.4, y: 0.7 })
    const replaced = composeRecipe(replaceSource(r, 'p2', 'b'), titledSources(), size).layout
    expect(titleOf(replaced, 'p2')!.text).toBe('Plain')
    near(relative(replaced, 'p2'), { x: 0.4, y: 0.7 })
  })

  it('keeps the title room above the top row as it was', () => {
    const base = composeRecipe(createRecipe(['a', 'b']), titledSources(), size).layout
    const moved = composeRecipe(setPanelTitlePosition(createRecipe(['a', 'b']), 'p2', { x: 0.5, y: 0.5 }), titledSources(), size).layout
    expect(moved.margin).toEqual(base.margin)
    expect(panelOf(moved, 'p2').rect).toEqual(panelOf(base, 'p2').rect)
  })
})
