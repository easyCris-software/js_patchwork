// Reset legends and colour bars (guides plan, M3), now through the shared `withoutGuides` (layout picker, Task 9).
import { expect, it } from 'vitest'
import { resetGuides, type CommandContext } from '../../src/editor/commands'
import { createRecipe } from '../../src/recipe/create'
import { setColourBarPosition, setLegendPosition } from '../../src/recipe/edits'
import { deepFreeze } from '../helpers'

const at = { x: 0.9, y: 0.9, xanchor: 'left', yanchor: 'top' } as const
const ctx = (recipe: CommandContext['recipe']) => ({ recipe }) as unknown as CommandContext

it('clears every stored legend and colour bar, the root group\'s included', () => {
  let r = createRecipe(['a', 'b'], { guides: 'collect' })
  r = setLegendPosition(r, 'g1', at)
  r = setLegendPosition(r, 'p2', at)
  r = deepFreeze(setColourBarPosition(r, 'p3', 'trace:0', at))
  const outcome = resetGuides(ctx(r))
  expect(outcome.result).toMatchObject({ ok: true, changed: true, message: 'Legends and colour bars reset.' })
  expect(outcome.next).toEqual(createRecipe(['a', 'b'], { guides: 'collect' }))
})
it('proposes the same recipe when nothing was moved', () => {
  const r = deepFreeze(createRecipe(['a', 'b']))
  const outcome = resetGuides(ctx(r))
  expect(outcome.next).toEqual(r)
  expect(outcome.unchanged).toEqual({ code: 'nothing-to-reset', message: 'No legend or colour bar was moved.' })
})
