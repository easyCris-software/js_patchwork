import { describe, it } from 'vitest'
import { EDITOR_CHECKS } from './checks'
import { useBrowser, withEditor } from './serve'

useBrowser()

const IDS = ['editor-select', 'editor-swap-drag', 'editor-swap-keyboard', 'editor-add-action', 'editor-add-remove-replace', 'editor-cards-follow-resize', 'editor-zoom-inside-plot']

describe.each(['plotly2', 'plotly4'])('editor cards with %s', bundle => {
  for (const id of IDS) it(id, () => withEditor(bundle, EDITOR_CHECKS[id]!.run, EDITOR_CHECKS[id]!.opts))
})
