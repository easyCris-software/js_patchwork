import { keyFromAxisId } from '../axes'
import { ownerKey, resolveSource } from '../recipe/sources'
import { findNode } from '../recipe/tree'
import type { Recipe, SourceMap } from '../recipe/types'
import type { ComposeMeta, ComposeResult, Layout, Trace } from '../types'

/**
 * A copy Plotly may mutate: objects, arrays and typed-array views are cloned
 * all the way down; primitives are kept.
 */
export function copyOptions<T>(value: T): T {
  if (ArrayBuffer.isView(value)) return (value as unknown as { slice(): T }).slice()
  if (value instanceof Date) return new Date(value.getTime()) as T
  if (Array.isArray(value)) return value.map(copyOptions) as T
  if (typeof value === 'object' && value !== null) {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value)) out[k] = copyOptions(v)
    return out as T
  }
  return value
}

/** Share point data on the trace types exercised with frozen inputs through render, zoom and export.
 * Keep mutable style arrays (including marker.color) and all layout options private to Plotly. */
function copyTrace(trace: Trace): Trace {
  const out: Trace = {}
  const scatter = (trace.type ?? 'scatter') === 'scatter' || trace.type === 'scattergl'
  for (const [key, value] of Object.entries(trace)) {
    const data = key === 'x' || key === 'y' || (key === 'z' && trace.type === 'heatmap')
      || (scatter && (key === 'text' || key === 'customdata'))
    out[key] = data ? value : copyOptions(value)
  }
  return out
}

export interface RenderState { document: string; selectionEpoch: number; generation: number }

/**
 * The render-only trace uid for (panel, source key, trace key). Plotly puts
 * uids into CSS selectors (colour bars, legends), so every character outside
 * `[A-Za-z0-9-]` is written as `_` plus four hex digits: deterministic,
 * reversible and safe in a selector.
 */
export function traceUid(panel: string, sourceKey: string, traceKey: string): string {
  return `${panel}|${sourceKey}|${traceKey}`.replace(/[^A-Za-z0-9-]/g, c => `_${c.charCodeAt(0).toString(16).padStart(4, '0')}`)
}

/**
 * The disposable copy handed to `Plotly.react`. On top of the canonical
 * figure it adds render-only tags: stable trace `uid`s, per-axis and figure
 * `uirevision`, `selectionrevision`, and an `editrevision` that changes on
 * every render so the recipe stays the source of truth.
 */
export function renderCopy(figure: ComposeResult, recipe: Recipe, sources: SourceMap, state: RenderState): { data: Trace[]; layout: Layout } {
  const meta = (figure.layout.meta as { compose: ComposeMeta }).compose
  const sourceOf = (panel: string) => {
    const node = findNode(recipe, panel)?.node
    if (node?.kind !== 'panel') return undefined
    const resolved = resolveSource(sources, node.source)
    return resolved && { key: node.source, ...resolved }
  }
  const data = figure.data.map((trace, i) => {
    const out = copyTrace(trace)
    const owner = meta.traces[i]
    const source = owner && sourceOf(owner.panel)
    if (owner && source) out.uid = traceUid(owner.panel, source.key, ownerKey('trace', source.figure.data, owner.index, source.revision))
    return out
  })
  const layout = copyOptions(figure.layout)
  for (const panel of meta.panels) {
    const source = sourceOf(panel.id)
    for (const [sourceAxis, outputAxis] of Object.entries(panel.axisMap)) {
      const axis = layout[keyFromAxisId(outputAxis)]
      if (typeof axis === 'object' && axis !== null) {
        (axis as Record<string, unknown>).uirevision = `${panel.id}|${sourceAxis}|${source?.revision ?? ''}`
      }
    }
  }
  // The figure subtitle is an annotation, so Plotly's own subtitle is never used. Give it an invisible zero-width
  // space (Plotly treats whitespace as empty) so its "Click to enter Plot subtitle" placeholder is never drawn:
  // it would duplicate a subtitle, and without one it sits over the plots and takes their clicks.
  {
    const title = layout.title
    const own = typeof title === 'object' && title !== null ? (title as Record<string, unknown>) : typeof title === 'string' ? { text: title } : {}
    layout.title = { ...own, subtitle: { text: '\u200b' } }
  }
  // An axis title a collected run blanked (axis collection, Task 12) gets the same zero-width space, so the edit
  // config draws no "Click to enter \u2026 axis title" placeholder there: every member of a shared title, every member
  // but the kept one of a native one. Only the drawn copy changes.
  for (const run of meta.collectedAxes ?? []) {
    if (run.kind !== 'titles') continue
    for (const m of run.members) {
      if (run.title === 'native' && m === run.kept) continue
      const key = keyFromAxisId(m.output), axis = layout[key]
      if (typeof axis !== 'object' || axis === null) continue
      const title = (axis as Record<string, unknown>).title
      layout[key] = { ...(axis as Layout), title: { ...(typeof title === 'object' && title !== null ? title : {}), text: '\u200b' } }
    }
  }
  layout.uirevision = state.document
  layout.selectionrevision = `${state.document}|${state.selectionEpoch}`
  layout.editrevision = state.generation
  return { data, layout }
}

/**
 * The drawn layout for arranging: every cartesian axis locked (`fixedrange: true`) and the drag mode zoom, so a drag
 * across a plot or the wheel neither zooms, pans nor selects, while legends, colour bars and notes still drag
 * (measured on both bundles). The drag mode is set because a source's `dragmode` passes through compose, and
 * plotly.js 2 keeps a select mode chosen in explore across renders. Only the drawn copy changes, never the recipe or
 * the canonical figure.
 */
export function arrangeLayout(layout: Layout): Layout {
  const out: Layout = { ...layout, dragmode: 'zoom' }
  for (const key of Object.keys(layout)) {
    const axis = layout[key]
    if (/^[xy]axis\d*$/.test(key) && axis !== null && typeof axis === 'object') out[key] = { ...(axis as Layout), fixedrange: true }
  }
  // A press on a legend moves it and never hides data while arranging (editor usability, Task 6): Plotly reads a
  // short drag as a click, which would hide a series. Fresh objects, so the canonical legends are never touched.
  for (const key of new Set(['legend', ...Object.keys(layout).filter(k => /^legend\d*$/.test(k))])) {
    const legend = layout[key]
    out[key] = { ...(legend !== null && typeof legend === 'object' ? legend as Layout : {}), itemclick: false, itemdoubleclick: false }
  }
  return out
}

/** The copy handed to `Plotly.toImage`: the canonical figure, owned options, shared coordinates. */
export function exportCopy(figure: { data: Trace[]; layout: Layout }): { data: Trace[]; layout: Layout } {
  return { data: figure.data.map(copyTrace), layout: copyOptions(figure.layout) }
}
