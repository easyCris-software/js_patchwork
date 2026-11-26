// Giving freed room back (axis-collection plan, Task 8; spec §6.5).
import { expect, it } from 'vitest'
import { edgeRoom, headingRoom, shrunkGap } from '../../src/collect/room'
import { compose, wrap } from '../../src/index'
import type { ComposeMeta, ComposeResult } from '../../src/types'
import { textWidth } from '../../src/text'
import { p1, p5l, p6, size } from './fixtures'

const panelsOf = (out: ComposeResult) => (out.layout.meta as { compose: ComposeMeta }).compose.panels
const plotW = size.width - 60 - 20, plotH = size.height - 40 - 50 // the default margins

it('shrunkGap: saving, floor and clamps', () => {
  expect(shrunkGap(64, 53, 0)).toBe(11) // 64 - 53, above the 8 px floor
  expect(shrunkGap(64, 53, 20)).toBe(31) // 64 - 33
  expect(shrunkGap(30, 53, 20)).toBe(28) // floor: surviving 20 + 8
  expect(shrunkGap(20, 53, 20)).toBe(20) // floor above the gap: no growth
  expect(shrunkGap(0, 53, 0)).toBe(0) // a zero gap stays zero
  expect(shrunkGap(64, 20, 20)).toBe(64) // nothing removed, nothing shrinks
})

it('edgeRoom measures ticks, labels and title, and nothing once all are hidden', () => {
  const shown = edgeRoom(p1, 'bottom', { labels: false, title: false })!
  expect(shown).toBeCloseTo(5 + 1.5 * 12 + 1.4 * 14 + 4 + 6, 9) // ticks outside, a label line, a title, padding
  expect(edgeRoom(p1, 'bottom', { labels: true, title: false })).toBeCloseTo(1.4 * 14 + 4 + 6, 9) // hidden labels take their ticks with them
  expect(edgeRoom(p1, 'bottom', { labels: true, title: true })).toBe(0)
  expect(edgeRoom(p1, 'top', { labels: false, title: false })).toBe(0) // no axis there
  const long = textWidth('a long axis label signifying 400', 12)
  expect(edgeRoom(p5l, 'left', { labels: false, title: true })).toBeCloseTo(5 + long + 6, 9) // ticktext gives the width
  expect(edgeRoom(p1, 'left', { labels: false, title: true })).toBeCloseTo(5 + 0.6 * 12 * 4 + 6, 9) // four characters otherwise
  expect(edgeRoom({ data: [{ type: 'scatter', x: [1], y: ['2026-01-01'] }], layout: { yaxis: { type: 'date' } } }, 'left', { labels: false, title: false })).toBeUndefined()
})

it('measures only the tick labels that have tick positions', () => {
  const room = (ticktext: unknown[]) => edgeRoom({ data: [], layout: { yaxis: { tickvals: [0], ticktext } } }, 'left', { labels: false, title: true })
  expect(room(['one', 123, 'unused trailing label'])).toBe(room(['one']))
})

it('headingRoom: a panel title and a tag above the plot, the tag also to its left', () => {
  expect(headingRoom(p1)).toEqual({ up: 12 * 1.2, left: 0 })
  expect(headingRoom(p1, 'B')).toEqual({ up: 14 * 1.2, left: textWidth('B', 14) + 4 })
  expect(headingRoom({ data: [] })).toEqual({ up: 0, left: 0 })
})

it('a zero or tight gap never grows', () => {
  for (const x of [0, 2 / plotW]) {
    const out = compose(wrap([p1, p1], { ncol: 2, axes: 'collect' }), { ...size, gap: { x, y: 0.1 } })
    const [a, b] = panelsOf(out).map(p => p.rect)
    expect(b!.x0 - a!.x1).toBeCloseTo(x, 12)
  }
})

it('collected interior gaps shrink and every plotting area grows equally', () => {
  const keep = compose(wrap([p1, p1, p1, p1], { ncol: 2 }), size), on = compose(wrap([p1, p1, p1, p1], { ncol: 2, axes: 'collect' }), size)
  const w = (o: ComposeResult) => panelsOf(o).map(p => p.rect.x1 - p.rect.x0), h = (o: ComposeResult) => panelsOf(o).map(p => p.rect.y1 - p.rect.y0)
  expect(new Set(w(on).map(v => v.toFixed(12))).size).toBe(1)
  expect(new Set(h(on).map(v => v.toFixed(12))).size).toBe(1)
  expect(w(on)[0]).toBeGreaterThan(w(keep)[0]!)
  expect(h(on)[0]).toBeGreaterThan(h(keep)[0]!)
  // the row gap keeps room for the lower plots' headings ('Plot 1') plus 8 px
  const [top, , bottom] = panelsOf(on).map(p => p.rect)
  expect((top!.y0 - bottom!.y1) * plotH).toBeGreaterThanOrEqual(12 * 1.2 + 8 - 1e-9)
})

it('long-axis-labels: the interior gutter frees the long labels down to the surviving short ones', () => {
  const out = compose(wrap([p5l, p5l, p5l, p6], { ncol: 2, axes: 'collect' }), size)
  const [a, b] = panelsOf(out).map(p => p.rect)
  const before = Math.max(edgeRoom(p5l, 'left', { labels: false, title: false })!, edgeRoom(p6, 'left', { labels: false, title: false })!)
  const surviving = Math.max(edgeRoom(p5l, 'left', { labels: true, title: true })!, edgeRoom(p6, 'left', { labels: false, title: true })!)
  expect((b!.x0 - a!.x1) * plotW).toBeCloseTo(shrunkGap(0.08 * plotW, before, surviving), 6)
})

it('nothing collected, nothing moves', () => {
  const keep = compose(wrap([p1, p6], { ncol: 2 }), size), on = compose(wrap([p1, p6], { ncol: 2, axes: 'collect', axisTitles: 'keep' }), size)
  expect(panelsOf(on).map(p => p.rect)).toEqual(panelsOf(keep).map(p => p.rect))
})

it('long string y data is measured by its distinct labels, without a stack overflow (final review)', () => {
  const levels = ['short', 'a much longer category label', 'mid label']
  const y = Array.from({ length: 200_000 }, (_, i) => levels[i % 3]!)
  const strip = { data: [{ type: 'box', orientation: 'h', x: y.map((_, i) => i % 97), y }], layout: { yaxis: { title: { text: 'kind' } } } }
  const widest = Math.max(...levels.map(s => textWidth(s, 12)))
  expect(edgeRoom(strip, 'left', { labels: false, title: true })).toBeCloseTo(widest + 6, 6)
  const ticked = { data: [], layout: { yaxis: { ticktext: y, tickvals: y.map((_, i) => i) } } }
  expect(edgeRoom(ticked, 'left', { labels: false, title: true })).toBeCloseTo(widest + 6, 6)
  expect(() => compose(wrap([strip, strip], { ncol: 2, axes: 'collect' }), size)).not.toThrow()
})
