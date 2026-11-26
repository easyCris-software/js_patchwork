// Giving freed room back (axis-collection plan, Task 8; spec §6.5).
import { expect, it } from 'vitest'
import { edgeNeed, edgeRoom, headingRoom, shrunkGap, titleClearance, yLabelEstimate, type RoomContext } from '../../src/collect/room'
import { compose, wrap } from '../../src/index'
import type { ComposeMeta, ComposeResult, Figure, Layout } from '../../src/types'
import { withDataCache } from '../../src/data'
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
  // The plotting width at the margins compose sized (the outer long labels widen the left one: auto-margins, Task 4).
  const margin = out.layout.margin as { l: number; r: number }, width = size.width - margin.l - margin.r
  expect(margin.l).toBeGreaterThan(60)
  const before = Math.max(edgeRoom(p5l, 'left', { labels: false, title: false })!, edgeRoom(p6, 'left', { labels: false, title: false })!)
  const surviving = Math.max(edgeRoom(p5l, 'left', { labels: true, title: true })!, edgeRoom(p6, 'left', { labels: false, title: true })!)
  expect((b!.x0 - a!.x1) * width).toBeCloseTo(shrunkGap(0.08 * width, before, surviving), 6)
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

// ---- Auto-margins plan, Task 1: what the y estimate measured, and its two release-review gaps.
const leftRoom = (figure: Figure, context?: RoomContext) => edgeRoom(figure, 'left', { labels: false, title: true }, 12, context)
const GUESS = 0.6 * 12 * 4
const textY = (y: unknown[], layout: Layout = {}, yaxis: Layout = {}): Figure => ({ data: [{ type: 'scatter', x: y.map((_, i) => i), y }], layout: { ...layout, yaxis } })

it('numbers written as text get the plain-number estimate where Plotly reads them as numbers (release review)', () => {
  expect(leftRoom(textY(['1', '2']))).toBeCloseTo(GUESS + 6, 9)
  expect(leftRoom(textY(['1', '2'], {}, { type: 'linear' }))).toBeCloseTo(GUESS + 6, 9)
  expect(leftRoom(textY(['1', '2'], {}, { type: 'log' }))).toBeCloseTo(GUESS + 6, 9)
})

