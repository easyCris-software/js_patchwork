// Scale, drawing and title proofs (axis-collection plan, Task 4; spec §6.1, §6.2).
import { expect, it } from 'vitest'
import { drawingKey, eligibleAxis, rangeProof, sameScale, titleKey, type AxisInput } from '../../src/collect/proof'
import type { Figure, Layout, Trace } from '../../src/types'

const panel = (layout: Layout = {}, trace: Trace = { type: 'scatter', mode: 'markers', x: [1, 2], y: [3, 4] }): AxisInput =>
  ({ panel: 'p', figure: { data: [trace], layout }, axis: 'x', visible: () => true })
const safe = {}

it('fixed ranges prove a scale only when equal, finite, of a known type and not reversed against each other', () => {
  const fixed = (range: unknown) => rangeProof(panel({ xaxis: { type: 'linear', range } }), safe)
  expect(sameScale(fixed([0, 10]), fixed([0, 10]))).toBe(true)
  expect(sameScale(fixed([0, 10]), fixed([10, 0]))).toBe(false)
  expect(fixed([null, 10]).kind).toBe('none')
  expect(rangeProof(panel({ xaxis: { type: 'linear', range: [0, 10], autorange: 'min' } }), safe).kind).toBe('none')
  // unknown type: no proof, unless identical traces prove both axes autotype alike (a zoom saved on a collected run)
  expect(rangeProof(panel({ xaxis: { range: [0, 10] } }, { type: 'histogram', x: [1, 2] }), safe).kind).toBe('none')
  const zoomed = (x: number[]) => rangeProof(panel({ xaxis: { range: [0, 10] } }, { type: 'scatter', mode: 'markers', x, y: [3, 4] }), safe)
  expect(sameScale(zoomed([1, 2]), zoomed([1, 2]))).toBe(true)
  expect(sameScale(zoomed([1, 2]), zoomed(['a', 'b'] as never))).toBe(false)
  expect(sameScale(zoomed([1, 2]), fixed([0, 10]))).toBe(false)
  expect(drawingKey(panel({ xaxis: { mirror: 'ticks' } }))).toBeNull()
  const log = () => rangeProof(panel({ xaxis: { type: 'log', range: [0, 2] } }), safe)
  expect(sameScale(log(), log())).toBe(true)
  // a category axis needs its category order from the source's facts
  expect(rangeProof(panel({ xaxis: { type: 'category', range: [0, 2] } }), safe).kind).toBe('none')
  expect(rangeProof({ ...panel({ xaxis: { type: 'category', range: [0, 2] } }), facts: { type: 'category', categories: ['a', 'b', 'c'] } }, safe).kind).toBe('fixed')
})

it('the whole panel stays out when either letter has a second axis, an image trace, or inside tick labels (review P1)', () => {
  const scatter: Trace = { type: 'scatter', mode: 'markers', x: [1, 2], y: [3, 4] }
  const secondX: Figure = { data: [scatter, { ...scatter, xaxis: 'x2' }], layout: { xaxis2: { overlaying: 'x', side: 'top' } } }
  expect([eligibleAxis(secondX, 'y'), eligibleAxis(secondX, 'x')]).toEqual([false, false])
  const image: Figure = { data: [{ type: 'image', z: [[[255, 0, 0], [0, 255, 0]]] }], layout: {} }
  expect([eligibleAxis(image, 'x'), eligibleAxis(image, 'y')]).toEqual([false, false])
  for (const key of ['xaxis', 'yaxis']) for (const position of ['inside', 'inside top', 'inside right']) {
    const inside: Figure = { data: [scatter], layout: { [key]: { ticklabelposition: position } } }
    expect([eligibleAxis(inside, 'x'), eligibleAxis(inside, 'y')], `${key} ${position}`).toEqual([false, false])
  }
  expect(eligibleAxis({ data: [scatter], layout: { xaxis: { ticklabelposition: 'outside left' } } }, 'x')).toBe(true)
})

it('traces Plotly bins or groups across matched axes keep the axis out, whatever its range (review gate A1)', () => {
  const fixed = { xaxis: { type: 'linear', range: [0, 60] } }
  for (const trace of [
    { type: 'histogram', x: [1, 2, 3] }, { type: 'histogram2d', x: [1, 2], y: [1, 2] }, { type: 'histogram2dcontour', x: [1, 2], y: [1, 2] },
    { type: 'bar', x: [1, 2], y: [3, 4], offsetgroup: 'M' }, { type: 'box', x: [1, 2], alignmentgroup: 'True' },
  ] as Trace[]) {
    expect(eligibleAxis({ data: [trace], layout: fixed }, 'x'), trace.type as string).toBe(false)
  }
  expect(eligibleAxis({ data: [{ type: 'bar', x: [1, 2], y: [3, 4], offsetgroup: '' }], layout: fixed }, 'x')).toBe(true)
})

