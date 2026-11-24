import { expect, it } from 'vitest'
import { liveAxisFacts, liveRange } from '../../src/editor/plotly-facts'

/** A graph div as Plotly leaves it: `_fullLayout` carries the placeholder title of an untitled axis. */
const gd = (full: Record<string, unknown>, layout: Record<string, unknown> = {}) =>
  ({ _fullLayout: full, layout } as unknown as HTMLElement)

it("M3 fix: never reports Plotly's placeholder as an axis title", () => {
  const untitled = gd({ xaxis: { type: 'linear', title: { text: 'Click to enter X axis title' } } }, { xaxis: {} })
  expect(liveAxisFacts(untitled, 'xaxis')).toEqual({ type: 'linear' })
  const titled = gd({ yaxis2: { type: 'category', _categories: ['lo', 'hi'], title: { text: 'Dose' } } }, { yaxis2: { title: { text: 'Dose' } } })
  expect(liveAxisFacts(titled, 'yaxis2')).toEqual({ type: 'category', categories: ['lo', 'hi'], title: 'Dose' })
  expect(liveAxisFacts(gd({ xaxis: { type: 'log', title: { text: 'x' } } }, { xaxis: { title: 'Plain' } }), 'xaxis')).toEqual({ type: 'log', title: 'Plain' })
  expect(liveRange(gd({}, { xaxis: { range: [2, 7] } }), 'xaxis')).toEqual([2, 7])
})
