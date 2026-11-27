// Editor usability, Task 18 (spec §6): the reader's "Edit this figure" opens the very example it shows in the editor,
// on the same Plotly bundle, with the Counts legend variant carried through the link. The two pages differ in size,
// so they are compared by content and relative arrangement.
import { describe, expect, it } from 'vitest'
import { readerPath, readerReady } from './checks/workflow'
import { openPage, useBrowser } from './serve'

useBrowser()

type Figure = { data: any[]; layout: any }
/** What a person sees of the example in a composed figure, whatever its size. */
const content = (f: Figure) => {
  const meta = f.layout.meta.compose, annotations = f.layout.annotations as any[]
  const texts = (kind: string) => meta.annotations.flatMap((o: any, i: number) => (o.kind === kind ? [annotations[i].text] : []))
  const rect = (title: string) => {
    const i = meta.annotations.findIndex((o: any, k: number) => o.kind === 'panel-title' && annotations[k].text === title)
    return meta.panels.find((p: any) => p.id === meta.annotations[i].panel).rect
  }
  const [g, d, c] = ['Growth', 'Decline', 'Counts'].map(rect)
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-9
  return {
    title: f.layout.title?.text, subtitle: texts('subtitle'), caption: texts('caption'), titles: texts('panel-title'), tags: texts('tag'),
    series: f.data.map(t => ({ name: t.name, type: t.type, visible: t.visible ?? true, colour: t.marker?.color, showlegend: t.showlegend })),
    bracket: (f.layout.shapes ?? []).filter((s: any) => s.type === 'path').map((s: any) => ({ path: s.path, color: s.line?.color })),
    arrangement: {
      growthAboveDecline: g.y0 >= d.y1 - 1e-9 && near(g.x0, d.x0) && near(g.x1, d.x1),
      countsBesideBoth: c.x0 >= Math.max(g.x1, d.x1) - 1e-9 && near(c.y1, g.y1) && near(c.y0, d.y0),
    },
  }
}

describe.each(['plotly2', 'plotly4'] as const)('Edit this figure with %s', bundle => {
  for (const legend of [false, true]) {
    it(`${legend ? 'the Counts legend variant' : 'the plain example'} opens in the editor as the reader shows it`, () =>
      openPage(readerPath(bundle, legend), readerReady, async page => {
        const reader = await page.evaluate(() => JSON.parse(JSON.stringify((window as any).__composeResult)))
        expect(await page.locator('#chart g.legend').count(), 'the reader legend').toBe(legend ? 1 : 0)
        const link = page.getByRole('link', { name: 'Edit this figure', exact: true })
        expect(await link.count()).toBe(1)
        const query = Object.fromEntries(new URL((await link.getAttribute('href'))!, page.url()).searchParams)
        expect(query, 'the link carries the bundle and the whitelisted variant only').toEqual({ plotly: bundle, recipe: 'example', ...(legend ? { example: 'counts-legend' } : {}) })

        await Promise.all([page.waitForURL(/examples\/editor\/index\.html/), link.click()])
        await page.waitForFunction(() => window.__ready || window.__editorError, undefined, { timeout: 20000 })
        expect(await page.evaluate(() => window.__editorError ?? null)).toBeNull()
        expect(await page.evaluate(() => String((window as any).Plotly.version).split('.')[0]), 'the same Plotly bundle').toBe(bundle === 'plotly4' ? '4' : '2')
        const editor = await page.evaluate(() => JSON.parse(JSON.stringify(__editor.figure)))

        expect(content(reader)).toMatchObject({
          title: 'Example', subtitle: ['Three panels'], caption: ['Source: example data'], titles: ['Growth', 'Decline', 'Counts'], tags: ['A', 'B', 'C'],
          bracket: [{ path: 'M 1 5.3 L 1 5.6 L 3 5.6 L 3 5.3', color: 'black' }], arrangement: { growthAboveDecline: true, countsBesideBoth: true },
        })
        expect(content(reader).series.map(s => [s.name, s.colour])).toEqual([['A', 'rgb(220,0,0)'], ['B', 'rgb(0,0,220)'], ['C', 'rgb(0,170,0)']])
        expect(content(editor), 'the editor shows what the reader shows').toEqual(content(reader))
        expect(await page.locator('.jsp-plot g.legend').count(), 'the editor legend').toBe(legend ? 1 : 0)
        if (legend) expect(await page.locator('.jsp-plot g.legend text.legendtext').allTextContents()).toEqual(['C'])
        // The editor's recipe is the reader's nesting: a row of (a column of Growth over Decline) and Counts.
        expect(await page.evaluate(() => {
          const shape = (n: any): unknown => (n.kind === 'panel' ? n.source : n.children.map(shape))
          return shape(__editor.recipe.root)
        })).toEqual([['growth', 'decline'], 'counts'])
      }))
  }

  it('the shared example is deep-frozen and built afresh on each call, so neither page changes what the other draws', () =>
    openPage(readerPath(bundle, false), readerReady, async page => {
      const out = await page.evaluate(async () => {
        // Built from a string so the test runner leaves the browser's own import alone.
        const load = new Function('path', 'return import(path)') as (path: string) => Promise<any>
        const { makeExample } = await load('/examples/shared/example-figure.js')
        const api = (window as any).__api
        const plain = makeExample(api), variant = makeExample(api, { legend: true })
        const frozen = (v: any): boolean => v === null || typeof v !== 'object' || (Object.isFrozen(v) && Object.values(v).every(frozen))
        const counts = (e: any) => [e.sources.counts.layout.showlegend, e.sources.counts.data[0].showlegend]
        const recipe = api.toRecipe(plain.tree, plain.sources)
        return {
          keys: Object.keys(plain.sources), frozen: [frozen(plain.tree), frozen(plain.sources), frozen(variant.tree), frozen(variant.sources)],
          separate: plain.sources.counts !== variant.sources.counts, plain: counts(plain), variant: counts(variant),
          sources: api.allPanels(recipe).map((p: any) => p.source),
        }
      })
      expect(out).toEqual({ keys: ['growth', 'decline', 'counts'], frozen: [true, true, true, true], separate: true, plain: [undefined, undefined], variant: [true, true], sources: ['growth', 'decline', 'counts'] })
    }))
})
