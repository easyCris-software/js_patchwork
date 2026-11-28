import type { DemoRecipe } from '../serve'
import * as body from './body'
import * as cards from './cards'
import * as collect from './collect'
import * as commands from './commands'
import * as document from './document'
import type { Check } from './helpers'
import * as legend from './legend'
import * as remove from './remove'
import * as text from './text'

export type { Check } from './helpers'
export const checks = { ...body, ...remove, ...cards, ...text, ...commands, ...legend, ...document, ...collect }

/**
 * Every editor feature id's check and the demo it opens. The headless render tests and the headed
 * walkthrough (e2e/02-editor.e2e.ts) both run these, so the two cannot drift apart.
 */
export const EDITOR_CHECKS: Record<string, { run: Check; opts?: { recipe?: DemoRecipe; delay?: boolean } }> = {
  'editor-select': { run: checks.editorSelect },
  'editor-swap-drag': { run: checks.editorSwapDrag },
  'editor-swap-keyboard': { run: checks.editorSwapKeyboard },
  'editor-grip-visible': { run: checks.editorGripVisible },
  'editor-remove-keeps-slot': { run: checks.editorRemoveKeepsSlot },
  'editor-remove-by-key': { run: checks.editorRemoveByKey },
  'editor-remove-selected': { run: checks.editorRemoveSelected },
  'editor-remove-last': { run: checks.editorRemoveLast },
  'editor-remove-while-drawing': { run: checks.editorRemoveWhileDrawing, opts: { delay: true } },
  'editor-drop-on-vacancy': { run: checks.editorDropOnVacancy, opts: { recipe: 'bars' } },
  'editor-demo-remove-add': { run: checks.editorDemoRemoveAdd },
  'editor-demo-add-no-sources': { run: checks.editorDemoAddNoSources },
  'editor-grip-clear-legends': { run: checks.editorGripClearOfGuides, opts: { recipe: 'scrolling' } },
  'editor-grip-clear-bars': { run: checks.editorGripClearOfGuides, opts: { recipe: 'bars' } },
  'editor-body-drag-unpainted': { run: checks.editorBodyDragUnpainted, opts: { recipe: 'pies' } },
  'editor-body-drag-cleanup': { run: checks.editorBodyDragCleanup },
  'editor-body-drag-sunburst': { run: checks.editorBodyDragSunburst, opts: { recipe: 'native' } },
  'editor-fixed-text-explains': { run: checks.editorFixedTextExplains },
  'editor-drag-interrupted': { run: checks.editorDragInterrupted, opts: { delay: true } },
  'editor-stale-callback-ignored': { run: checks.editorStaleCallbackIgnored, opts: { delay: true } },
  'editor-legend-arrange': { run: checks.editorLegendArrange },
  'editor-legend-arrange-pies': { run: checks.editorLegendArrangePies, opts: { recipe: 'pies' } },
  'editor-body-drag-swap': { run: checks.editorBodyDragSwap },
  'editor-body-click-selects': { run: checks.editorBodyClickSelects },
  'editor-body-drag-cancels': { run: checks.editorBodyDragCancels },
  'editor-body-drag-spares': { run: checks.editorBodyDragSpares },
  'editor-body-drag-pie': { run: checks.editorBodyDragPie, opts: { recipe: 'pies' } },
  'editor-body-drag-nested': { run: checks.editorBodyDragNested, opts: { recipe: 'nested' } },
  'editor-body-drag-native': { run: checks.editorBodyDragNative, opts: { recipe: 'native' } },
  'editor-add-action': { run: checks.editorAddAction },
  'editor-add-remove-replace': { run: checks.editorAddRemoveReplace },
  'editor-cards-follow-resize': { run: checks.editorCardsFollowResize },
  'editor-zoom-inside-plot': { run: checks.editorZoomInsidePlot },
  'editor-axis-title': { run: checks.editorAxisTitle },
  'editor-panel-note': { run: checks.editorPanelNote },
  'editor-page-note': { run: checks.editorPageNote },
  'editor-note-follows-panel': { run: checks.editorNoteFollowsPanel },
  'editor-note-clear-removes': { run: checks.editorNoteClearRemoves },
  'editor-panel-title-edit': { run: checks.editorPanelTitleEdit },
  'editor-title-move': { run: checks.editorTitleMove },
  'editor-title-kept-inside': { run: checks.editorTitleKeptInside },
  'editor-figure-text-edit': { run: checks.editorFigureTextEdit },
  'editor-layout-text-snaps-back': { run: checks.editorLayoutTextSnapsBack },
  'editor-tag-reverts': { run: checks.editorTagReverts },
  'editor-match-appearance': { run: checks.editorMatchAppearance },
  'editor-equal-sizes': { run: checks.editorEqualSizes },
  'editor-make-uniform': { run: checks.editorMakeUniform },
  'editor-equal-widths-spanning': { run: checks.editorEqualWidthsSpanning },
  'editor-uniform-appearance': { run: checks.editorUniformAppearance, opts: { recipe: 'collect' } },
  'editor-command-outcomes': { run: checks.editorCommandOutcomes, opts: { delay: true } },
  'editor-layout-limited': { run: checks.editorLayoutLimited, opts: { recipe: 'nested' } },
  'editor-already-done': { run: checks.editorAlreadyDone, opts: { recipe: 'collect' } },
  'editor-match-secondary-axis': { run: checks.editorMatchSecondaryAxis },
  'editor-already-done-edges': { run: checks.editorAlreadyDoneEdges, opts: { recipe: 'collect' } },
  'editor-status-feedback': { run: checks.editorStatusFeedback },
  'editor-status-layout-limited': { run: checks.editorStatusLayoutLimited, opts: { recipe: 'nested' } },
  'editor-collect-toggle-keeps-titles': { run: checks.editorCollectToggleKeepsTitles, opts: { recipe: 'nested' } },
  'editor-copy-range': { run: checks.editorCopyRange },
  'editor-copy-range-refused': { run: checks.editorCopyRangeRefused },
  'editor-link-axes': { run: checks.editorLinkAxes },
  'editor-link-suspended': { run: checks.editorLinkSuspended },
  'editor-legend-collected': { run: checks.editorLegendCollected, opts: { recipe: 'collected' } },
  'editor-legend-slices': { run: checks.editorLegendSlices, opts: { recipe: 'pies' } },
  'editor-legend-shape-trace': { run: checks.editorLegendShapeTrace, opts: { recipe: 'pies' } },
  'editor-legend-drag': { run: checks.editorLegendDrag, opts: { recipe: 'bars' } },
  'editor-colorbar-drag': { run: checks.editorColorbarDrag, opts: { recipe: 'bars' } },
  'editor-reset-guides': { run: checks.editorResetGuides, opts: { recipe: 'bars', delay: true } },
  'editor-colour-axis-drag': { run: checks.editorColourAxisDrag, opts: { recipe: 'axes' } },
  'editor-undo-redo': { run: checks.editorUndoRedo },
  'editor-save-reopen': { run: checks.editorSaveReopen },
  'editor-export': { run: checks.editorExport },
  'editor-export-empty': { run: checks.editorExportEmpty },
  'editor-export-png': { run: checks.editorExportPng },
  'editor-export-selection': { run: checks.editorExportSelection },
  'editor-export-failure': { run: checks.editorExportFailure },
  'editor-source-refresh': { run: checks.editorSourceRefresh },
  'editor-missing-source': { run: checks.editorMissingSource },
  'editor-view-state': { run: checks.editorViewState },
  'editor-selection-isolation': { run: checks.editorSelectionIsolation, opts: { delay: true } },
  'editor-collect-command': { run: checks.editorCollectCommand, opts: { recipe: 'collect', delay: true } },
  'editor-collect-zoom': { run: checks.editorCollectZoom, opts: { recipe: 'collect' } },
  'editor-collect-lifecycle': { run: checks.editorCollectLifecycle, opts: { recipe: 'collect', delay: true } },
  'editor-collect-titles': { run: checks.editorCollectTitles, opts: { recipe: 'collect' } },
  'editor-collect-sizes': { run: checks.editorCollectSizes, opts: { recipe: 'nested' } },
}
