import { rename } from 'node:fs/promises'
import { resolve } from 'node:path'
import { FEATURES } from './features'

/** Per-invocation benchmark inputs and the success ledger, independent of previous runs. */
export function evidenceDir(id: string): string {
  return resolve(import.meta.dirname, '../bench/out', id)
}

export function missingWalkthroughs(covered: ReadonlyArray<{ id: string; bundle: string }>, includeReport = true): string[] {
  return FEATURES.flatMap(({ id, area }) => {
    if (!includeReport && id === 'benchmark-report') return []
    // Benchmarks run on Plotly 2 except the parity lanes, whose verdicts the report compares across both bundles.
    const bundles = area === 'benchmark' && id !== 'benchmark-parity' && id !== 'benchmark-picker-parity' ? ['plotly2'] : ['plotly2', 'plotly4']
    return bundles.filter(bundle => !covered.some(c => c.id === id && c.bundle === bundle)).map(bundle => `${id} on ${bundle}`)
  })
}

/** An isolated lane can pass without producing a report. A failed suite must keep the last published one. */
export async function publishReport(candidate: string, destination: string, passed: boolean): Promise<void> {
  if (!passed) return
  try {
    await rename(candidate, destination)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}
