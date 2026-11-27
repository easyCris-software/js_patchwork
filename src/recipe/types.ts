import type { AnnotationSpec, Figure, GuidePosition, LayoutSpec } from '../types'

export type { GuidePosition }

export const RECIPE_FORMAT = 'js-patchwork.recipe' as const

export type Font = Record<string, unknown>

/** Style keys copied by Match appearance's `text` part. */
export const TEXT_STYLE_KEYS = ['titleFont', 'tickfont'] as const
/** Style keys copied by Match appearance's `axes` part, in spec §7 order. */
export const LINE_STYLE_KEYS = [
  'showline', 'linecolor', 'linewidth', 'mirror', 'ticks', 'ticklen', 'tickwidth', 'tickcolor', 'tickangle',
  'showticklabels', 'showgrid', 'gridcolor', 'gridwidth', 'griddash', 'zeroline', 'zerolinecolor', 'zerolinewidth',
] as const
export const AXIS_STYLE_KEYS = [...TEXT_STYLE_KEYS, ...LINE_STYLE_KEYS] as const
export type AxisStyleKey = (typeof AXIS_STYLE_KEYS)[number]
/** A partial style; `null` removes the key so Plotly's default applies. */
export type AxisStyle = Partial<Record<AxisStyleKey, unknown>>

/** What is known about an axis: its type, category order and title. */
export interface AxisFacts {
  type: 'linear' | 'log' | 'date' | 'category' | 'multicategory'
  categories?: ReadonlyArray<string | number | ReadonlyArray<string | number>>
  title?: string
}

export interface Recipe {
  format: typeof RECIPE_FORMAT
  /** The recipe format version, not the package version. */
  version: 1
  /** Id counter: greater than every id number in the recipe, never lowered. */
  nextId: number
  root: RecipeComposition
  annotation?: AnnotationSpec
  pageNotes?: Note[]
  /** Label → visible; a pie legend click affects this label figure-wide. */
  sliceVisibility?: Record<string, boolean>
  links?: AxisLink[]
  options?: {
    gap?: { x?: number; y?: number }
    margin?: { t?: number; r?: number; b?: number; l?: number }
    width?: number
    height?: number
  }
}
export type RecipeNode = RecipePanel | RecipeSpacer | RecipeComposition
export interface RecipeComposition {
  kind: 'composition'
  id: string
  layout: LayoutSpec
  children: RecipeNode[]
  /** Where the legend of the collect scope this group starts was dragged (guides plan, M3). */
  legend?: GuidePosition
}
export interface RecipeSpacer { kind: 'spacer'; id: string }
export interface RecipePanel {
  kind: 'panel'
  /** Permanent; never reused in this recipe. */
  id: string
  /** The host's key for the source figure. */
  source: string
  /** `null` hides the title; absent uses the source's own. */
  title?: string | null
  titleFont?: Font | null
  /** Where the title was dragged (editor usability §4); absent keeps it at its corner above the plot. */
  titlePosition?: TitlePosition
  /** Applies to every axis of that letter in this panel. */
  axisStyle?: { x?: AxisStyle; y?: AxisStyle }
  /** Keyed by source axis id: 'x', 'y2', … */
  axes?: Record<string, AxisOverride>
  /** Keyed by owner key: `name:<name>` or a revision-bound index. */
  annotations?: Record<string, AnnotationPatch>
  traces?: Record<string, { visible: true | 'legendonly' }>
  shapes?: Record<string, { visible: true | 'legendonly' }>
  notes?: Note[]
  /** Where this plot's own legend was dragged (guides plan, M3). */
  legend?: GuidePosition
  /** Where its colour bars were dragged, keyed by trace owner key (Plotly's spelling, as in `colorbar`). */
  colorbars?: Record<string, GuidePosition>
}
/**
 * A panel title's left-bottom anchor, relative to that occurrence's plotting rectangle: x rightwards and y upwards,
 * 0 to 1 across it. Compose draws the anchor inside the panel's cell (the plot and its guide strips), so a stored value
 * past it is drawn at its edge; the title's text runs upward and rightward from the anchor.
 */
export interface TitlePosition { x: number; y: number }
export interface AxisOverride {
  title?: string | null
  range?: [number | string, number | string] | 'auto'
  /** The axis type and categories when the range was set. */
  rangeFacts?: AxisFacts
  style?: AxisStyle
}
export interface Note {
  id: string
  text: string
  x: number
  y: number
  xanchor?: string
  yanchor?: string
  font?: Font
  bgcolor?: string
  bordercolor?: string
  borderwidth?: number
}
export type NoteInput = Omit<Note, 'id'>
export interface AnnotationPatch { text?: string; x?: unknown; y?: unknown; ax?: number; ay?: number }
export interface AxisMember { panel: string; axis: string }
export type AxisLinkMember = AxisMember & { revision: string; facts: AxisFacts }
export interface AxisLink { id: string; members: AxisLinkMember[] }

/** A bare figure (its key is its revision), or a figure with an explicit revision and known axis facts. */
export type SourceEntry = Figure | { figure: Figure; revision: string; axisFacts?: Record<string, AxisFacts> }
export type SourceMap = Record<string, SourceEntry>
