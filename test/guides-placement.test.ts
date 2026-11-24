// Guides plan, Task 4: legacy colour-bar titles and bar placement beside the panel.
import { describe, expect, it } from 'vitest'
import { AxisAllocator } from '../src/axes'
import { isSourcePositioned, normalizeBar, placeColourBars, type GuideFrame } from '../src/guides'
import { remapPanel } from '../src/remap'

const deepFreeze = <T>(value: T): T => {
  if (typeof value === 'object' && value !== null) { Object.values(value).forEach(deepFreeze); Object.freeze(value) }
  return value
}
const frame = (panel: GuideFrame['panel'], right?: Partial<GuideFrame['right']>, bottom?: Partial<GuideFrame['bottom']>): GuideFrame => ({
  panel,
  right: { x0: panel.x1, x1: panel.x1, y0: panel.y0, y1: panel.y1, ...right },
  bottom: { x0: panel.x0, x1: panel.x1, y0: panel.y0, y1: panel.y0, ...bottom },
})

describe('normalizeBar', () => {
  it('normalizes a legacy string title, titlefont and titleside on a copy', () => {
    const legacy = deepFreeze({ title: 'mpg', titlefont: { size: 14 }, titleside: 'right', len: 0.5 })
    expect(normalizeBar(legacy)).toEqual({ title: { text: 'mpg', font: { size: 14 }, side: 'right' }, len: 0.5 })
    expect(legacy.title).toBe('mpg')
  })
  it('leaves a current title object untouched', () => {
    const current = { title: { text: 'mpg', font: { size: 12 } }, len: 0.5 }
    expect(normalizeBar(current)).toBe(current)
  })
})

describe('placeColourBars', () => {
  it('places a vertical bar in the strip, centred on the panel, with len scaled to the panel', () => {
    expect(placeColourBars([{}], frame({ x0: 0, y0: 0, x1: 0.4, y1: 1 }, { x1: 0.5 }))).toEqual([
      { x: 0.4, xanchor: 'left', y: 0.5, yanchor: 'middle', xref: 'paper', yref: 'paper', len: 1, lenmode: 'fraction' },
    ])
    const [bar] = placeColourBars([{ len: 0.5, thickness: 20 }], frame({ x0: 0.1, y0: 0.2, x1: 0.4, y1: 0.8 }, { x1: 0.5 }))
    expect(bar).toMatchObject({ x: 0.4, y: 0.5, thickness: 20 })
    expect(bar!.len).toBeCloseTo(0.3, 12)
  })
  it('places a horizontal bar under the panel', () => {
    const [bar] = placeColourBars([{ orientation: 'h' }], frame({ x0: 0.1, y0: 0.3, x1: 0.9, y1: 1 }, undefined, { y0: 0.2 }))
    expect(bar).toMatchObject({ orientation: 'h', x: 0.5, xanchor: 'center', y: 0.3, yanchor: 'top', xref: 'paper', yref: 'paper', lenmode: 'fraction' })
    expect(bar!.len).toBeCloseTo(0.8, 12)
  })
  it('stacks two bars of one panel', () => {
    const bars = placeColourBars([{}, { title: { text: 'b' } }], frame({ x0: 0, y0: 0, x1: 0.4, y1: 1 }, { x1: 0.5 }))
    expect(bars.map(b => [b.x, b.y, b.len])).toEqual([[0.4, 0.75, 0.5], [0.4, 0.25, 0.5]])
  })
  it('maps a source bar with its own x and y into the panel and marks it floating', () => {
    const source = { x: 1.02, y: 0.5, len: 0.5 }
    expect(isSourcePositioned(source)).toBe(true)
    expect(isSourcePositioned({ len: 0.5 })).toBe(false)
    const [bar] = placeColourBars([source], frame({ x0: 0.5, y0: 0, x1: 1, y1: 0.5 }))
    expect(bar).toMatchObject({ xref: 'paper', yref: 'paper' })
    expect([bar!.x, bar!.y, bar!.len]).toEqual([0.5 + 1.02 * 0.5, 0.25, 0.25])
  })
  it('keeps lenmode pixels', () => {
    expect(placeColourBars([{ lenmode: 'pixels', len: 200 }], frame({ x0: 0, y0: 0, x1: 0.4, y1: 1 }))[0]).toMatchObject({ lenmode: 'pixels', len: 200 })
  })
  it('never mutates the source', () => {
    const bars = deepFreeze([{ len: 0.5, title: { text: 'mpg' } }, { x: 0.2, y: 0.3 }])
    expect(() => placeColourBars(bars, frame({ x0: 0, y0: 0, x1: 0.4, y1: 1 }))).not.toThrow()
  })
})

describe('remapPanel places bars', () => {
  it('remapPanel writes the placed bar when given an explicit frame', () => {
    const panel = { x0: 0, y0: 0, x1: 0.4, y1: 1 }
    const out = remapPanel({ data: [{ type: 'heatmap', z: [[1]], colorbar: { title: 'z', titlefont: { size: 9 } } }] }, panel, new AxisAllocator(), 'p1', frame(panel, { x1: 0.5 }))
    expect(out.traces[0]!.colorbar).toEqual({ x: 0.4, xanchor: 'left', y: 0.5, yanchor: 'middle', xref: 'paper', yref: 'paper', len: 1, lenmode: 'fraction', title: { text: 'z', font: { size: 9 } } })
  })
  it('stacks the bars of different traces in one panel', () => {
    const panel = { x0: 0, y0: 0, x1: 0.4, y1: 1 }
    const bar = { type: 'scatter', mode: 'markers', x: [1], y: [1], marker: { color: [1], colorbar: {} } }
    const out = remapPanel({ data: [bar, { ...bar }] }, panel, new AxisAllocator(), 'p1', frame(panel, { x1: 0.5 }))
    expect(out.traces.map(t => (t.marker as { colorbar: { y: number } }).colorbar.y)).toEqual([0.75, 0.25])
  })
  it('leaves a hidden trace’s bar alone', () => {
    const panel = { x0: 0, y0: 0, x1: 0.4, y1: 1 }
    const out = remapPanel({ data: [{ type: 'heatmap', z: [[1]], visible: 'legendonly', colorbar: { title: 'z' } }] }, panel, new AxisAllocator(), 'p1', frame(panel))
    expect(out.traces[0]!.colorbar).toEqual({ title: 'z' })
  })
})
