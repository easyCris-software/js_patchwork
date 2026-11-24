import { readFile } from 'node:fs/promises'
import { expect, it } from 'vitest'
import { FEATURES } from './features'
import { COVERED } from './harness'

// Runs last (files run in name order). Reads only this invocation's ledger: global setup empties it first.
it('has a passing walkthrough for every registered feature on both Plotly versions', async () => {
  const covered = JSON.parse(await readFile(COVERED, 'utf8')) as Array<{ id: string; bundle: string }>
  for (const { id, area } of FEATURES) {
    const bundles = area === 'benchmark' ? ['plotly2'] : ['plotly2', 'plotly4']
    for (const bundle of bundles) expect(covered, `${id} on ${bundle}`).toContainEqual({ id, bundle })
  }
})

it('registers 19 compose, 34 editor and 3 benchmark features, each once', () => {
  const ids = FEATURES.map(f => f.id)
  expect(new Set(ids).size).toBe(ids.length)
  expect(['compose', 'editor', 'benchmark'].map(area => FEATURES.filter(f => f.area === area).length)).toEqual([19, 34, 3])
})