it('matches accepts the first-axis alias while scaleanchor requires the canonical id', () => {
  const scatter: Trace = { type: 'scatter', mode: 'markers', x: [1, 2], y: [3, 4] }
  for (const ref of ['x', 'x1']) expect(eligibleAxis({ data: [scatter], layout: { yaxis: { scaleanchor: ref } } }, 'x'), ref).toBe(ref === 'x1')
  expect(eligibleAxis({ data: [scatter], layout: { xaxis: { scaleanchor: 'y01' } } }, 'x')).toBe(true)
  expect(eligibleAxis({ data: [scatter], layout: { yaxis: { matches: 'y1' } } }, 'y')).toBe(false)
})

it('a zero-padded incoming constraint or arrow reference names no axis, as Plotly rejects it there', () => {
  // Measured on 2.35.2 and 4.3.0: scaleanchor 'x01' anchors nothing, and axref 'x01' falls back to 'pixel'.
  const scatter: Trace = { type: 'scatter', mode: 'markers', x: [1, 2], y: [3, 4] }
  expect(eligibleAxis({ data: [scatter], layout: { yaxis: { scaleanchor: 'x01' } } }, 'x')).toBe(true)
  const arrow = (axref: string) => rangeProof(panel({ annotations: [{ xref: 'paper', yref: 'paper', x: 0.5, y: 1, axref, ax: 100, text: 'a' }] }), safe)
  expect(arrow('x01').kind).toBe('auto')
  expect(arrow('x').kind).toBe('none')
})

it('only matches honours the domain suffix on an axis constraint', () => {
  const scatter: Trace = { type: 'scatter', mode: 'markers', x: [1, 2], y: [3, 4] }
  for (const key of ['matches', 'scaleanchor']) for (const ref of ['x domain', 'x1 domain'])
    expect(eligibleAxis({ data: [scatter], layout: { yaxis: { [key]: ref } } }, 'x'), `${key} ${ref}`).toBe(key === 'scaleanchor')
})

it('date range ends prove a scale only when they are dates the package can read (review P1)', () => {
  const dated = (range: unknown[]) => rangeProof(panel({ xaxis: { type: 'date', range } }), safe)
  expect(dated(['not a date', 'also not']).kind).toBe('none')
  expect(dated(['2000-01-01', '2000-02-30']).kind).toBe('none')
  expect(dated(['2000-13-01', '2001']).kind).toBe('none')
  expect(dated(['2000-01-01', '2000-12-31 23:59:59.5']).kind).toBe('fixed')
  expect(dated(['2000', '2000-06']).kind).toBe('fixed')
  expect(dated(['2000-01-01T06:00', '2000-01-02']).kind).toBe('fixed')
  expect(dated([946684800000, 978307200000]).kind).toBe('fixed')
  // Plotly reads string ends in the axis's calendar, so only the Gregorian one is read as the package reads it (review gate)
  expect(rangeProof(panel({ xaxis: { type: 'date', range: ['2000-01-01', '2000-02-01'], calendar: 'ethiopian' } }), safe).kind).toBe('none')
  expect(rangeProof(panel({ calendar: 'coptic', xaxis: { type: 'date', range: ['2000-01-01', '2000-02-01'] } }), safe).kind).toBe('none')
  expect(rangeProof(panel({ xaxis: { type: 'date', range: ['2000-01-01', '2000-02-01'], calendar: 'gregorian' } }), safe).kind).toBe('fixed')
  // Plotly refuses milliseconds on a world calendar, so those endpoints cannot prove a fixed range.
  expect(rangeProof(panel({ xaxis: { type: 'date', range: [946684800000, 949363200000], calendar: 'ethiopian' } }), safe).kind).toBe('none')
  // between identical traces on an axis of unknown type, the same rule holds
  const zoomed = (range: unknown[]) => rangeProof(panel({ xaxis: { range } }), safe)
  expect(zoomed(['bad', 'worse']).kind).toBe('none')
  expect(zoomed(['2000-01-01', '2000-02-01']).kind).toBe('fixed')
})

