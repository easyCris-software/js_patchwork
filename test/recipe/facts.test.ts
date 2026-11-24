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

it('M1 fix: compares categories only on category axes, and an unknown order is not a known change', () => {
  expect(sameFacts({ type: 'linear', categories: [] }, { type: 'linear' })).toBe(true)
  expect(checkAxisCompatibility({ type: 'linear', categories: [] }, { type: 'linear' })).toEqual([])
  expect(sameFacts({ type: 'category', categories: ['a', 'b'] }, { type: 'category' })).toBe(true)
  expect(sameFacts({ type: 'category', categories: ['a', 'b'] }, { type: 'category', categories: ['b', 'a'] })).toBe(false)
  expect(sameFacts({ type: 'category', categories: ['a'] }, { type: 'linear' })).toBe(false)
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

it('M2 fix: two category axes without a known order cannot be compared, so the check blocks', () => {
  expect(checkAxisCompatibility({ type: 'category' }, { type: 'category' }).map(p => [p.code, p.blocking])).toEqual([['categories-differ', true]])
})

it('M2 fix: proves the type of a source axis written as xaxis1', () => {
  expect(provableFacts({ data: [], layout: { xaxis1: { type: 'log' } } }, 'x')).toEqual({ type: 'log' })
})
