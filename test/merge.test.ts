import { expect, it } from 'vitest'
import { mergeFigureSettings, MODE_KEYS } from '../src/merge'
import type { Layout } from '../src/types'

const p = (id: string, layout: Layout, traceTypes = ['bar']) => ({ id, layout, traceTypes })
it("treats a missing barmode as Plotly's default", () => {
  expect(() => mergeFigureSettings([p('a', { barmode: 'stack' }), p('b', {})], 'refuse'))
    .toThrow(expect.objectContaining({ code: 'mode-conflict', panels: ['a', 'b'] }))
})
it('ignores mode keys on panels without the governed traces', () => {
  const r = mergeFigureSettings([p('a', { barmode: 'stack' }), p('b', {}, ['scatter'])], 'refuse')
  expect(r.settings.barmode).toBe('stack'); expect(r.warnings).toEqual([])
})
it("keeps the first mode with a warning under 'first'", () => {
  const r = mergeFigureSettings([p('a', { barmode: 'stack' }), p('b', { barmode: 'group' })], 'first')
  expect(r.settings.barmode).toBe('stack'); expect(r.warnings[0]).toMatchObject({ code: 'figure-key-conflict', panels: ['a', 'b'] })
})
it('lets the first defined value win for other keys, warning on differences', () => {
  const r = mergeFigureSettings([p('a', { font: { size: 12 } }), p('b', { font: { size: 14 } }), p('c', { hovermode: 'x' })], 'refuse')
  expect(r.settings).toMatchObject({ font: { size: 12 }, hovermode: 'x' })
  expect(r.warnings.map(w => w.code)).toEqual(['figure-key-conflict'])
})
it('never carries panel-owned keys', () => {
  const owned = { xaxis: {}, yaxis2: {}, annotations: [], shapes: [], images: [], selections: [], title: 'T', legend: {}, margin: {}, width: 1, height: 1, grid: {}, meta: {}, autosize: true }
  expect(mergeFigureSettings([p('a', owned)], 'refuse').settings).toEqual({})
})
it("keeps each panel's legend visibility out of the shared settings", () => {
  const r = mergeFigureSettings([p('a', { showlegend: false }), p('b', { showlegend: true })], 'refuse')
  expect(r.settings).not.toHaveProperty('showlegend'); expect(r.warnings).toEqual([])
})
it('covers every mode key in the spec table', () => {
  expect(MODE_KEYS).toEqual({
    barmode: { governs: ['bar', 'histogram'], plotlyDefault: 'group' },
    barnorm: { governs: ['bar', 'histogram'], plotlyDefault: '' },
    boxmode: { governs: ['box'], plotlyDefault: 'overlay' },
    violinmode: { governs: ['violin'], plotlyDefault: 'overlay' },
    funnelmode: { governs: ['funnel'], plotlyDefault: 'stack' },
    waterfallmode: { governs: ['waterfall'], plotlyDefault: 'group' },
  })
})
