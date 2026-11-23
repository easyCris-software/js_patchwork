import { expect, it } from 'vitest'
import { area, parseDesign } from '../src/design'

it('parses the layout vignette design', () => {
  expect(parseDesign('\n##BBBB\nAACCDD\n##CCDD\n')).toEqual([
    { t: 2, l: 1, b: 2, r: 2 }, { t: 1, l: 3, b: 1, r: 6 },
    { t: 2, l: 3, b: 3, r: 4 }, { t: 2, l: 5, b: 3, r: 6 },
  ])
})
it('trims indented lines and treats # as empty', () => {
  expect(parseDesign(`
    A#B
    #C#
    D#E
  `)).toEqual([
    { t: 1, l: 1, b: 1, r: 1 }, { t: 1, l: 3, b: 1, r: 3 }, { t: 2, l: 2, b: 2, r: 2 },
    { t: 3, l: 1, b: 3, r: 1 }, { t: 3, l: 3, b: 3, r: 3 },
  ])
})
it('orders labels like R (1 2 a A b B)', () => {
  expect(parseDesign('bB\naA')).toEqual([
    { t: 2, l: 1, b: 2, r: 1 }, { t: 2, l: 2, b: 2, r: 2 },
    { t: 1, l: 1, b: 1, r: 1 }, { t: 1, l: 2, b: 1, r: 2 },
  ])
})
it('rejects ragged and non-rectangular designs', () => {
  expect(() => parseDesign('AB\nA')).toThrow(expect.objectContaining({ code: 'design-ragged' }))
  expect(() => parseDesign('AB\nBA')).toThrow(expect.objectContaining({ code: 'design-not-rectangular' }))
})
it('builds and validates areas', () => {
  expect(area(2, 1)).toEqual({ t: 2, l: 1, b: 2, r: 1 })
  expect(() => area(3, 1, 2, 1)).toThrow(expect.objectContaining({ code: 'invalid-area' }))
  expect(() => area(0, 1)).toThrow(expect.objectContaining({ code: 'invalid-area' }))
})
