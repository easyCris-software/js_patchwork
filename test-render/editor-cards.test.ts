import { describe, it } from 'vitest'
import { EDITOR_CHECKS } from './checks'
import { useBrowser, withEditor } from './serve'

useBrowser()

const IDS = ['editor-select', 'editor-swap-drag', 'editor-swap-keyboard', 'editor-add-action', 'editor-add-remove-replace', 'editor-cards-follow-resize', 'editor-zoom-inside-plot',
  'editor-body-drag-swap', 'editor-body-click-selects', 'editor-body-drag-cancels', 'editor-body-drag-spares', 'editor-body-drag-pie',
  'editor-body-drag-nested', 'editor-body-drag-native', 'editor-grip-visible',
  'editor-drag-interrupted', 'editor-stale-callback-ignored', 'editor-grip-clear-legends', 'editor-grip-clear-bars',
  'editor-body-drag-unpainted', 'editor-body-drag-cleanup', 'editor-body-drag-sunburst',
  'editor-remove-keeps-slot', 'editor-remove-by-key', 'editor-remove-selected', 'editor-remove-last', 'editor-remove-while-drawing', 'editor-drop-on-vacancy',
  'editor-demo-remove-add', 'editor-demo-add-no-sources']

describe.each(['plotly2', 'plotly4'])('editor cards with %s', bundle => {
  for (const id of IDS) it(id, () => withEditor(bundle, EDITOR_CHECKS[id]!.run, EDITOR_CHECKS[id]!.opts))
})
