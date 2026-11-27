// The release gate (editor usability spec §7), headless on both bundles. The headed run calls the same functions
// through e2e/harness.ts `feature(..., 'compose', ...)` once Task 19 registers the workflow.
import { describe, it } from 'vitest'
import { arrangeExampleWithVisibleControls, editPlainExample, readerPath, readerReady } from './checks/workflow'
import { openPage, useBrowser } from './serve'

useBrowser()

// Skipped until Task 18 adds Edit this figure, its final prerequisite; Task 19 removes the skip. On the base both
// fail for the intended reason: "the reader draws the Counts legend: expected 0 to be 1" and "the reader offers
// Edit this figure: expected 0 to be 1" (checked 2026-11-27 at 067f77e on both bundles).
describe.each(['plotly2', 'plotly4'])('a person arranges the example with %s', bundle => {
  it.skip('starting from the reader with the Counts legend, using visible controls only', () =>
    openPage(readerPath(bundle, true), readerReady, arrangeExampleWithVisibleControls), 120000)
  it.skip('Edit this figure opens the ordinary example', () => openPage(readerPath(bundle, false), readerReady, editPlainExample))
})
