import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { Page } from 'playwright-core'
import { expect, it } from 'vitest'
import { median, perfProblems, points, type Dataset, type PerfFile } from '../bench/data'
import type { Mtcars } from '../bench/plots'
import { BENCH_OUT as OUT, feature, headed, runR, timedPage, useHarness } from './harness'

useHarness()

const ROOT = resolve(import.meta.dirname, '..')
const REPETITIONS = 5
const DATASETS: Dataset[] = ['mtcars-3', 'dense-9']

/**
 * Page-side workload. `prepare` stores the prepared data (the raw mtcars columns, and the dense points built from
 * bench/data.ts's formula); `trial` times one run from that data to an SVG string in memory, with a fresh
 * figure and graph each time; `render` and `exportSvg` split the same work for the heap samples.
 */
const WORKLOAD = `
window.__perf = {
  prepare(mtcars) {
    this.mtcars = mtcars
    this.dense = Array.from({ length: 9 }, (_, panel) => {
      const n = 100000, x = new Array(n), y = new Array(n)
      for (let i = 0; i < n; i++) { x[i] = i; y[i] = Math.sin(i / 1000) + (i % 7) / 10 + panel }
      return { x, y }
    })
  },
  sources(dataset) {
    if (dataset === 'mtcars-3') {
      const m = this.mtcars
      const axis = title => ({ title: { text: title }, showgrid: false, zeroline: false, showline: true, mirror: true, ticks: 'outside' })
      const figure = (trace, title, x, y) => ({ data: [{ ...trace, showlegend: false }], layout: { title: { text: title }, xaxis: axis(x), yaxis: axis(y) } })
      const scatter = (x, y, marker) => ({ type: 'scatter', mode: 'markers', x, y, marker })
      return {
        p1: figure(scatter(m.mpg,m.disp,{ color: 'black', size: 6 }), 'Plot 1','mpg','disp'),
        p2: figure({ type: 'box', x: m.gear, y: m.disp, fillcolor: 'white', line: {color: '#333333', width: 1}, marker: {color:'black'} }, 'Plot 2','gear','disp'),
        p3: figure(scatter(m.hp,m.wt,{ size: 6, color: m.mpg, colorscale: [[0,'#132B43'],[1,'#56B1F7']], showscale: false }), 'Plot 3','hp','wt')
      }
    }
    const out = {}
    this.dense.forEach((d, k) => { out['d' + k] = { data: [{ type: 'scattergl', mode: 'markers', x: d.x, y: d.y, marker: { size: 2, color: 'black' }, showlegend: false }] } })
    return out
  },
  async render(dataset, into) {
    const api = window.__api
    const sources = this.sources(dataset)
    const recipe = api.createRecipe(Object.keys(sources))
    const c0 = performance.now()
    const figure = api.composeRecipe(recipe, sources, { width: 960, height: 640 })
    const composeMs = performance.now() - c0
    const div = into ?? document.createElement('div')
    if (!into) { div.style.cssText = 'width: 960px; height: 640px'; document.body.append(div) }
    await window.Plotly.newPlot(div, figure.data, figure.layout)
    return { div, composeMs }
  },
  async exportSvg(div) {
    const url = await window.Plotly.toImage(div, { format: 'svg', width: 960, height: 640 })
    return decodeURIComponent(url.replace(/^data:image\\/svg\\+xml,/, ''))
  },
  check(svg) {
    return {
      bytes: svg.length,
      size: /<svg[^>]*width="960"[^>]*height="640"/.test(svg),
      marks: (svg.match(/class="point"/g) ?? []).length,
      image: svg.includes('<image'),
    }
  },
  async trial(dataset) {
    const t0 = performance.now()
    const { div, composeMs } = await this.render(dataset)
    const firstAfterplotMs = performance.now() - t0
    const svg = await this.exportSvg(div)
    const inputToSvgMs = performance.now() - t0
    const checked = this.check(svg)
    window.Plotly.purge(div); div.remove()
    return { inputToSvgMs, composeMs, firstAfterplotMs, ...checked }
  },
}`

async function prepare(page: Page, mtcars: Mtcars) {
  await page.addScriptTag({ content: WORKLOAD })
  await page.evaluate(m => (window as any).__perf.prepare(m), mtcars)
  // The page builds the dense set from the same formula as bench/data.ts: spot-check it.
  for (const panel of [0, 4, 8]) {
    const expected = points(panel)
    for (const i of [0, 1, 999, 54_321, 99_999]) {
      expect(await page.evaluate(({ panel, i }) => (window as any).__perf.dense[panel].y[i], { panel, i })).toBe(expected.y[i])
    }
  }
}

