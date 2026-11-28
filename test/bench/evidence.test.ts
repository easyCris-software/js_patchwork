import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished } from 'vitest'
import { missingWalkthroughs, publishReport } from '../../e2e/evidence'
import { FEATURES } from '../../e2e/features'

it('requires both bundles for every editor and the producing benchmark lanes', () => {
  const both = (id: string) => id === 'benchmark-parity' || id === 'benchmark-picker-parity'
  const covered = FEATURES.flatMap(({ id, area }) => (area === 'benchmark' && !both(id) ? ['plotly2'] : ['plotly2','plotly4']).map(bundle => ({ id, bundle })))
  expect(missingWalkthroughs(covered)).toEqual([])
  const missing = covered.filter(c => c.id !== 'benchmark-parity' && !(c.id === 'editor-export' && c.bundle === 'plotly4'))
  expect(missingWalkthroughs(missing)).toEqual(['editor-export on plotly4', 'benchmark-parity on plotly2', 'benchmark-parity on plotly4'])
  // The picker lane's evidence must come from both bundles too (layout picker, Task 14).
  expect(missingWalkthroughs(covered.filter(c => !(c.id === 'benchmark-picker-parity' && c.bundle === 'plotly4')))).toEqual(['benchmark-picker-parity on plotly4'])
})

it('only promotes a successful current run candidate, preserving the previous report on failure', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'jsp-report-'))
  onTestFinished(() => rm(dir, { recursive: true, force: true }))
  const previous = join(dir, 'published.md'), candidate = join(dir, 'current', 'candidate.md')
  await mkdir(join(dir, 'current'))
  await writeFile(previous, 'last good report')
  await publishReport(candidate, previous, true)
  expect(await readFile(previous, 'utf8')).toBe('last good report')
  await writeFile(candidate, 'candidate')
  await publishReport(candidate, previous, false)
  expect(await readFile(previous, 'utf8')).toBe('last good report')
  await publishReport(candidate, previous, true)
  expect(await readFile(previous, 'utf8')).toBe('candidate')
})
