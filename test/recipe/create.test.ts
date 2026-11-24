import { expect, it } from 'vitest'
import { annotate, column, row } from '../../src/index'
import { createRecipe, toRecipe } from '../../src/recipe/create'
import type { Recipe, RecipeNode } from '../../src/recipe/types'
import type { Figure } from '../../src/types'
import { fig } from '../helpers'
import { sources } from './fixtures'

/** Every panel's source key, depth-first. */
const allSources = (r: Recipe): string[] => {
  const out: string[] = []
  const visit = (n: RecipeNode) => {
    if (n.kind === 'panel') out.push(n.source)
    else if (n.kind === 'composition') n.children.forEach(visit)
  }
  visit(r.root)
  return out
}

it('makes a wrap of panels with ids from one counter', () => {
  expect(createRecipe(['a', 'b', 'c'])).toEqual({
    format: 'js-patchwork.recipe', version: 1, nextId: 5,
    root: { kind: 'composition', id: 'g1', layout: {}, children: [
      { kind: 'panel', id: 'p2', source: 'a' }, { kind: 'panel', id: 'p3', source: 'b' }, { kind: 'panel', id: 'p4', source: 'c' },
    ] },
  })
  expect(createRecipe([]).root.children).toEqual([])
  expect(createRecipe(['a'], { guides: 'collect' }).root.layout).toEqual({ guides: 'collect' })
})

it('converts a builder tree by figure identity; a reused figure becomes two panels', () => {
  const s = sources()
  const r = toRecipe(annotate(row(s.a as Figure, column(s.b as Figure, s.a as Figure)), { tagLevels: 'A' }), s)
  expect(r.annotation).toEqual({ tagLevels: 'A' })
  expect(allSources(r)).toEqual(['a', 'b', 'a'])
  expect(r.root).toMatchObject({ kind: 'composition', id: 'g1', layout: { nrow: 1 } })
  expect(r.nextId).toBe(6)
  expect(() => toRecipe(row(fig()), s)).toThrow(expect.objectContaining({ code: 'bad-value' }))
})

it('matches a figure inside a revisioned source entry and ignores v0.1 panel ids', () => {
  const figure = fig({ name: 'r' })
  const r = toRecipe({ kind: 'panel', figure, id: 'left' }, { k: { figure, revision: 'k@2' } })
  expect(r.root.children).toEqual([{ kind: 'panel', id: 'p2', source: 'k' }])
})
