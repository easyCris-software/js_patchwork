import { expect, it } from 'vitest'
import { composeRecipe } from '../../src/recipe/compose-recipe'
import { createRecipe } from '../../src/recipe/create'
import { matchAppearance, setAxisStyle } from '../../src/recipe/style'
import { allPanels, findPanel, updatePanel } from '../../src/recipe/tree'
import { deepFreeze } from '../helpers'
import { sources } from './fixtures'

it('broadcasts a style to both letters and refuses unknown keys', () => {
  const r = setAxisStyle(deepFreeze(createRecipe(['a', 'b'])), ['p2', 'p3'], 'both', { gridcolor: 'red' })
  expect(allPanels(r).map(p => p.axisStyle)).toEqual([{ x: { gridcolor: 'red' }, y: { gridcolor: 'red' } }, { x: { gridcolor: 'red' }, y: { gridcolor: 'red' } }])
  expect(() => setAxisStyle(r, ['p2'], 'x', { colour: 'red' } as any)).toThrow(expect.objectContaining({ code: 'bad-value' }))
})
it('copies styling but never content, writing null for keys the reference leaves unset', () => {
  const s = { ...sources(), r: { data: [{ x: [1], y: [1] }], layout: { xaxis: { gridcolor: 'blue', linewidth: 2, range: [0, 9], tickformat: '.0%', title: { text: 'Ref', font: { size: 16 } } } } } }
  const out = findPanel(matchAppearance(deepFreeze(createRecipe(['r', 'a'])), deepFreeze(s), { from: 'p2', to: ['p3'] }), 'p3')
  expect(out.axisStyle!.x).toMatchObject({ gridcolor: 'blue', linewidth: 2, titleFont: { size: 16 }, showgrid: null, tickfont: null })
  for (const key of ['range', 'tickformat', 'type', 'title']) expect(out.axisStyle!.x).not.toHaveProperty(key)
})
it('clears copied keys from a target axis override, keeping its other style, title and range', () => {
  let r = createRecipe(['a', 'b'])
  r = updatePanel(r, 'p3', p => ({ ...p, axes: { y2: { title: 'Dose (mg)', range: [0, 5], style: { gridcolor: 'red', tickfont: { size: 20 } } } } }))
  const y2 = findPanel(matchAppearance(r, sources(), { from: 'p2', to: ['p3'], parts: ['axes'] }), 'p3').axes!.y2!
  expect(y2).toEqual({ title: 'Dose (mg)', range: [0, 5], style: { tickfont: { size: 20 } } })
})
it('makes the composed target axes look like the reference', () => {
  const s = { ...sources(), r: { data: [{ x: [1], y: [1] }], layout: { xaxis: { gridcolor: 'blue', showline: true } } } }
  const { layout } = composeRecipe(matchAppearance(createRecipe(['r', 'a']), s, { from: 'p2', to: ['p3'] }), s)
  for (const key of ['gridcolor', 'showline']) expect((layout.xaxis2 as any)[key]).toEqual((layout.xaxis as any)[key])
})
it('copies the panel title font with the text part only', () => {
  const s = { ...sources(), r: { data: [{ x: [1], y: [1] }], layout: { title: { text: 'R', font: { size: 18 } } } } }
  const r = createRecipe(['r', 'a'])
  expect(findPanel(matchAppearance(r, s, { from: 'p2', to: ['p3'] }), 'p3').titleFont).toEqual({ size: 18 })
  expect(findPanel(matchAppearance(r, s, { from: 'p2', to: ['p3'], parts: ['axes'] }), 'p3')).not.toHaveProperty('titleFont')
  const sized = updatePanel(createRecipe(['a', 'b']), 'p3', p => ({ ...p, titleFont: { size: 9 } }))
  expect(findPanel(matchAppearance(sized, sources(), { from: 'p2', to: ['p3'] }), 'p3').titleFont).toBeNull()
  const own = updatePanel(sized, 'p2', p => ({ ...p, titleFont: { size: 11 } }))
  expect(findPanel(matchAppearance(own, sources(), { from: 'p2', to: ['p3'] }), 'p3').titleFont).toEqual({ size: 11 })
})

it('refuses a missing reference source or an unknown panel', () => {
  expect(() => matchAppearance(createRecipe(['zz', 'a']), sources(), { from: 'p2', to: ['p3'] })).toThrow(expect.objectContaining({ code: 'bad-value' }))
  expect(() => matchAppearance(createRecipe(['a', 'b']), sources(), { from: 'p2', to: ['p9'] })).toThrow(expect.objectContaining({ code: 'unknown-id' }))
  expect(() => setAxisStyle(createRecipe(['a']), ['p9'], 'x', { gridcolor: 'red' })).toThrow(expect.objectContaining({ code: 'unknown-id' }))
})

it('M2 fix: reads a reference axis written as xaxis1', () => {
  const s = { ...sources(), r: { data: [{ x: [1], y: [1] }], layout: { xaxis1: { gridcolor: 'blue' } } } }
  const out = findPanel(matchAppearance(createRecipe(['r', 'a']), s, { from: 'p2', to: ['p3'], parts: ['axes'] }), 'p3')
  expect(out.axisStyle!.x!.gridcolor).toBe('blue')
})