it('the y estimate says whether it measured text or guessed a number', () => {
  const narrow = Math.max(textWidth('1', 12), textWidth('2', 12))
  const est = (figure: Figure, context?: RoomContext) => yLabelEstimate(figure, 'y', 12, context)
  // Automatic type: Plotly converts numeric text, so the labels are numbers it formats; the spelling is not measured.
  expect(est(textY(['1', '2']))).toEqual({ width: GUESS, kind: 'guess' })
  for (const labels of [['$1,200', '$2,400'], ['10%', '20%'], ['#1', '#2']]) {
    expect(est(textY(labels))).toEqual({ width: GUESS, kind: 'guess' })
    expect(est(textY(labels, { autotypenumbers: 'strict' }, { autotypenumbers: 'invalid' }))).toEqual({
      width: Math.max(...labels.map(label => textWidth(label, 12))), kind: 'measured',
    })
  }
  expect(est(textY(['1', '2'], { autotypenumbers: 'strict' }, { autotypenumbers: 'invalid' }))).toEqual({ width: narrow, kind: 'measured' })
  // Strict typing keeps them category text, set on the axis, on the source figure or for the whole composition.
  expect(est(textY(['1', '2'], {}, { autotypenumbers: 'strict' }))).toEqual({ width: narrow, kind: 'measured' })
  expect(est(textY(['1', '2'], { autotypenumbers: 'strict' }))).toEqual({ width: narrow, kind: 'measured' })
  expect(est(textY(['1', '2']), { autotypenumbers: 'strict' })).toEqual({ width: narrow, kind: 'measured' })
  // The axis's own setting wins over the figure's, either way round.
  expect(est(textY(['1', '2'], { autotypenumbers: 'strict' }, { autotypenumbers: 'convert types' }))).toEqual({ width: GUESS, kind: 'guess' })
  expect(est(textY(['1', '2'], {}, { autotypenumbers: 'strict' }), { autotypenumbers: 'convert types' })).toEqual({ width: narrow, kind: 'measured' })
  // An explicit numeric axis stays numeric even in strict mode; an explicit category axis draws the text as written.
  for (const type of ['linear', 'log']) expect(est(textY(['1', '2'], {}, { type, autotypenumbers: 'strict' }))).toEqual({ width: GUESS, kind: 'guess' })
  expect(est(textY(['1', '2'], {}, { type: 'category' }))).toEqual({ width: narrow, kind: 'measured' })
  // Numeric and other text mixed on an inferred axis: Plotly picks the type by counting, so the estimate is
  // conservative and claims nothing measured.
  expect(est(textY(['1', 'a long word', '2']))).toEqual({ width: Math.max(GUESS, textWidth('a long word', 12)), kind: 'guess' })
  // Nested data on an inferred axis: Plotly draws multicategory labels and their groups, which the estimate cannot
  // measure (M1 gate, reviewer A 1).
  expect(est({ data: [{ x: [1, 2], y: [['a', 'b'], ['x', 'y']] }] })).toBeUndefined()
  expect(edgeNeed({ data: [{ x: [1, 2], y: [['a', 'b'], ['x', 'y']] }], layout: { yaxis: { title: { text: 'kind' } } } }, 'left', { labels: false, title: false })).toEqual({ kind: 'unknown' })
  // Plain numbers guess; ticktext and category strings are measured.
  expect(est(textY([1, 2]))).toEqual({ width: GUESS, kind: 'guess' })
  expect(est(textY(['a', 'b']))?.kind).toBe('measured')
  expect(est({ data: [], layout: { yaxis: { tickvals: [0], ticktext: ['one'] } } })).toEqual({ width: textWidth('one', 12), kind: 'measured' })
})

it('reads shared category data once per composition and refreshes it on the next compose', () => {
  let reads = 0
  const y = new Proxy(['a', 'b'], { get(target, key, receiver) {
    if (key === '0' || key === '1') reads++
    return Reflect.get(target, key, receiver)
  } })
  const panels = [0, 1].map(() => ({ data: [{ x: [1, 2], y }] }))
  withDataCache(() => {
    const first = yLabelEstimate(panels[0]!, 'y')
    expect(reads).toBeGreaterThan(0)
    reads = 0
    expect(yLabelEstimate(panels[1]!, 'y')).toEqual(first)
    expect(reads).toBe(0)
  })
  y[1] = 'a much longer label'
  expect(withDataCache(() => yLabelEstimate(panels[0]!, 'y'))?.width).toBe(textWidth(y[1], 12))
})

it('the y estimate reads only the traces drawn on that axis, at their final visibility', () => {
  const long = 'a long category label'
  const figure: Figure = {
    data: [{ x: [1, 2], y: ['a', 'b'] }, { x: [1, 2], y: [long, 'c'] }, { x: [1, 2], y: ['another very long label', 'd'], yaxis: 'y2' }],
    layout: { yaxis2: { overlaying: 'y', side: 'right' } },
  }
  const widest = (labels: string[]) => Math.max(...labels.map(s => textWidth(s, 12)))
  expect(yLabelEstimate(figure, 'y')).toEqual({ width: widest(['a', 'b', long, 'c']), kind: 'measured' })
  expect(yLabelEstimate({ data: [figure.data[0]!, { ...figure.data[1]!, visible: false }, { type: 'pie', labels: ['a'], values: [3] }] }, 'y')).toEqual({ width: widest(['a', 'b']), kind: 'measured' })
  // Hidden by the recipe: its labels are not drawn. A legend-only trace still counts, as a click can show it.
  expect(yLabelEstimate(figure, 'y', 12, { visible: i => (i === 1 ? false : true) })).toEqual({ width: widest(['a', 'b']), kind: 'measured' })
  expect(yLabelEstimate(figure, 'y', 12, { visible: i => (i === 1 ? 'legendonly' : true) })).toEqual({ width: widest(['a', 'b', long, 'c']), kind: 'measured' })
})

