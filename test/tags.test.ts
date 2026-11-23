import { expect, it } from 'vitest'
import { assignTags, tagSequence, toRoman } from '../src/tags'
import { column, row, spacer, wrap } from '../src/tree'
import { fig } from './helpers'

it('builds tag sequences', () => {
  expect(tagSequence('A', 3)).toEqual(['A', 'B', 'C']); expect(tagSequence('a', 2)).toEqual(['a', 'b'])
  expect(tagSequence('1', 3)).toEqual(['1', '2', '3']); expect(tagSequence('I', 4)).toEqual(['I', 'II', 'III', 'IV'])
  expect(tagSequence('i', 2)).toEqual(['i', 'ii']); expect(tagSequence(['#', '&'], 3)).toEqual(['#', '&', ''])
  expect(tagSequence('A', 27)[26]).toBe('')
  expect([4, 9, 14, 40, 90, 400, 1994].map(toRoman)).toEqual(['IV', 'IX', 'XIV', 'XL', 'XC', 'CD', 'MCMXCIV'])
})
it('tags nested panels in one sequence by default', () => {
  expect(assignTags(column(row(fig(), fig()), fig()), { tagLevels: 'A' })).toEqual(['A', 'B', 'C'])
})
it("starts a new level for tagLevel 'new' with prefix, separator and suffix", () => {
  const inner = wrap([fig(), fig()], { nrow: 1, tagLevel: 'new' })
  expect(assignTags(column(inner, fig()), { tagLevels: ['A', '1'] })).toEqual(['A1', 'A2', 'B'])
  expect(assignTags(column(inner, fig()), { tagLevels: ['A', '1'], tagPrefix: 'Fig. ', tagSep: '.', tagSuffix: ':' }))
    .toEqual(['Fig. A.1:', 'Fig. A.2:', 'Fig. B:'])
})
it("treats 'new' as 'keep' when no further level exists, skips spacers, and is empty without levels", () => {
  const inner = wrap([fig(), fig()], { tagLevel: 'new' })
  expect(assignTags(column(inner, fig()), { tagLevels: 'A' })).toEqual(['A', 'B', 'C'])
  expect(assignTags(row(fig(), spacer(), fig()), { tagLevels: 'a' })).toEqual(['a', 'b'])
  expect(assignTags(row(fig(), fig()), { tagLevels: [['X', 'Y']] })).toEqual(['X', 'Y'])
  expect(assignTags(row(fig(), fig()), undefined)).toEqual(['', ''])
})
it('leaves panels past the end of a sequence untagged, without a dangling suffix', () => {
  expect(assignTags(row(fig(), fig(), fig()), { tagLevels: [['X', 'Y']], tagPrefix: '(', tagSuffix: ')' })).toEqual(['(X)', '(Y)', ''])
})
