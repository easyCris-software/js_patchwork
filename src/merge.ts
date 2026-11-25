import { ComposeError } from './errors'
import type { ComposeWarning, Layout } from './types'

/** Figure-wide settings that change what a chart claims (spec §6), with Plotly's defaults. */
export const MODE_KEYS: Record<string, { governs: readonly string[]; plotlyDefault: unknown }> = {
  barmode: { governs: ['bar', 'histogram'], plotlyDefault: 'group' },
  barnorm: { governs: ['bar', 'histogram'], plotlyDefault: '' },
  boxmode: { governs: ['box'], plotlyDefault: 'overlay' },
  violinmode: { governs: ['violin'], plotlyDefault: 'overlay' },
  funnelmode: { governs: ['funnel'], plotlyDefault: 'stack' },
  waterfallmode: { governs: ['waterfall'], plotlyDefault: 'group' },
}

/** Keys each panel owns; they are placed per panel and never merged. */
const isPanelOwned = (key: string) =>
  /^[xy]axis\d*$/.test(key) ||
  /^legend\d*$/.test(key) ||
  /^coloraxis\d*$/.test(key) ||
  ['annotations', 'shapes', 'images', 'selections', 'title', 'margin', 'width', 'height', 'grid', 'meta', 'autosize', 'showlegend'].includes(key)

function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const ka = Object.keys(a), kb = Object.keys(b)
  return ka.length === kb.length &&
    ka.every(k => deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
}

/**
 * The figure-level settings of the composed figure. Mode keys that disagree
 * are refused (or, with 'first', kept from the first panel with a warning);
 * every other key takes the first defined value, warning when panels differ.
 */
export function mergeFigureSettings(
  panels: ReadonlyArray<{ id: string; layout: Layout; traceTypes: string[] }>,
  onModeConflict: 'refuse' | 'first',
): { settings: Layout; warnings: ComposeWarning[] } {
  const settings: Layout = {}
  const warnings: ComposeWarning[] = []

  for (const [key, { governs, plotlyDefault }] of Object.entries(MODE_KEYS)) {
    const relevant = panels.filter(p => p.traceTypes.some(t => governs.includes(t)))
    if (relevant.length === 0) continue
    const values = relevant.map(p => p.layout[key] ?? plotlyDefault)
    const first = values[0]
    if (values.some(v => !deepEqual(v, first))) {
      const ids = relevant.map(p => p.id)
      const message = `Panels disagree on ${key}: ${values.map((v, i) => `${ids[i]}=${JSON.stringify(v)}`).join(', ')}.`
      if (onModeConflict === 'refuse') throw new ComposeError('mode-conflict', message, ids)
      warnings.push({ code: 'figure-key-conflict', message: `${message} Kept the first.`, panels: ids })
    }
    if (relevant.some(p => p.layout[key] !== undefined)) settings[key] = first
  }

  const seen = new Map<string, { value: unknown; ids: string[]; conflict: boolean }>()
  for (const panel of panels) {
    for (const [key, value] of Object.entries(panel.layout)) {
      if (value === undefined || isPanelOwned(key) || key in MODE_KEYS) continue
      const entry = seen.get(key)
      if (!entry) { seen.set(key, { value, ids: [panel.id], conflict: false }); continue }
      entry.ids.push(panel.id)
      if (!deepEqual(entry.value, value)) entry.conflict = true
    }
  }
  for (const [key, { value, ids, conflict }] of seen) {
    settings[key] = value
    if (conflict) {
      warnings.push({ code: 'figure-key-conflict', message: `Panels set different ${key}; kept the first.`, panels: ids })
    }
  }
  return { settings, warnings }
}