it('categoryarray entries missing from the data are measured where the array sets the order (release review)', () => {
  const long = 'a very long category name'
  const inData = leftRoom(textY(['a', long, 'b'], {}, { type: 'category' }))
  expect(leftRoom(textY(['a', 'b'], {}, { type: 'category', categoryarray: ['a', long, 'b'] }))).toBe(inData)
  expect(leftRoom(textY(['a', 'b'], {}, { type: 'category', categoryorder: 'array', categoryarray: ['a', long, 'b'] }))).toBe(inData)
  expect(leftRoom(textY(['a', 'b'], {}, { categoryarray: ['a', long, 'b'] }))).toBe(inData) // string data infer a category axis
  expect(yLabelEstimate(textY(['800', 'a', 'b', 'c', 'd'], {}, { categoryarray: ['a', long, long, 'b'] }), 'y')).toEqual({
    width: textWidth(long, 12), kind: 'guess',
  })
  // Non-strings may appear as category labels. Their clearance is unknown on this ambiguous axis.
  expect(yLabelEstimate(textY(['800', 'a'], {}, { categoryarray: [10000, 'b'] }), 'y')).toBeUndefined()
  // Another order ignores the array.
  expect(leftRoom(textY(['a', 'b'], {}, { type: 'category', categoryorder: 'category ascending', categoryarray: ['a', long, 'b'] })))
    .toBe(leftRoom(textY(['a', 'b'], {}, { type: 'category' })))
  // A level the estimate cannot measure is not dropped to claim a width.
  expect(leftRoom(textY(['a', 'b'], {}, { type: 'category', categoryarray: ['a', 5, 'b'] }))).toBeUndefined()
})

it('ticktext is measured only for active array ticks with a non-empty string at every tick (characterization)', () => {
  const room = (yaxis: Layout) => leftRoom({ data: [], layout: { yaxis } })
  expect(room({ tickmode: 'auto', tickvals: [0], ticktext: ['one'] })).toBeUndefined()
  expect(room({ ticktext: ['one'] })).toBeUndefined() // no tickvals: Plotly's own ticks
  expect(room({ tickvals: [0, 1], ticktext: ['one'] })).toBeUndefined() // incomplete
  expect(room({ tickvals: [0, 1], ticktext: ['one', ''] })).toBeUndefined() // an empty label
  expect(room({ tickvals: [0, 1], ticktext: ['one', 2] })).toBeUndefined() // not a string
  expect(room({ tickvals: [0], ticktext: ['one', 'past the last tick'] })).toBeCloseTo(textWidth('one', 12) + 6, 9)
})

// ---- Auto-margins plan, Task 2: an edge's need and the shared title's clearance.
it('titleClearance: the offset past the tick labels and the room a one-line title needs', () => {
  // Independent oracle: 30 px of ticks and labels, standoff 40, a 20 px font: offset 30 - 6 + 40, need 64 + 1.3 × 20 + 2.
  expect(titleClearance(30, { text: 'disp', standoff: 40, font: { size: 20 } }, 12)).toEqual({ offset: 64, need: 92, font: { size: 20 } })
  // No standoff: 3 px past the labels, at the figure's title size (round(1.2 × 12) = 14).
  expect(titleClearance(30, { text: 'disp' }, 12)).toEqual({ offset: 27, need: 27 + 1.3 * 14 + 2, font: { size: 14 } })
  expect(titleClearance(2, { text: 'disp' }, 12)!.offset).toBe(0) // the offset never goes negative
  const need = (standoff: number) => titleClearance(30, { text: 'disp', standoff }, 12)!.need
  expect(need(40) - need(10)).toBe(30) // the standoff moves the need one for one
  expect(titleClearance(30, { text: 'disp', font: { size: '20' } }, 12)!.need).toBe(27 + 1.3 * 20 + 2) // numeric text is a size
  expect(titleClearance(30, { text: 'disp', font: { size: 'big' } }, 12)).toBeUndefined()
})

