import { describe, expect, it } from 'vitest'
import { afterRender, dragHandle, useBrowser, withEditor } from './serve'

useBrowser()

describe.each(['plotly2', 'plotly4'])('editor performance with %s', bundle => {
  it('swaps two of nine 100k-point panels with one render, and reports drop-to-afterplot', () => withEditor(bundle, async page => {
    await afterRender(page, () => page.evaluate(() => {
      const sources: Record<string, unknown> = {}
      for (let panel = 0; panel < 9; panel++) {
        const x = Array.from({ length: 100_000 }, (_, i) => i)
        sources[`s${panel}`] = { data: [{ type: 'scattergl', mode: 'markers', x, y: Float64Array.from(x, i => Math.sin(i / 1000) + (i % 7) / 10 + panel) }] }
      }
      __editor.setSources(sources)
      __editor.setRecipe(__api.createRecipe(Object.keys(sources)))
    }))
    await page.evaluate(() => {
      const w = window as any
      w.__dropAt = undefined; w.__renderAt = undefined
      window.addEventListener('pointerup', () => { w.__dropAt = performance.now() }, { capture: true, once: true })
      __editor.on('render', () => { if (w.__dropAt !== undefined && w.__renderAt === undefined) w.__renderAt = performance.now() })
    })
    const calls = await page.evaluate(() => __reactCalls)
    await dragHandle(page, 'p2', 'p3')
    const result = await page.evaluate(() => ({ ms: (window as any).__renderAt - (window as any).__dropAt, calls: __reactCalls }))
    console.log(`drop-to-afterplot ${bundle} ${result.ms.toFixed(1)}`)
    expect(Number.isFinite(result.ms)).toBe(true)
    expect(result.calls).toBe(calls + 1)
  }))
})
