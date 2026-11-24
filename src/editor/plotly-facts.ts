import type { AxisFacts } from '../recipe/types'

/**
 * The only module that reads Plotly internals (`_fullLayout`), and only
 * `_size`, an axis's `type` and `_categories`. Titles come from the input
 * layout; an annotation's size comes from its drawn box on the page.
 */
type GraphDiv = HTMLElement & { _fullLayout?: Record<string, any>; layout?: Record<string, any> }

/** The plotting area in pixels: Plotly's resolved margins, which a legend can grow past the composed ones. */
export function plotArea(gd: HTMLElement): { l: number; t: number; w: number; h: number } {
  const size = (gd as GraphDiv)._fullLayout?._size ?? {}
  return { l: Number(size.l) || 0, t: Number(size.t) || 0, w: Number(size.w) || 0, h: Number(size.h) || 0 }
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
  if (typeof title === 'string' && title.trim() !== '') facts.title = title
  return facts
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
