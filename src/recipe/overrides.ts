import { layoutKeyFor } from '../axes'
import { discoverAxes } from '../remap'
import type { ComposeWarning, Figure, Layout } from '../types'
import { currentFacts, sameFacts } from './facts'
import { resolveOwner, type ResolvedSource } from './sources'
import type { AxisStyle, RecipePanel } from './types'

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
/** A title as an object, whether the source wrote it as a string or an object. */
const titleObject = (title: unknown): Obj => (isObj(title) ? { ...title } : typeof title === 'string' ? { text: title } : {})

/** Applies an axis style: `null` deletes a key, and `titleFont` maps to `title.font`. */
function applyStyle(axis: Obj, style: AxisStyle | undefined): boolean {
  if (style === undefined) return false
  let changed = false
  for (const [key, value] of Object.entries(style)) {
    if (value === undefined) continue
    changed = true
    if (key === 'titleFont') {
      const title = titleObject(axis.title)
      if (value === null) delete title.font
      else title.font = value
      if (Object.keys(title).length > 0) axis.title = title
      else delete axis.title
    } else if (value === null) delete axis[key]
    else axis[key] = value
  }
  return changed
}

/**
 * The source figure with one panel's edits applied: title, axis titles,
 * ranges, the layered style and source-annotation patches. Works on shallow
 * copies; data arrays are shared and nothing in the source is mutated. Trace
 * and shape visibility are left to the collection pass in `composeRecipe`.
 */
export function applyOverrides(panel: RecipePanel, source: ResolvedSource): { figure: Figure; warnings: ComposeWarning[] } {
  const warnings: ComposeWarning[] = []
  const stale = (what: string) => warnings.push({ code: 'stale-override', message: `Panel "${panel.id}": ${what}; the edit is skipped.`, panels: [panel.id] })
  const layout: Layout = { ...(source.figure.layout ?? {}) }

  // Panel title: `title` replaces the text and keeps the font; `null` hides it. `titleFont` replaces or removes the font.
  if (panel.title === null) delete layout.title
  else if (panel.title !== undefined || panel.titleFont !== undefined) {
    const title = titleObject(layout.title)
    if (panel.title !== undefined) title.text = panel.title
    if (panel.titleFont === null) delete title.font
    else if (panel.titleFont !== undefined) title.font = panel.titleFont
    if (title.text !== undefined) layout.title = title
  }

  // Axes: the panel's letter style, then each axis's own override.
  const axes = discoverAxes(source.figure)
  const known = new Set([...axes.x, ...axes.y])
  for (const id of Object.keys(panel.axes ?? {})) if (!known.has(id)) stale(`the source has no ${id} axis`)
  for (const id of known) {
    const override = panel.axes?.[id]
    const letter = id[0] as 'x' | 'y'
    const key = layoutKeyFor(source.figure.layout, id) // keep a source's own key, such as xaxis1
    const axis: Obj = isObj(layout[key]) ? { ...(layout[key] as Obj) } : {}
    let changed = applyStyle(axis, panel.axisStyle?.[letter])
    if (override !== undefined) {
      changed = applyStyle(axis, override.style) || changed
      if (override.title === null) { delete axis.title; changed = true }
      else if (override.title !== undefined) { axis.title = { ...titleObject(axis.title), text: override.title }; changed = true }
      if (override.range === 'auto') { axis.autorange = true; delete axis.range; changed = true }
      else if (override.range !== undefined) {
        const facts = currentFacts(source, id)
        if (override.rangeFacts !== undefined && facts !== undefined && !sameFacts(override.rangeFacts, facts)) {
          stale(`the ${id} axis changed type or categories since its range was set`)
        } else {
          axis.range = [override.range[0], override.range[1]]
          axis.autorange = false
          changed = true
        }
      }
    }
    if (changed) layout[key] = axis
  }

  // Source-annotation patches, through their owner keys.
  const patches = Object.entries(panel.annotations ?? {})
  if (patches.length > 0) {
    const annotations = Array.isArray(layout.annotations) ? [...(layout.annotations as unknown[])] : []
    for (const [ownerKey, patch] of patches) {
      const index = resolveOwner('annotation', annotations, ownerKey, source.revision)
      if (index === undefined || !isObj(annotations[index])) { stale(`annotation ${ownerKey} no longer resolves`); continue }
      annotations[index] = { ...(annotations[index] as Obj), ...patch }
    }
    layout.annotations = annotations
  }
  return { figure: { ...source.figure, layout }, warnings } // other figure keys (frames) still reach remap's checks
}