it('numeric date ends prove a scale only inside the dates Plotly can draw (second maintainer review P1)', () => {
  // Plotly reads a number on a date axis only from a day after -9999-01-01 to a day before 9999-12-31 23:59:59.9999
  // (its ms2DateTimeLocal, on both bundles); outside that it ignores the range.
  const MIN = Date.UTC(-9999, 0, 1), MAX = Date.UTC(9999, 11, 31, 23, 59) + 59999.9, DAY = 864e5
  const dated = (range: unknown[]) => rangeProof(panel({ xaxis: { type: 'date', range } }), safe)
  expect(dated([1e19, 1e20]).kind).toBe('none')
  expect(dated([-1e19, 0]).kind).toBe('none')
  expect(dated([MIN + DAY, MAX - DAY]).kind).toBe('fixed')
  expect(dated([MIN + DAY - 1, 0]).kind).toBe('none')
  expect(dated([0, MAX - DAY + 1]).kind).toBe('none')
  // the same numbers on a linear axis are an ordinary range
  expect(rangeProof(panel({ xaxis: { type: 'linear', range: [1e19, 1e20] } }), safe).kind).toBe('fixed')
})

it('a zoom saved as date strings keeps identical bare date axes provable (M3 gate)', () => {
  const dates = { type: 'scatter', mode: 'markers', x: ['2020-01-01', '2020-01-03'], y: [3, 4] }
  const zoomed = (range: unknown, extra: Partial<AxisInput> = {}) => rangeProof({ ...panel({ xaxis: { range } }, dates), ...extra }, safe)
  const saved = ['2020-01-01 06:00', '2020-01-02 18:00']
  expect(zoomed(saved).kind).toBe('fixed')
  expect(sameScale(zoomed(saved), zoomed(saved))).toBe(true)
  expect(sameScale(zoomed(saved), zoomed(['2020-01-01 06:00', '2020-01-02 19:00']))).toBe(false)
  // a date type from the source's facts reads string ends too
  expect(rangeProof({ ...panel({ xaxis: { range: saved } }, { type: 'histogram', x: [1] }), facts: { type: 'date' } }, safe).kind).toBe('fixed')
  // a linear axis never takes string ends
  expect(rangeProof(panel({ xaxis: { type: 'linear', range: ['1', '2'] } }), safe).kind).toBe('none')
})

it('identical simple scatter proves an autorange; a decoration reaching x = 100 does not', () => {
  expect(sameScale(rangeProof(panel(), safe), rangeProof(panel(), safe))).toBe(true)
  const shaped = panel({ shapes: [{ type: 'line', xref: 'x', yref: 'y', x0: 1, x1: 100, y0: 3, y1: 4 }] })
  expect(rangeProof(shaped, safe).kind).toBe('none')
  expect(rangeProof(panel({ annotations: [{ xref: 'x domain', yref: 'paper', x: 0.5, y: 1, text: 'a' }] }), safe).kind).toBe('auto') // a domain reference moves no range
  expect(rangeProof(panel({}, { type: 'histogram', x: [1, 2] }), safe).kind).toBe('none')
  expect(rangeProof(panel({ xaxis: { rangebreaks: [{ bounds: [1, 2] }] } }), safe).kind).toBe('none')
  expect(rangeProof(panel({}, { type: 'scatter', x: ['a', 'b'], y: [1, 2] }), safe).kind).toBe('auto') // identical data still proves
  expect(rangeProof(panel({ xaxis: { type: 'category' } }), safe).kind).toBe('none')
  expect(sameScale(rangeProof(panel(), safe), rangeProof(panel({}, { type: 'scatter', mode: 'markers', x: [1, 3], y: [3, 4] }), safe))).toBe(false)
})

it('final visibility enters the autorange key; toggleable traces are declined', () => {
  const hiddenTrace: AxisInput = { ...panel(), visible: () => 'legendonly' }
  expect(sameScale(rangeProof(panel(), safe), rangeProof(hiddenTrace, safe))).toBe(false)
  const listed = panel({ showlegend: true }, { type: 'scatter', x: [1, 2], y: [3, 4], name: 'a' })
  // declined on every path, the recipe's too (second maintainer review: it once trusted the editor to re-decide)
  expect(rangeProof(listed).kind).toBe('none')
  expect(rangeProof(panel()).kind).toBe('auto') // one trace: Plotly shows no legend
})

