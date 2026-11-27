// Axis collection in the editor (axis-collection plan, Tasks 10-13), on both bundles.
import { describe, it } from 'vitest'
import { EDITOR_CHECKS } from './checks'
import { useBrowser, withEditor } from './serve'

useBrowser()

const IDS = ['editor-collect-command', 'editor-collect-zoom', 'editor-collect-lifecycle', 'editor-collect-titles', 'editor-collect-sizes',
  'editor-collect-toggle-keeps-titles']

describe.each(['plotly2', 'plotly4'])('axis collection in the editor with %s', bundle => {
  for (const id of IDS) it(id, () => withEditor(bundle, EDITOR_CHECKS[id]!.run, EDITOR_CHECKS[id]!.opts))
})
