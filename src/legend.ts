import { dropsForNoData } from './data'
import type { GuidesMode, Trace } from './types'

const COLLECTED_PREFIX = 'js-patchwork:collected:'
const PANEL_PREFIX = 'js-patchwork:panel:'

/** A group id as Plotly reads it: nonempty text, or a finite number taken as text. */
export function groupId(value: unknown): string | undefined {
  if (typeof value === 'string') return value === '' ? undefined : value
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : undefined
}

export function namespaceLegendGroup<T extends Record<string, unknown>>(item: T, panel: number): T {
  const group = groupId(item.legendgroup)
  return group === undefined ? item : { ...item, legendgroup: `${PANEL_PREFIX}${panel}:${group}` }
}

/** A collecting parent collects from its children unless a child keeps its own legend. */
export function effectiveGuides(parent: GuidesMode, own: GuidesMode | undefined): GuidesMode {
  return parent === 'collect' && own !== 'keep' ? 'collect' : (own ?? 'auto')
}

/** True for a legend group this package created to link collected duplicates. */
export function isCollectedGroup(group: unknown): boolean {
  return typeof group === 'string' && group.startsWith(COLLECTED_PREFIX)
}

type Obj = Record<string, unknown>
const isObj = (value: unknown): value is Obj => typeof value === 'object' && value !== null && !Array.isArray(value)
const isScalarColour = (value: unknown) => typeof value === 'string' && value !== ''

/**
 * The style key that must match for two entries to collect, or null when a
 * trace's legend entry cannot be safely shared (spec §8's conservative subset).
 */
export function legendKey(trace: Trace): string | null {
  if (trace.showlegend === false || (trace.visible !== undefined && trace.visible !== true) || dropsForNoData(trace)) return null
  if (trace.legendgroup !== undefined || typeof trace.name !== 'string' || trace.name === '') return null
  if (trace.opacity !== undefined) return null
  const marker = isObj(trace.marker) ? trace.marker : {}
  if (marker.pattern !== undefined || marker.opacity !== undefined) return null
  const type = trace.type ?? 'scatter'
  if (type === 'bar') {
    if (!isScalarColour(marker.color)) return null
    let outline: unknown = null
    if (marker.line !== undefined) {
      const line = isObj(marker.line) ? marker.line : {}
      if (!isScalarColour(line.color) || typeof line.width !== 'number') return null
      outline = [line.color, line.width]
    }
    return JSON.stringify([type, trace.name, marker.color, outline])
  }
  if (type === 'scatter' || type === 'scattergl') {
    // Fills, marker outlines and gradients change the swatch; leave such entries separate.
    if ((trace.fill !== undefined && trace.fill !== 'none') ||
      ['fillcolor', 'fillpattern', 'fillgradient'].some(k => trace[k] !== undefined)) return null
    if (trace.mode === 'markers') {
      if (!isScalarColour(marker.color)) return null
      if (['line', 'gradient', 'angle'].some(k => marker[k] !== undefined)) return null
      if (marker.size !== undefined && typeof marker.size !== 'number') return null
      if (marker.symbol !== undefined && typeof marker.symbol !== 'string' && typeof marker.symbol !== 'number') return null
      return JSON.stringify([type, 'markers', trace.name, marker.color, marker.symbol ?? null, marker.size ?? null])
    }
    if (trace.mode === 'lines') {
      const line = isObj(trace.line) ? trace.line : {}
      if (!isScalarColour(line.color)) return null
      return JSON.stringify([type, 'lines', trace.name, line.color, line.dash ?? null, line.width ?? null])
    }
  }
  return null
}

/**
 * Per panel, its traces with existing legend groups namespaced to the panel
 * and, within each collecting scope, duplicate entries hidden and linked to
 * the first visible one. A panel with `pool: false` keeps its entries apart.
 * Untouched traces keep their original objects.
 */
export function collectLegends(
  panels: ReadonlyArray<{ traces: Trace[]; mode: GuidesMode; scope?: number; pool?: boolean }>,
): Trace[][] {
  const out = panels.map((panel, index) =>
    panel.traces.map(trace => namespaceLegendGroup(trace, index)),
  )
  const firstByKey = new Map<string, { panel: number; trace: number; group: string }>()
  let sets = 0
  panels.forEach((panel, p) => {
    if (panel.mode !== 'collect' || panel.pool === false) return
    panel.traces.forEach((trace, t) => {
      const key = legendKey(trace)
      if (key === null) return
      const scoped = `${panel.scope ?? 0}|${key}`
      const first = firstByKey.get(scoped)
      if (!first) {
        firstByKey.set(scoped, { panel: p, trace: t, group: `${COLLECTED_PREFIX}${panel.scope ?? 0}:${sets++}` })
        return
      }
      const firstRow = out[first.panel] as Trace[]
      const firstTrace = firstRow[first.trace] as Trace
      if (firstTrace.legendgroup !== first.group) firstRow[first.trace] = { ...firstTrace, legendgroup: first.group }
      ;(out[p] as Trace[])[t] = { ...trace, legendgroup: first.group, showlegend: false }
    })
  })
  return out
}
