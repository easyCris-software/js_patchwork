import { expect, it } from 'vitest'
import { AxisAllocator, axisIdFromKey, keyFromAxisId, parseAxisLink, parseAxisRef } from '../src/axes'

it('converts layout keys and axis ids both ways', () => {
  expect(['xaxis', 'yaxis12', 'xaxis1', 'legend', 'xaxisfoo'].map(axisIdFromKey)).toEqual(['x', 'y12', 'x', null, null])
  expect(['x', 'y2', 'x1'].map(keyFromAxisId)).toEqual(['xaxis', 'yaxis2', 'xaxis'])
})
it('parses axis references and ignores everything else', () => {
  expect(parseAxisRef('x2 domain')).toEqual({ axis: 'x2', domain: true })
  expect(parseAxisRef('y')).toEqual({ axis: 'y', domain: false })
  expect(parseAxisRef('x1')).toEqual({ axis: 'x', domain: false })
  expect(parseAxisRef('y0')).toEqual({ axis: 'y', domain: false })
  expect(parseAxisRef('y001')).toEqual({ axis: 'y', domain: false })
  expect(parseAxisRef('x002 domain')).toEqual({ axis: 'x2', domain: true })
  expect(['xaxis0', 'xaxis02'].map(axisIdFromKey)).toEqual([null, null])
  expect(['paper', 'container', 'free', 'pixel', undefined, 3].map(parseAxisRef)).toEqual([null, null, null, null, null, null])
})
it('parses links Plotly checks strictly: matches, scaleanchor, axref and ayref never take a zero-padded number', () => {
  // Measured on 2.35.2 and 4.3.0: matches 'y', 'y1' and 'y domain' link; 'y01' and 'y001' link nothing, and
  // axref 'x01' falls back to 'pixel'.
  expect(parseAxisLink('y', 'matches')).toEqual({ axis: 'y', domain: false })
  expect(parseAxisLink('y1', 'matches')).toEqual({ axis: 'y', domain: false })
  expect(parseAxisLink('y2 domain', 'matches')).toEqual({ axis: 'y2', domain: true })
  expect(parseAxisLink('x12', 'matches')).toEqual({ axis: 'x12', domain: false })
  for (const ref of ['y0', 'y01', 'y001', 'x02 domain', 'paper', 'pixel', undefined, 3]) expect(parseAxisLink(ref, 'matches'), String(ref)).toBeNull()
  expect(parseAxisLink('x1', 'scaleanchor')).toBeNull()
  expect(parseAxisLink('x domain', 'scaleanchor')).toBeNull()
  expect(parseAxisLink('x1', 'axref')).toBeNull()
  expect(parseAxisLink('x2 domain', 'axref')).toEqual({ axis: 'x2', domain: true })
  expect(parseAxisLink('y2', 'axref')).toBeNull()
})
it('allocates axis ids per letter', () => {
  const alloc = new AxisAllocator()
  expect([alloc.next('x'), alloc.next('x'), alloc.next('y')]).toEqual(['x', 'x2', 'y'])
})
