import type { AxisFacts } from '../recipe/types'

/**
 * The only module that reads Plotly internals (`_fullLayout`), and only
 * `_size`, an axis's `type` and `_categories`, the drawn values of the axis
 * style keys Match appearance copies, and an annotation's drawn font. Titles
 * come from the input layout; an annotation's size comes from its drawn box
 * on the page. `pageBounds` reads `_size` too: the margins and plotting area
 * that a dragged guide's paper fractions are measured against.
 */
type GraphDiv = HTMLElement & { _fullLayout?: Record<string, any>; layout?: Record<string, any> }

/** The plotting area in pixels: Plotly's resolved margins, which a legend can grow past the composed ones. */
export function plotArea(gd: HTMLElement): { l: number; t: number; w: number; h: number } {
  const size = (gd as GraphDiv)._fullLayout?._size ?? {}
  return { l: Number(size.l) || 0, t: Number(size.t) || 0, w: Number(size.w) || 0, h: Number(size.h) || 0 }
}

/**
 * The plotting area and the drawn figure's full size in pixels, from Plotly's resolved margins (`_size`): what a
 * guide drag, reported in paper fractions, is converted through to a page position (guides plan, M3).
 */
export function pageBounds(gd: HTMLElement): { l: number; t: number; w: number; h: number; width: number; height: number } | undefined {
  const size = (gd as GraphDiv)._fullLayout?._size
  if (!size) return undefined
  const [l, r, t, b, w, h] = ['l', 'r', 't', 'b', 'w', 'h'].map(k => Number(size[k]) || 0) as [number, number, number, number, number, number]
  return w > 0 && h > 0 ? { l, t, w, h, width: l + w + r, height: t + h + b } : undefined
}

/**
 * Each drawn legend's size in px, by legend id (`legend`, `legend2`, …) (v0.3 Task 18): the drawn background's width,
 * which includes a scrollbar Plotly's laid-out `_width` leaves out (agent B: 102 against 92 px), and the larger of
 * the drawn height and the laid-out `_height`, which a scrolled legend's background does not show (plotly.js 3.1 and
 * later cap it at `maxheight`; final review I2). A legend Plotly did not draw is absent.
 */
export function legendBoxes(gd: HTMLElement): Map<string, { width: number; height: number }> {
  const boxes = new Map<string, { width: number; height: number }>()
  const layout = (gd as GraphDiv)._fullLayout ?? {}
  for (const group of Array.from(gd.querySelectorAll('.infolayer > g'))) {
    const id = (group.getAttribute('class') ?? '').split(' ')[0] ?? ''
    if (!/^legend\d*$/.test(id)) continue
    const bg = group.querySelector('rect.bg')
    if (bg === null) continue
    const full = layout[id] ?? {}
    const drawnHeight = Number(bg.getAttribute('height')), laidOut = Number(full._height)
    const width = Number(bg.getAttribute('width')), height = Number.isFinite(laidOut) ? Math.max(drawnHeight, laidOut) : drawnHeight
    if (Number.isFinite(width) && Number.isFinite(height) && width > 0) boxes.set(id, { width, height })
  }
  return boxes
}

/**
 * The values Plotly drew for an axis's style `keys`, its defaults filled in (editor usability, Task 3): Match
 * appearance compares these, so an omitted default equals its explicit value. `titleFont` is the axis title's font.
 * Undefined when Plotly drew no such axis.
 */
export function drawnAxisStyle(gd: HTMLElement, axisKey: string, keys: readonly string[]): Record<string, unknown> | undefined {
  const axis = (gd as GraphDiv)._fullLayout?.[axisKey]
  if (axis === null || typeof axis !== 'object') return undefined
  return Object.fromEntries(keys.map(key => [key, key === 'titleFont' ? axis.title?.font : axis[key]]))
}

/** The font Plotly drew annotation `index` with, its defaults filled in (Task 3); undefined when it drew none. */
export function drawnAnnotationFont(gd: HTMLElement, index: number): unknown {
  return (gd as GraphDiv)._fullLayout?.annotations?.[index]?.font
}

const TYPES = new Set(['linear', 'log', 'date', 'category', 'multicategory'])

/** The axis type, categories in order and title Plotly actually drew. */
export function liveAxisFacts(gd: HTMLElement, axisKey: string): AxisFacts | undefined {
  const axis = (gd as GraphDiv)._fullLayout?.[axisKey]
  if (!axis || !TYPES.has(axis.type)) return undefined
  const facts: AxisFacts = { type: axis.type }
  if ((axis.type === 'category' || axis.type === 'multicategory') && Array.isArray(axis._categories)) {
    facts.categories = axis._categories.map((c: unknown) => (Array.isArray(c) ? [...c] : c))
  }
  // The title comes from the input layout: Plotly fills `_fullLayout` titles with its "Click to enter …" placeholder.
  const input = (gd as GraphDiv).layout?.[axisKey]?.title
  const title = typeof input === 'string' ? input : input?.text
  if (!blankTitle(title)) facts.title = title as string
  return facts
}

/**
 * Whether a title shows no text: missing, empty, whitespace, or the zero-width space the render copy gives a title a
 * collected run blanked, so Plotly draws no "Click to enter …" placeholder there (axis collection, Task 12).
 */
export function blankTitle(text: unknown): boolean {
  return typeof text !== 'string' || text.replace(/​/g, '').trim() === ''
}

/** The size annotation `index` was drawn at (its text box on the page), as fractions of the plotting area. */
export function liveAnnotationSize(gd: HTMLElement, index: number): { width: number; height: number } | undefined {
  const box = gd.querySelector(`.infolayer .annotation[data-index="${index}"] .annotation-text-g`)?.getBoundingClientRect()
  const { w, h } = plotArea(gd)
  if (!box || !(box.width > 0) || !(box.height > 0) || !(w > 0) || !(h > 0)) return undefined
  return { width: box.width / w, height: box.height / h }
}

/** The range Plotly filled into the live layout on render. */
export function liveRange(gd: HTMLElement, axisKey: string): [number | string, number | string] | undefined {
  const range = (gd as GraphDiv).layout?.[axisKey]?.range
  return Array.isArray(range) && range.length === 2 ? [range[0], range[1]] : undefined
}