it('an active link proves the scale but not the drawing', () => {
  expect(sameScale(rangeProof({ ...panel(), link: 'l1' }, safe), rangeProof({ ...panel({ xaxis: { type: 'linear', range: [0, 5] } }), link: 'l1' }, safe))).toBe(true)
  expect(sameScale({ kind: 'link', component: 'l1' }, { kind: 'link', component: 'l2' })).toBe(false)
  expect(drawingKey(panel({ xaxis: { tickformat: '.1f' } }))).not.toBe(drawingKey(panel({ xaxis: { tickformat: '.2f' } })))
})

it('the drawing key: a red tick font or a reversed axis differs; a title or a domain does not enter it', () => {
  expect(drawingKey(panel({ xaxis: { tickfont: { color: 'red' } } }))).not.toBe(drawingKey(panel()))
  expect(drawingKey(panel({ xaxis: { autorange: 'reversed' } }))).not.toBe(drawingKey(panel()))
  expect(drawingKey(panel({ xaxis: { title: { text: 'a' }, domain: [0, 0.5] } }))).toBe(drawingKey(panel()))
  expect(drawingKey(panel({ xaxis: { dtick: 1, rangemode: 'tozero' } }))).not.toBe(drawingKey(panel({ xaxis: { dtick: 1 } })))
})

it('ineligible axes break runs and keep their settings', () => {
  for (const xaxis of [{ visible: false }, { showticklabels: false }, { fixedrange: true }, { anchor: 'free', position: 0.1 }, { matches: 'x2' }, { minor: { ticks: 'outside' } }])
    expect(drawingKey(panel({ xaxis }))).toBeNull()
  const twin: Figure = { data: [{ type: 'scatter', x: [1], y: [1] }, { type: 'scatter', x: [1], y: [1], yaxis: 'y2' }], layout: { yaxis2: { overlaying: 'y' } } }
  expect(eligibleAxis(twin, 'y')).toBe(false)
  expect(eligibleAxis(twin, 'x')).toBe(false) // the whole panel stays out (review P1)
  expect(eligibleAxis({ data: [{ type: 'scatter', x: [1], y: [1] }], layout: { yaxis: { scaleanchor: 'x' } } }, 'x')).toBe(false) // a source target
  expect(eligibleAxis({ data: [{ type: 'pie', values: [1] }] }, 'x')).toBe(false) // no axis drawn
  const input = panel({ xaxis: { showticklabels: false } })
  drawingKey(input)
  expect(input.figure.layout).toEqual({ xaxis: { showticklabels: false } })
})

it('a decoration with no ref, or an invalid one, sits on the first axis and blocks the autorange proof (M1 gate)', () => {
  expect(rangeProof(panel({ shapes: [{ type: 'line', x0: 1, x1: 100, y0: 3, y1: 4 }] }), safe).kind).toBe('none')
  expect(rangeProof(panel({ annotations: [{ x: 100, y: 3, text: 'far' }] }), safe).kind).toBe('none')
  expect(rangeProof(panel({ shapes: [{ type: 'line', xref: 'nonsense', x0: 1, x1: 100, y0: 3, y1: 4 }] }), safe).kind).toBe('none')
  expect(rangeProof(panel({ images: [{ source: 'a.png', x: 0, y: 0 }] }), safe).kind).toBe('auto') // images default to paper
  expect(rangeProof(panel({ shapes: [{ type: 'rect', xref: 'paper', yref: 'paper', x0: 0, x1: 1, y0: 0, y1: 1 }] }), safe).kind).toBe('auto')
})

it('only a real axis type is a known type (M1 gate)', () => {
  const histogram = { type: 'histogram', x: [1, 2] }
  const linear = rangeProof(panel({ xaxis: { type: 'linear', range: [0, 10] } }), safe)
  for (const type of ['-', '', 'Linear', 'lin']) {
    // never read as a known type: no proof from the range alone, and never the same scale as a linear axis
    expect(rangeProof(panel({ xaxis: { type, range: [0, 10] } }, histogram), safe).kind).toBe('none')
    expect(sameScale(rangeProof(panel({ xaxis: { type, range: [0, 10] } }), safe), linear)).toBe(false)
    // two autotyped axes with other data (one may be category) never share a scale
    expect(sameScale(rangeProof(panel({ xaxis: { type, range: [0, 10] } }), safe),
      rangeProof(panel({ xaxis: { type, range: [0, 10] } }, { type: 'scatter', mode: 'markers', x: ['a', 'b'], y: [3, 4] }), safe))).toBe(false)
  }
  expect(rangeProof({ ...panel({ xaxis: { type: '-', range: [0, 10] } }), facts: { type: 'linear' } }, safe).kind).toBe('fixed')
  expect(drawingKey(panel({ xaxis: { type: '-' } }))).toBe(drawingKey(panel())) // Plotly's autotype draws like an unset type
  expect(drawingKey(panel({ xaxis: { type: 'log' } }))).not.toBe(drawingKey(panel()))
})