it('edgeNeed: no axis, unknown, measured and guessed edges', () => {
  const none = { labels: false, title: false }
  const long = { tickvals: [1], ticktext: ['a long axis label signifying 100'], title: { text: 'disp' } }
  const one = (yaxis: Layout, extra: Partial<Figure> = {}): Figure => ({ data: [{ x: [1], y: [1] }], layout: { yaxis }, ...extra })
  expect(edgeNeed(one(long), 'left', none)).toMatchObject({ kind: 'measured', anchor: 'x' })
  expect(edgeNeed(one({ ticks: 'outside', title: { text: 'disp' } }), 'left', none)).toMatchObject({ kind: 'guess' })
  expect(edgeNeed(one({ ...long, showticklabels: false }), 'left', none)).toMatchObject({ kind: 'guess' }) // a title alone is no measured text
  expect(edgeNeed(one(long), 'right', none)).toEqual({ kind: 'none' })
  const mixed = (extra: Figure['data'][number]): Figure => ({
    data: [{ xaxis: 'x2', x: [1, 2], y: ['a', 'b'] }, extra],
    layout: { yaxis: { ...long, anchor: 'x' } },
  })
  expect(edgeNeed(mixed({ type: 'pie', values: [1, 2] }), 'left', none)).toEqual({ kind: 'unknown' })
  // Even a hidden cartesian trace registers its subplot and lets this axis anchor on x.
  expect(edgeNeed(mixed({ x: [1], y: [1], visible: false }), 'left', none)).toMatchObject({ anchor: 'x' })
  expect(edgeNeed(mixed({ xaxis: 'bad ref', x: [1], y: [1] }), 'left', none)).toMatchObject({ anchor: 'x' })
  expect(edgeNeed(one({ ...long, visible: false }), 'left', none)).toEqual({ kind: 'none' })
  expect(edgeNeed({ data: [{ type: 'pie', labels: ['a'], values: [1] }] }, 'left', none)).toEqual({ kind: 'none' })
  for (const odd of [{ ticklabelposition: 'inside' }, { anchor: 'free' }, { position: 0.1 }, { anchor: 'x3' }])
    expect(edgeNeed(one({ ...long, ...odd }), 'left', none), JSON.stringify(odd)).toEqual({ kind: 'unknown' })
  // Date labels Plotly formats are unknown; ticktext on a date axis is drawn as written, so it is measured.
  expect(edgeNeed(one({ type: 'date', title: { text: 'when' } }), 'left', none)).toEqual({ kind: 'unknown' })
  expect(edgeNeed(one({ ...long, type: 'date' }), 'left', none)).toMatchObject({ kind: 'measured' })
  // Two visible y axes on one side abstain; a hidden or right-hand secondary does not veto the primary.
  const two = (yaxis2: Layout): Figure => ({ data: [{ x: [1], y: [1] }, { x: [1], y: [1], yaxis: 'y2' }], layout: { yaxis: long, yaxis2: { overlaying: 'y', ...yaxis2 } } })
  expect(edgeNeed(two({}), 'left', none)).toEqual({ kind: 'unknown' })
  expect(edgeNeed(two({ visible: false }), 'left', none)).toMatchObject({ kind: 'measured' })
  expect(edgeNeed(two({ side: 'right' }), 'left', none)).toMatchObject({ kind: 'measured' })
  expect(edgeNeed(two({ side: 'right' }), 'right', none)).toEqual({ kind: 'unknown' }) // an overlaying axis is not placed by its own domain
  // A y axis anchored on another x axis reports it.
  expect(edgeNeed({ data: [{ x: [1], y: [1], xaxis: 'x2' }], layout: { yaxis: { ...long, anchor: 'x2' } } }, 'left', none)).toMatchObject({ kind: 'measured', anchor: 'x2' })
  // Unanchored, Plotly draws it against the first x axis its traces pair it with, not the first x axis defined
  // (measured on both bundles: traces on (x2, y) with xaxis defined anchor on x2; traces on x and x2 anchor on x).
  const paired = (data: Figure['data']): Figure => ({ data, layout: { xaxis: { domain: [0, 0.4] }, xaxis2: { domain: [0.6, 1] }, yaxis: long } })
  expect(edgeNeed(paired([{ x: [1], y: [1], xaxis: 'x2' }]), 'left', none)).toMatchObject({ anchor: 'x2' })
  expect(edgeNeed(paired([{ x: [1], y: [1], xaxis: 'x2' }, { x: [1], y: [1] }]), 'left', none)).toMatchObject({ anchor: 'x' })
})

