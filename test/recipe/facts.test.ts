import { expect, it } from 'vitest'
import { checkAxisCompatibility, currentFacts, provableFacts, sameFacts, type Problem } from '../../src/recipe/facts'
import { fig } from '../helpers'

const lin = { type: 'linear' } as const
const codes = (problems: Problem[]) => problems.map(p => [p.code, p.blocking])

it('blocks a different type or category order and only warns on different titles', () => {
  expect(codes(checkAxisCompatibility(lin, { type: 'log' }))).toEqual([['type-differs', true]])
  expect(codes(checkAxisCompatibility({ type: 'category', categories: ['a', 'b'] }, { type: 'category', categories: ['b', 'a'] })))
    .toEqual([['categories-differ', true]])
  expect(codes(checkAxisCompatibility({ ...lin, title: 's' }, { ...lin, title: 'ms' }))).toEqual([['titles-differ', false]])
  expect(checkAxisCompatibility({ ...lin, title: 's' }, { ...lin, title: 'ms' })[0]!.message)
    .toBe("Titled 'ms'; the reference is titled 's'. Check the units.")
  expect(checkAxisCompatibility({ ...lin, title: 's' }, lin)).toEqual([])
  expect(checkAxisCompatibility({ ...lin, title: ' s ' }, { ...lin, title: '  ' })).toEqual([])
})

it('treats numeric and string forms of a category as equal', () => {
  expect(checkAxisCompatibility({ type: 'category', categories: [1, 2] }, { type: 'category', categories: ['1', '2'] })).toEqual([])
  expect(sameFacts({ type: 'multicategory', categories: [['a', 1]] }, { type: 'multicategory', categories: [['a', '1']] })).toBe(true)
  expect(sameFacts({ type: 'category', categories: ['a'] }, { type: 'category', categories: ['a', 'b'] })).toBe(false)
  expect(sameFacts({ ...lin, title: 'x' }, lin)).toBe(true)
})

it('proves only explicit linear, log and date types', () => {
  expect(provableFacts({ data: [], layout: { yaxis2: { type: 'log' } } }, 'y2')).toEqual({ type: 'log' })
  expect(provableFacts({ data: [], layout: { xaxis: { type: 'category', categoryarray: ['a'] } } }, 'x')).toBeUndefined()
  expect(provableFacts({ data: [] }, 'x')).toBeUndefined()
})

it('prefers source-supplied facts over provable ones', () => {
  const figure = { ...fig(), layout: { xaxis: { type: 'date' } } }
  expect(currentFacts({ figure, revision: 'r', axisFacts: { x: lin } }, 'x')).toEqual(lin)
  expect(currentFacts({ figure, revision: 'r', axisFacts: {} }, 'x')).toEqual({ type: 'date' })
})
