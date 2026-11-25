// v0.3 Task 10: Plotly.validate is the oracle for every drop rule. Plotly reports a trace its defaults turn off
// for lack of data with the code `invisible`; dropsForNoData and each row's declared value must both agree with it.
import { describe, expect, it } from 'vitest'
import { dropsForNoData } from '../src/data'
import { DROP_TABLE } from '../test/drops.cases'
import { openPage, useBrowser } from './serve'

useBrowser()

describe.each(['plotly2', 'plotly4'])('drop rules with %s', bundle => {
  it("matches Plotly.validate's invisible code for every case in DROP_TABLE", () =>
    openPage(`examples/browser/index.html?plotly=${bundle}`, () => (window as any).__composeReady || (window as any).__composeError, async page => {
      for (const { name, trace, dropped } of DROP_TABLE) {
        const invisible = await page.evaluate(t => {
          const errors = (window as any).Plotly.validate([t], {}) as Array<{ code: string }> | undefined
          return (errors ?? []).some(e => e.code === 'invisible')
        }, trace)
        expect(dropsForNoData(trace), `${name} on ${bundle}: dropsForNoData`).toBe(invisible)
        expect(dropped, `${name} on ${bundle}: declared`).toBe(invisible)
      }
    }))
})
