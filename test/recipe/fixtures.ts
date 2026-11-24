import type { SourceMap } from '../../src/recipe/types'
import type { Figure } from '../../src/types'
import { deepFreeze } from '../helpers'

/** Source A: one scatter titled "Treatment response". */
export const treatment = (): Figure => ({
  data: [{ type: 'scatter', name: 'T1', uid: 'u-t1', x: [1, 2, 3], y: [2, 4, 3] }],
  layout: { title: { text: 'Treatment response' } },
})

/** Source B: bars plus a line on a secondary y axis overlaying y. */
export const dose = (): Figure => ({
  data: [
    { type: 'bar', name: 'D1', x: ['lo', 'mid', 'hi'], y: [1, 3, 2], marker: { color: '#1f77b4' } },
    { type: 'scatter', mode: 'lines', name: 'D2', x: ['lo', 'mid', 'hi'], y: [10, 30, 20], yaxis: 'y2' },
  ],
  layout: { yaxis2: { overlaying: 'y', side: 'right' } },
})

/** Source C: two line traces. */
export const lines = (): Figure => ({
  data: [
    { type: 'scatter', mode: 'lines', name: 'L1', x: [1, 2, 3], y: [1, 2, 3] },
    { type: 'scatter', mode: 'lines', name: 'L2', x: [1, 2, 3], y: [3, 2, 1] },
  ],
})

/** The three acceptance sources, deep-frozen so any write into them fails. */
export const sources = (): SourceMap => deepFreeze({ a: treatment(), b: dose(), c: lines() })
