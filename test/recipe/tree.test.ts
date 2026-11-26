// The lowest group holding a selection (axis-collection plan, Task 10).
import { expect, it } from 'vitest'
import { lowestGroup } from '../../src/recipe/tree'
import { recipeOf, tCol, tRow } from './fixtures'

it('lowestGroup: the parent for one panel, the common group for several, the root for none', () => {
  const r = recipeOf(tRow('p2', tCol('p4', 'p5')))
  const inner = (r.root.children[1] as { id: string }).id
  expect([lowestGroup(r, ['p4']), lowestGroup(r, ['p4', 'p5']), lowestGroup(r, ['p2', 'p4']), lowestGroup(r, []), lowestGroup(r, ['p2'])])
    .toEqual([inner, inner, r.root.id, r.root.id, r.root.id])
  expect(() => lowestGroup(r, ['p9'])).toThrow(expect.objectContaining({ code: 'unknown-id' }))
})
