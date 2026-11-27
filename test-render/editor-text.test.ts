import { describe, it } from 'vitest'
import { EDITOR_CHECKS } from './checks'
import { useBrowser, withEditor } from './serve'

useBrowser()

const IDS = [
  'editor-axis-title', 'editor-panel-note', 'editor-page-note', 'editor-note-follows-panel', 'editor-note-clear-removes',
  'editor-panel-title-edit', 'editor-title-move', 'editor-title-kept-inside','editor-figure-text-edit', 'editor-layout-text-snaps-back', 'editor-tag-reverts', 'editor-fixed-text-explains',
]

describe.each(['plotly2', 'plotly4'])('editor text with %s', bundle => {
  for (const id of IDS) it(id, () => withEditor(bundle, EDITOR_CHECKS[id]!.run, EDITOR_CHECKS[id]!.opts))
})
