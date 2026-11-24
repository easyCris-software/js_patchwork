import { expect, it } from 'vitest'
import { createRecipe } from '../../src/recipe/create'
import { equalSizes } from '../../src/recipe/sizes'
import { setTrackSizes } from '../../src/recipe/structure'
import { deepFreeze } from '../helpers'
import { recipeOf, tCol, tDesign, tRow } from './fixtures'

it("sets the holders' tracks to the first panel's weight", () => {
  const r = setTrackSizes(createRecipe(['a', 'b', 'c']), 'g1', { widths: [2, 1, 1] })
  const out = equalSizes(r, { panels: ['p2', 'p3', 'p4'], dimension: 'width' })
  expect(out.recipe.root.layout.widths).toEqual([2, 2, 2]); expect(out.warnings).toEqual([])
})
it('expands default weights to the full track count first', () => {
  const r = setTrackSizes(createRecipe(['a', 'b', 'c', 'd']), 'g1', { heights: [3] })     // 2×2, heights recycle to [3, 3]
  expect(equalSizes(r, { panels: ['p2', 'p4'], dimension: 'both' }).recipe.root.layout).toEqual({ heights: [3, 3], widths: [1, 1] })
})
it('works through the lowest common group and warns when nesting keeps sizes apart', () => {
  const r = recipeOf(tRow('p2', tCol('p3', 'p4')))        // root g1, column g5
  const out = equalSizes(r, { panels: ['p2', 'p3'], dimension: 'height' })
  expect(out.warnings).toContainEqual(expect.objectContaining({ code: 'sizes-not-equal', panels: ['p2', 'p3'] }))
  expect(equalSizes(r, { panels: ['p2', 'p3'], dimension: 'width' }).warnings).toEqual([])
})
it('refuses a holder spanning several tracks, one panel, or unknown ids', () => {
  const span = recipeOf(tDesign('AA\nBC', 'p2', 'p3', 'p4'))
  expect(() => equalSizes(span, { panels: ['p2', 'p3'], dimension: 'width' })).toThrow(expect.objectContaining({ code: 'spans-tracks' }))
  expect(() => equalSizes(span, { panels: ['p3'], dimension: 'width' })).toThrow(expect.objectContaining({ code: 'bad-value' }))
  expect(() => equalSizes(span, { panels: ['p3', 'p9'], dimension: 'width' })).toThrow(expect.objectContaining({ code: 'unknown-id' }))
})

it('leaves the input untouched and refuses duplicates or a bad dimension', () => {
  const r = deepFreeze(createRecipe(['a', 'b']))
  expect(equalSizes(r, { panels: ['p2', 'p3'], dimension: 'width' }).recipe.root.layout).toEqual({ widths: [1, 1] })
  expect(() => equalSizes(r, { panels: ['p2', 'p2'], dimension: 'width' })).toThrow(expect.objectContaining({ code: 'bad-value' }))
  expect(() => equalSizes(r, { panels: ['p2', 'p3'], dimension: 'depth' as any })).toThrow(expect.objectContaining({ code: 'bad-value' }))
})

it('M6 fix: after evening both dimensions of a flowing grid, a fifth panel is refused as grid-full instead of breaking compose', async () => {
  const { addPanel } = await import('../../src/recipe/structure')
  const out = equalSizes(createRecipe(['a', 'a', 'a', 'a']), { panels: ['p2', 'p3', 'p4', 'p5'], dimension: 'both' }).recipe
  expect(out.root.layout).toEqual({ widths: [1, 1], heights: [1, 1] }) // spec: expanded to the full track count
  expect(() => addPanel(out, 'a')).toThrow(expect.objectContaining({ code: 'grid-full' }))
})
