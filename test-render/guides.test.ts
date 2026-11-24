import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { visibleColourBars } from '../src/guides'
import { compose, plot, type Figure } from '../src/index'
import { TRUTH_TABLE } from '../test/guides.cases'
import { openPage, served, useBrowser } from './serve'

useBrowser()

describe.each(['plotly2', 'plotly4'])('colour bars with %s', bundle => {
  it('matches the drawn colour bars for every case in the truth table', async () => {
    // The drawn count is the oracle (guides plan, Design); the resolved showscale is not used.
    const page = await served.browser!.newPage()
    let current = ''
    const pageErrors: string[] = [], logged = new Set<string>()
    page.on('pageerror', e => pageErrors.push(`${current}: ${e.message}`))
    page.on('console', m => { if (m.type() === 'error') logged.add(current) })
    try {
      await page.goto(`${served.base}/examples/browser/index.html?plotly=${bundle}`)
      await page.waitForFunction(() => (window as any).__composeReady || (window as any).__composeError, undefined, { timeout: 20000 })
      for (const { name, trace } of TRUTH_TABLE) {
        current = name
        const drawn = await page.evaluate(async t => {
          const div = document.createElement('div')
          div.style.cssText = 'width: 600px; height: 400px'
          document.body.append(div)
          await (window as any).Plotly.newPlot(div, [t], { width: 600, height: 400 })
          const count = div.querySelectorAll('.infolayer g.colorbar').length
          ;(window as any).Plotly.purge(div); div.remove()
          return count
        }, trace)
        expect(visibleColourBars(trace), `${name} on ${bundle}`).toHaveLength(drawn)
      }
      expect(pageErrors).toEqual([])
      const allowed = new Set(TRUTH_TABLE.filter(c => c.plotlyLogs).map(c => c.name))
      expect([...logged].filter(name => !allowed.has(name)), 'console errors outside the tagged degenerate cases').toEqual([])
    } finally {
      await page.close()
    }
  })

  it('shows the ggplotly bar title and ticks on both bundles (Task 4)', () =>
    openPage(`examples/browser/index.html?plotly=${bundle}`, () => (window as any).__composeReady || (window as any).__composeError, async page => {
      const figure = compose([plot(GGPLOTLY)], { width: 700, height: 450 })
      expect(figure.data).toHaveLength(2)
      expect(figure.data[1]!.opacity).toBe(0) // the helper trace that carries the bar is preserved
      const drawn = await page.evaluate(async f => {
        const div = document.getElementById('chart')!
        await (window as any).Plotly.newPlot(div, f.data, f.layout)
        const bars = Array.from(div.querySelectorAll('.infolayer g.colorbar'))
        return {
          bars: bars.length,
          title: bars[0]?.querySelector('.cbtitle text')?.textContent ?? null,
          ticks: Array.from(bars[0]?.querySelectorAll('text') ?? []).map(t => t.textContent ?? '').filter(s => /^\d+$/.test(s)),
        }
      }, { data: figure.data, layout: figure.layout })
      expect(drawn).toEqual({ bars: 1, title: 'mpg', ticks: ['15', '20', '25', '30'] })
    }))
})

/** R plotly 4.12.1's ggplotly(p3_bar), written by bench/r/ggplotly-fixture.R. */
const GGPLOTLY = JSON.parse(readFileSync(resolve(import.meta.dirname, '../test/fixtures/ggplotly-p3-bar.json'), 'utf8')) as Figure
