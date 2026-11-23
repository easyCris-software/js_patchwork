/** A Plotly trace. Only the keys this package reads are named. */
export type Trace = { type?: string; xaxis?: string; yaxis?: string; [key: string]: unknown }
/** A Plotly layout object. */
export type Layout = { [key: string]: unknown }
/** A plain Plotly figure. */
export interface Figure { data: Trace[]; layout?: Layout }
/** A rectangle in Plotly paper space; y runs bottom-up. */
export interface Rect { x0: number; x1: number; y0: number; y1: number }
/** A grid area: 1-based, inclusive, rows counted top-down. */
export interface Area { t: number; l: number; b: number; r: number }
export type TagCode = 'A' | 'a' | '1' | 'I' | 'i'
export type TagLevel = TagCode | readonly string[]
export type GuidesMode = 'auto' | 'collect' | 'keep'
export interface LayoutSpec {
  ncol?: number
  nrow?: number
  byrow?: boolean
  widths?: number[]
  heights?: number[]
  design?: string | Area[]
  guides?: GuidesMode
  tagLevel?: 'keep' | 'new'
}
export interface AnnotationSpec {
  title?: string
  subtitle?: string
  caption?: string
  tagLevels?: TagCode | readonly TagLevel[]
  tagPrefix?: string
  tagSuffix?: string
  tagSep?: string
}
export interface PanelNode { kind: 'panel'; figure: Figure; id?: string }
export interface SpacerNode { kind: 'spacer' }
export interface CompositionNode { kind: 'composition'; children: Node[]; layout: LayoutSpec; annotation?: AnnotationSpec }
export type Node = PanelNode | SpacerNode | CompositionNode
export type ComposeWarningCode = 'dropped-panels' | 'figure-key-conflict' | 'nested-annotation-ignored'
export interface ComposeWarning { code: ComposeWarningCode; message: string; panels?: string[] }
export interface ComposeOptions {
  gap?: { x?: number; y?: number }
  margin?: { t?: number; r?: number; b?: number; l?: number }
  width?: number
  height?: number
  onModeConflict?: 'refuse' | 'first'
}
export interface ComposeResult { data: Trace[]; layout: Layout; warnings: ComposeWarning[] }
