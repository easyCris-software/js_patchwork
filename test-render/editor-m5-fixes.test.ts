import type { Page } from 'playwright-core'
import { describe, expect, it } from 'vitest'
import { afterRender, useBrowser, withEditor } from './serve'

useBrowser()

const centreOf = (page: Page, text: string) => page.evaluate(text => {
  const t = Array.from(document.querySelectorAll('.jsp-plot svg text')).find(e => e.textContent === text)
  if (!t) return null
  const r = t.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
}, text)

describe.each(['plotly2', 'plotly4'])('M5 fixes with %s', bundle => {
  it('M5 fix: a dragged paper annotation of a source stays where it is dropped, wherever in its cell it lands', () => withEditor(bundle, async page => {
    await page.evaluate(async () => {
      const n = { data: [{ type: 'scatter', mode: 'markers', x: [1, 2, 3], y: [1, 3, 2] }],
        layout: { annotations: [{ name: 'mid', xref: 'paper', yref: 'paper', x: 0.5, y: 0.5, text: 'Middle note', showarrow: false }] } }
      const rendered = new Promise<void>(done => { const off = __editor.on('render', () => { off(); done() }) })
      __editor.setSources({ ...__sources, n })
      __editor.setRecipe(__api.createRecipe(['a', 'n']))
      await rendered
    })
    const card = (await page.locator('.jsp-card[data-slot-id="p3"]').boundingBox())!
    const start = (await centreOf(page, 'Middle note'))!
    // In its own figure the note is centred at (0.5, 0.5); composed, it is centred in its cell.
    expect(Math.abs(start.x - (card.x + card.width / 2))).toBeLessThan(2)
    expect(Math.abs(start.y - (card.y + card.height / 2))).toBeLessThan(2)
    for (const [dx, dy] of [[card.width * 0.35, -card.height * 0.35], [-card.width * 0.6, card.height * 0.6], [card.width * 0.25, -card.height * 0.25]]) {
      const from = (await centreOf(page, 'Middle note'))!
      await afterRender(page, async () => {
        await page.mouse.move(from.x, from.y); await page.mouse.down()
        await page.mouse.move(from.x + dx!, from.y + dy!, { steps: 8 }); await page.mouse.up()
      })
      const to = (await centreOf(page, 'Middle note'))!
      expect(Math.abs(to.x - from.x - dx!), `x after a drag of ${Math.round(dx!)}`).toBeLessThan(3)
      expect(Math.abs(to.y - from.y - dy!), `y after a drag of ${Math.round(dy!)}`).toBeLessThan(3)
    }
  }))
})
