import { expect, it } from 'vitest'
import { createRecipe } from '../../src/recipe/create'
import {
  addNote, copyRange, removeNote, setAxisRange, setAxisTitle, setFigureSize, setFigureText, setPanelTitle, setShapeVisibility,
  setSliceVisibility, setSourceAnnotation, setTraceVisibility, updateNote,
} from '../../src/recipe/edits'
import { parseRecipe } from '../../src/recipe/parse'
import { allPanels, findPanel } from '../../src/recipe/tree'
import { deepFreeze } from '../helpers'

it('sets, hides and resets titles; a reset leaves the recipe deep-equal to the original', () => {
  const r = deepFreeze(createRecipe(['a']))
  expect(findPanel(setAxisTitle(r, 'p2', 'y2', 'Dose (mg)'), 'p2').axes).toEqual({ y2: { title: 'Dose (mg)' } })
  expect(findPanel(setPanelTitle(r, 'p2', null), 'p2').title).toBeNull()
  expect(setPanelTitle(setPanelTitle(r, 'p2', 'T'), 'p2', undefined)).toStrictEqual(r)
  expect(setAxisTitle(setAxisTitle(r, 'p2', 'y', 'Y'), 'p2', 'y', undefined)).toStrictEqual(r)
  expect(() => setAxisTitle(r, 'p2', 'z', 'Z')).toThrow(expect.objectContaining({ code: 'bad-value' }))
  expect(() => setAxisTitle(r, 'p9', 'x', 'Z')).toThrow(expect.objectContaining({ code: 'unknown-id' }))
})

it('rejects axis aliases instead of rewriting them', () => {
  const r = deepFreeze(createRecipe(['a']))
  for (const alias of ['x1', 'x02', 'xaxis']) {
    expect(() => setAxisTitle(r, 'p2', alias, 'X')).toThrow(expect.objectContaining({ code: 'bad-value' }))
    expect(() => setAxisRange(r, 'p2', alias, [0, 1])).toThrow(expect.objectContaining({ code: 'bad-value' }))
  }
})

it('adds panel and page notes with counter ids, edits and removes them', () => {
  const { recipe, id } = addNote(deepFreeze(createRecipe(['a'])), 'p2', { text: 'Text', x: 0.5, y: 0.5 })
  expect(id).toBe('n3'); expect(findPanel(recipe, 'p2').notes).toEqual([{ id: 'n3', text: 'Text', x: 0.5, y: 0.5 }])
  const page = addNote(deepFreeze(recipe), 'page', { text: 'Page', x: 0.1, y: 0.9 })
  expect(page.recipe.pageNotes).toEqual([{ id: 'n4', text: 'Page', x: 0.1, y: 0.9 }])
  expect(updateNote(page.recipe, 'n3', { x: 0.2 }).root.children[0]).toMatchObject({ notes: [{ id: 'n3', x: 0.2 }] })
  expect(removeNote(page.recipe, 'n4').pageNotes).toBeUndefined()
  expect(findPanel(removeNote(page.recipe, 'n3'), 'p2').notes).toBeUndefined()
  expect(() => updateNote(page.recipe, 'n9', { x: 0 })).toThrow(expect.objectContaining({ code: 'unknown-id' }))
  expect(() => addNote(recipe, 'page', { text: 'T', x: Number.NaN, y: 0 })).toThrow(expect.objectContaining({ code: 'bad-value' }))
  expect(() => addNote(recipe, 'p9', { text: 'T', x: 0, y: 0 })).toThrow(expect.objectContaining({ code: 'unknown-id' }))
})

it('stores ranges with the facts they were set against, autorange, and resets', () => {
  const facts = { type: 'category', categories: ['lo', 'hi'], title: 'Dose' } as const
  const r = deepFreeze(setAxisRange(createRecipe(['a']), 'p2', 'x', [0, 1], facts))
  expect(findPanel(r, 'p2').axes?.x).toEqual({ range: [0, 1], rangeFacts: { type: 'category', categories: ['lo', 'hi'] } })
  expect(findPanel(setAxisRange(r, 'p2', 'x', 'auto'), 'p2').axes?.x).toEqual({ range: 'auto' })
  expect(findPanel(setAxisRange(r, 'p2', 'x', undefined), 'p2').axes).toBeUndefined()
  expect(findPanel(setAxisRange(r, 'p2', 'x', [2, 3]), 'p2').axes?.x).toEqual({ range: [2, 3] })
  expect(() => setAxisRange(r, 'p2', 'x', [0] as any)).toThrow(expect.objectContaining({ code: 'bad-value' }))
})

