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
// The fastest of 30 runs: the suite's parallel workers can slow any run, so a median measures their load (it failed
// at 2.0-3.1 ms while compose alone took about 0.5 ms); a real regression, such as copying the data, slows every run.
it.each(['plain', 'typed'])('composes nine panels of 100k points with %s y arrays in at most 2 ms (fastest of 30 runs)', kind => {
  const sources: SourceMap = Object.fromEntries(Array.from({ length: 9 }, (_, panel) => {
    const x = Array.from({ length: 100_000 }, (_, i) => i + panel)
    const y = kind === 'plain' ? x.map(Math.sin) : Float64Array.from(x, Math.sin)
    return [`s${panel}`, { data: [{ type: 'scattergl', x, y }] }]
  }))
  const recipe = createRecipe(Object.keys(sources))
  for (let i = 0; i < 5; i++) composeRecipe(recipe, sources)
  const times = Array.from({ length: 30 }, () => { const t = performance.now(); composeRecipe(recipe, sources); return performance.now() - t })
  expect(Math.min(...times)).toBeLessThanOrEqual(2)
  // That compose never copies the data is checked in no-copy.test.ts, which mutation runs include.
})
// The same nine panels collecting their axes (final review): the autorange proofs compare the panels' traces, which
// must not cost a serialisation of all their data on every compose (the editor re-composes on every gesture).
it('composes the same nine panels collecting axes in at most 10 ms (fastest of 30 runs)', () => {
  const sources: SourceMap = Object.fromEntries(Array.from({ length: 9 }, (_, panel) => {
    const x = Array.from({ length: 100_000 }, (_, i) => i + panel)
    return [`s${panel}`, { data: [{ type: 'scattergl', x, y: Float64Array.from(x, Math.sin) }] }]
  }))
  const recipe = createRecipe(Object.keys(sources), { axes: 'collect' })
  for (let i = 0; i < 3; i++) composeRecipe(recipe, sources)
  const times = Array.from({ length: 30 }, () => { const t = performance.now(); composeRecipe(recipe, sources); return performance.now() - t })
  expect(Math.min(...times)).toBeLessThanOrEqual(10)
})
// Time series with a shared history (maintainer review): nine equal-length arrays that differ only at their last sample
// must not cost a full comparison of every pair.
it('composes nine collecting panels whose 100k-sample series differ only at the end in at most 10 ms (fastest of 30 runs)', () => {
  const history = Array.from({ length: 100_000 }, (_, i) => Math.sin(i / 100))
  const sources: SourceMap = Object.fromEntries(Array.from({ length: 9 }, (_, panel) => {
    const y = [...history]
    y[y.length - 1] = panel
    return [`s${panel}`, { data: [{ type: 'scattergl', x: Array.from({ length: 100_000 }, (_, i) => i), y }] }]
  }))
  const recipe = createRecipe(Object.keys(sources), { axes: 'collect' })
  for (let i = 0; i < 3; i++) composeRecipe(recipe, sources)
  const times = Array.from({ length: 30 }, () => { const t = performance.now(); composeRecipe(recipe, sources); return performance.now() - t })
  expect(Math.min(...times)).toBeLessThanOrEqual(10)
})
it('exports every operation, the meta types and the constants', async () => {
  const api = await import('../../src/index')
  for (const name of ['toRecipe', 'addPanel', 'removePanel', 'replaceSource', 'setTrackSizes', 'setPanelTitle', 'setAxisTitle', 'addNote', 'updateNote', 'removeNote',
    'setSourceAnnotation', 'setFigureText', 'setAxisRange', 'copyRange', 'setTraceVisibility', 'setShapeVisibility', 'setSliceVisibility',
    'setFigureSize', 'unlinkAxes', 'setMergeLegends', 'setAxisCollection', 'setAxisStyle', 'RECIPE_FORMAT', 'AXIS_STYLE_KEYS', 'TEXT_STYLE_KEYS', 'LINE_STYLE_KEYS'])
    expect(api).toHaveProperty(name)
  for (const internal of ['composeTree', 'applyLinks', 'applyOverrides']) expect(api).not.toHaveProperty(internal)
})

it('M2 ruling: exports the read helpers findPanel and allPanels that hosts and the editor tests use', async () => {
  const api = await import('../../src/index')
  for (const name of ['findPanel', 'allPanels']) expect(api).toHaveProperty(name)
})
