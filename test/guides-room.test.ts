// Guides plan, Task 5: room for colour bars in the grid tracks, as patchwork sets it aside.
import { describe, expect, it } from 'vitest'
import { areaRects } from '../src/geometry'
import { guideStrip } from '../src/guides'
import { column, compose, plot, row, wrap, type ComposeMeta, type Figure } from '../src/index'

const barFigure = (title = 'mpg'): Figure => ({
  data: [{ type: 'scatter', mode: 'markers', x: [1, 2], y: [1, 2], marker: { color: [1, 2], showscale: true, colorbar: { title: { text: title } } } }],
})
const plain = (): Figure => ({ data: [{ type: 'scatter', mode: 'markers', x: [1, 2], y: [1, 2] }] })
const meta = (r: { layout: Record<string, unknown> }) => (r.layout.meta as { compose: ComposeMeta }).compose
const width = (r: { x0: number; x1: number }) => r.x1 - r.x0

describe('guideStrip', () => {
  it('estimates the room a default bar needs', () => {
    // thickness 30 + 2 × xpad 10 + max(four tick characters 0.6 × 12 × 4, the title 0.6 × 14 × 3)
    expect(guideStrip([{ title: { text: 'mpg' } }], 'v', { width: 880, height: 550 })).toBeCloseTo(30 + 20 + 28.8, 9)
    expect(guideStrip([{ title: { text: 'a much longer title' } }], 'v', { width: 880, height: 550 })).toBeCloseTo(50 + 0.6 * 14 * 19, 9)
    expect(guideStrip([{ thickness: 20, xpad: 5, ticktext: ['a long tick label'] }], 'v', { width: 880, height: 550 })).toBeCloseTo(20 + 10 + 0.6 * 12 * 17, 9)
    expect(guideStrip([{ thickness: 0.1, thicknessmode: 'fraction' }], 'v', { width: 500, height: 550 })).toBeCloseTo(50 + 20 + 28.8, 9)
    expect(guideStrip([], 'v', { width: 880, height: 550 })).toBe(0)
  })
})

describe('areaRects', () => {
  it("adds a column's widest strip after its plotting areas, before the weights are shared", () => {
    const tracks = { widths: [1, 1], heights: [1] }, container = { x0: 0, x1: 1, y0: 0, y1: 1 }, gap = { x: 0.05, y: 0 }
    const strips = { cols: [0.1, 0], rows: [0] }
    const first = areaRects({ t: 1, l: 1, b: 1, r: 1 }, tracks, container, gap, strips)
    const second = areaRects({ t: 1, l: 2, b: 1, r: 2 }, tracks, container, gap, strips)
    expect(first.rect.x0).toBeCloseTo(0, 12); expect(first.rect.x1).toBeCloseTo(0.425, 12); expect(first.cell.x1).toBeCloseTo(0.525, 12)
    expect(second.rect.x0).toBeCloseTo(0.575, 12); expect(second.rect.x1).toBeCloseTo(1, 12); expect(second.cell.x1).toBeCloseTo(1, 12)
    expect(width(first.rect)).toBeCloseTo(width(second.rect), 12)
  })
  it('puts a row strip under its plotting areas', () => {
    const r = areaRects({ t: 1, l: 1, b: 1, r: 1 }, { widths: [1], heights: [1, 1] }, { x0: 0, x1: 1, y0: 0, y1: 1 }, { x: 0, y: 0 }, { cols: [0], rows: [0.1, 0] })
    expect(r.rect.y1).toBeCloseTo(1, 12); expect(r.rect.y0).toBeCloseTo(0.55, 12); expect(r.cell.y0).toBeCloseTo(0.45, 12)
  })
})

describe('compose reserves bar room', () => {
  it('keeps equal plotting areas when one panel has a bar', () => {
    const m = meta(compose(row(plot(barFigure()), plot(plain())), { width: 960, height: 640 }))
    expect(width(m.panels[0]!.rect)).toBeCloseTo(width(m.panels[1]!.rect), 9)
    expect(m.panels[0]!.cell.x1).toBeGreaterThan(m.panels[0]!.rect.x1)
    expect(m.panels[1]!.cell).toEqual(m.panels[1]!.rect)
    expect(m.slots.find(s => s.kind === 'panel' && s.index === 0)!.rect).toEqual(m.panels[0]!.cell)
  })
  it('converts strip pixels against the plot area, not the figure width', () => {
    const m = meta(compose([plot(barFigure())], { width: 700, height: 450 }))
    // default margins l 60 + r 20: the plot area is 620 px wide
    expect(m.panels[0]!.rect.x1).toBeCloseTo(1 - 78.8 / 620, 9)
    expect(m.panels[0]!.cell.x1).toBeCloseTo(1, 12)
  })
  it('aligns panels in a column to its widest strip', () => {
    const m = meta(compose(wrap([plot(barFigure()), plot(plain()), plot(plain()), plot(plain())], { ncol: 2 }), { width: 960, height: 640 }))
    expect(m.panels[0]!.cell.x1 - m.panels[0]!.rect.x1).toBeGreaterThan(0.05) // the column strip exists
    expect(m.panels[2]!.rect.x1).toBeCloseTo(m.panels[0]!.rect.x1, 12)
    expect(m.panels[2]!.cell.x1).toBeCloseTo(m.panels[0]!.cell.x1, 12)
    expect(width(m.panels[1]!.rect)).toBeCloseTo(width(m.panels[0]!.rect), 9)
  })
  it('caps strips at 35% and warns guides-crowded', () => {
    const out = compose(row(plot(barFigure()), plot(barFigure()), plot(barFigure()), plot(barFigure())), { width: 600, height: 400 })
    const crowded = out.warnings.find(w => w.code === 'guides-crowded')
    expect(crowded?.panels).toHaveLength(4)
    const m = meta(out)
    const strips = m.panels.reduce((sum, p) => sum + (p.cell.x1 - p.rect.x1), 0)
    expect(strips).toBeCloseTo(0.35, 9)
    for (const p of m.panels) expect(width(p.rect)).toBeGreaterThan(0)
  })
  it('aligns a row below with the plotting areas above, leaving a nested group strip empty (as R does)', () => {
    // ((p1 / p2) | p3_bar) / p4: R ends p4's panels where p3's panel ends; the guide column stays empty below.
    const out = compose(column(row(column(plot(plain()), plot(plain())), plot(barFigure())), plot(plain())), { width: 960, height: 640 })
    const [p1, , p3, p4] = meta(out).panels
    expect(p3!.cell.x1 - p3!.rect.x1).toBeGreaterThan(0.05)
    expect(p4!.rect.x1).toBeCloseTo(p3!.rect.x1, 9)
    expect(p4!.cell.x1).toBeCloseTo(p3!.cell.x1, 9)
    expect(width(p1!.rect)).toBeCloseTo(width(p3!.rect), 9)
  })
  it('leaves a floating (source-positioned) bar out of the strips', () => {
    const floating: Figure = { data: [{ ...barFigure().data[0]!, marker: { color: [1, 2], showscale: true, colorbar: { x: 0.9, y: 0.5 } } }] }
    const m = meta(compose(row(plot(floating), plot(plain())), { width: 960, height: 640 }))
    expect(m.panels[0]!.cell).toEqual(m.panels[0]!.rect)
  })
})
