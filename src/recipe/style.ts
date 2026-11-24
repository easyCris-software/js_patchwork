import { layoutKeyFor } from '../axes'
import { discoverAxes } from '../remap'
import { RecipeError } from './errors'
import { resolveSource } from './sources'
import { findPanel, updatePanel } from './tree'
import { AXIS_STYLE_KEYS, LINE_STYLE_KEYS, TEXT_STYLE_KEYS, type AxisStyle, type AxisStyleKey, type Recipe, type SourceMap } from './types'

type Obj = Record<string, unknown>
type Letter = 'x' | 'y'
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Merges `style` into each panel's `axisStyle` for the letter(s): patchwork's `&`, in Plotly terms. */
export function setAxisStyle(r: Recipe, panels: string[], letter: Letter | 'both', style: AxisStyle): Recipe {
  for (const key of Object.keys(style)) {
    if (!(AXIS_STYLE_KEYS as readonly string[]).includes(key)) throw new RecipeError('bad-value', `"${key}" is not an axis style key`)
  }
  if (letter !== 'x' && letter !== 'y' && letter !== 'both') throw new RecipeError('bad-value', "letter is 'x', 'y' or 'both'")
  const letters: Letter[] = letter === 'both' ? ['x', 'y'] : [letter]
  return panels.reduce((out, id) => updatePanel(out, id, p => {
    const axisStyle = { ...(p.axisStyle ?? {}) }
    for (const l of letters) {
      const merged: AxisStyle = { ...(axisStyle[l] ?? {}) }
      for (const [key, value] of Object.entries(style)) if (value !== undefined) merged[key as AxisStyleKey] = value
      axisStyle[l] = merged
    }
    return { ...p, axisStyle }
  }), r)
}

/** A style key's value on a source axis; `titleFont` lives at `title.font`. */
const sourceValue = (axis: Obj, key: AxisStyleKey) =>
  key === 'titleFont' ? (isObj(axis.title) ? axis.title.font : undefined) : axis[key]

/**
 * Makes `to` look like `from`: copies styling, never content. For each
 * letter the reference's effective style (source, then its letter style,
 * then its first axis's own style) goes into each target's letter style,
 * with `null` for keys the reference leaves unset, and the copied keys are
 * cleared from the targets' per-axis overrides. The `text` part also copies
 * the panel title font.
 */
export function matchAppearance(
  r: Recipe,
  sources: SourceMap,
  { from, to, parts = ['text', 'axes'] }: { from: string; to: string[]; parts?: Array<'text' | 'axes'> },
): Recipe {
  const reference = findPanel(r, from)
  for (const id of to) findPanel(r, id)
  const source = resolveSource(sources, reference.source)
  if (source === undefined) throw new RecipeError('bad-value', `the reference panel's source "${reference.source}" is missing`)
  const keys: AxisStyleKey[] = [
    ...(parts.includes('text') ? TEXT_STYLE_KEYS : []),
    ...(parts.includes('axes') ? LINE_STYLE_KEYS : []),
  ]
  const axes = discoverAxes(source.figure)
  const copied: Partial<Record<Letter, AxisStyle>> = {}
  for (const letter of ['x', 'y'] as const) {
    const first = axes[letter][0]
    if (first === undefined) continue
    const definition = source.figure.layout?.[layoutKeyFor(source.figure.layout, first)]
    const axis: Obj = isObj(definition) ? definition : {}
    const style: AxisStyle = {}
    for (const key of keys) {
      let value = sourceValue(axis, key)
      for (const layer of [reference.axisStyle?.[letter], reference.axes?.[first]?.style]) {
        if (layer !== undefined && layer[key] !== undefined) value = layer[key]
      }
      style[key] = value ?? null
    }
    copied[letter] = style
  }
  const titleFont = reference.titleFont !== undefined ? reference.titleFont
    : isObj(source.figure.layout?.title) && isObj((source.figure.layout!.title as Obj).font) ? (source.figure.layout!.title as Obj).font as Obj
      : null

  return to.reduce((out, id) => updatePanel(out, id, p => {
    const target = { ...p }
    const axisStyle = { ...(p.axisStyle ?? {}) }
    for (const [letter, style] of Object.entries(copied) as Array<[Letter, AxisStyle]>) {
      axisStyle[letter] = { ...(axisStyle[letter] ?? {}), ...style }
    }
    target.axisStyle = axisStyle
    if (p.axes !== undefined) {
      const overrides = { ...p.axes }
      for (const [axisId, override] of Object.entries(p.axes)) {
        const style = copied[axisId[0] as Letter]
        if (style === undefined || override.style === undefined) continue
        const kept: AxisStyle = { ...override.style }
        for (const key of Object.keys(style)) delete kept[key as AxisStyleKey]
        const { style: _, ...rest } = override
        overrides[axisId] = Object.keys(kept).length > 0 ? { ...rest, style: kept } : rest
        if (Object.keys(overrides[axisId]!).length === 0) delete overrides[axisId]
      }
      if (Object.keys(overrides).length > 0) target.axes = overrides
      else delete target.axes
    }
    if (parts.includes('text')) target.titleFont = titleFont
    return target
  }), r)
}
