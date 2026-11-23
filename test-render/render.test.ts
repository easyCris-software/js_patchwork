import { readFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, relative, resolve } from 'node:path'
import { chromium, type Browser, type Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const ROOT = resolve(import.meta.dirname, '..')
const SERVED = ['examples/', 'dist/', 'node_modules/plotly2/', 'node_modules/plotly4/']
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8' }

let server: Server
let browser: Browser
let base = ''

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
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  browser = await chromium.launch({ headless: true })
})

afterAll(async () => {
  await browser?.close()
  await new Promise<void>(done => (server ? server.close(() => done()) : done()))
})

/** Opens the example with one Plotly bundle; records every page error and failed request. */
async function withExample(bundle: string, check: (page: Page) => Promise<void>) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 800 } })
  const errors: string[] = []
  page.on('pageerror', error => errors.push(`pageerror: ${error.message}`))
  page.on('console', message => { if (message.type() === 'error') errors.push(`console: ${message.text()}`) })
  page.on('requestfailed', request => errors.push(`requestfailed: ${request.url()}`))
  page.on('response', response => { if (response.status() >= 400) errors.push(`${response.status()}: ${response.url()}`) })
  try {
    await page.goto(`${base}/examples/browser/index.html?plotly=${bundle}`)
    await page.waitForFunction(() => (window as any).__composeReady || (window as any).__composeError)
    expect(await page.evaluate(() => (window as any).__composeError ?? null)).toBeNull()
    await check(page)
    expect(errors).toEqual([])
  } finally {
    await page.close()
  }
}

