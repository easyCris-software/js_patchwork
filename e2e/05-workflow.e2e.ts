// The release gate (editor usability spec §7), headed on both bundles: the same shared walkthrough the headless
// render suite runs (test-render/workflow.test.ts), from the reader with the Counts legend variant, then the ordinary
// link without it. Coverage is recorded only after every assertion and download in it passed.
import { describe, expect, it } from 'vitest'
import { arrangeExampleWithVisibleControls, editPlainExample, LEGEND_VARIANT, readerPath, readerReady } from '../test-render/checks/workflow'
import { feature, useHarness } from './harness'

useHarness()

describe.each(['plotly2', 'plotly4'] as const)('the release walkthrough with %s', bundle => {
  it('workflow-arrange-example', () => feature('workflow-arrange-example', bundle, 'compose', async page => {
    await arrangeExampleWithVisibleControls(page)
    // The ordinary link, without the legend variant, from a fresh reader.
    await page.goto(new URL(`/${readerPath(bundle, false)}`, page.url()).href)
    await page.waitForFunction(readerReady, undefined, { timeout: 20000 })
    expect(await page.evaluate(() => (window as any).__composeError ?? null)).toBeNull()
    await editPlainExample(page)
  }, { variant: LEGEND_VARIANT }))
})