it('any trace whose legend entry a click could toggle is declined (M1 gate, second maintainer review)', () => {
  expect(rangeProof(panel({}, { type: 'scatter', x: [1, 2], y: [3, 4], showlegend: true })).kind).toBe('none')
  expect(rangeProof(panel(), { pooled: true }).kind).toBe('none') // a collect scope lists it
  expect(rangeProof(panel({}, { type: 'scatter', x: [1, 2], y: [3, 4], showlegend: false }), { pooled: true }).kind).toBe('auto')
})

it('a click reaches a trace the recipe revealed, or one a listed shape shares a legend group with (second review gate)', () => {
  const on = (trace: Trace) => ({ type: 'scatter', mode: 'markers', x: [1, 2], y: [3, 4], ...trace }) as Trace
  // The source hides `far`; the recipe shows it, and Plotly lists it in the legend the layout asks for.
  const revealed: AxisInput = { panel: 'p', figure: { data: [on({ showlegend: false }), on({ name: 'far', visible: false, x: [1, 50] })], layout: { showlegend: true } }, axis: 'x', visible: () => true }
  expect(rangeProof(revealed).kind).toBe('none')
  // A listed shape in the trace's legend group toggles the trace with it.
  const shape = { type: 'rect', xref: 'paper', yref: 'paper', x0: 0, x1: 0.1, y0: 0, y1: 0.1, showlegend: true, legendgroup: 'g', name: 'band' }
  const grouped: AxisInput = { panel: 'p', figure: { data: [on({ showlegend: false, legendgroup: 'g' })], layout: { showlegend: true, shapes: [shape] } }, axis: 'x', visible: () => true }
  expect(rangeProof(grouped).kind).toBe('none')
  // Isolating an entry can change a trace in a different group, or reveal an unlisted legend-only trace.
  const apart: AxisInput = { ...grouped, figure: { ...grouped.figure, layout: { showlegend: true, shapes: [{ ...shape, legendgroup: 'other' }] } } }
  expect(rangeProof(apart).kind).toBe('none')
  const ungrouped: AxisInput = { ...apart, figure: { ...apart.figure, data: [on({ showlegend: false })] } }
  expect(rangeProof({ ...ungrouped, visible: () => 'legendonly' }).kind).toBe('none')
  expect(rangeProof(ungrouped).kind).toBe('auto')
})

it('the drawing key tells NaN and the infinities from null, as Plotly draws a NaN category (second review gate)', () => {
  const key = (categoryarray: unknown[]) => drawingKey(panel({ xaxis: { categoryarray } }))
  expect(key(['a', NaN, 'b'])).not.toBe(key(['a', null, 'b']))
  expect(key(['a', Infinity, 'b'])).not.toBe(key(['a', null, 'b']))
  expect(key(['a', '\u0000NaN', 'b'])).not.toBe(key(['a', NaN, 'b']))
  expect(key(['a', NaN, 'b'])).toBe(key(['a', NaN, 'b']))
})

it('title keys read a string as { text } and compare font and standoff', () => {
  expect(titleKey({ title: 'mpg' })).toBe(titleKey({ title: { text: 'mpg' } }))
  expect(titleKey({ title: { text: 'mpg', font: { size: 16 } } })).not.toBe(titleKey({ title: { text: 'mpg' } }))
  expect(titleKey({ title: { text: 'mpg', standoff: 4 } })).not.toBe(titleKey({ title: { text: 'mpg' } }))
  expect(titleKey({ title: { text: 'mpg' }, titlefont: { color: 'red' } })).toBeNull()
  expect(titleKey({ title: { text: '' } })).toBeNull()
  expect(titleKey({ title: { text: '  ' } })).toBeNull()
  expect(titleKey({})).toBeNull()
  expect(titleKey(undefined)).toBeNull()
})
