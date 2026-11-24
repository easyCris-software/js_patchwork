import { readFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, relative, resolve } from 'node:path'
import { chromium, type Browser, type Page } from 'playwright-core'
import { afterAll, beforeAll, expect } from 'vitest'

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
let server: Server | undefined

/** Starts the static server and a headless browser for this test file. */
export function useBrowser(): void {
  beforeAll(async () => {
    server = createServer(async (req, res) => {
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
    await new Promise<void>(done => server!.listen(0, '127.0.0.1', done))
    served.base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    served.browser = await chromium.launch({ headless: true })
  })
  afterAll(async () => {
    await served.browser?.close()
    await new Promise<void>(done => (server ? server.close(() => done()) : done()))
  })
}

/** Opens `path`, waits for `ready`, runs `check`, and expects no page errors, console errors or failed requests. */
export async function openPage(path: string, ready: () => unknown, check: (page: Page) => Promise<void>): Promise<void> {
  const page = await served.browser!.newPage({ viewport: { width: 1000, height: 800 } })
  const errors: string[] = []
  page.on('pageerror', error => errors.push(`pageerror: ${error.message}`))
  page.on('console', message => { if (message.type() === 'error') errors.push(`console: ${message.text()}`) })
  page.on('requestfailed', request => errors.push(`requestfailed: ${request.url()}`))
  page.on('response', response => { if (response.status() >= 400) errors.push(`${response.status()}: ${response.url()}`) })
  try {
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

export type DemoRecipe = 'default' | 'collected' | 'pies' | 'ranged'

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
