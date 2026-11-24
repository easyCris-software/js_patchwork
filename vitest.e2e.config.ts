import { randomUUID } from 'node:crypto'
import { basename, resolve } from 'node:path'
import { evidenceDir, publishReport } from './e2e/evidence'
import { defineConfig } from 'vitest/config'
import { BaseSequencer, type TestSpecification } from 'vitest/node'

/** Runs e2e files in name order, so 99-coverage runs last. */
class NameOrder extends BaseSequencer {
  override async sort(files: TestSpecification[]) {
    return [...files].sort((a, b) => basename(a.moduleId).localeCompare(basename(b.moduleId)))
  }
}

const runId = randomUUID()
export default defineConfig({
  test: {
    include: ['e2e/**/*.e2e.ts'],
    fileParallelism: false,
    sequence: { sequencer: NameOrder },
    env: { PATCHWORK_E2E_RUN: runId },
    globalSetup: ['e2e/global-setup.ts'],
    reporters: ['default', {
      async onTestRunEnd(_modules, errors, reason) {
        await publishReport(resolve(evidenceDir(runId), 'report.md'), resolve(import.meta.dirname, 'docs/benchmarks/v0.2-r-vs-js-patchwork.md'), reason === 'passed' && !errors.length)
      },
    }],
    testTimeout: 600_000,
    hookTimeout: 120_000,
  },
})
