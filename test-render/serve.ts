import { readFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, relative, resolve } from 'node:path'
import { chromium, type Browser, type Page } from 'playwright-core'
import { afterAll, beforeAll, expect } from 'vitest'
import { installEditorProbes } from './editor-probes'

/* eslint-disable no-var */
declare global {
  // Demo-page test hooks (examples/editor/index.html).
  var __editor: any
  var __api: any
  var __sources: any
  var __pristine: any
  var __ready: boolean
  var __editorError: string | undefined
  var __reactCalls: number
  var __lastRender: { width: number } | undefined
  var __tagOwner: (text: string) => string | undefined
  var __armNextRender: () => { started: Promise<void>; release(): void; oldRelayout(event: Record<string, unknown>): void }
  var __nextConfirmedRenderFor: (source: string) => Promise<void>
  var __currentViewSnapshot: () => {
    sourceKeys: string[]; canonicalNames: string[]; liveNames: string[]; xOwnerSource: string
    liveTitle: string; savedAxisTitle: string | undefined; canUndo: boolean
  }
  var __renderedTraceColorsByUid: () => Record<string, string>
  var Plotly: any
}

const ROOT = resolve(import.meta.dirname, '..')
const SERVED = ['examples/', 'dist/', 'node_modules/plotly2/', 'node_modules/plotly4/']
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8' }

export const served = { base: '', browser: undefined as Browser | undefined }

/** Serves the examples, the build and the two Plotly bundles on a free local port. */
export async function startServer(): Promise<{ base: string; close(): Promise<void> }> {
  const server: Server = createServer(async (req, res) => {
    const file = resolve(ROOT, '.' + decodeURIComponent(new URL(req.url ?? '/', 'http://local').pathname))
    const path = relative(ROOT, file).replaceAll('\\', '/')
    if (path.startsWith('..') || !SERVED.some(prefix => path.startsWith(prefix))) { res.writeHead(404).end(); return }
    try {
      const body = await readFile(file)
      res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' }).end(body)
    } catch {
      res.writeHead(404).end()
    }
  })
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
  return {
    base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () => new Promise<void>(done => server.close(() => done())),
  }
}

/** Starts the static server and a headless browser for this test file. */
export function useBrowser(): void {
  let stop: (() => Promise<void>) | undefined
  beforeAll(async () => {
    const server = await startServer()
    served.base = server.base
    stop = server.close
    served.browser = await chromium.launch({ headless: true })
  })
  afterAll(async () => {
    await served.browser?.close()
    await stop?.()
  })
}

/**
 * Opens `path`, waits for `ready`, runs `check`, and expects no page errors, console errors or failed requests.
 * `allow` names console errors a check expects, such as those Plotly logs for an input it refuses.
 */
export async function openPage(path: string, ready: () => unknown, check: (page: Page) => Promise<void>, options: { allow?: RegExp } = {}): Promise<void> {
  const page = await served.browser!.newPage({ viewport: { width: 1000, height: 800 } })
  const errors: string[] = []
  page.on('pageerror', error => errors.push(`pageerror: ${error.message}`))
  page.on('console', message => { if (message.type() === 'error' && !options.allow?.test(message.text())) errors.push(`console: ${message.text()}`) })
  page.on('requestfailed', request => errors.push(`requestfailed: ${request.url()}`))
  page.on('response', response => { if (response.status() >= 400) errors.push(`${response.status()}: ${response.url()}`) })
  try {
    if (path.startsWith('examples/editor/')) await installEditorProbes(page)
    await page.goto(`${served.base}/${path}`)
    await page.waitForFunction(ready, undefined, { timeout: 20000 }).catch(error => {
      throw new Error([(error as Error).message, ...errors].join('\n'))
    })
    await check(page)
    expect(errors).toEqual([])
  } finally {
    await page.close()
  }
}

export type DemoRecipe = 'default' | 'collected' | 'pies' | 'ranged' | 'bars' | 'axes' | 'margins' | 'core-margins' | 'wide' | 'wrapped' | 'scrolling' | 'collect' | 'nested' | 'native' | 'picker'

/** Opens the editor demo with one Plotly bundle and waits for its first render. */
export async function withEditor(bundle: string, check: (page: Page) => Promise<void>, opts: { delay?: boolean; recipe?: DemoRecipe } = {}) {
  const query = `plotly=${bundle}&recipe=${opts.recipe ?? 'default'}${opts.delay ? '&delay=1' : ''}`
  await openPage(`examples/editor/index.html?${query}`, () => window.__ready || window.__editorError, async page => {
    expect(await page.evaluate(() => window.__editorError ?? null)).toBeNull()
    await check(page)
  })
}

