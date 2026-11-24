/**
 * The dense benchmark dataset, shared with bench/r/perf.R (which builds it from `0:(n - 1)`):
 * `x[i] = i` and `y[i] = sin(i / 1000) + (i % 7) / 10 + panel`.
 */
export function points(panel: number, n = 100_000): { x: number[]; y: number[] } {
  const x = new Array<number>(n), y = new Array<number>(n)
  for (let i = 0; i < n; i++) { x[i] = i; y[i] = Math.sin(i / 1000) + (i % 7) / 10 + panel }
  return { x, y }
}

export type Dataset = 'mtcars-3' | 'dense-9'

/** The shape of bench/out/r-perf.json and js-perf.json. */
export interface PerfFile {
  engine: 'r' | 'js'
  /** Versions, plus the renderer and rasterisation choices for each dataset. */
  versions: Record<string, string>
  rows: Array<{
    dataset: Dataset
    /** Median of five repetitions: from prepared data to a complete SVG string in memory. */
    inputToSvgMs: number
    trialsMs: number[]
    outputKind: 'vector' | 'raster' | 'mixed'
    /** Engine-specific measures, each labelled with its unit. */
    diagnostics: Record<string, number>
  }>
}

/** The median of a non-empty list. */
export function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b), mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2
}

/** Problems that make a perf file unusable for the report: non-positive timings or non-finite diagnostics. */
export function perfProblems(file: PerfFile): string[] {
  const out: string[] = []
  for (const dataset of ['mtcars-3', 'dense-9'] as const) if (!file.rows.some(r => r.dataset === dataset)) out.push(`${file.engine}: no ${dataset} row`)
  for (const row of file.rows) {
    if (!Array.isArray(row.trialsMs) || row.trialsMs.length !== 5 || row.trialsMs.some(t => !Number.isFinite(t) || t <= 0) || Math.abs(median(row.trialsMs) - row.inputToSvgMs) > 1e-6)
      out.push(`${file.engine} ${row.dataset}: five positive trials must agree with the reported median`)
    if (!(Number.isFinite(row.inputToSvgMs) && row.inputToSvgMs > 0)) out.push(`${file.engine} ${row.dataset}: inputToSvgMs ${row.inputToSvgMs}`)
    for (const [key, value] of Object.entries(row.diagnostics)) if (!Number.isFinite(value)) out.push(`${file.engine} ${row.dataset}: ${key} ${value}`)
  }
  return out
}
