import { expect, it } from 'vitest'
import { blankTitle, liveAnnotationSize, liveAxisFacts, liveRange } from '../../src/editor/plotly-facts'

/** A graph div as Plotly leaves it: `_fullLayout` carries the placeholder title of an untitled axis. */
const gd = (full: Record<string, unknown>, layout: Record<string, unknown> = {}) =>
  ({ _fullLayout: full, layout } as unknown as HTMLElement)

it('a zero-width or blank title is no title (axis collection, Task 12)', () => {
  expect([blankTitle('​'), blankTitle(' '), blankTitle(undefined), blankTitle(''), blankTitle('mpg')]).toEqual([true, true, true, true, false])
  const blanked = gd({ xaxis: { type: 'linear', title: { text: '​' } } }, { xaxis: { title: { text: '​' } } })
  expect(liveAxisFacts(blanked, 'xaxis')).toEqual({ type: 'linear' })
})

it("M3 fix: never reports Plotly's placeholder as an axis title", () => {
  const untitled = gd({ xaxis: { type: 'linear', title: { text: 'Click to enter X axis title' } } }, { xaxis: {} })
  expect(liveAxisFacts(untitled, 'xaxis')).toEqual({ type: 'linear' })
  const titled = gd({ yaxis2: { type: 'category', _categories: ['lo', 'hi'], title: { text: 'Dose' } } }, { yaxis2: { title: { text: 'Dose' } } })
  expect(liveAxisFacts(titled, 'yaxis2')).toEqual({ type: 'category', categories: ['lo', 'hi'], title: 'Dose' })
  expect(liveAxisFacts(gd({ xaxis: { type: 'log', title: { text: 'x' } } }, { xaxis: { title: 'Plain' } }), 'xaxis')).toEqual({ type: 'log', title: 'Plain' })
  expect(liveRange(gd({}, { xaxis: { range: [2, 7] } }), 'xaxis')).toEqual([2, 7])
})

it('M5 gate fix: measures a drawn annotation from its box on the page, reading only _size from _fullLayout', () => {
  const boxes: Record<string, { width: number; height: number }> = { '0': { width: 80, height: 20 } }
  const drawn = {
    // Private per-annotation fields are deliberately wrong: the size must come from the drawn box.
    _fullLayout: { _size: { l: 60, t: 40, w: 800, h: 500 }, annotations: [{ _xsize: 999, _ysize: 999 }] },
    querySelector(selector: string) {
      const index = /^\.infolayer \.annotation\[data-index="(\d+)"\] \.annotation-text-g$/.exec(selector)?.[1]
      const box = index === undefined ? undefined : boxes[index]
      return box ? { getBoundingClientRect: () => box } : null
    },
  } as unknown as HTMLElement
  expect(liveAnnotationSize(drawn, 0)).toEqual({ width: 0.1, height: 0.04 })
  expect(liveAnnotationSize(drawn, 1)).toBeUndefined()
})
