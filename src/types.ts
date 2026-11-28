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
  /**
   * Design slots whose guide space stays in their own cell (layout picker §7): zero-based indices into the design's
   * areas, in child order (vacancies included). An isolated child's legends and colour bars are placed inside its cell,
   * never in the strip its column shares with the plots above, so they never widen another plot. Needs a design.
   */
  free?: number[]
  guides?: GuidesMode
  /**
   * On the group that starts a collect scope: `false` lists identical legend entries apart instead of merging them
   * into one (K4). Ignored on any other group.
   */
  mergeLegends?: boolean
  tagLevel?: 'keep' | 'new'
  /**
   * Draw a repeated axis once across this group's own grid, as patchwork's `axes`: `'collect'` both letters,
   * `'collect_x'` or `'collect_y'` one, `'keep'` (the default) none. Only axes that provably draw the same collect.
   */
  axes?: AxisCollection
  /** The same for axis titles, as patchwork's `axis_titles`; when unset it follows `axes`. */
  axisTitles?: AxisCollection
}
/** Which axes or axis titles a group collects (`LayoutSpec.axes`, `LayoutSpec.axisTitles`). */
export type AxisCollection = 'keep' | 'collect' | 'collect_x' | 'collect_y'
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
export interface SpacerNode { kind: 'spacer'; id?: string }
export interface CompositionNode { kind: 'composition'; children: Node[]; layout: LayoutSpec; annotation?: AnnotationSpec; id?: string }
export type Node = PanelNode | SpacerNode | CompositionNode
export type ComposeWarningCode =
  | 'dropped-panels' | 'figure-key-conflict' | 'nested-annotation-ignored'
  | 'missing-source' | 'stale-override' | 'link-skipped' | 'sizes-not-equal' | 'tags-follow-order' | 'titles-differ' | 'render-failed'
  | 'guides-crowded' | 'legends-merged' | 'axes-kept' | 'margin-capped'
  /** Raised by the editor only: a move a person made could not be kept, and the figure shows why (editor usability §2). */
  | 'move-reverted'
  /** Raised by the editor only: a new layout moved the slots of dragged legends or colour bars, which went back to their automatic places (layout picker §3). */
  | 'guides-reset'
export interface ComposeWarning { code: ComposeWarningCode; message: string; panels?: string[] }
export interface ComposeOptions {
  gap?: { x?: number; y?: number }
  margin?: { t?: number; r?: number; b?: number; l?: number }
  width?: number
  height?: number
  onModeConflict?: 'refuse' | 'first'
  /** Placed panel ids in creation order: traces, axis ids, legend groups and merged settings follow it; cells and tags follow the tree. */
  panelOrder?: readonly string[]
}
export interface ComposeResult { data: Trace[]; layout: Layout; warnings: ComposeWarning[] }
/** Who owns each entry of `layout.annotations`, index-aligned with it. */
export type AnnotationOwner =
  | { kind: 'source'; panel: string; index: number }
  | { kind: 'internal' }
  | { kind: 'panel-title'; panel: string }
  | { kind: 'tag'; panel: string }
  | { kind: 'subtitle' } | { kind: 'caption' }
  | { kind: 'panel-note'; panel: string; note: string }
  | { kind: 'page-note'; note: string }
  /** A title drawn once for a collected title run (`meta.compose.collectedAxes`, by the run's `id`). */
  | { kind: 'axis-title'; run: string }
/**
 * A run of plots whose axes (or axis titles) one group collects (`LayoutSpec.axes`, `LayoutSpec.axisTitles`): `kept`
 * draws it for every member. An axis run's members are tied with `matches`, so they zoom together; a title run's
 * title is drawn once, by the kept axis (`native`) or as one annotation across the members (`annotation`).
 */
export interface CollectedAxisRun {
  /** Stable within the result: `<group>|<kind>|<side>|<kept panel>`. */
  id: string
  kind: 'axes' | 'titles'
  letter: 'x' | 'y'
  side: 'bottom' | 'top' | 'left' | 'right'
  /** The recipe composition's id, or `root`, `root.2`, … by child index for a group without one. */
  group: string
  kept: { panel: string; axis: string; output: string }
  /** Every member, the kept one included: its panel, source axis id and output axis id. */
  members: Array<{ panel: string; axis: string; output: string }>
  title?: 'native' | 'annotation'
}
export interface PanelMeta {
  id: string
  /** The plotting area (the panel's axis domains). */
  rect: Rect
  /** The plotting area plus the colour-bar strips of its track (guides plan, Task 5); the panel's card covers it. */
  cell: Rect
  axes: { x: string[]; y: string[] }
  /** Source axis id to output axis id. */
  axisMap: Record<string, string>
  /** Source colour-axis id to output id (guides plan, M4); a collected axis maps to the axis it merged into. */
  colorAxes?: Record<string, string>
  shapeStart: number
  shapeCount: number
  /** Original source indexes when a shape list contains skipped entries. Otherwise offset equals source index. */
  shapeSourceIndices?: number[]
  meta?: unknown
}
/** A placed node, or an unused declared area or fixed-grid cell (`vacancy`, add-only). */
export interface SlotMeta {
  kind: 'panel' | 'spacer' | 'vacancy'
  id: string | null
  parent: string | null
  index: number
  rect: Rect
  addTarget?: { into: string; at: number }
}
/**
 * Where a dragged legend or colour bar stays (guides plan, M3): its anchor point as fractions of the whole figure
 * (Plotly's container coordinates, y up), with the anchors it had when dragged.
 */
export interface GuidePosition { x: number; y: number; xanchor: 'left' | 'center' | 'right'; yanchor: 'top' | 'middle' | 'bottom' }
/** A Plotly legend of the composed figure and who owns it (guides plan, M2): a plot, or a collect scope. */
export interface LegendMeta {
  id: string
  /** A scope's `composition` is the id of the group that starts it (null without one); `panels` lists its panels in creation order. */
  owner: { kind: 'panel'; panel: string } | { kind: 'scope'; composition: string | null; panels: string[] }
  /** The box size, in px, its room was planned for: compose's estimate, or the size the editor measured (v0.3 Task 18). */
  estimate: { width: number; height: number }
}
export interface ComposeMeta {
  version: '0.2'
  panels: PanelMeta[]
  traces: Array<{ panel: string; index: number }>
  annotations: AnnotationOwner[]
  slots: SlotMeta[]
  activeLinkIds: string[]
  /** One entry per drawn legend, in id order (`legend`, `legend2`, …). */
  legends: LegendMeta[]
  /** The collected axis and title runs, when any group sets `axes` or `axisTitles` (omitted otherwise). */
  collectedAxes?: CollectedAxisRun[]
  /**
   * Each shared colour axis written (`coloraxis`, `coloraxis2`, …) and the panel and source axis it belongs to: the
   * one that stands when collected axes merge (guides plan, M4; review P2). A drag of its bar is stored there.
   */
  colorAxes?: Array<{ id: string; panel: string; axis: string }>
}
