import { expect, it } from 'vitest'
import { History } from '../../src/editor/history'
import { addPanel, allPanels, createRecipe, parseRecipe, setAxisRange, setPanelTitle } from '../../src/index'

it('never hands out an undone id again, before or after saving', () => {
  const h = new History(createRecipe(['a', 'b', 'c']))                    // nextId 5
  h.push(addPanel(h.current, 'd').recipe, 'add')                          // p5, nextId 6
  const undone = h.undo()!
  expect(allPanels(undone).map(p => p.id)).toEqual(['p2', 'p3', 'p4']); expect(undone.nextId).toBe(6)
  expect(addPanel(undone, 'e').id).toBe('p6')                              // branch before saving
  const reopened = new History(parseRecipe(JSON.parse(JSON.stringify(undone))))
  expect(addPanel(reopened.current, 'e').id).toBe('p6')                    // save, reopen, add
  expect(allPanels(h.redo()!).map(p => p.id)).toContain('p5')              // ordinary redo still restores p5
})
it('clears redo on a new edit, merges range edits within 1 s, and keeps at most the limit', () => {
  const h = new History(createRecipe(['a']), 3)
  h.push(setAxisRange(h.current, 'p2', 'x', [0, 1]), 'zoom', { coalesceKey: 'range:x', now: 0 })
  h.push(setAxisRange(h.current, 'p2', 'x', [0, 2]), 'zoom', { coalesceKey: 'range:x', now: 900 })
  expect(h.undo()).toEqual(createRecipe(['a']))
  h.redo(); h.push(setPanelTitle(h.current, 'p2', 'T'), 'title'); expect(h.canRedo).toBe(false)
  for (let i = 0; i < 5; i++) h.push(setPanelTitle(h.current, 'p2', String(i)), 'title')
  let steps = 0; while (h.undo()) steps++; expect(steps).toBe(3)
})

it('M6 fix: hands out one stable recipe after undoing past an allocated id, so reads compare equal by identity', () => {
  const h = new History(createRecipe(['a', 'b']))
  h.push(addPanel(h.current, 'c').recipe, 'add')
  h.undo()
  expect(h.current).toBe(h.current)
  expect(h.current.nextId).toBe(5)
  h.redo(); h.undo()
  expect(h.current).toBe(h.current)
})