it('edgeNeed counts the room a title with a standoff needs, as the shared title places it', () => {
  const far = { tickvals: [1], ticktext: ['a long axis label signifying 100'], title: { text: 'disp', standoff: 40 } }
  const figure: Figure = { data: [{ x: [1], y: [1] }], layout: { yaxis: far } }
  const labels = edgeRoom(figure, 'left', { labels: false, title: true })!
  const need = edgeNeed(figure, 'left', { labels: false, title: false })
  expect(need).toMatchObject({ kind: 'measured', room: labels - 6 + 40 + 1.3 * 14 + 2 })
  expect(need.kind === 'measured' && need.room).toBeGreaterThan(edgeRoom(figure, 'left', { labels: false, title: false })!)
  // A hidden title takes no room.
  expect(edgeNeed(figure, 'left', { labels: false, title: true })).toMatchObject({ room: labels })
})

it('a shared y title clears the widest row, whichever plot owns it (characterization)', () => {
  const plot = (label: string, standoff?: number): Figure => ({
    data: [{ x: [1, 2], y: [1, 2] }],
    layout: { yaxis: { tickvals: [1, 2], ticktext: [label, label], title: { text: 'disp', ...(standoff !== undefined && { standoff }) } } },
  })
  const offsetOf = (upper: Figure, lower: Figure) => {
    const out = compose(wrap([upper, lower], { ncol: 1, axes: 'keep', axisTitles: 'collect_y' }), { ...size, margin: { l: 400 } })
    return -((out.layout.annotations as Layout[]).find(a => a.text === 'disp')!.xshift as number)
  }
  const long = 'a much longer tick label on this row'
  const wide = plot(long), short = plot('short')
  const expected = titleClearance(edgeRoom(wide, 'left', { labels: false, title: true })!, { text: 'disp' }, 12)!.offset
  expect(offsetOf(short, wide)).toBeCloseTo(expected, 9)
  expect(offsetOf(wide, short)).toBeCloseTo(expected, 9)
  // An explicit standoff (the same on both rows, or their titles would not collect) moves the title one for one.
  expect(offsetOf(plot('short', 40), plot(long, 40)) - offsetOf(plot('short', 10), plot(long, 10))).toBeCloseTo(30, 9)
})

it("compose reads the composition's autotypenumbers, the first defined in panel order", () => {
  const panel = (autotypenumbers: string): Figure => ({ data: [{ x: [1, 2], y: ['1', '2'] }], layout: { autotypenumbers, yaxis: { title: { text: 'v' } } } })
  const offset = (first: Figure, second: Figure) => {
    const out = compose(wrap([first, second], { ncol: 1, axisTitles: 'collect_y' }), size)
    const shared = (out.layout.annotations as Layout[]).find(a => a.text === 'v')!
    return -(shared.xshift as number)
  }
  const strict = panel('strict'), convert = panel('convert types')
  // Strict first: both axes draw the text as categories, '1' and '2'. Convert first: both draw formatted numbers.
  expect(offset(strict, convert)).toBeCloseTo(Math.max(textWidth('1', 12), textWidth('2', 12)) + 6 - 3, 9)
  expect(offset(convert, strict)).toBeCloseTo(GUESS + 6 - 3, 9)
})
