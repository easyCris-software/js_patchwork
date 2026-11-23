import { expect, it } from 'vitest'
import { annotate, column, countPanels, isFigure, panelOccurrences, plot, row, spacer, wrap } from '../src/tree'
import { fig } from './helpers'

it('wraps bare figures into panels without copying them', () => {
  const a = fig(); const node = wrap([a, fig()])
  expect(node).toMatchObject({ kind: 'composition', layout: {} })
  expect(node.children[0]).toEqual({ kind: 'panel', figure: a })
  expect((node.children[0] as { figure: unknown }).figure).toBe(a)
})
it('row and column fix one dimension', () => {
  expect(row(fig(), fig()).layout).toEqual({ nrow: 1 })
  expect(column(fig(), fig()).layout).toEqual({ ncol: 1 })
})
it('keeps nested compositions nested', () => {
  const nested = row(column(fig(), fig()), fig())
  expect(nested.children.map(c => c.kind)).toEqual(['composition', 'panel'])
  expect(wrap([row(fig(), fig()), fig()]).children).toHaveLength(2)
})
it('keeps panel ids and annotates immutably', () => {
  expect(plot(fig(), { id: 'left' }).id).toBe('left')
  const base = row(fig(), fig()); const titled = annotate(base, { title: 'T' })
  expect(titled.annotation).toEqual({ title: 'T' }); expect(base.annotation).toBeUndefined()
})
it('lists panels depth-first, skipping spacers', () => {
  const [a, b, c] = [fig(), fig(), fig()]
  const tree = row(column(a, spacer(), b), c)
  expect(panelOccurrences(tree).map(p => p.figure)).toEqual([a, b, c])
  expect(countPanels(column(a, row(b, c)))).toBe(3)
})
it('recognises figures', () => {
  expect(isFigure({ data: [] })).toBe(true)
  expect(isFigure({ kind: 'panel', figure: fig() })).toBe(false)
})
