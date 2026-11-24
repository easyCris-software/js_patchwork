import { expect, it } from 'vitest'
import { CASES } from '../../bench/cases'
import { checkExpectations, type ParityRow } from '../../bench/compare'
import type { PerfFile } from '../../bench/data'
import { renderReport } from '../../bench/report'

/** 41 parity rows equal to their declarations, and two perf files: 20 ms JS / 40 ms R for mtcars-3, dense output kinds that differ. */
function sampleInput() {
  const parity: ParityRow[] = CASES.map(c => ({
    id: c.id, group: c.group, mirrors: c.mirrors, required: c.required, expected: c.expected, verdict: c.expected,
    notes: c.expected === 'partial' ? [`${c.required[0]!.replace('p*.', 'p1.')}: R 1 vs JS 0`] : [], ...(c.reason && { reason: c.reason }),
  }))
  const rPerf: PerfFile = {
    engine: 'r', versions: { R: 'R version 4.6.0', patchwork: '1.3.2' },
    rows: [
      { dataset: 'mtcars-3', inputToSvgMs: 40, outputKind: 'vector', diagnostics: { patchworkGrobMs: 30, rHeapHighWaterMiB: 100 } },
      { dataset: 'dense-9', inputToSvgMs: 8000, outputKind: 'vector', diagnostics: { patchworkGrobMs: 900, rHeapHighWaterMiB: 400 } },
    ],
  }
  const jsPerf: PerfFile = {
    engine: 'js', versions: { plotly: '2.35.2', chromium: '143' },
    rows: [
      { dataset: 'mtcars-3', inputToSvgMs: 20, outputKind: 'vector', diagnostics: { composeRecipeMs: 0.4, firstAfterplotMs: 10, jsHeapAfterRenderMiB: 30, jsHeapAfterExportMiB: 28 } },
      { dataset: 'dense-9', inputToSvgMs: 700, outputKind: 'mixed', diagnostics: { composeRecipeMs: 0.4, firstAfterplotMs: 300, jsHeapAfterRenderMiB: 110, jsHeapAfterExportMiB: 180 } },
    ],
  }
  return { parity, rPerf, jsPerf, environment: { os: 'Windows 11', node: 'v22.20.0' } }
}

/** The rows of every Markdown table in the Performance section, keyed by lower-case header; the JS/R column is `ratio`. */
function performanceRows(md: string): Array<Record<string, string>> {
  const section = md.slice(md.indexOf('## Performance'), md.indexOf('\n## ', md.indexOf('## Performance') + 3))
  const rows: Array<Record<string, string>> = []
  let header: string[] | undefined
  for (const line of section.split('\n')) {
    if (!line.startsWith('|')) { header = undefined; continue }
    const cells = line.slice(1, -1).split('|').map(c => c.trim())
    if (!header) { header = cells.map(h => (h.toLowerCase() === 'js/r' ? 'ratio' : h.toLowerCase())); continue }
    if (cells.every(c => /^:?-+:?$/.test(c))) continue
    rows.push(Object.fromEntries(header.map((h, i) => [h, cells[i] ?? ''])))
  }
  return rows
}

it('writes every section with one row per case', () => {
  const md = renderReport(sampleInput())
  for (const heading of ['## Summary', '## Parity by case', '## Performance', '## Usability', '## Environment', '## Caveats'])
    expect(md).toContain(heading)
  expect(md.match(/^\| (arithmetic|collect|layout) \|/gm)).toHaveLength(41)
  const rows = performanceRows(md)
  expect(rows.find(r => r.dataset === 'mtcars-3' && r.measure === 'inputToSvgMs')?.ratio).toBe('0.50')
  expect(rows.filter(r => r.ratio && r.ratio !== '—')).toHaveLength(1)
  expect(md).toMatch(/raster.*vector|vector.*raster/i) // fixture: dense output kinds differ
  expect(md).toContain('41 of 41 verdicts match their declarations')
  const off = sampleInput(); off.parity[0] = { ...off.parity[0]!, expected: 'match', verdict: 'partial' }
  const offMd = renderReport(off)
  expect(offMd).toContain('40 of 41 verdicts match their declarations')
  expect(offMd).toContain(checkExpectations(off.parity)[0]!)
})
