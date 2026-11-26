// The scale oracle (review P1, second maintainer review), shared by the axis-collection and margin tests: a figure and an
// independent control drawn at the same final panel dimensions must draw every axis alike.
import type { Page, ConsoleMessage } from 'playwright-core'
import type { AxisCollection, ComposeResult, Layout } from '../../src/types'

const isObj = (v: unknown): v is Layout => typeof v === 'object' && v !== null && !Array.isArray(v)

export type Scale = { type: string; categories: string[]; range: Array<number | string>; domain: number[]; length: number; offset: number }
/** Every cartesian axis as Plotly drew it: its type, categories, range and domain, and its length and offset in px. */
export const scalesOf = (page: Page, figure: ComposeResult) => page.evaluate(async f => {
  const gd = document.getElementById('chart') as any
  await (window as any).Plotly.newPlot(gd, f.data, f.layout)
  const fl = gd._fullLayout, out: Record<string, unknown> = {}
  for (const key of Object.keys(fl).filter(k => /^[xy]axis\d*$/.test(k))) {
    const a = fl[key]
    out[key] = { type: a.type, categories: Array.isArray(a._categories) ? a._categories.map(String) : [], range: [...a.range], domain: [...a.domain], length: a._length, offset: a._offset }
  }
  ;(window as any).Plotly.purge(gd)
  return out
}, figure as any) as Promise<Record<string, Scale>>
/** A figure composed with collection, or with every axis kept apart. */
export type Build = (axes: AxisCollection) => ComposeResult
/**
 * The scale acceptance rule (review P1, second maintainer review): the figure drawn with collection, and an independent
 * control composed from the same inputs with `axes: 'keep'` and drawn at the collected panel dimensions (each axis at
 * the collected figure's domain and position, the figure at its final margins), draw every axis of both letters with
 * the same type, categories, range and domain, on both bundles. The control shares nothing with the collected figure
 * but its domains and margins, so no range collection wrote is carried into it, and its data is the inputs' own (NaN
 * and typed arrays survive). Each axis's length and offset are compared too, so the two are known to be drawn at the
 * same size; the domains, copied, catch only a change Plotly itself makes. Automatic margins can size the two
 * differently, and Plotly's autorange pads in pixels, so the margins are copied too (auto-margins plan, Task 5). It
 * measures the first drawing: a change after a click is the legend tests' to catch.
 */
export async function scaleChanges(page: Page, build: Build, label: string): Promise<string[]> {
  const out = build('collect'), control = build('keep')
  for (const [key, axis] of Object.entries(out.layout)) {
    const own = control.layout[key]
    if (!/^[xy]axis\d*$/.test(key) || !isObj(axis) || !isObj(own)) continue
    control.layout[key] = { ...own, ...('domain' in axis && { domain: axis.domain }), ...('position' in axis && { position: axis.position }) }
  }
  if (isObj(out.layout.margin)) control.layout.margin = { ...out.layout.margin }
  // Console errors each drawing logs, message by message: collection may add none of its own to those Plotly logs for
  // the input, not even one of a kind the control logs less often (second review gate).
  let logged: string[] = []
  const counted = (m: ConsoleMessage) => { if (m.type() === 'error') logged.push(m.text()) }
  page.on('console', counted)
  const collected = await scalesOf(page, out)
  await page.waitForTimeout(20)
  const collectedErrors = logged
  logged = []
  const apart = await scalesOf(page, control)
  await page.waitForTimeout(20)
  page.off('console', counted)
  const tally = (messages: string[]) => messages.reduce((m, t) => m.set(t, (m.get(t) ?? 0) + 1), new Map<string, number>())
  const [mine, theirs] = [tally(collectedErrors), tally(logged)]
  const extra = [...mine].filter(([text, n]) => n > (theirs.get(text) ?? 0)).map(([text, n]) => `${label}: "${text}" logged ${n} times collected, ${theirs.get(text) ?? 0} apart`)
  const same = (a: unknown, b: unknown, tolerance: number) =>
    typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) <= tolerance : a === b
  const list = (a: unknown[], b: unknown[], tolerance: number) => a.length === b.length && a.every((v, i) => same(v, b[i], tolerance))
  const missing = Object.keys(apart).filter(key => !(key in collected)).map(key => `${label}: ${key} only when kept`)
  return [...extra, ...missing, ...Object.entries(collected).flatMap(([key, c]) => {
    const other = apart[key]
    if (other === undefined) return [`${label}: ${key} only when collected`]
    const differs = (what: string, ok: boolean, a: unknown, b: unknown) => (ok ? [] : [`${label}: ${key} ${what} ${JSON.stringify(a)} collected, ${JSON.stringify(b)} apart`])
    return [
      ...differs('type', c.type === other.type, c.type, other.type),
      ...differs('categories', list(c.categories, other.categories, 0), c.categories, other.categories),
      ...differs('range', list(c.range, other.range, 1e-9), c.range, other.range),
      ...differs('domain', list(c.domain, other.domain, 1e-12), c.domain, other.domain),
      ...differs('size', same(c.length, other.length, 1e-6) && same(c.offset, other.offset, 1e-6), [c.offset, c.length], [other.offset, other.length]),
    ]
  })]
}
