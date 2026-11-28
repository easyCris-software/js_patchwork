import { readFile } from 'node:fs/promises'
import { expect, it } from 'vitest'
import { FEATURES } from './features'
import { COVERED } from './harness'
import { missingWalkthroughs } from './evidence'

// Runs last (files run in name order). Reads only this invocation's ledger: global setup empties it first.
it('has a passing walkthrough for every registered feature on both Plotly versions', async () => {
  const covered = JSON.parse(await readFile(COVERED, 'utf8')) as Array<{ id: string; bundle: string }>
  expect(missingWalkthroughs(covered)).toEqual([])
})

it('registers 24 compose, 84 editor, 1 workflow and 3 benchmark features, each once', () => {
  const ids = FEATURES.map(f => f.id)
  expect(new Set(ids).size).toBe(ids.length)
  expect(['compose', 'editor', 'workflow', 'benchmark'].map(area => FEATURES.filter(f => f.area === area).length)).toEqual([24, 84, 1, 3])
})
