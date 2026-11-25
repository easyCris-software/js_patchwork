// One tie emitter for recipe links and collected runs (axis-collection plan, Task 6; spec §6.3).
import { expect, it } from 'vitest'
import { emitTies } from '../../src/collect/ties'
import type { Layout } from '../../src/types'

it('one reference per component; components sharing an axis merge', () => {
  const layout: Layout = { xaxis: {}, xaxis2: {}, xaxis3: {}, xaxis4: {} }
  emitTies(layout, [['x', 'x2'], ['x2', 'x3']])
  expect([layout.xaxis, layout.xaxis2, layout.xaxis3, layout.xaxis4]).toEqual([{}, { matches: 'x' }, { matches: 'x' }, {}])
})

it('never writes on a reference, so the ties are acyclic, and keeps the first reference', () => {
  const layout: Layout = { yaxis: { range: [0, 1] }, yaxis2: {}, yaxis3: {} }
  emitTies(layout, [['y3', 'y2'], ['y', 'y3']])
  expect(layout).toEqual({ yaxis: { range: [0, 1], matches: 'y3' }, yaxis2: { matches: 'y3' }, yaxis3: {} })
})

it('a component of one axis writes nothing, and a missing axis object is created', () => {
  const layout: Layout = { xaxis: {} }
  emitTies(layout, [['x'], ['x', 'x5']])
  expect(layout).toEqual({ xaxis: {}, xaxis5: { matches: 'x' } })
})