const MiB = (bytes: number) => bytes / 1024 / 1024

it('benchmark-performance: compose, render and export against R patchwork, timed without video or slowMo', () =>
  feature('benchmark-performance', 'plotly2', 'compose', async page => {
    runR('bench/r/common.R', OUT) // also supports a fresh, performance-only invocation
    runR('bench/r/perf.R', OUT, String(REPETITIONS))
    const rPerf = JSON.parse(await readFile(resolve(OUT, 'r-perf.json'), 'utf8')) as PerfFile
    const mtcars = JSON.parse(await readFile(resolve(OUT, 'mtcars.json'), 'utf8')) as Mtcars

    // The untimed example, in the recorded walkthrough: the dense composition, drawn.
    await prepare(page, mtcars)
    await page.evaluate(async () => {
      const chart = document.getElementById('chart')!
      chart.style.width = '960px'; chart.style.height = '640px'
      await (window as any).__perf.render('dense-9', chart)
    })
    if (headed) await page.waitForTimeout(1500)

    // Timed trials: a separate browser and context, no video recorder, no slowMo.
    const timed = await timedPage()
    const rows: PerfFile['rows'] = []
    try {
      await prepare(timed.page, mtcars)
      const cdp = await timed.page.context().newCDPSession(timed.page)
      const heap = async () => {
        await cdp.send('HeapProfiler.collectGarbage')
        return MiB((await cdp.send('Runtime.getHeapUsage')).usedSize)
      }
      for (const dataset of DATASETS) {
        await timed.page.evaluate(d => (window as any).__perf.trial(d), dataset) // warm once
        const trials = []
        for (let i = 0; i < REPETITIONS; i++) trials.push(await timed.page.evaluate(d => (window as any).__perf.trial(d), dataset))
        for (const t of trials) {
          expect(t.size, `${dataset} SVG is 960 × 640`).toBe(true)
          expect(t.bytes).toBeGreaterThan(1000)
          if (dataset === 'mtcars-3') expect(t.marks, 'mtcars-3 point marks').toBeGreaterThanOrEqual(64)
          else expect(t.image, 'dense-9 embeds its WebGL points as an image').toBe(true)
        }
        // Heap samples: the same work split in two, sampled after the render and after the export (untimed).
        const afterRender: number[] = [], afterExport: number[] = []
        for (let i = 0; i < REPETITIONS; i++) {
          await timed.page.evaluate(d => (window as any).__perf.render(d).then(({ div }: { div: HTMLElement }) => { (window as any).__div = div }), dataset)
          afterRender.push(await heap())
          await timed.page.evaluate(() => (window as any).__perf.exportSvg((window as any).__div).then((svg: string) => { (window as any).__svg = svg }))
          afterExport.push(await heap())
          await timed.page.evaluate(() => { const w = window as any; w.Plotly.purge(w.__div); w.__div.remove(); w.__div = undefined; w.__svg = undefined })
        }
        rows.push({
          dataset,
          inputToSvgMs: median(trials.map(t => t.inputToSvgMs)),
          trialsMs: trials.map(t => t.inputToSvgMs),
          outputKind: trials.some(t => t.image) ? 'mixed' : 'vector', // vector axes and text, plus any embedded raster
          diagnostics: {
            composeRecipeMs: median(trials.map(t => t.composeMs)),
            firstAfterplotMs: median(trials.map(t => t.firstAfterplotMs)),
            jsHeapAfterRenderMiB: median(afterRender),
            jsHeapAfterExportMiB: median(afterExport),
          },
        })
      }
      const pkg = JSON.parse(await readFile(resolve(ROOT, 'package.json'), 'utf8')) as { version: string }
      const jsPerf: PerfFile = {
        engine: 'js',
        versions: {
          'js-patchwork': pkg.version,
          plotly: await timed.page.evaluate(() => (window as any).Plotly.version as string),
          chromium: timed.browser.version(),
          node: process.version,
          mode: headed ? 'headed Chromium' : 'headless Chromium',
          renderer: 'Plotly SVG (scatter, box) for mtcars-3; scattergl (WebGL) for dense-9, which Plotly embeds in the SVG export as a raster <image>',
        },
        rows,
      }
      await writeFile(resolve(OUT, 'js-perf.json'), JSON.stringify(jsPerf, null, 1))
      expect([...perfProblems(rPerf), ...perfProblems(jsPerf)]).toEqual([])
    } finally {
      await timed.close()
    }
  }))
