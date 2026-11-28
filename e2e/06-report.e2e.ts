import { readFile, writeFile } from 'node:fs/promises'
import { cpus, release, totalmem } from 'node:os'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { checkExpectations, type ParityRow } from '../bench/compare'
import { PICKER_CASES } from '../bench/picker-cases'
import { perfProblems, type PerfFile } from '../bench/data'
import { renderReport } from '../bench/report'
import { BENCH_OUT as OUT, COVERED, feature, headed, useHarness } from './harness'
import { missingWalkthroughs } from './evidence'

useHarness()


it('benchmark-report: writes the R vs js-patchwork report from this run', () =>
  feature('benchmark-report', 'plotly2', 'compose', async page => {
    expect(missingWalkthroughs(JSON.parse(await readFile(COVERED, 'utf8')), false)).toEqual([])
    const read = async <T>(file: string) => JSON.parse(await readFile(resolve(OUT, file), 'utf8')) as T
    const parity = await read<ParityRow[]>('parity.json')
    const parity4 = await read<ParityRow[]>('plotly4/parity.json')
    const verdicts = (rows: ParityRow[]) => rows.map(row => [row.id, row.verdict, row.upstreamGuide?.verdict])
    expect(checkExpectations(parity)).toEqual([])
    expect(checkExpectations(parity4)).toEqual([])
    expect(verdicts(parity4)).toEqual(verdicts(parity))
    // The picker lane's fresh, passing evidence from both bundles (Task 14); a missing or failed one stops the report.
    const picker = await read<ParityRow[]>('picker-parity.json')
    const picker4 = await read<ParityRow[]>('plotly4/picker-parity.json')
    for (const rows of [picker, picker4]) {
      expect(rows.map(row => row.id)).toEqual(PICKER_CASES.map(c => c.id))
      expect(checkExpectations(rows)).toEqual([])
    }
    expect(verdicts(picker4)).toEqual(verdicts(picker))
    const rPerf = await read<PerfFile>('r-perf.json'), jsPerf = await read<PerfFile>('js-perf.json')
    expect([...perfProblems(rPerf), ...perfProblems(jsPerf)]).toEqual([])
    const environment = {
      date: new Date().toISOString().slice(0, 10),
      os: `${process.platform} ${release()}`,
      cpu: `${cpus()[0]?.model.trim() ?? 'unknown'} (${cpus().length} threads)`,
      memory: `${Math.round(totalmem() / 1024 ** 3)} GiB`,
      'browser mode': headed ? 'headed (walkthroughs with slowMo 100 ms; timed trials without video or slowMo)' : 'headless',
    }
    const md = renderReport({ parity, picker, rPerf, jsPerf, environment })
    // The suite reporter publishes this run’s candidate only if every gate passes.

    expect(md.match(/^\| (arithmetic|collect|layout) \|/gm)).toHaveLength(41)
    expect(md.match(/^\| picker \|/gm)).toHaveLength(PICKER_CASES.length)
    for (const dataset of ['mtcars-3', 'dense-9']) expect(md).toContain(`| ${dataset} | inputToSvgMs |`)
    // Show the report in the recorded walkthrough.
    await page.evaluate(md => {
      const pre = document.createElement('pre')
      pre.style.cssText = 'position: fixed; inset: 0; margin: 0; padding: 12px; overflow: auto; background: #fff; font: 12px/1.4 ui-monospace, monospace; white-space: pre-wrap'
      pre.textContent = md
      document.body.append(pre)
    }, md)
    await writeFile(resolve(OUT, 'report.md'), md)
  }))
