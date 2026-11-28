import { keyFromAxisId } from '../axes'
import { composeRecipeDrawn } from '../recipe/compose-recipe'
import { parseRecipe } from '../recipe/parse'
import { resolveSource } from '../recipe/sources'
import { addNote } from '../recipe/edits'
import { movePanel, swapNodes } from '../recipe/structure'
import { allPanels, findNode } from '../recipe/tree'
import type { Recipe, RecipeComposition, RecipeNode, SourceMap } from '../recipe/types'
import type { ComposeMeta, ComposeResult, Layout } from '../types'
import { commands, layoutTarget, resetGuides, type CommandContext, type CommandOutcome } from './commands'
import { History } from './history'
import { createOverlay, GRIP_HELP, holeOf } from './overlay'
import { mapEvent, type PlotlyEvent } from './map-events'
import { legendBoxes, liveAnnotationSize, liveAxisFacts, pageBounds, plotArea } from './plotly-facts'
import { arrangeLayout, exportCopy, renderCopy } from './render-copy'
import { Renderer, type View } from './renderer'
import { EditorError, type CommandResult, type Editor, type EditorEvents, type EditorMode, type EditorOptions } from './types'

type GraphDiv = HTMLDivElement & {
  on?(event: string, fn: (data: unknown) => void): void
  removeListener?(event: string, fn: (data: unknown) => void): void
}
type Listeners = { [K in keyof EditorEvents]: Set<(payload: EditorEvents[K]) => void> }

const newDocumentId = () => `doc-${Math.random().toString(36).slice(2)}`

/** `mode` itself, or a TypeError for anything that is not a mode (a host may call from plain JavaScript). */
function checkMode(mode: unknown): EditorMode {
  if (mode !== 'arrange' && mode !== 'explore') throw new TypeError(`unknown editor mode "${String(mode)}": expected arrange or explore`)
  return mode
}

/** Trace types whose plots keep their own drags in both modes, so a press on their body never moves them (Task 5). */
const NATIVE_DRAGS: ReadonlySet<string> = new Set(['sankey', 'parcoords', 'parcats'])

