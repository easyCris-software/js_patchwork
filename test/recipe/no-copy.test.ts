// The data arrays a recipe composes are the sources' own: compose never copies them. Kept apart from the timing test
// in perf.test.ts, which mutation runs leave out (v0.3 M3 gate, reviewer B), so mutants that copy data are caught.
import { expect, it } from 'vitest'
import { composeRecipe } from '../../src/recipe/compose-recipe'
import { createRecipe } from '../../src/recipe/create'
import type { SourceMap } from '../../src/recipe/types'

it('composes each source data array by reference, never a copy', () => {
  const sources: SourceMap = Object.fromEntries(Array.from({ length: 9 }, (_, panel) => {
    const x = Array.from({ length: 1000 }, (_, i) => i + panel)
    return [`s${panel}`, { data: [{ type: 'scattergl', x, y: Float64Array.from(x, Math.sin), marker: { color: x } }] }]
  }))
  const out = composeRecipe(createRecipe(Object.keys(sources)), sources)
  for (const [i, source] of Object.values(sources).entries()) {
    const trace = (source as { data: Array<Record<string, unknown>> }).data[0]!
    expect(out.data[i]!.x).toBe(trace.x)
    expect(out.data[i]!.y).toBe(trace.y)
    expect((out.data[i]!.marker as Record<string, unknown>).color).toBe((trace.marker as Record<string, unknown>).color)
  }
})