it('copies one range to several members', () => {
  const r = copyRange(createRecipe(['a', 'b']), { to: [{ panel: 'p2', axis: 'x' }, { panel: 'p3', axis: 'x', facts: { type: 'log' } }], range: [1, 5] })
  expect(allPanels(r).map(p => p.axes?.x)).toEqual([{ range: [1, 5] }, { range: [1, 5], rangeFacts: { type: 'log' } }])
})

it('records trace, shape and figure-wide slice visibility, and the figure size', () => {
  const r = deepFreeze(setTraceVisibility(createRecipe(['a']), 'p2', 'uid:u-t1', 'legendonly'))
  expect(findPanel(r, 'p2').traces).toEqual({ 'uid:u-t1': { visible: 'legendonly' } })
  expect(findPanel(setTraceVisibility(r, 'p2', 'uid:u-t1', undefined), 'p2').traces).toBeUndefined()
  expect(findPanel(setShapeVisibility(r, 'p2', 'name:s', true), 'p2').shapes).toEqual({ 'name:s': { visible: true } })
  expect(setSliceVisibility(r, 'Control', false).sliceVisibility).toEqual({ Control: false })
  expect(setSliceVisibility(setSliceVisibility(r, 'Control', false), 'Control', undefined).sliceVisibility).toBeUndefined()
  expect(setFigureSize(r, { width: 800 }).options).toEqual({ width: 800 })
  expect(setFigureSize(setFigureSize(r, { width: 800 }), { width: null }).options).toBeUndefined()
  expect(() => setFigureSize(r, { width: -1 })).toThrow(expect.objectContaining({ code: 'bad-value' }))
  expect(() => setTraceVisibility(r, 'p2', 'uid:u', false as any)).toThrow(expect.objectContaining({ code: 'bad-value' }))
})

it('M1 fix: always gives a new note its allocated id and never renames one', () => {
  const { recipe, id } = addNote(createRecipe(['a']), 'p2', { text: 'T', x: 0, y: 0 })
  const copy = addNote(recipe, 'p2', findPanel(recipe, 'p2').notes![0]!)
  expect(copy.id).toBe('n4'); expect(findPanel(copy.recipe, 'p2').notes!.map(n => n.id)).toEqual(['n3', 'n4'])
  expect(() => updateNote(recipe, id, { id: 'n9' } as any)).toThrow(expect.objectContaining({ code: 'bad-value' }))
})

it('M1 fix: refuses values parseRecipe would reject, so every result reopens', () => {
  const r = createRecipe(['a'])
  const bad = expect.objectContaining({ code: 'bad-value' })
  expect(() => addNote(r, 'page', { text: 'T', x: 0, y: 0, font: 'bold' } as any)).toThrow(bad)
  expect(() => addNote(r, 'page', { text: 'T', x: 0, y: 0, colour: 'red' } as any)).toThrow(bad)
  expect(() => updateNote(addNote(r, 'page', { text: 'T', x: 0, y: 0 }).recipe, 'n3', { xanchor: 3 } as any)).toThrow(bad)
  expect(() => setSourceAnnotation(r, 'p2', 'name:k', { colour: 'red' } as any)).toThrow(bad)
  expect(() => setAxisRange(r, 'p2', 'x', [0, 1], { type: 'category', categories: [Number.NaN] })).toThrow(bad)
  let ok = addNote(r, 'p2', { text: 'T', x: 0, y: 0, font: { size: 9 }, xanchor: 'left' }).recipe
  ok = setSourceAnnotation(ok, 'p2', 'name:k', { text: 'k', x: 'lo', ay: -10 })
  ok = setAxisRange(ok, 'p2', 'x', ['lo', 'hi'], { type: 'category', categories: ['lo', 'hi'] })
  expect(parseRecipe(JSON.parse(JSON.stringify(ok)))).toEqual(ok)
})

it('edits figure texts and source annotation patches', () => {
  const r = deepFreeze(setFigureText(createRecipe(['a']), { title: 'Fig', subtitle: 'Sub' }))
  expect(setFigureText(r, { subtitle: null }).annotation).toEqual({ title: 'Fig' })
  expect(setFigureText(r, { title: null, subtitle: null }).annotation).toBeUndefined()
  const p = setSourceAnnotation(setSourceAnnotation(r, 'p2', 'name:k', { text: 'p<0.05' }), 'p2', 'name:k', { x: 2 })
  expect(findPanel(p, 'p2').annotations).toEqual({ 'name:k': { text: 'p<0.05', x: 2 } })
  expect(findPanel(setSourceAnnotation(p, 'p2', 'name:k', undefined), 'p2').annotations).toBeUndefined()
})
