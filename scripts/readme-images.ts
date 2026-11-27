// Renders the README's example images into docs/images/, so they can be rebuilt when the package changes. Each
// composed figure is built in Node with the built package and drawn by Plotly 4.3.0 in headless Chromium; the editor
// image is a screenshot of the editor demo. The data are the README's own example and R's mtcars dataset (Henderson
// and Velleman, 1981, from Motor Trend, 1974).
//
// Run after a build: npm run build && node --experimental-strip-types scripts/readme-images.ts
import { createReadStream, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, resolve } from 'node:path'
import { chromium, type Page } from 'playwright-core'
import { annotate, column, compose, row, wrap } from '../dist/index.js'

const ROOT = resolve(import.meta.dirname, '..')
const OUT = join(ROOT, 'docs', 'images')

const mtcars = {
  mpg: [21, 21, 22.8, 21.4, 18.7, 18.1, 14.3, 24.4, 22.8, 19.2, 17.8, 16.4, 17.3, 15.2, 10.4, 10.4, 14.7, 32.4, 30.4, 33.9, 21.5, 15.5, 15.2, 13.3, 19.2, 27.3, 26, 30.4, 15.8, 19.7, 15, 21.4],
  hp: [110, 110, 93, 110, 175, 105, 245, 62, 95, 123, 123, 180, 180, 180, 205, 215, 230, 66, 52, 65, 97, 150, 150, 245, 175, 66, 91, 113, 264, 175, 335, 109],
  wt: [2.62, 2.875, 2.32, 3.215, 3.44, 3.46, 3.57, 3.19, 3.15, 3.44, 3.44, 4.07, 3.73, 3.78, 5.25, 5.424, 5.345, 2.2, 1.615, 1.835, 2.465, 3.52, 3.435, 3.84, 3.845, 1.935, 2.14, 1.513, 3.17, 2.77, 3.57, 2.78],
  cyl: [6, 6, 4, 6, 8, 6, 8, 4, 4, 6, 6, 8, 8, 8, 8, 8, 8, 4, 4, 4, 4, 8, 8, 8, 8, 4, 4, 4, 8, 6, 8, 4],
  gear: [4, 4, 4, 3, 3, 3, 3, 4, 4, 4, 4, 3, 3, 3, 3, 3, 3, 4, 4, 4, 3, 3, 3, 3, 3, 4, 5, 5, 5, 5, 5, 4],
}
const rows = mtcars.mpg.map((_, i) => i)
/** One colour per cylinder count (ColorBrewer Dark2), fixed so every plot and the collected legend agree. */
const CYL = [[4, '#1b9e77'], [6, '#d95f02'], [8, '#7570b3']] as const

type Figure = { data: Record<string, unknown>[]; layout?: Record<string, unknown> }

/** mpg against `x`, one trace per cylinder count present among the cars `keep` selects. */
function byCylinders(x: 'hp' | 'wt', keep: (i: number) => boolean, layout: Record<string, unknown>): Figure {
  return {
    data: CYL.flatMap(([cyl, color]) => {
      const at = rows.filter(i => keep(i) && mtcars.cyl[i] === cyl)
      return at.length === 0 ? [] : [{ type: 'scatter', mode: 'markers', name: `${cyl} cylinders`, x: at.map(i => mtcars[x][i]), y: at.map(i => mtcars.mpg[i]), marker: { color, size: 8 } }]
    }),
    layout,
  }
}

/** The README's first example, as its code block writes it. */
function example() {
  const line = (y: number[], color: string) => ({ type: 'scatter', mode: 'lines+markers', x: [1, 2, 3, 4], y, marker: { color, size: 9 }, line: { color } })
  const growth = { data: [line([2, 4, 3, 5], '#d95f02')], layout: { title: { text: 'Growth' } } }
  const decline = { data: [line([5, 3, 4, 2], '#7570b3')], layout: { title: { text: 'Decline' } } }
  const counts = { data: [{ type: 'bar', x: ['p', 'q', 'r'], y: [3, 5, 4], marker: { color: '#1b9e77' } }], layout: { title: { text: 'Counts' } } }
  return compose(annotate(row(column(growth, decline), counts), { tagLevels: 'A', title: 'Example', caption: 'Source: example data' }), { width: 960, height: 540 })
}

