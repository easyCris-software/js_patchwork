import { describe, it } from 'vitest'
import { EDITOR_CHECKS } from './checks'
import { useBrowser, withEditor } from './serve'

useBrowser()

const IDS = [
  'editor-match-appearance', 'editor-equal-sizes', 'editor-make-uniform', 'editor-copy-range', 'editor-copy-range-refused',
  'editor-link-axes', 'editor-link-suspended', 'editor-command-outcomes', 'editor-layout-limited', 'editor-already-done',
  'editor-match-secondary-axis', 'editor-already-done-edges', 'editor-status-feedback', 'editor-status-layout-limited',
  'editor-equal-widths-spanning', 'editor-uniform-appearance',
]

describe.each(['plotly2', 'plotly4'])('editor commands with %s', bundle => {
  for (const id of IDS) it(id, () => withEditor(bundle, EDITOR_CHECKS[id]!.run, EDITOR_CHECKS[id]!.opts))
})