type Range = [number, number] | undefined

/**
 * Relayouts the ranged demo's x axis by index, the way a drag does (Plotly
 * edits the range array in place), then undoes. Reads every range involved.
 */
export function exerciseIndexedRelayout(page: Page, { initial, next }: { initial: [number, number]; next: [number, number] }) {
  return page.evaluate(async ({ initial, next }) => {
    const editor = window.__editor, api = window.__api
    const gd = document.querySelector('#editor .jsp-plot') as any
    const source = window.__sources.r
    const keptFigure = editor.figure, keptRecipe = editor.recipe
    if (JSON.stringify(source.layout.xaxis.range) !== JSON.stringify(initial)) throw new Error('the source range is not the initial one')
    const once = (event: string) => new Promise<void>(done => { const off = editor.on(event, () => { off(); done() }) })
    const changed = once('change').then(() => once('render'))
    await window.Plotly.relayout(gd, { 'xaxis.range[0]': next[0], 'xaxis.range[1]': next[1] })
    await changed
    const copy = (r: unknown) => (Array.isArray(r) ? [...r] : undefined)
    const read = {
      originalSourceRange: copy(source.layout.xaxis.range),
      previousCanonicalRange: copy(keptFigure.layout.xaxis.range),
      previousRecipeRange: copy(api.findPanel(keptRecipe, 'p2').axes?.x?.range),
      savedRange: copy(api.findPanel(editor.recipe, 'p2').axes?.x?.range),
      liveRange: copy(gd.layout.xaxis.range),
    }
    const rendered = once('render')
    editor.undo()
    await rendered
    return { ...read, afterUndo: copy(gd.layout.xaxis.range) }
  }, { initial, next }) as Promise<{ originalSourceRange: Range; previousCanonicalRange: Range; previousRecipeRange: Range; savedRange: Range; liveRange: Range; afterUndo: Range }>
}

// ---- Card helpers (Task 14).

declare global {
  var __renderCount: number
  var __createEditor: (element: HTMLElement, options: any) => any
  var __lastAdd: { into: string; at: number } | undefined
  /** Turns off the demo's own answer to `add` for the open editor (examples/editor/index.html). */
  var __offDemoAdd: (() => void) | undefined
  var __offFixtureAdd: (() => void) | undefined
}

/** Presses on `from`'s handle, moves in `steps` real pointer moves to the centre of `to`'s card, and releases; waits for the swap's render. */
export async function dragHandle(page: Page, from: string, to: string, opts: { steps?: number; assertBetweenSteps?: () => Promise<void> } = {}) {
  const handle = await page.locator(`.jsp-card[data-slot-id="${from}"] .jsp-handle`).boundingBox()
  const target = await page.locator(`.jsp-card[data-slot-id="${to}"]`).boundingBox()
  if (!handle || !target) throw new Error(`no handle for ${from} or card for ${to}`)
  const renders = await page.evaluate(() => window.__renderCount)
  const [sx, sy] = [handle.x + handle.width / 2, handle.y + handle.height / 2]
  const [tx, ty] = [target.x + target.width / 2, target.y + target.height / 2]
  const steps = opts.steps ?? 8
  await page.mouse.move(sx, sy)
  await page.mouse.down()
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(sx + ((tx - sx) * i) / steps, sy + ((ty - sy) * i) / steps)
    await opts.assertBetweenSteps?.()
  }
  await page.mouse.up()
  await page.waitForFunction(n => window.__renderCount > n, renders, { timeout: 10000 })
}

export type VacancyFixture = 'empty-root' | 'vacant-B' | 'empty-nested-group'

/** Loads a recipe with a blank destination, adds a source `new`, and lets every `add` event fill its address with it. */
export function showVacancyFixture(page: Page, which: VacancyFixture) {
  return page.evaluate(async which => {
    const api = window.__api, editor = window.__editor
    const recipes = {
      'empty-root': () => api.createRecipe([]),
      'vacant-B': () => api.createRecipe(['a'], { design: 'AB' }),
      'empty-nested-group': () => api.parseRecipe({ format: 'js-patchwork.recipe', version: 1, nextId: 4, root: { kind: 'composition', id: 'g1', layout: {}, children: [
        { kind: 'panel', id: 'p2', source: 'a' }, { kind: 'composition', id: 'g3', layout: {}, children: [] }] } }),
    }
    const expected = { 'empty-root': { into: 'g1', at: 0 }, 'vacant-B': { into: 'g1', at: 1 }, 'empty-nested-group': { into: 'g3', at: 0 } }
    const rendered = new Promise<void>(done => { const off = editor.on('render', () => { off(); done() }) })
    editor.setRecipe(recipes[which]())
    editor.setSources({ ...window.__sources, new: JSON.parse(JSON.stringify(window.__sources.a)) })
    // The fixture's handler is the only one: the demo's own Add answer is turned off, so one click fills one slot.
    window.__offDemoAdd?.()
    window.__offFixtureAdd?.()
    window.__offFixtureAdd = editor.on('add', (e: { into: string; at: number }) => { window.__lastAdd = e; editor.apply((r: any) => api.addPanel(r, 'new', e).recipe, 'add') })
    await rendered
    return { ...expected[which], panelIdsBefore: api.allPanels(editor.recipe).map((p: any) => p.id) as string[] }
  }, which)
}

