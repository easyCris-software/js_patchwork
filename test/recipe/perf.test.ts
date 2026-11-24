import { expect, it } from 'vitest'
import { composeRecipe } from '../../src/recipe/compose-recipe'
import { createRecipe } from '../../src/recipe/create'
import type { SourceMap } from '../../src/recipe/types'

// test/recipe/perf.test.ts
it('exports the recipe API from the package entry', async () => {
  const api = await import('../../src/index')
  for (const name of ['composeRecipe', 'createRecipe', 'parseRecipe', 'swapNodes', 'equalSizes', 'matchAppearance', 'linkAxes', 'checkAxisCompatibility', 'RecipeError'])
    expect(api).toHaveProperty(name)
})
it('composes nine panels of 100k points in at most 2 ms (median of 30 runs)', () => {
  const sources: SourceMap = Object.fromEntries(Array.from({ length: 9 }, (_, panel) => {
    const x = Array.from({ length: 100_000 }, (_, i) => i + panel)
    return [`s${panel}`, { data: [{ type: 'scattergl', x, y: Float64Array.from(x, Math.sin) }] }]
  }))
  const recipe = createRecipe(Object.keys(sources))
  for (let i = 0; i < 5; i++) composeRecipe(recipe, sources)
  const times = Array.from({ length: 30 }, () => { const t = performance.now(); composeRecipe(recipe, sources); return performance.now() - t })
  expect(times.sort((a, b) => a - b)[15]).toBeLessThanOrEqual(2)
  const out = composeRecipe(recipe, sources)
  for (const [i, source] of Object.values(sources).entries()) {
    expect(out.data[i]!.x).toBe((source as any).data[0]!.x)
    expect(out.data[i]!.y).toBe((source as any).data[0]!.y)
  }
})
it('exports every operation, the meta types and the constants', async () => {
  const api = await import('../../src/index')
  for (const name of ['toRecipe', 'addPanel', 'removePanel', 'replaceSource', 'setTrackSizes', 'setPanelTitle', 'setAxisTitle', 'addNote', 'updateNote', 'removeNote',
    'setSourceAnnotation', 'setFigureText', 'setAxisRange', 'copyRange', 'setTraceVisibility', 'setShapeVisibility', 'setSliceVisibility',
    'setFigureSize', 'unlinkAxes', 'setAxisStyle', 'RECIPE_FORMAT', 'AXIS_STYLE_KEYS', 'TEXT_STYLE_KEYS', 'LINE_STYLE_KEYS'])
    expect(api).toHaveProperty(name)
  for (const internal of ['composeTree', 'applyLinks', 'applyOverrides']) expect(api).not.toHaveProperty(internal)
})

it('M2 ruling: exports the read helpers findPanel and allPanels that hosts and the editor tests use', async () => {
  const api = await import('../../src/index')
  for (const name of ['findPanel', 'allPanels']) expect(api).toHaveProperty(name)
})
