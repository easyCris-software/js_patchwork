import { expect, it } from 'vitest'
import { AxisAllocator, axisIdFromKey, keyFromAxisId, parseAxisRef } from '../src/axes'

it('converts layout keys and axis ids both ways', () => {
  expect(['xaxis', 'yaxis12', 'xaxis1', 'legend', 'xaxisfoo'].map(axisIdFromKey)).toEqual(['x', 'y12', 'x', null, null])
  expect(['x', 'y2', 'x1'].map(keyFromAxisId)).toEqual(['xaxis', 'yaxis2', 'xaxis'])
})
it('parses axis references and ignores everything else', () => {
  expect(parseAxisRef('x2 domain')).toEqual({ axis: 'x2', domain: true })
  expect(parseAxisRef('y')).toEqual({ axis: 'y', domain: false })
  expect(parseAxisRef('x1')).toEqual({ axis: 'x', domain: false })
  expect(['paper', 'container', 'free', 'pixel', undefined, 3].map(parseAxisRef)).toEqual([null, null, null, null, null, null])
})
it('allocates axis ids per letter', () => {
  const alloc = new AxisAllocator()
  expect([alloc.next('x'), alloc.next('x'), alloc.next('y')]).toEqual(['x', 'x2', 'y'])
})
