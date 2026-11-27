// The release gate (editor usability spec §7), headless on both bundles. The headed run calls the same functions
// through e2e/harness.ts `feature('workflow-arrange-example', …, 'compose', …)` in e2e/05-workflow.e2e.ts.
import { describe, it } from 'vitest'
import { arrangeExampleWithVisibleControls, editPlainExample, readerPath, readerReady } from './checks/workflow'
import { openPage, useBrowser } from './serve'

useBrowser()

describe.each(['plotly2', 'plotly4'])('a person arranges the example with %s', bundle => {
  it('starting from the reader with the Counts legend, using visible controls only', () =>
    openPage(readerPath(bundle, true), readerReady, arrangeExampleWithVisibleControls), 120000)
  it('Edit this figure opens the ordinary example', () => openPage(readerPath(bundle, false), readerReady, editPlainExample))
})
