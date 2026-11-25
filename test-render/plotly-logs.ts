// v0.3 Task 11 (T25): Plotly's own console errors, tolerated strictly. A row tagged for a bundle must log at least
// one error there, each matching its pattern (as pytest's strict xfail: a Plotly fix makes the row fail until the tag
// is removed); every other row and bundle must log none.
import type { PlotlyLogs } from '../test/guides.cases'

export type Bundle = 'plotly2' | 'plotly4'

/** Each problem with the console errors recorded per row name on `bundle`, as text; empty when all are as tagged. */
export function logProblems(rows: ReadonlyArray<{ name: string; plotlyLogs?: PlotlyLogs }>, logged: ReadonlyMap<string, readonly string[]>, bundle: Bundle): string[] {
  const problems: string[] = []
  for (const name of logged.keys()) if (!rows.some(r => r.name === name)) problems.push(`${name}: console errors outside every row: ${logged.get(name)!.join(' | ')}`)
  for (const { name, plotlyLogs } of rows) {
    const errors = logged.get(name) ?? [], pattern = plotlyLogs?.[bundle]
    if (pattern === undefined) {
      if (errors.length > 0) problems.push(`${name}: unexpected console errors on ${bundle}: ${errors.join(' | ')}`)
      continue
    }
    if (errors.length === 0) problems.push(`${name}: tagged for ${bundle} but logged nothing (did Plotly fix it?)`)
    for (const error of errors) if (!pattern.test(error)) problems.push(`${name}: an error on ${bundle} does not match ${pattern}: ${error}`)
  }
  return problems
}
