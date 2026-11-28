import type { LayoutChoice } from '../recipe/layouts'
import type { Recipe, SourceMap } from '../recipe/types'
import type { AxisCollection, ComposeOptions, ComposeResult, ComposeWarning } from '../types'

/** The parts of plotly.js the editor uses. The host passes its own Plotly. */
export interface PlotlyLike {
  react(el: HTMLElement, data: unknown[], layout: unknown, config?: unknown): Promise<unknown>
  purge(el: HTMLElement): void
  toImage(
    figure: { data: unknown[]; layout: unknown },
    opts: { format: 'png' | 'svg' | 'jpeg' | 'webp'; width?: number; height?: number; scale?: number },
  ): Promise<string>
}

export interface EditorOptions {
  plotly: PlotlyLike
  recipe: Recipe
  sources: SourceMap
  /** Host defaults; the recipe's own options win. Not saved with the recipe. */
  composeOptions?: ComposeOptions
  /**
   * The host's Plotly config, merged with the `edits` flags the editor needs. Plotly's modebar is hidden while
   * arranging; while exploring it follows this config, less Plotly's camera and cloud controls (`toImage`,
   * `sendDataToCloud`, `sendChartToCloud`, `editInChartStudio`, `showLink`, `showSendToCloud`), which the editor
   * removes whatever this asks: its one export is `exportImage`. The editor sets the `edits` flags it needs,
   * `doubleClick` and `showTips` itself, and while arranging `scrollZoom` and `displayModeBar`.
   */
  plotlyConfig?: Record<string, unknown>
  /**
   * Plotly's faint "Click to enter … axis title" placeholders (never exported). Default true. `false` also turns
   * off axis-title editing: Plotly offers nothing to click on an untitled axis without its placeholder.
   */
  axisTitlePlaceholders?: boolean
  /** Undo steps kept. Default 100. */
  historyLimit?: number
  /**
   * What a drag across a plot does. `'arrange'` (the default): it moves the plot, by its body or its handle, and never
   * zooms, pans or selects; the axes are locked in the drawn copy only, Plotly's modebar is hidden and a legend click
   * hides nothing. Legends, colour bars, panel titles and notes move by themselves; a sankey, parallel-coordinates or
   * parallel-categories plot keeps its own drags and moves by its handle. `'explore'`: Plotly's zoom and pan, each
   * zoom saved as the panel's range, and legend clicks that show and hide series. Change it with `setMode`. Anything
   * else throws a TypeError.
   */
  mode?: EditorMode
}

/** What a drag across a plot does: move it (`'arrange'`), or zoom and pan (`'explore'`). */
export type EditorMode = 'arrange' | 'explore'

export interface EditorEvents {
  change: { recipe: Recipe; cause: string }
  selection: { ids: string[] }
  warning: ComposeWarning
  render: { generation: number; ms: number }
  /** A blank slot's "Add a plot here" was used; the host picks a source and fills `{ into, at }`. */
  add: { into: string; at: number }
  /**
   * A command the editor ran from its own controls, such as a panel's × or Delete on its grip (cause `remove`): its
   * result, for the host to show as it shows the results of the commands it calls (editor usability, Task 11).
   */
  command: { cause: string; result: CommandResult }
}

/** Why a successful command left the recipe as it was (editor usability spec §1). */
export type NoChangeCode =
  | 'already-matched' | 'already-equal' | 'already-uniform' | 'already-ranged' | 'already-linked' | 'not-linked'
  | 'already-collected' | 'nothing-to-reset' | 'layout-limited'
  /** `arrange`: the group is already laid out as the choice asks (layout picker §4). */
  | 'already-arranged'
  /** `makeUniform`: sizes already agree, but a missing plot's appearance could not be checked (nothing was changed). */
  | 'appearance-unchecked'

/**
 * The group `arrange` acts on now (layout picker §4): the lowest group holding the selection, the root with none; how many
 * plots and groups it lays out, its fillable blanks (drawn spacers and declared vacancies), and the picker choice that
 * describes its layout, absent for a custom one.
 */
export interface LayoutTarget { group: string; cells: number; blanks: number; current?: LayoutChoice }

/**
 * A command's outcome. `changed` says whether a recipe edit was committed (one undo step); an unchanged success adds
 * no undo step and emits no `change` event, and its `code` says why. `message` is a sentence a host can show; a
 * refusal changes nothing and says why in `reason`.
 */
export type CommandResult =
  | { ok: true; changed: true; message: string; warnings: ComposeWarning[] }
  | { ok: true; changed: false; code: NoChangeCode; message: string; warnings: ComposeWarning[] }
  | { ok: false; code: string; reason: string }

export type EditorErrorCode = 'empty-figure' | 'destroyed' | 'render-failed'