/** Uses the fixture's "Add a plot here" button by pointer, or by focusing it and pressing Enter; waits for the render. */
export async function activateAddButton(page: Page, which: VacancyFixture, via: 'pointer' | 'keyboard') {
  const address = { 'empty-root': ['g1', 0], 'vacant-B': ['g1', 1], 'empty-nested-group': ['g3', 0] }[which]
  const button = page.locator(`.jsp-add[data-into="${address[0]}"][data-at="${address[1]}"]`)
  const renders = await page.evaluate(() => window.__renderCount)
  if (via === 'pointer') await button.click()
  else { await button.focus(); await page.keyboard.press('Enter') }
  await page.waitForFunction(n => window.__renderCount > n, renders, { timeout: 10000 })
}

export const readLastAddEvent = (page: Page) => page.evaluate(() => window.__lastAdd)

/** The source of child `at` of composition `into` in the current recipe. */
export const readChildSource = (page: Page, into: string, at: number) => page.evaluate(({ into, at }) => {
  const find = (node: any): any => {
    if (node.id === into) return node
    for (const child of node.children ?? []) {
      const found = child.kind === 'composition' ? find(child) : undefined
      if (found) return found
    }
    return undefined
  }
  return find(window.__editor.recipe.root)?.children[at]?.source as string | undefined
}, { into, at })

export const existingPanelIds = (page: Page) => page.evaluate(() => window.__api.allPanels(window.__editor.recipe).map((p: any) => p.id) as string[])

// ---- Text helper (Task 15).

/**
 * Clicks the centre of an SVG text whose content is `text`. With `panel`, an axis title of that panel's own
 * axes wins (rightmost or leftmost by `side`); otherwise the match nearest the panel's card edge or centre.
 */
export async function clickText(page: Page, text: string, opts: { panel?: string; side?: 'left' | 'right' } = {}) {
  const point = await page.evaluate(({ text, panel, side }) => {
    const matches = Array.from(document.querySelectorAll('.jsp-plot svg text')).filter(t => t.textContent === text).map(t => {
      const b = t.getBoundingClientRect()
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
    })
    if (matches.length === 0) return null
    if (!panel) return matches[0]!
    // Axis titles: prefer the panel's own axes (Plotly classes them `<axisId>title`), leftmost or rightmost by side.
    const meta = window.__editor.figure.layout.meta.compose.panels.find((p: { id: string }) => p.id === panel)
    const own = Array.from(document.querySelectorAll('.jsp-plot svg text')).filter(t => t.textContent === text
      && Object.values(meta?.axisMap ?? {}).some(out => t.classList.contains(`${out}title`))).map(t => {
      const b = t.getBoundingClientRect()
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
    })
    if (own.length > 0) return own.sort((a, b) => (side === 'left' ? a.x - b.x : b.x - a.x))[0]!
    const card = document.querySelector(`.jsp-card[data-slot-id="${panel}"]`)!.getBoundingClientRect()
    const target = { x: side === 'right' ? card.right : side === 'left' ? card.left : card.x + card.width / 2, y: card.y + card.height / 2 }
    return matches.sort((a, b) => Math.hypot(a.x - target.x, a.y - target.y) - Math.hypot(b.x - target.x, b.y - target.y))[0]!
  }, { text, panel: opts.panel, side: opts.side })
  if (!point) throw new Error(`no SVG text "${text}"`)
  await page.mouse.click(point.x, point.y)
  await page.waitForTimeout(150)
}

/** Waits for the editor's next render after `action`. */
export async function afterRender<T>(page: Page, action: () => Promise<T>): Promise<T> {
  const renders = await page.evaluate(() => window.__renderCount)
  const result = await action()
  await page.waitForFunction(n => window.__renderCount > n, renders, { timeout: 10000 })
  return result
}
