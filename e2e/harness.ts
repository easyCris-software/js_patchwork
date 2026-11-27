import { spawnSync } from 'node:child_process'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium, type Browser, type Page } from 'playwright-core'
import { afterAll, beforeAll, expect } from 'vitest'
import { startServer, type DemoRecipe } from '../test-render/serve'
import { installEditorProbes } from '../test-render/editor-probes'
import { FEATURES } from './features'
import { evidenceDir } from './evidence'

const ROOT = resolve(import.meta.dirname, '..')
export const ARTIFACTS = resolve(ROOT, 'e2e/artifacts')
/** Passing walkthroughs of this invocation; global setup empties it once per run. */
export const BENCH_OUT = evidenceDir(process.env.PATCHWORK_E2E_RUN ?? 'unit-test')
export const COVERED = resolve(BENCH_OUT, 'covered.json')
/** Headed unless E2E_HEADLESS=1. */
export const headed = process.env.E2E_HEADLESS !== '1'
const VIEWPORT = { width: 1000, height: 800 }

/** Headed runs use slowMo 100 ms so the recorded walkthroughs can be followed; `slowMo: 0` is for timed trials. */
export function launchOptions(opts: { headed: boolean; slowMo?: number }): { headless: boolean; slowMo: number } {
  return { headless: !opts.headed, slowMo: opts.slowMo ?? (opts.headed ? 100 : 0) }
}

/** A Chromium for the walkthroughs: headed with slowMo 100 ms unless `E2E_HEADLESS === '1'`. Timed trials pass `{ slowMo: 0 }`. */
export function launch(opts: { slowMo?: number } = {}): Promise<Browser> {
  return chromium.launch(launchOptions({ headed, ...opts }))
}

const state = { base: '', browser: undefined as Browser | undefined, close: undefined as (() => Promise<void>) | undefined }

/** Starts the static server and the browser for this file's walkthroughs. */
export function useHarness(): void {
  beforeAll(async () => {
    const server = await startServer()
    state.base = server.base
    state.close = server.close
    state.browser = await launch()
  })
  afterAll(async () => {
    await state.browser?.close()
    await state.close?.()
  })
}

/** Runs an R script from the repo root; fails with "R not found — set RSCRIPT" when R cannot start. */
export function runR(script: string, ...args: string[]): string {
  const rscript = process.env.RSCRIPT ?? 'Rscript'
  const run = spawnSync(rscript, [resolve(ROOT, script), ...args], { encoding: 'utf8', cwd: ROOT, maxBuffer: 64 * 1024 * 1024 })
  if (run.error) throw new Error(`R not found — set RSCRIPT (${rscript}: ${run.error.message})`)
  if (run.status !== 0) throw new Error(`${script} failed (${run.status}):\n${run.stderr}`)
  return run.stdout
}

/**
 * The browser example page with plotly2 in a separate browser for timed trials: no video recorder and no
 * slowMo, headed or headless like the rest of the run. `close()` closes that browser.
 */
export async function timedPage(): Promise<{ page: Page; browser: Browser; close(): Promise<void> }> {
  if (!state.base) throw new Error('call useHarness() in this file first')
  const browser = await launch({ slowMo: 0 })
  const page = await (await browser.newContext({ viewport: VIEWPORT })).newPage()
  await page.goto(`${state.base}/examples/browser/index.html?plotly=plotly2`)
  await page.waitForFunction(() => (window as any).__composeReady || (window as any).__composeError, undefined, { timeout: 20000 })
  expect(await page.evaluate(() => (window as any).__composeError ?? null)).toBeNull()
  return { page, browser, close: () => browser.close() }
}

/** Pauses so a person watching a headed run can see the result; free when headless. */
export const pause = (page: Page, ms = 400) => (headed ? page.waitForTimeout(ms) : Promise.resolve())

async function record(entry: { id: string; bundle: string }) {
  const covered: Array<{ id: string; bundle: string }> = JSON.parse(await readFile(COVERED, 'utf8'))
  if (!covered.some(c => c.id === entry.id && c.bundle === entry.bundle)) covered.push(entry)
  await writeFile(COVERED, JSON.stringify(covered, null, 1))
}

/**
 * Walks through one registered feature in a fresh browser context, recording video to
 * `e2e/artifacts/<bundle>/<id>/` and a `final.png`. The walkthrough fails on any page error,
 * console error or failed request, and is recorded as covered only after it passes.
 */
export async function feature(
  id: string,
  bundle: 'plotly2' | 'plotly4',
  page: 'compose' | 'editor',
  run: (page: Page) => Promise<void>,
  /** `variant`: one demo variant of the reader page, such as `example=counts-legend` (editor usability, Task 19). */
  opts: { recipe?: DemoRecipe; delay?: boolean; variant?: string } = {},
): Promise<void> {
  if (!FEATURES.some(f => f.id === id)) throw new Error(`"${id}" is not a registered feature`)
  if (!state.browser) throw new Error('call useHarness() in this file first')
  const dir = resolve(ARTIFACTS, bundle, id)
  await rm(dir, { recursive: true, force: true })
  await mkdir(dir, { recursive: true })
  const context = await state.browser.newContext({ viewport: VIEWPORT, recordVideo: { dir, size: VIEWPORT } })
  const tab = await context.newPage()
  const errors: string[] = []
  tab.on('pageerror', error => errors.push(`pageerror: ${error.message}`))
  tab.on('console', message => { if (message.type() === 'error') errors.push(`console: ${message.text()} (${message.location().url})`) })
  tab.on('requestfailed', request => errors.push(`requestfailed: ${request.url()}`))
  tab.on('response', response => { if (response.status() >= 400) errors.push(`${response.status()}: ${response.url()}`) })
  try {
    if (page === 'compose') {
      // The walkthrough clicks the reader's link only after its first draw is done (it sets __composeReady last).
      await tab.goto(`${state.base}/examples/browser/index.html?plotly=${bundle}${opts.variant ? `&${opts.variant}` : ''}`)
      await tab.waitForFunction(() => (window as any).__composeReady || (window as any).__composeError, undefined, { timeout: 20000 })
      expect(await tab.evaluate(() => (window as any).__composeError ?? null)).toBeNull()
    } else {
      const query = `plotly=${bundle}&recipe=${opts.recipe ?? 'default'}${opts.delay ? '&delay=1' : ''}`
      await installEditorProbes(tab)
      await tab.goto(`${state.base}/examples/editor/index.html?${query}`)
      await tab.waitForFunction(() => window.__ready || window.__editorError, undefined, { timeout: 20000 })
      expect(await tab.evaluate(() => window.__editorError ?? null)).toBeNull()
    }
    await run(tab)
    await pause(tab)
    await tab.screenshot({ path: resolve(dir, 'final.png') })
    expect(errors).toEqual([])
  } finally {
    await context.close() // finishes the video
  }
  await record({ id, bundle })
}