/** Thrown by an editor that was destroyed, or asked to export an empty figure. */
export class EditorError extends Error {
  readonly code: EditorErrorCode

  constructor(code: EditorErrorCode, message: string) {
    super(message)
    this.name = 'EditorError'
    this.code = code
  }
}

export interface Editor {
  /** The current recipe. */
  readonly recipe: Recipe
  /** What a drag across a plot does now (see `EditorOptions.mode`). */
  readonly mode: EditorMode
  /** Switches between arranging and exploring; redraws, and changes nothing in the recipe. Throws a TypeError for an
   * unknown mode. */
  setMode(mode: EditorMode): void
  /** The canonical figure for the current recipe, sources and size, available synchronously in a change listener. */
  readonly figure: ComposeResult
  /** Selected panel ids, in selection order; the first is the reference. */
  readonly selection: readonly string[]
  readonly canUndo: boolean
  readonly canRedo: boolean
  /** Applies an operation as one undo step. Rethrows what `fn` throws, leaving the history unchanged. */
  apply(fn: (r: Recipe) => Recipe, cause?: string): void
  /** Selects panels; with `add`, toggles each in or out of the selection. Emits `selection`. */
  select(ids: string[], opts?: { add?: boolean }): void
  /** Copies the reference's styling (axes, text, or both) to the other selected panels. */
  matchAppearance(parts?: Array<'text' | 'axes'>): CommandResult
  /** Evens the selected panels' widths, heights or both by changing track weights. */
  equalSizes(dimension: 'width' | 'height' | 'both'): CommandResult
  /** Match appearance and Equal sizes (both), as one undo step. */
  makeUniform(): CommandResult
  /** Copies the reference's live range on `letter` to the other selected panels; refuses incompatible axes. */
  copyRange(letter: 'x' | 'y'): CommandResult
  /** Links the selected panels' first `letter` axes so they zoom together; refuses incompatible axes. */
  linkAxes(letter: 'x' | 'y'): CommandResult
  /** Removes the selected panels' first `letter` axes from their links. */
  unlinkAxes(letter: 'x' | 'y'): CommandResult
  /** Returns every dragged legend and colour bar to its automatic place, as one undo step (cause `reset-guides`). */
  resetGuides(): CommandResult
  /**
   * Removes the selected panels from the layout as one undo step (cause `remove`), each leaving a blank in its slot
   * that another plot can be dragged into (`removePanel` with `keepSlot`). Refuses with `need-selection` when nothing
   * is selected.
   */
  removeSelected(): CommandResult
  /**
   * Sets which axes and axis titles the lowest group holding the selection collects (the root with nothing selected),
   * as `setAxisCollection` does: `undefined` removes an option, so titles follow axes again. One undo step (cause
   * `collect-axes`); a call that changes nothing adds none.
   */
  collectAxes(axes: AxisCollection | undefined, axisTitles?: AxisCollection | undefined): CommandResult
  /**
   * Lays out the group `layoutTarget()` names as `choice` (layout picker §4), as one undo step (cause `arrange`): plots keep
   * their ids, order and edits. The edit is drawn at the current size and gaps before it is recorded, and refused with
   * `invalid-size` when explicit gaps leave it no room. A repeat pick changes nothing (`already-arranged`); `need-cells`,
   * `too-many-cells` and `bad-value` refuse. Legends and colour bars whose slot moved return to their automatic places,
   * named in a `guides-reset` warning. The selection is kept.
   */
  arrange(choice: LayoutChoice): CommandResult
  /**
   * The group `arrange` would act on now and what it holds (see `LayoutTarget`). `prefer` names the choice a host showed
   * last: it is reported as current while it still describes the group, so two equivalent shapes do not swap places.
   */
  layoutTarget(prefer?: LayoutChoice): LayoutTarget
  /**
   * Exports the canonical figure (no editor chrome, placeholders or transient selections) at its size times `scale`,
   * through the host's `toImage`, as a data URL the host downloads or saves as it likes. Waits for the current
   * render. Rejects with `empty-figure` for no panels or `render-failed` if the latest drawing failed.
   */
  exportImage(opts: { format: 'png' | 'svg' | 'jpeg' | 'webp'; scale?: number }): Promise<string>
  /** Add-text mode: the next click adds a note reading "Text" (a panel note inside a plotting area, else a page note). */
  startText(): void
  /** Leaves add-text mode. */
  cancelText(): void
  /** Opens another document: resets history, selection and transient view state. */
  setRecipe(recipe: Recipe): void
  /** Refreshes the sources without an undo step. */
  setSources(sources: SourceMap): void
  undo(): void
  redo(): void
  on<K extends keyof EditorEvents>(event: K, fn: (payload: EditorEvents[K]) => void): () => void
  /** Removes overlays and listeners, then purges the plot. */
  destroy(): void
}
