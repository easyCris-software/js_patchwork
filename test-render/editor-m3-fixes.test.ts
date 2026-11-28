import { readdir, readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import { useBrowser, withEditor } from './serve'

useBrowser()

const waitRender = () => new Promise<void>(done => { const off = window.__editor.on('render', () => { off(); done() }) })

describe.each(['plotly2', 'plotly4'])('M3 gate fixes with %s', bundle => {
  it('M3 fix: emits each compose warning once per document, not on every render', () => withEditor(bundle, async page => {
    const codes = await page.evaluate(async () => {
      const seen: string[] = []
      window.__editor.on('warning', (w: { code: string }) => seen.push(w.code))
      const rendered = new Promise<void>(done => { const off = window.__editor.on('render', () => { off(); done() }) })
      const { b: _, ...rest } = window.__sources
      window.__editor.setSources(rest)
      await rendered
      const again = new Promise<void>(done => { const off = window.__editor.on('render', () => { off(); done() }) })
      window.__editor.apply((r: any) => window.__api.setPanelTitle(r, 'p2', 'T'), 'title')
      await again
      return seen
    })
    expect(codes).toEqual(['missing-source'])
  }))

  it('M3 fix: a double-click autoscales instead of restoring a range from an earlier document, and adds no undo step', () =>
    withEditor(bundle, async page => {
      await page.evaluate(async () => {
        const rendered = new Promise<void>(done => { const off = window.__editor.on('render', () => { off(); done() }) })
        const c = { data: [{ type: 'scatter', mode: 'lines', x: [1, 2, 3, 4], y: [1, 3, 2, 4] }] }
        window.__editor.setSources({ ...window.__sources, c })
        window.__editor.setRecipe(window.__api.createRecipe(['c']))
        await rendered
      })
      const card = (await page.locator('.jsp-card[data-slot-id="p2"]').boundingBox())!
      await page.mouse.dblclick(card.x + card.width / 2, card.y + card.height / 2)
      await page.waitForTimeout(600)
      const after = await page.evaluate(() => ({ axes: window.__api.findPanel(window.__editor.recipe, 'p2').axes, canUndo: window.__editor.canUndo }))
      expect(after).toEqual({ axes: undefined, canUndo: false })
    }, { recipe: 'ranged' }))

  it('M3 fix: keeps the selection in step with the recipe, and announces panels that disappear', () => withEditor(bundle, async page => {
    const result = await page.evaluate(async () => {
      const editor = window.__editor, api = window.__api
      const events: string[][] = []
      editor.on('selection', (e: { ids: string[] }) => events.push(e.ids))
      let id = ''
      editor.apply((r: any) => { const out = api.addPanel(r, 'a'); id = out.id; return out.recipe }, 'add')
      editor.select([id])
      const immediate = [...editor.selection]
      await new Promise<void>(done => { const off = editor.on('render', () => { off(); done() }) })
      const afterRender = [...editor.selection]
      editor.apply((r: any) => api.removePanel(r, id), 'remove')
      await new Promise<void>(done => { const off = editor.on('render', () => { off(); done() }) })
      return { id, immediate, afterRender, final: [...editor.selection], events }
    })
    expect(result.immediate).toEqual([result.id]); expect(result.afterRender).toEqual([result.id])
    expect(result.final).toEqual([]); expect(result.events).toEqual([[result.id], []])
  }))

  it('M3 fix: keeps cards on their plots inside a padded host element', () => withEditor(bundle, async page => {
    const offsets = await page.evaluate(async () => {
      const createEditor = window.__createEditor
      const host = document.createElement('div')
      host.style.cssText = 'width: 600px; height: 400px; padding: 16px; border: 3px solid #ccc'
      document.body.append(host)
      const plotly = { react: window.Plotly.react, purge: window.Plotly.purge, toImage: window.Plotly.toImage }
      const editor = createEditor(host, { plotly, recipe: window.__api.createRecipe(['a', 'b']), sources: window.__sources })
      await new Promise<void>(done => { const off = editor.on('render', () => { off(); done() }) })
      const gd = host.querySelector('.jsp-plot') as any
      const out = Array.from(host.querySelectorAll('.jsp-card[data-slot-id^="p"]')).map(card => {
        const id = card.getAttribute('data-slot-id')!
        const panel = gd.layout.meta.compose.panels.find((p: any) => p.id === id), xa = gd._fullLayout[`xaxis${panel.axes.x[0].slice(1)}`]
        const r = card.getBoundingClientRect(), g = gd.getBoundingClientRect(), size = gd._fullLayout._size
        // A card is its panel's cell: its plot and its guide strip (guides plan, M1 and M2).
        return Math.abs(r.left - g.left - xa._offset) + Math.abs(r.width - (panel.cell.x1 - panel.cell.x0) * size.w) + Math.abs(r.top - g.top - size.t)
      })
      const width = editor.figure.layout.width
      editor.destroy(); host.remove()
      return { out, width }
    })
    expect(offsets.out).toHaveLength(2)
    for (const d of offsets.out) expect(d).toBeLessThan(1)
    expect(offsets.width).toBe(600)
  }))
})

it('M3 fix: CommonJS and ESM builds each define RecipeError once, so instanceof works across entries', async () => {
  const dist = resolve(import.meta.dirname, '../dist')
  for (const ext of ['.cjs', '.js']) {
    const files = (await readdir(dist)).filter(f => f.endsWith(ext))
    let count = 0
    for (const f of files) count += ((await readFile(resolve(dist, f), 'utf8')).match(/class RecipeError extends|RecipeError = class extends/g) ?? []).length
    expect(count, ext).toBe(1)
  }
})

it('Layout picker: both builds export the picker from the core entry', async () => {
  const dist = resolve(import.meta.dirname, '../dist')
  const esm = await import(pathToFileURL(resolve(dist, 'index.js')).href)
  const cjs = createRequire(import.meta.url)(resolve(dist, 'index.cjs'))
  for (const [label, api] of [['ESM', esm], ['CJS', cjs]] as const) {
    for (const name of ['layoutChoices', 'layoutFor', 'arrangeGroup']) expect(typeof api[name], `${label} ${name}`).toBe('function')
    expect(api.layoutFor({ kind: 'grid', columns: 2, lastRow: 'center' }, 3), label).toMatchObject({ design: 'AABB\n#CC#', free: [2] })
  }
})

export { waitRender }
