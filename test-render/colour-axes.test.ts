// Guides plan, M4 Task 15: shared colour axes, drawn on both bundles.
import { describe, expect, it } from 'vitest'
import { drawnColourAxes, visibleColourBars } from '../src/guides'
import { compose, plot, wrap, type ComposeResult, type Figure, type Trace } from '../src/index'
import { COLOUR_AXIS_TABLE } from '../test/guides.cases'
import { logProblems, type Bundle } from './plotly-logs'
import { openPage, served, useBrowser } from './serve'

useBrowser()

describe.each(['plotly2', 'plotly4'])('shared colour axes with %s', bundle => {
  const open = (check: (page: import('playwright-core').Page) => Promise<void>) =>
    openPage(`examples/browser/index.html?plotly=${bundle}`, () => (window as any).__composeReady || (window as any).__composeError, check)

  it('matches the drawn colour-axis bars for every case', async () => {
    // As the colour-bar truth table does: Plotly itself logs a NaN rect height for a few degenerate bars; each row's
    // console errors must be exactly those its `plotlyLogs` names for this bundle (v0.3 Task 11).
    const page = await served.browser!.newPage()
    let current = ''
    const pageErrors: string[] = [], logged = new Map<string, string[]>()
    page.on('pageerror', e => pageErrors.push(`${current}: ${e.message}`))
    page.on('console', m => { if (m.type() === 'error') logged.set(current, [...(logged.get(current) ?? []), m.text()]) })
    try {
      await page.goto(`${served.base}/examples/browser/index.html?plotly=${bundle}`)
      await page.waitForFunction(() => (window as any).__composeReady || (window as any).__composeError, undefined, { timeout: 20000 })
      for (const { name, figure } of COLOUR_AXIS_TABLE) {
        current = name
        const drawn = await page.evaluate(async f => {
          const gd = document.getElementById('chart') as any
          await (window as any).Plotly.newPlot(gd, f.data, { width: 600, height: 400, ...f.layout })
          const count = gd.querySelectorAll('.infolayer g.colorbar').length
          ;(window as any).Plotly.purge(gd)
          return count
        }, figure as any)
        const own = figure.data.reduce((sum, t) => sum + visibleColourBars(t).length, 0)
        expect(own + drawnColourAxes(figure).length, `${name} on ${bundle}`).toBe(drawn)
      }
      expect(pageErrors).toEqual([])
      expect(logProblems(COLOUR_AXIS_TABLE, logged, bundle as Bundle), 'console errors exactly as tagged').toEqual([])
    } finally {
      await page.close()
    }
  })

  it('keeps each point its own colour when axes with numeric-text bounds are collected (agent B)', () => open(async page => {
    const panel = (cmax: string): Figure => ({
      data: [{ type: 'scatter', mode: 'markers', x: [1, 2], y: [1, 2], marker: { color: [0, 1], coloraxis: 'coloraxis', size: 14 } }],
      layout: { coloraxis: { colorscale: 'Viridis', cmin: '0', cmax } },
    })
    const fills = (f: { data: unknown[]; layout: Record<string, unknown> }) => page.evaluate(async fig => {
      const gd = document.getElementById('chart') as any
      await (window as any).Plotly.newPlot(gd, fig.data, { width: 600, height: 400, ...fig.layout })
      const out = (Array.from(gd.querySelectorAll('.scatterlayer .trace')) as Element[]).map(t => Array.from(t.querySelectorAll('.points path')).map(p => (p as HTMLElement).style.fill))
      ;(window as any).Plotly.purge(gd)
      return out
    }, f as any)
    const alone = [(await fills(panel('1') as any))[0], (await fills(panel('100') as any))[0]]
    expect(alone[0]![1], 'value 1 on 0-1 and on 0-100 draw differently').not.toBe(alone[1]![1])
    const collected = await fills(compose(wrap([plot(panel('1')), plot(panel('100'))], { guides: 'collect' }), { width: 600, height: 400 }) as any)
    expect(collected).toEqual(alone)

    // Bounds Plotly does not fix ('2' < '10' is false as text) leave each axis automatic (reviewer A).
    const loose = (top: number): Figure => ({
      data: [{ type: 'scatter', mode: 'markers', x: [1, 2], y: [1, 2], marker: { color: [1, top], coloraxis: 'coloraxis', size: 14 } }],
      layout: { coloraxis: { colorscale: 'Viridis', cmin: '2', cmax: '10' } },
    })
    const own = [(await fills(loose(20) as any))[0], (await fills(loose(40) as any))[0]]
    expect(own[0]![1], 'each top value draws the top colour alone').toBe(own[1]![1])
    expect(await fills(compose(wrap([plot(loose(20)), plot(loose(40))], { guides: 'collect' }), { width: 600, height: 400 }) as any)).toEqual(own)
  }))

  it('preserves point colours and both guides for different fixed JSON-text scales', () => open(async page => {
    const panel = (colour: string): Figure => ({
      data: [{ type: 'scatter', mode: 'markers', x: [0, 1], y: [0, 1], marker: { color: [0, 1], coloraxis: 'coloraxis' } }],
      layout: { coloraxis: { cmin: 0, cmax: 1, autocolorscale: false, colorscale: JSON.stringify([[0, colour], [1, 'white']]) } },
    })
    const draw = (figure: Figure) => page.evaluate(async f => {
      const gd = document.getElementById('chart')!
      await window.Plotly.newPlot(gd, f.data, { width: 800, height: 450, ...f.layout })
      const fills = Array.from(gd.querySelectorAll<SVGElement>('.scatterlayer .points path'), p => p.style.fill)
      const bars = gd.querySelectorAll('.infolayer g.colorbar').length
      window.Plotly.purge(gd)
      return { fills, bars }
    }, figure)
    const red = panel('red'), blue = panel('blue')
    const redAlone = await draw(red), blueAlone = await draw(blue)
    expect(redAlone.fills).toEqual(['rgb(255, 0, 0)', 'rgb(255, 255, 255)'])
    expect(blueAlone.fills).toEqual(['rgb(0, 0, 255)', 'rgb(255, 255, 255)'])
    const collected = compose(wrap([red, blue], { guides: 'collect' }), { width: 800, height: 450 })
    expect(await draw(collected)).toEqual({ fills: [...redAlone.fills, ...blueAlone.fills], bars: 2 })
  }))

  it('keeps the colour of a visible point when its guides are collected (review P1)', () => open(async page => {
    const marks = (color: number[], extra: Record<string, unknown> = {}): Trace => ({ type: 'scatter', mode: 'markers', x: [1, 2], y: [1, 2], marker: { color, coloraxis: 'coloraxis', size: 14 }, ...extra })
    const fig = (data: Trace[]): Figure => ({ data, layout: { coloraxis: { colorscale: 'Viridis' } } })
    const a = () => fig([marks([0, 1]), marks([0, 100], { visible: 'legendonly' })])
    const aEmpty = () => fig([marks([0, 1]), marks([0, 100], { x: [], y: [] })])
    const b = () => fig([marks([0, 100])])
    /** The drawn fill of A's point with value 1, composed alone and collected beside B. */
    const fill = (f: ComposeResult) => page.evaluate(async f => {
      const gd = document.getElementById('chart') as any
      await (window as any).Plotly.newPlot(gd, f.data, f.layout)
      return (gd.querySelector('.scatterlayer .trace .points path:nth-child(2)') as SVGElement).style.fill
    }, f as any)
    for (const [name, first] of [['legend-only trace', a], ['empty trace', aEmpty]] as const) {
      const alone = await fill(compose(wrap([first()], { guides: 'collect' }), { width: 950, height: 580 }))
      const collected = await fill(compose(wrap([first(), b()], { guides: 'collect' }), { width: 950, height: 580 }))
      expect(collected, `${name} on ${bundle}`).toBe(alone)
    }
  }))

  // After the click the bar still reads a range: it is the merged axis, which has a drawn trace. An axis whose traces
  // are all hidden would read an undefined range (measured). Both plots share one range, so it is the same range.
  it('two plots on one shared scale draw one bar, which a legend click keeps with its range', () => open(async page => {
    const plot = (name: string): Figure => ({ data: [{ type: 'heatmap', z: [[0, 1], [2, 3]], name, showlegend: true, coloraxis: 'coloraxis' } as Trace], layout: { coloraxis: { colorscale: 'Viridis' } } })
    const f = compose(wrap([plot('Day 1'), plot('Day 2')], { guides: 'collect' }), { width: 950, height: 580 })
    const drawn = await page.evaluate(async f => {
      const gd = document.getElementById('chart') as any
      gd.style.width = '950px'; gd.style.height = '580px'
      await (window as any).Plotly.newPlot(gd, f.data, f.layout)
      const before = gd.querySelectorAll('.infolayer g.colorbar').length
      const item = (Array.from(gd.querySelectorAll('.infolayer g.traces')) as Element[]).find(g => g.textContent === 'Day 1')!
      const r = item.querySelector('rect[class$="toggle"]')!.getBoundingClientRect()
      return { before, at: { x: r.x + r.width / 2, y: r.y + r.height / 2 } }
    }, f as any)
    expect(drawn.before).toBe(1)
    await page.mouse.click(drawn.at.x, drawn.at.y)
    await page.waitForFunction(() => (document.getElementById('chart') as any)._fullData.some((t: any) => t.visible === 'legendonly'), undefined, { timeout: 5000 })
    const after = await page.evaluate(() => {
      const gd = document.getElementById('chart') as any
      return { visible: gd._fullData.map((t: any) => `${t.name}:${t.visible}`), bars: gd.querySelectorAll('.infolayer g.colorbar').length, range: [gd._fullLayout.coloraxis.cmin, gd._fullLayout.coloraxis.cmax] }
    })
    expect(after).toEqual({ visible: ['Day 1:legendonly', 'Day 2:true'], bars: 1, range: [0, 3] })
  }))
})
