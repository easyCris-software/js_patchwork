import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

/**
 * Empties the coverage ledger (harness.ts `COVERED`) once per invocation, so the coverage test reads only
 * this run. Kept free of test-runner imports: global setup runs outside the test workers.
 */
export default async function setup() {
  const artifacts = resolve(import.meta.dirname, 'artifacts')
  await mkdir(artifacts, { recursive: true })
  await writeFile(resolve(artifacts, 'covered.json'), '[]')
}