/** Collected legends and one shared colour scale: two scatters' legends merge, and two heatmaps share one bar. */
function guides() {
  const labelled = (x: string) => ({ xaxis: { title: { text: x } }, yaxis: { title: { text: 'Miles per gallon' } } })
  const counts = (title: string, keep: (i: number) => boolean): Figure => ({
    data: [{
      type: 'heatmap', coloraxis: 'coloraxis', x: ['3', '4', '5'], y: ['4', '6', '8'],
      z: CYL.map(([cyl]) => [3, 4, 5].map(gear => rows.filter(i => keep(i) && mtcars.cyl[i] === cyl && mtcars.gear[i] === gear).length)),
    }],
    layout: {
      title: { text: title }, xaxis: { type: 'category', title: { text: 'Gears' } }, yaxis: { type: 'category', title: { text: 'Cylinders' } },
      coloraxis: { colorscale: 'Viridis', cmin: 0, cmax: 10, colorbar: { title: { text: 'Cars' } } },
    },
  })
  return compose(annotate(wrap([
    byCylinders('hp', () => true, { title: { text: 'Power' }, ...labelled('Horsepower') }),
    byCylinders('wt', () => true, { title: { text: 'Weight' }, ...labelled('Weight (1000 lb)') }),
    counts('Lighter than 3,300 lb', i => mtcars.wt[i]! < 3.3),
    counts('3,300 lb or heavier', i => mtcars.wt[i]! >= 3.3),
  ], { ncol: 2, guides: 'collect' }), { title: 'Collected legend and colour bar' }), { width: 960, height: 640, gap: { x: 0.1, y: 0.18 } })
}

/** Axis collection: four plots on the same fixed scales draw their axes and titles once, with one legend. */
function axes() {
  const scaled = (title: string) => ({
    title: { text: title },
    xaxis: { type: 'linear', range: [30, 350], title: { text: 'Horsepower' } },
    yaxis: { type: 'linear', range: [8, 36], title: { text: 'Miles per gallon' } },
  })
  const gears = [3, 4, 5].map(g => byCylinders('hp', i => mtcars.gear[i] === g, scaled(`${g} gears`)))
  return compose(annotate(wrap([...gears, byCylinders('hp', () => true, scaled('All cars'))], { ncol: 2, axes: 'collect', guides: 'collect' }), { tagLevels: 'A' }), { width: 960, height: 600 })
}

/** Draws a composed figure and writes it as a PNG at twice its size. */
async function render(page: Page, name: string, figure: { data: unknown[]; layout: Record<string, unknown> }) {
  const url = await page.evaluate(async f => {
    const gd = document.getElementById('chart') as HTMLElement
    const { width, height } = f.layout as { width: number; height: number }
    await (window as any).Plotly.newPlot(gd, f.data, f.layout)
    const image = await (window as any).Plotly.toImage(gd, { format: 'png', width, height, scale: 2 })
    ;(window as any).Plotly.purge(gd)
    return image as string
  }, figure)
  writeFileSync(join(OUT, `${name}.png`), Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'))
  console.log(`docs/images/${name}.png`)
}

const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.map': 'application/json' }
const server = createServer((request, response) => {
  const path = join(ROOT, decodeURIComponent(new URL(request.url ?? '/', 'http://x').pathname))
  if (!path.startsWith(ROOT) || !existsSync(path) || !statSync(path).isFile()) { response.writeHead(404).end(); return }
  response.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' })
  createReadStream(path).pipe(response)
})
await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`

mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } })
  await page.goto(`${base}/examples/browser/index.html?plotly=plotly4`)
  await page.waitForFunction(() => (window as any).__composeReady || (window as any).__composeError)
  const figures = { example: example(), guides: guides(), axes: axes() }
  const meta = (f: { layout: Record<string, unknown> }) => (f.layout.meta as { compose: { collectedAxes?: Array<{ kind: string; title?: string }>; legends?: unknown[] } }).compose
  const runs = meta(figures.axes).collectedAxes ?? []
  if (!runs.some(r => r.kind === 'axes') || !runs.some(r => r.title === 'annotation')) throw new Error(`the axes example collected ${JSON.stringify(runs)}`)
  // Each collected legend lists every cylinder count once.
  for (const name of ['guides', 'axes'] as const) {
    const listed = figures[name].data.filter(t => (t as { type?: string }).type === 'scatter' && (t as { showlegend?: boolean }).showlegend !== false).length
    if (listed !== 3) throw new Error(`the ${name} example lists ${listed} legend entries, not 3`)
  }
  for (const [name, figure] of Object.entries(figures)) await render(page, name, figure as never)

  const editor = await browser.newPage({ viewport: { width: 1000, height: 820 }, deviceScaleFactor: 2 })
  await editor.goto(`${base}/examples/editor/index.html?plotly=plotly4`)
  await editor.waitForFunction(() => (window as any).__ready || (window as any).__editorError)
  await editor.waitForTimeout(300)
  // Down to the editor's bottom edge: the toolbar wraps onto a second row in a 1000 px window.
  const bottom = await editor.evaluate(() => Math.ceil(document.getElementById('editor')!.getBoundingClientRect().bottom) + 4)
  await editor.screenshot({ path: join(OUT, 'editor.png'), clip: { x: 0, y: 0, width: 1000, height: bottom } })
  console.log('docs/images/editor.png')
} finally {
  await browser.close()
  server.close()
}