/** Deep equality of two recipes, ignoring key order. */
function sameRecipe(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) return false
  const ka = Object.keys(a).filter(k => (a as Record<string, unknown>)[k] !== undefined)
  const kb = Object.keys(b).filter(k => (b as Record<string, unknown>)[k] !== undefined)
  return ka.length === kb.length && ka.every(k => sameRecipe((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
}

/**
 * An editor over a recipe, rendered into `element` with the host's Plotly.
 * The recipe is the source of truth: every edit (drag, text, zoom, legend
 * click, command) becomes one recipe operation and one undo step, and the
 * figure is recomposed and re-rendered from it.
 */
export function createEditor(element: HTMLElement, options: EditorOptions): Editor {
  const { plotly } = options
  parseRecipe(options.recipe)
  /** What a drag across a plot does (see `EditorOptions.mode`); arranging by default. */
  let mode = checkMode(options.mode ?? 'arrange')
  let sources = options.sources
  const history = new History(options.recipe, options.historyLimit ?? 100)
  let selection: string[] = []
  let documentId = newDocumentId()
  let selectionEpoch = 0
  let renders = 0
  let disposed = false
  const listeners: Listeners = { change: new Set(), selection: new Set(), warning: new Set(), render: new Set(), add: new Set(), command: new Set() }
  /** Calls each listener; one that throws is reported asynchronously and never breaks the editor. */
  const emit = <K extends keyof EditorEvents>(event: K, payload: EditorEvents[K]) => {
    for (const fn of [...listeners[event]]) {
      try { fn(payload) } catch (error) { setTimeout(() => { throw error }) }
    }
  }
  const check = () => { if (disposed) throw new EditorError('destroyed', 'This editor was destroyed.') }

  if (getComputedStyle(element).position === 'static') element.style.position = 'relative'
  const plotDiv = document.createElement('div') as GraphDiv
  plotDiv.className = 'jsp-plot'
  plotDiv.style.cssText = 'width:100%;height:100%'
  const overlay = document.createElement('div')
  overlay.className = 'jsp-overlay'
  overlay.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;pointer-events:none'
  element.append(plotDiv, overlay)

  const renderer = new Renderer(plotly, plotDiv)
  const confirmed = () => {
    const view = renderer.current
    return !renderer.transitioning && view?.recipe === history.current && view.sources === sources && view.document === documentId ? view : undefined
  }
  const overlayApi = createOverlay(overlay, {
    swap: (a, b) => { if (confirmed()) api.apply(r => swapNodes(r, a, b), 'swap') },
    move: async (id, neighbour) => {
      const doc = documentId
      while (renderer.transitioning && !disposed) await renderer.settled()
      if (disposed || doc !== documentId || !confirmed()) return
      const target = neighbour()
      if (target === undefined) return
      // A key for an empty cell moves the panel into it; a node id swaps (Task 11). Never a cell key to swapNodes.
      const hole = holeOf(target)
      if (hole) api.apply(r => movePanel(r, id, hole), 'move')
      else api.apply(r => swapNodes(r, id, target), 'swap')
    },
    select: (id, add) => api.select([id], { add }),
    deselect: () => {
      if (selection.length === 0) return false
      api.select([])
      return true
    },
    add: (into, at) => { if (confirmed()) emit('add', { into, at }) },
    text: (px, py) => addTextAt(px, py),
    interrupted: () => emit('warning', { code: 'move-reverted', message: 'That move could not be saved; drag it again.' }),
    // The × or Delete on a grip: one undo step, reported as a command result (Task 11). A second press on a control
    // whose panel is already gone, before the redraw, does nothing; so does a press while the plot redraws.
    remove: id => {
      const found = confirmed() ? findNode(history.current, id) : undefined
      if (found?.node.kind !== 'panel') return undefined
      const result = run('remove', ctx => commands.remove({ ...ctx, selection: [id] }))
      emit('command', { cause: 'remove', result })
      if (!(result.ok && result.changed)) return undefined
      // The blank takes the removed panel's place in the tree.
      let node: RecipeNode = history.current.root
      for (const i of found.path) node = (node as RecipeComposition).children[i]!
      return node.kind === 'spacer' ? node.id : undefined
    },
    place: (id, into, at) => { if (confirmed()) api.apply(r => movePanel(r, id, { into, at }), 'move') },
  })
  /**
   * Adds a note reading "Text" where add-text mode was clicked: a panel note in panel-local coordinates when
   * the click is inside a panel's plotting area, else a page note in paper coordinates.
   */
  const addTextAt = (px: number, py: number) => {
    const view = confirmed()
    if (!view || disposed) return
    const { l, t, w, h } = plotArea(plotDiv)
    if (w <= 0 || h <= 0) return
    const x = (px - l) / w, y = 1 - (py - t) / h
    const meta = (view.figure.layout.meta as { compose: ComposeMeta }).compose
    const panel = meta.panels.find(p => x >= p.rect.x0 && x <= p.rect.x1 && y >= p.rect.y0 && y <= p.rect.y1 && p.rect.x1 > p.rect.x0 && p.rect.y1 > p.rect.y0)
    const note = panel
      ? { text: 'Text', x: (x - panel.rect.x0) / (panel.rect.x1 - panel.rect.x0), y: (y - panel.rect.y0) / (panel.rect.y1 - panel.rect.y0) }
      : { text: 'Text', x, y }
    api.apply(r => addNote(r, panel ? panel.id : 'page', note).recipe, 'add-text')
  }
  /** Drops selected panels the recipe no longer has, and announces the change. */
  const pruneSelection = () => {
    const panels = new Set(allPanels(history.current).map(p => p.id))
    const kept = selection.filter(id => panels.has(id))
    if (kept.length !== selection.length) { selection = kept; emit('selection', { ids: [...selection] }) }
  }
  /** Redraws the cards for the confirmed view: positions, handle labels, selection. */
  const refreshOverlay = () => {
    const view = renderer.current
    if (!view || disposed) return
    const meta = (view.figure.layout.meta as { compose: ComposeMeta }).compose
    const annotations = (view.figure.layout.annotations as Layout[] | undefined) ?? []
    const tags: Record<string, string> = {}, titles: Record<string, string> = {}
    meta.annotations.forEach((owner, i) => {
      if (owner.kind === 'tag') tags[owner.panel] = String(annotations[i]?.text ?? '')
      if (owner.kind === 'panel-title') titles[owner.panel] = String(annotations[i]?.text ?? '')
    })
    const labels = Object.fromEntries(meta.panels.map(p => [p.id, `Panel ${tags[p.id] || p.id}${titles[p.id] ? `, ${titles[p.id]}` : ''}: ${GRIP_HELP}`]))
    pruneSelection()
    Object.assign(overlay.style, { left: `${plotDiv.offsetLeft}px`, top: `${plotDiv.offsetTop}px`, width: `${plotDiv.offsetWidth}px`, height: `${plotDiv.offsetHeight}px` })
    // Plots that keep their own drags (sankey nodes, parcoords axes and brushes, parcats) never move by their body.
    const native = new Set(meta.traces.filter((_, i) => NATIVE_DRAGS.has(String(view.figure.data[i]?.type))).map(t => t.panel))
    overlayApi.setArrange(mode === 'arrange')
    overlayApi.update({
      area: plotArea(plotDiv), slots: meta.slots, labels, selection,
      bodies: Object.fromEntries(meta.panels.filter(p => !native.has(p.id)).map(p => [p.id, p.rect])),
      plots: Object.fromEntries(meta.panels.map(p => [p.id, p.rect])),
      names: Object.fromEntries(meta.panels.map(p => [p.id, `Panel ${tags[p.id] || p.id}`])),
      ...(view.recipe.root.children.length === 0 && { emptyRoot: view.recipe.root.id }),
    })
  }
  const userConfig = options.plotlyConfig ?? {}
  /** Navigation buttons that would only fight a locked axis or start a selection while arranging. */
  const NAVIGATION = ['zoom2d', 'pan2d', 'select2d', 'lasso2d', 'zoomIn2d', 'zoomOut2d', 'autoScale2d']
  /**
   * Plotly's own camera and its cloud controls (Plotly 4 shows "Share chart..." by default, uploading the figure). The
   * editor's one publication export is `exportImage`, which draws the canonical figure without editor chrome, so these
   * are removed in every mode, whatever the host's config asks for (editor usability §5, Task 16).
   */
  const NATIVE_EXPORT = ['toImage', 'sendDataToCloud', 'sendChartToCloud', 'editInChartStudio']
  // Arrange hides the modebar: with the axes locked its remaining buttons do nothing useful, and it covered the
  // top-right grip (Task 6). Explore keeps the host's own modebar settings, less Plotly's export and cloud buttons.
  const configFor = (m: EditorMode) => m === 'explore' ? config : {
    ...config, scrollZoom: false, displayModeBar: false, modeBarButtonsToRemove: [...config.modeBarButtonsToRemove, ...NAVIGATION],
  }
  // A host's own button groups replace Plotly's, and Plotly does not apply modeBarButtonsToRemove to them: they lose
  // the native export and cloud buttons here; the host's own button objects stay (M5 gate).
  const ownGroups = Array.isArray(userConfig.modeBarButtons)
    ? { modeBarButtons: (userConfig.modeBarButtons as unknown[]).map(group => (Array.isArray(group) ? group.filter(b => !(typeof b === 'string' && NATIVE_EXPORT.includes(b))) : group)) }
    : {}
  const config = {
    ...userConfig,
    ...ownGroups,
    // No cloud Share or "Edit chart" link either, whatever the host's config asks for (spec §5; M5 gate).
    showSendToCloud: false,
    ...('showLink' in userConfig && { showLink: false }),
    ...('showEditInChartStudio' in userConfig && { showEditInChartStudio: false }),
    edits: {
      ...((userConfig.edits as Record<string, unknown> | undefined) ?? {}),
      annotationPosition: true,
      annotationText: true,
      axisTitleText: options.axisTitlePlaceholders ?? true,
      colorbarPosition: true,
      legendPosition: true,
      titleText: true,
    },
    doubleClick: 'autosize',
    // Plotly's tips ("Double-click on legend to isolate one trace") covered the toolbar and the legend (Task 6).
    showTips: false,
    modeBarButtonsToRemove: [...((userConfig.modeBarButtonsToRemove as string[] | undefined) ?? []), 'resetScale2d', ...NATIVE_EXPORT],
  }

  /** The plot's pixel size (the element's content box): the figure's size unless the recipe fixes one. */
  const size = () => {
    const width = Math.round(plotDiv.clientWidth), height = Math.round(plotDiv.clientHeight)
    return { ...(width > 0 && { width }), ...(height > 0 && { height }) }
  }
  // The canonical figure belongs to the current recipe, even while Plotly draws the previous one.
  let cached: { recipe: Recipe; sources: SourceMap; sizeKey: string; figure: ComposeResult } | undefined
  const hasDraggedGuides = (r: Recipe) => {
    const visit = (n: Recipe['root'] | Recipe['root']['children'][number]): boolean =>
      n.kind !== 'spacer' && (n.legend !== undefined || (n.kind === 'panel' ? n.colorbars !== undefined : n.children.some(visit)))
    return visit(r.root)
  }
  type Margins = { t: number; r: number; b: number; l: number }
  /** The margins each composed figure placed its dragged guides with. */
  const placedWith = new WeakMap<ComposeResult, Margins>()
  // Measurements belong to the recipe, sources and content box that produced them. A new state (including undo)
  // starts from the core layout, so a previous layout's margins cannot move a newly restored guide.
  type Measurements = {
    recipe: Recipe; sources: SourceMap; size: string
    boxes?: Map<string, { width: number; height: number }>
    margins?: Margins
    marginCorrected: boolean
  }
  let measurements: Measurements | undefined
  const projection = () => {
    const recipe = history.current, dimensions = size(), dims = JSON.stringify(dimensions)
    if (!measurements || measurements.recipe !== recipe || measurements.sources !== sources || measurements.size !== dims) {
      measurements = { recipe, sources, size: dims, marginCorrected: false }
    }
    const hint = measurements.margins, boxes = measurements.boxes
    const sizeKey = JSON.stringify([dimensions, hint ?? null, boxes ? [...boxes] : null])
    if (!cached || cached.recipe !== recipe || cached.sources !== sources || cached.sizeKey !== sizeKey) {
      const figure = composeRecipeDrawn(recipe, sources, { ...options.composeOptions, ...dimensions }, hint, boxes)
      placedWith.set(figure, hint ?? (figure.layout.margin as Margins))
      cached = { recipe, sources, sizeKey, figure }
    }
    return cached
  }
  /** Grow measured legend strips once. Their new width can change the drawn margins, so allow a margin
   * correction on the resulting layout even if the legend and margins initially changed together. */
  const followMargins = (view: View) => {
    const state = measurements
    if (!state || state.recipe !== view.recipe || state.sources !== view.sources || state.size !== renderedSize || state.size !== JSON.stringify(size())) return
    const bounds = pageBounds(plotDiv)
    if (bounds === undefined) return
    const margins: Margins = { l: bounds.l, t: bounds.t, r: bounds.width - bounds.l - bounds.w, b: bounds.height - bounds.t - bounds.h }
    const used = placedWith.get(view.figure)
    const marginsMoved = hasDraggedGuides(view.recipe) && used !== undefined && (['t', 'r', 'b', 'l'] as const).some(k => Math.abs(margins[k] - used[k]) > 0.5)
    const grown = state.boxes ? undefined : grownLegends(view)
    if (grown?.size) {
      state.boxes = grown
      state.marginCorrected = false
    } else if (marginsMoved && !state.marginCorrected) {
      state.marginCorrected = true
    } else return
    if (marginsMoved) state.margins = margins
    render()
  }
  const grownLegends = (view: View) => {
    const grown = new Map<string, { width: number; height: number }>()
    const legends = (view.figure.layout.meta as { compose?: ComposeMeta } | undefined)?.compose?.legends ?? []
    const drawn = legendBoxes(plotDiv)
    for (const legend of legends) {
      const box = drawn.get(legend.id), owner = legend.owner.kind === 'panel' ? legend.owner.panel : legend.owner.composition
      if (box === undefined || owner === null) continue
      if (box.width > legend.estimate.width + 1 || box.height > legend.estimate.height + 1) {
        grown.set(owner, { width: Math.max(box.width, legend.estimate.width), height: Math.max(box.height, legend.estimate.height) })
      }
    }
    return grown
  }

  // ---- Plotly events, bound to the view that emitted them.
  let installed: Array<[string, (data: unknown) => void]> = []
  let installedGeneration = 0
  const onPlotlyEvent = (view: View, event: PlotlyEvent) => {
    // Ignore events from a superseded view, during a transition, after a document change or disposal.
    if (disposed || confirmed()?.generation !== view.generation) return
    const ctx = {
      recipe: view.recipe, figure: view.figure, sources: view.sources,
      facts: (out: string) => liveAxisFacts(plotDiv, keyFromAxisId(out)),
      annotationSize: (index: number) => liveAnnotationSize(plotDiv, index),
      pageBounds: () => (drawnBounds?.generation === view.generation ? drawnBounds.bounds : undefined),
    }
    let mapped
    try { mapped = mapEvent(event, ctx) } catch { render(); return }
    for (const w of mapped.warnings) emit('warning', w)
    if (mapped.apply) {
      let next: Recipe
      try { next = mapped.apply(history.current); parseRecipe(next) } catch { render(); return }
      if (sameRecipe(next, history.current)) { if (mapped.revert) render(); return }
      history.push(next, mapped.cause, mapped.coalesceKey === undefined ? {} : { coalesceKey: mapped.coalesceKey })
      emit('change', { recipe: history.current, cause: mapped.cause })
      render()
    } else if (mapped.revert) {
      render()
    }
  }
  const install = (view: View) => {
    if (installedGeneration === view.generation) return
    installedGeneration = view.generation
    for (const [name, fn] of installed) plotDiv.removeListener?.(name, fn)
    installed = [
      ['plotly_relayout', data => onPlotlyEvent(view, { type: 'relayout', data: data as Record<string, unknown> })],
      ['plotly_restyle', data => onPlotlyEvent(view, { type: 'restyle', data: data as [Record<string, unknown>, number[]] })],
      ['plotly_update', data => {
        const update = data as { data?: [Record<string, unknown>, number[]]; layout?: Record<string, unknown> }
        onPlotlyEvent(view, { type: 'update', data: { data: update.data, layout: update.layout ?? {} } })
      }],
    ]
    for (const [name, fn] of installed) plotDiv.on?.(name, fn)
  }

  // ---- Rendering: one serialized queue; the latest state wins.
  let emittedGeneration = 0
  let drawnBounds: { generation: number; bounds: ReturnType<typeof pageBounds> } | undefined
  let requested = 0
  let announced = new Set<string>() // compose warnings already emitted for this document
  let renderedSize = ''
  let renderedOwners: string | undefined
  const render = () => {
    if (disposed) return
    const request = ++requested
    const started = performance.now()
    renderer.request(() => {
      const recipe = history.current, src = sources
      const owners = revisions(recipe, src)
      if (owners !== renderedOwners) { if (renderedOwners !== undefined) selectionEpoch++; renderedOwners = owners }
      renderedSize = JSON.stringify(size())
      const { figure } = projection()
      const copy = renderCopy(figure, recipe, src, { document: documentId, selectionEpoch, generation: ++renders })
      // Arranging locks every axis and sets the drag mode in the drawn copy only: a drag across a plot neither zooms,
      // pans nor selects, while legends, colour bars and notes still drag. The recipe and figure are untouched.
      const layout = mode === 'arrange' ? arrangeLayout(copy.layout) : copy.layout
      return { figure, recipe, sources: src, document: documentId, data: copy.data, layout, config: configFor(mode) }
    }).then(view => {
      if (disposed || view.generation === emittedGeneration) return
      emittedGeneration = view.generation
      // The plotting area this view was drawn with: a guide drag is measured against it (guides plan, M3).
      drawnBounds = { generation: view.generation, bounds: pageBounds(plotDiv) }
      install(view)
      refreshOverlay()
      followMargins(view)
      const current = new Set(view.figure.warnings.map(w => JSON.stringify(w)))
      for (const w of view.figure.warnings) if (!announced.has(JSON.stringify(w))) emit('warning', w)
      announced = current
      emit('render', { generation: view.generation, ms: performance.now() - started })
    }, error => {
      if (disposed || request !== requested) return
      overlayApi.setTextMode(false)
      overlayApi.update({ area: { l: 0, t: 0, w: 0, h: 0 }, slots: [], labels: {}, selection: [] })
      emit('warning', { code: 'render-failed', message: `Rendering failed: ${(error as Error)?.message ?? String(error)}` })
    })
  }

  const resize = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(() => {
    if (!disposed && JSON.stringify(size()) !== renderedSize) render()
  })
  resize?.observe(plotDiv)
  render()

  /** Each panel's source key and revision, sorted: a change invalidates point selections; a pure swap does not. */
  function revisions(recipe: Recipe, src: SourceMap) {
    return allPanels(recipe).map(p => `${p.id}=${p.source}@${resolveSource(src, p.source)?.revision ?? ''}`).sort().join('|')
  }

  /**
   * Runs a command against the confirmed view; a success is committed as one undo step. Commands read live axis
   * facts from the plot, so they wait (`not-ready`) until the plot shows the current recipe and sources.
   */
  const run = (cause: string, fn: (ctx: CommandContext) => CommandOutcome): CommandResult => {
    check()
    const view = renderer.current
    if (!view) return { ok: false, code: 'not-ready', reason: 'The editor has not rendered yet.' }
    if (renderer.transitioning || view.recipe !== history.current || view.sources !== sources) {
      return { ok: false, code: 'not-ready', reason: 'The editor is still drawing the latest change; try again after the next render.' }
    }
    const project = (r: Recipe) => composeRecipeDrawn(r, sources, { ...options.composeOptions, ...size() })
    const outcome = fn({ recipe: history.current, sources, figure: view.figure, selection, gd: plotDiv, project })
    const { result, next, unchanged } = outcome
    if (!result.ok || next === undefined) return result
    // The one place a no-op is decided (editor usability §1): an edit that leaves the recipe as it is commits nothing,
    // so it emits no change, renders nothing and keeps Undo and Redo as they were.
    if (unchanged !== undefined && sameRecipe(next, history.current)) return { ok: true, changed: false, ...unchanged, warnings: result.warnings }
    api.apply(() => next, cause)
    return result
  }

  const api: Editor = {
    matchAppearance: parts => run('match-appearance', ctx => commands.matchAppearance(ctx, parts)),
    equalSizes: dimension => run('equal-sizes', ctx => commands.equalSizes(ctx, dimension)),
    makeUniform: () => run('make-uniform', ctx => commands.makeUniform(ctx)),
    copyRange: letter => run('copy-range', ctx => commands.copyRange(ctx, letter)),
    linkAxes: letter => run('link-axes', ctx => commands.linkAxes(ctx, letter)),
    unlinkAxes: letter => run('unlink-axes', ctx => commands.unlinkAxes(ctx, letter)),
    resetGuides: () => run('reset-guides', ctx => resetGuides(ctx)),
    removeSelected: () => run('remove', ctx => commands.remove(ctx)),
    collectAxes: (axes, axisTitles) => run('collect-axes', ctx => commands.collectAxes(ctx, axes, axisTitles)),
    arrange: choice => run('arrange', ctx => commands.arrange(ctx, choice)),
    layoutTarget(prefer) { check(); return layoutTarget(history.current, selection, prefer) },
    get recipe() { return history.current },
    get mode() { return mode },
    setMode(next) {
      check()
      if (checkMode(next) === mode) return
      mode = next
      overlayApi.setArrange(mode === 'arrange') // a plot drag in progress ends with the mode
      render()
    },
    get figure() { check(); return projection().figure },
    get selection() { return [...selection] },
    get canUndo() { return history.canUndo },
    get canRedo() { return history.canRedo },
    apply(fn, cause = 'apply') {
      check()
      const next = fn(history.current)
      parseRecipe(next)
      if (sameRecipe(next, history.current)) return
      history.push(next, cause)
      emit('change', { recipe: history.current, cause })
      render()
    },
    select(ids, opts = {}) {
      check()
      const panels = new Set(allPanels(history.current).map(p => p.id))
      const valid = ids.filter(id => panels.has(id))
      if (opts.add) {
        const next = [...selection]
        for (const id of valid) { const i = next.indexOf(id); if (i >= 0) next.splice(i, 1); else next.push(id) }
        selection = next
      } else {
        selection = [...new Set(valid)]
      }
      emit('selection', { ids: [...selection] })
      refreshOverlay()
    },
    async exportImage({ format, scale }) {
      check()
      // ResizeObserver may not have fired yet. Await the render for the actual content box.
      do {
        if (JSON.stringify(size()) !== renderedSize) render()
        await renderer.settled()
        check()
      } while (renderer.transitioning || JSON.stringify(size()) !== renderedSize)
      const view = confirmed()
      if (!view) throw new EditorError('render-failed', 'The current figure could not be drawn for export.')
      const figure = view.figure
      const meta = (figure.layout.meta as { compose: ComposeMeta }).compose
      if (meta.panels.length === 0) throw new EditorError('empty-figure', 'There are no panels to export.')
      const { width, height } = figure.layout as { width?: number; height?: number }
      return plotly.toImage(exportCopy(figure), { format, ...(width !== undefined && { width }), ...(height !== undefined && { height }), ...(scale !== undefined && { scale }) })
    },
    startText() {
      check()
      overlayApi.setTextMode(true)
    },
    cancelText() {
      check()
      overlayApi.setTextMode(false)
    },
    setRecipe(recipe) {
      check()
      parseRecipe(recipe)
      history.reset(recipe)
      selection = []
      announced = new Set()
      documentId = newDocumentId()
      selectionEpoch = 0
      emit('selection', { ids: [] })
      render()
    },
    setSources(next) {
      check()
      sources = next
      cached = undefined
      render()
    },
    undo() {
      check()
      const recipe = history.undo()
      if (recipe) { emit('change', { recipe, cause: 'undo' }); render() }
    },
    redo() {
      check()
      const recipe = history.redo()
      if (recipe) { emit('change', { recipe, cause: 'redo' }); render() }
    },
    on(event, fn) {
      check()
      const set = listeners[event] as Set<typeof fn>
      set.add(fn)
      return () => { set.delete(fn) }
    },
    destroy() {
      check()
      disposed = true
      renderer.dispose()
      resize?.disconnect()
      for (const [name, fn] of installed) plotDiv.removeListener?.(name, fn)
      installed = []
      for (const set of Object.values(listeners)) set.clear()
      overlayApi.destroy()
      plotly.purge(plotDiv)
      plotDiv.remove()
      overlay.remove()
    },
  }
  return api
}
