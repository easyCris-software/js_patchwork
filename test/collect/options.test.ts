// Axis collection options (axis-collection plan, Task 1; spec §5).
import { expect, it } from 'vitest'
import { collects, effectiveCollection, isAxisCollection } from '../../src/collect/options'
import { compose, wrap } from '../../src/index'
import { fig } from '../helpers'

it('titles follow axes unless set', () => {
  expect(effectiveCollection({})).toEqual({ axes: 'keep', titles: 'keep' })
  expect(effectiveCollection({ axes: 'collect' })).toEqual({ axes: 'collect', titles: 'collect' })
  expect(effectiveCollection({ axes: 'collect', axisTitles: 'keep' })).toEqual({ axes: 'collect', titles: 'keep' })
  expect(effectiveCollection({ axisTitles: 'collect_x' })).toEqual({ axes: 'keep', titles: 'collect_x' })
})

it('collect_x and collect_y collect one letter', () => {
  expect([collects('collect_x', 'x'), collects('collect_x', 'y'), collects('collect', 'y'), collects(undefined, 'x'), collects('collect_y', 'y')])
    .toEqual([true, false, true, false, true])
})

it('knows the four values and nothing else', () => {
  expect(['keep', 'collect', 'collect_x', 'collect_y'].every(isAxisCollection)).toBe(true)
  expect([undefined, null, 'all', 'Collect', 'collect ', true].some(isAxisCollection)).toBe(false)
})

it('raw compose refuses an unknown value', () => {
  expect(() => compose(wrap([fig()], { axes: 'all' as never }))).toThrow(TypeError)
  expect(() => compose(wrap([fig()], { axisTitles: 'collect ' as never }))).toThrow(/axisTitles/)
  expect(() => compose(wrap([fig()], { axes: 'collect', axisTitles: 'keep' }))).not.toThrow()
})
