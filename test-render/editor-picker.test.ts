// Layout picker, Tasks 12–13: the demo's Layout panel, through its visible controls, on both bundles.
import { describe, it } from 'vitest'
import { EDITOR_CHECKS } from './checks'
import { useBrowser, withEditor } from './serve'

useBrowser()

const IDS = [
  'editor-layout-shapes', 'editor-layout-ratio', 'editor-layout-centre-equal', 'editor-layout-custom', 'editor-layout-keyboard',
  'editor-layout-target', 'editor-layout-mark-after-undo', 'editor-layout-isolated-slot', 'editor-layout-refill', 'editor-layout-walkthrough',
]

describe.each(['plotly2', 'plotly4'])('the Layout panel with %s', bundle => {
  for (const id of IDS) it(id, () => withEditor(bundle, EDITOR_CHECKS[id]!.run, EDITOR_CHECKS[id]!.opts))
})