describe.each(['plotly2', 'plotly4'])('the browser example with %s', bundle => {
  it('places every panel at its independently computed position', () =>
    withExample(bundle, async page => {
      const rendered = await page.evaluate(() => {
        const gd = document.getElementById('chart') as any
        const axes = ['xaxis', 'xaxis2', 'xaxis3', 'yaxis', 'yaxis2', 'yaxis3']
        return {
          domains: axes.map(key => gd._fullLayout[key].domain as number[]),
          anchors: axes.map(key => gd._fullLayout[key].anchor as string),
          traces: gd._fullData.map((t: any) => [t.xaxis, t.yaxis]),
        }
      })
      // row(column(a, b), c) with gaps 0.08 wide and 0.1 tall.
      const expected = [[0, 0.46], [0, 0.46], [0.54, 1], [0.55, 1], [0, 0.45], [0, 1]]
      rendered.domains.forEach((domain, i) => {
        expect(domain[0]).toBeCloseTo(expected[i]![0]!, 6); expect(domain[1]).toBeCloseTo(expected[i]![1]!, 6)
      })
      expect(rendered.anchors).toEqual(['y', 'y2', 'y3', 'x', 'x2', 'x3'])
      expect(rendered.traces).toEqual([['x', 'y'], ['x2', 'y2'], ['x3', 'y3']])
    }))

  it('places the bracket at its data coordinates and keeps all figure labels unclipped and apart', () =>
    withExample(bundle, async page => {
      const result = await page.evaluate(() => {
        const gd = document.getElementById('chart') as any
        const svg = gd.querySelector('.main-svg').getBoundingClientRect()
        const box = (el: Element) => {
          const r = el.getBoundingClientRect()
          return { left: r.left - svg.left, top: r.top - svg.top, right: r.right - svg.left, bottom: r.bottom - svg.top }
        }
        const xa = gd._fullLayout.xaxis2, ya = gd._fullLayout.yaxis2
        const panel = { left: xa._offset, right: xa._offset + xa._length, top: ya._offset, bottom: ya._offset + ya._length }
        const bracket = box(gd.querySelector('.shapelayer path'))
        const labels: Record<string, ReturnType<typeof box>> = {}
        for (const note of gd.querySelectorAll('.annotation')) {
          const text = note.querySelector('.annotation-text')?.textContent ?? ''
          labels[text] = box(note.querySelector('.annotation-text-g') ?? note)
        }
        labels.__title = box(gd.querySelector('.gtitle'))
        return { panel, bracket, labels, size: { width: svg.width, height: svg.height } }
      })
      const { panel, bracket, labels, size } = result
      // Fixture ranges [0,5] and [0,6], bracket corners (1,5.6) and (3,5.3).
      const width = panel.right - panel.left, height = panel.bottom - panel.top
      expect(Math.abs(bracket.left - (panel.left + width / 5))).toBeLessThan(1)
      expect(Math.abs(bracket.right - (panel.left + 3 * width / 5))).toBeLessThan(1)
      expect(Math.abs(bracket.top - (panel.bottom - height * 5.6 / 6))).toBeLessThan(1)
      expect(Math.abs(bracket.bottom - (panel.bottom - height * 5.3 / 6))).toBeLessThan(1)
      const names = ['A', 'B', 'C', 'Growth', 'Decline', 'Counts', '__title', 'Three panels', 'Source: example data']
      for (const name of names) {
        const b = labels[name]
        expect(b, name).toBeDefined()
        expect(b!.left, name).toBeGreaterThanOrEqual(0); expect(b!.top, name).toBeGreaterThanOrEqual(0)
        expect(b!.right, name).toBeLessThanOrEqual(size.width); expect(b!.bottom, name).toBeLessThanOrEqual(size.height)
      }
      for (const [i, a] of names.entries()) {
        for (const b of names.slice(i + 1)) {
          const p = labels[a]!, q = labels[b]!
          const overlap = p.left < q.right - 1 && q.left < p.right - 1 && p.top < q.bottom - 1 && q.top < p.bottom - 1
          expect(overlap, `${a} overlaps ${b}`).toBe(false)
        }
      }
    }))

  it("exports a PNG of the requested size showing every panel's marks", () =>
    withExample(bundle, async page => {
      const counts = await page.evaluate(async () => {
        const gd = document.getElementById('chart') as any
        const Plotly = (window as any).Plotly
        const url = await Plotly.toImage(gd, { format: 'png', width: 900, height: 640 })
        const image = new Image()
        await new Promise((done, fail) => { image.onload = done; image.onerror = fail; image.src = url })
        const canvas = document.createElement('canvas')
        canvas.width = image.naturalWidth; canvas.height = image.naturalHeight
        const ctx = canvas.getContext('2d')!
        ctx.drawImage(image, 0, 0)
        const marks = (xKey: string, yKey: string, [r, g, b]: number[]) => {
          const xa = gd._fullLayout[xKey], ya = gd._fullLayout[yKey]
          const pixels = ctx.getImageData(Math.round(xa._offset), Math.round(ya._offset), Math.round(xa._length), Math.round(ya._length)).data
          let hits = 0
          for (let i = 0; i < pixels.length; i += 4) {
            if (Math.abs(pixels[i]! - r!) < 40 && Math.abs(pixels[i + 1]! - g!) < 40 && Math.abs(pixels[i + 2]! - b!) < 40) hits++
          }
          return hits
        }
        return {
          width: image.naturalWidth,
          height: image.naturalHeight,
          red: marks('xaxis', 'yaxis', [220, 0, 0]),
          blue: marks('xaxis2', 'yaxis2', [0, 0, 220]),
          green: marks('xaxis3', 'yaxis3', [0, 170, 0]),
          bracket: marks('xaxis2', 'yaxis2', [0, 0, 0]),
        }
      })
      expect([counts.width, counts.height]).toEqual([900, 640])
      for (const colour of ['red', 'blue', 'green', 'bracket'] as const) expect(counts[colour], colour).toBeGreaterThan(30)
    }))

  it('keeps a large top-row panel title clear of the figure title and subtitle', () =>
    withExample(bundle, async page => {
      const rendered = await page.evaluate(async () => {
        const { annotate, compose, row } = (window as any).jsPatchwork
        const titled = (size: number) => ({ data: [{ x: [1, 2], y: [1, 2] }], layout: { title: { text: 'Big', font: { size } } } })
        const out: Array<{ size: number; labels: Record<string, { left: number; top: number; right: number; bottom: number }> }> = []
        for (const size of [20, 30]) {
          const result = compose(annotate(row(titled(size), { data: [{ x: [1], y: [1] }] }), { title: 'Figure', subtitle: 'Sub' }), { width: 700, height: 400 })
          const div = document.createElement('div'); document.body.appendChild(div)
          await (window as any).Plotly.newPlot(div, result.data, result.layout)
          const svg = div.querySelector('.main-svg')!.getBoundingClientRect()
          const box = (el: Element) => {
            const r = el.getBoundingClientRect()
            return { left: r.left - svg.left, top: r.top - svg.top, right: r.right - svg.left, bottom: r.bottom - svg.top }
          }
          const labels: Record<string, ReturnType<typeof box>> = {}
          for (const note of Array.from(div.querySelectorAll('.annotation'))) {
            labels[note.querySelector('.annotation-text')?.textContent ?? ''] = box(note.querySelector('.annotation-text-g') ?? note)
          }
          labels.Figure = box(div.querySelector('.gtitle')!)
          out.push({ size, labels })
          div.remove()
        }
        return out
      })
      for (const { size, labels } of rendered) {
        const names = ['Big', 'Sub', 'Figure']
        for (const name of names) {
          expect(labels[name], `${name} at ${size}px`).toBeDefined()
          expect(labels[name]!.top, `${name} at ${size}px`).toBeGreaterThanOrEqual(0)
        }
        for (const [i, a] of names.entries()) {
          for (const b of names.slice(i + 1)) {
            const p = labels[a]!, q = labels[b]!
            const overlap = p.left < q.right - 1 && q.left < p.right - 1 && p.top < q.bottom - 1 && q.top < p.bottom - 1
            expect(overlap, `${a} overlaps ${b} at ${size}px`).toBe(false)
          }
        }
      }
    }))

  it('draws the tick axes for empty panels alone and alongside populated panels', () =>
    withExample(bundle, async page => {
      const missing = await page.evaluate(async () => {
        const { compose, row } = (window as any).jsPatchwork
        const empty = { data: [] }, filled = { data: [{ x: [1], y: [1] }] }
        const missing: string[] = []
        for (const panels of [[empty], [empty, empty], [filled, empty]]) {
          const result = compose(row(...panels))
          const gd = document.getElementById('chart')!
          await (window as any).Plotly.newPlot(gd, result.data, result.layout)
          panels.forEach((panel, i) => {
            if (panel !== empty) return
            for (const axis of ['x', 'y']) {
              const selector = '.' + axis + (i === 0 ? '' : i + 1) + 'tick text'
              if (!gd.querySelector(selector)) missing.push(selector)
            }
          })
        }
        return missing
      })
      expect(missing).toEqual([])
    }))

  it('renders a financial trace beside a panel with an independently scaled overlay axis', () =>
    withExample(bundle, async page => {
      const rendered = await page.evaluate(async () => {
        const { compose, row } = (window as any).jsPatchwork
        const financial = {
          data: [{ type: 'candlestick', x: [1, 2], open: [3, 6], high: [7, 8], low: [1, 2], close: [5, 4] }],
          layout: { xaxis: { rangeslider: { visible: false } } },
        }
        const overlay = {
          data: [{ x: [0, 1], y: [0, 1] }, { x: [0, 1], y: [100, 200], yaxis: 'y2' }],
          layout: { xaxis: { range: [0, 1] }, yaxis: { range: [0, 1] }, yaxis2: { overlaying: 'y', side: 'right', range: [100, 200] } },
        }
        const result = compose(row(financial, overlay))
        const gd = document.getElementById('chart') as any
        await (window as any).Plotly.newPlot(gd, result.data, result.layout)
        const paths = [...gd.querySelectorAll('.subplot.xy path.box')] as SVGPathElement[]
        const leftTrace = gd._fullLayout.xaxis
        const left = gd.getBoundingClientRect().left + leftTrace._offset
        const right = left + leftTrace._length
        return {
          candlesInLeftPanel: paths.filter(p => {
            const b = p.getBoundingClientRect()
            return b.width > 0 && b.height > 0 && b.left >= left - 1 && b.right <= right + 1
          }).length,
          sliders: gd.querySelectorAll('.rangeslider-container').length,
          overlay: gd._fullLayout.yaxis3.overlaying,
          anchor: gd._fullLayout.yaxis3.anchor,
          range: gd._fullLayout.yaxis3.range,
          overlayDomain: gd._fullLayout.yaxis3.domain,
          primaryDomain: gd._fullLayout.yaxis2.domain,
          overlayTrace: [gd._fullData[2].xaxis, gd._fullData[2].yaxis],
          rightTickCount: gd.querySelectorAll('.y3tick text').length,
        }
      })
      expect(rendered.candlesInLeftPanel).toBe(2)
      expect(rendered.sliders).toBe(0)
      expect(rendered.overlay).toBe('y2')
      expect(rendered.anchor).toBe('x2')
      expect(rendered.range).toEqual([100, 200])
      expect(rendered.overlayDomain).toEqual(rendered.primaryDomain)
      expect(rendered.overlayTrace).toEqual(['x2', 'y3'])
      expect(rendered.rightTickCount).toBeGreaterThan(0)
    }))

  it('toggles only the clicked group of collected legend entries', () =>
    withExample(bundle, async page => {
      const entries = await page.evaluate(async () => {
        const { compose, wrap } = (window as any).jsPatchwork
        const panel = () => ({ data: [
          { type: 'bar', name: 'T', x: ['a'], y: [1], marker: { color: 'rgb(220,0,0)' } },
          { type: 'bar', name: 'T', x: ['a'], y: [2], marker: { color: 'rgb(0,0,220)' } },
        ] })
        const result = compose(wrap([panel(), panel()], { guides: 'collect' }), { width: 700, height: 360 })
        const div = document.createElement('div'); div.id = 'legend'; document.body.appendChild(div)
        await (window as any).Plotly.newPlot(div, result.data, result.layout)
        return document.querySelectorAll('#legend .legend .traces').length
      })
      expect(entries).toBe(2)
      await page.locator('#legend .legend .traces .legendtoggle').first().click()
      await page.waitForFunction(() => {
        const data = (document.getElementById('legend') as any)._fullData
        return data[0].visible === 'legendonly' && data[2].visible === 'legendonly'
      })
      const visible = await page.evaluate(() => (document.getElementById('legend') as any)._fullData.map((t: any) => t.visible))
      expect(visible).toEqual(['legendonly', true, 'legendonly', true])
    }))
})
