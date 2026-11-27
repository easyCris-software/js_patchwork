import { expect, it } from 'vitest'
import { composeRecipe } from '../../src/recipe/compose-recipe'
import { createRecipe } from '../../src/recipe/create'
import { linkAxes, unlinkAxes, validateLinks } from '../../src/recipe/links'
import { placedPanelIds } from '../../src/compose'
import { plot, wrap } from '../../src/index'
import { parseRecipe } from '../../src/recipe/parse'
import type { AxisFacts } from '../../src/recipe/types'
import { deepFreeze, fig } from '../helpers'
import { catFig, sources } from './fixtures'

const active = (out: { layout: Record<string, unknown> }) => (out.layout.meta as any).compose.activeLinkIds

const facts = (cats?: string[]) => (cats ? { type: 'category', categories: cats } : { type: 'linear' }) as AxisFacts
const member = (panel: string, f = facts(), revision = 'a') => ({ panel, axis: 'x', revision, facts: f })
it('validateLinks judges members before compose: placed, facts, source constraints (axis collection, Task 6)', () => {
  const r = linkAxes(createRecipe(['a', 'a', 'a']), [member('p2'), member('p3')]).recipe
  const id = r.links![0]!.id
  const figures = new Map([['p2', fig()], ['p3', fig()], ['p4', fig()]])
  const all = new Set(['p2', 'p3', 'p4'])
  expect(validateLinks(r, sources(), figures, all)).toEqual({ active: [{ id, members: [{ panel: 'p2', axis: 'x' }, { panel: 'p3', axis: 'x' }] }], warnings: [] })
  const dropped = validateLinks(r, sources(), figures, new Set(['p2', 'p4']))
  expect(dropped.active).toEqual([])
  expect(dropped.warnings).toEqual([expect.objectContaining({ code: 'link-skipped', message: expect.stringContaining('p3 is not placed') })])
  const constrained = new Map([...figures, ['p3', fig({}, { xaxis: { scaleanchor: 'y' } })]])
  expect(validateLinks(r, sources(), constrained, all).warnings[0]!.message).toContain('already has a source constraint')
  const pointed = new Map([...figures, ['p3', fig({}, { yaxis: { scaleanchor: 'x' } })]])
  expect(validateLinks(r, sources(), pointed, all).warnings[0]!.message).toContain('another axis already points at p3 x')
  // Plotly rejects a zero-padded constraint, so it constrains nothing and the link stays active.
  for (const layout of [{ xaxis: { scaleanchor: 'y01' } }, { yaxis: { scaleanchor: 'x01' } }, { yaxis: { scaleanchor: 'x1' } }, { xaxis: { scaleanchor: 'y domain' } }])
    expect(validateLinks(r, sources(), new Map([...figures, ['p3', fig({}, layout)]]), all).warnings, JSON.stringify(layout)).toEqual([])
  const noAxis = new Map([...figures, ['p3', { data: [{ type: 'pie', values: [1] }] }]])
  expect(validateLinks(r, sources(), noAxis, all).warnings[0]!.message).toContain('p3 has no x axis')
})

it('placedPanelIds lists the panels a composition places, leaving out dropped ones', () => {
  const tree = wrap([plot(fig(), { id: 'p2' }), wrap([plot(fig(), { id: 'p3' })]), plot(fig(), { id: 'p4' })], { design: 'AB' })
  expect([...placedPanelIds(tree)].sort()).toEqual(['p2', 'p3'])
  expect([...placedPanelIds(wrap([]))]).toEqual([])
})

it('links axes with a counter id and merges a member already linked', () => {
  const r = createRecipe(['a', 'a', 'a'])
  const one = linkAxes(deepFreeze(r), deepFreeze([member('p2'), member('p3')]))
  expect(one.id).toBe('l5')
  const two = linkAxes(one.recipe, [member('p3'), member('p4')])
  expect(two.recipe.links).toHaveLength(1); expect(two.recipe.links![0]!.members.map(m => m.panel)).toEqual(['p2', 'p3', 'p4'])
})
it('linking members that already share one link keeps its id and the counter (editor usability, Task 2)', () => {
  const one = linkAxes(createRecipe(['a', 'a', 'a']), [member('p2'), member('p3')])
  for (const again of [[member('p2'), member('p3')], [member('p3'), member('p2')]]) {
    const out = linkAxes(deepFreeze(one.recipe), deepFreeze(again))
    expect(out.recipe).toBe(one.recipe); expect(out.id).toBe(one.id)
  }
  // A subset of a three-member link is already linked too.
  const three = linkAxes(createRecipe(['a', 'a', 'a']), [member('p2'), member('p3'), member('p4')])
  const subset = linkAxes(three.recipe, [member('p3'), member('p4')])
  expect(subset.recipe).toBe(three.recipe); expect(subset.id).toBe(three.id)
  // Fresh facts or a new revision are an edit: a new link with the newest member data.
  const revised = linkAxes(one.recipe, [member('p2', facts(), 'b'), member('p3')])
  expect(revised.id).not.toBe(one.id); expect(revised.recipe.links![0]!.members[0]!.revision).toBe('b')
  const typed = linkAxes(one.recipe, [member('p2', { type: 'log' }), member('p3', { type: 'log' })])
  expect(typed.id).not.toBe(one.id)
  // Members still validate when they are already linked.
  expect(() => linkAxes(one.recipe, [member('p2'), { ...member('p3'), axis: 'y' }])).toThrow(expect.objectContaining({ code: 'bad-value' }))
  // Joining two separate links is a real merge.
  const pair = linkAxes(linkAxes(createRecipe(['a', 'a', 'a', 'a']), [member('p2'), member('p3')]).recipe, [member('p4'), member('p5')])
  const joined = linkAxes(pair.recipe, [member('p3'), member('p4')])
  expect(joined.recipe.links).toHaveLength(1); expect(joined.recipe.links![0]!.members.map(m => m.panel)).toEqual(['p2', 'p3', 'p4', 'p5'])
})
it('refuses incompatible or mixed-letter members', () => {
  expect(() => linkAxes(createRecipe(['a', 'a']), [member('p2', facts(['x'])), member('p3', facts(['y']))]))
    .toThrow(expect.objectContaining({ code: 'incompatible-axes' }))
  expect(() => linkAxes(createRecipe(['a', 'a']), [member('p2'), { ...member('p3'), axis: 'y' }]))
    .toThrow(expect.objectContaining({ code: 'bad-value' }))
})
it('unlinks members and drops a link left with one', () => {
  const { recipe } = linkAxes(createRecipe(['a', 'a', 'a']), [member('p2'), member('p3'), member('p4')])
  expect(unlinkAxes(deepFreeze(recipe), deepFreeze([{ panel: 'p4', axis: 'x' }])).links![0]!.members).toHaveLength(2)
  expect(unlinkAxes(recipe, [{ panel: 'p3', axis: 'x' }, { panel: 'p4', axis: 'x' }]).links).toBeUndefined()
})
it('writes matches on every member after the first', () => {
  const { recipe } = linkAxes(createRecipe(['a', 'a']), [member('p2'), member('p3')])
  const { layout } = composeRecipe(recipe, sources())
  expect((layout.xaxis2 as any).matches).toBe('x'); expect((layout.xaxis as any).matches).toBeUndefined()
})
it('suspends a whole three-axis link when a refreshed member is incompatible or unknown, and restores it when compatible', () => {
  const { recipe } = linkAxes(createRecipe(['k', 'm', 'n']), [member('p2', facts(['a']), 'k'), member('p3', facts(['a']), 'm'), member('p4', facts(['a']), 'n')])
  const src = (f?: AxisFacts) => ({ k: catFig(), m: { figure: catFig(), revision: 'm2', ...(f && { axisFacts: { x: f } }) }, n: catFig() })
  for (const s of [src(facts(['b'])), src()]) {
    const out = composeRecipe(recipe, s)
    expect(['xaxis', 'xaxis2', 'xaxis3'].map(k => (out.layout[k] as any).matches)).toEqual([undefined, undefined, undefined])
    expect(out.warnings).toContainEqual(expect.objectContaining({ code: 'link-skipped' }))
  }
  expect((composeRecipe(recipe, src(facts(['a']))).layout.xaxis3 as any).matches).toBe('x')
})
it('skips a link whose member already has matches or scaleanchor, keeping the source constraint', () => {
  const linked = { data: [{ x: [1], y: [1] }], layout: { xaxis: { scaleanchor: 'y' } } }
  const { recipe } = linkAxes(createRecipe(['s', 'a']), [member('p2', facts(), 's'), member('p3')])
  const out = composeRecipe(recipe, { s: linked, a: fig() })
  expect((out.layout.xaxis as any).scaleanchor).toBe('y'); expect((out.layout.xaxis2 as any).matches).toBeUndefined()
})

it('records the link ids applied in this render: none when suspended, the link when restored', () => {
  const { recipe, id } = linkAxes(createRecipe(['k', 'm']), [member('p2', facts(['a']), 'k'), member('p3', facts(['a']), 'm')])
  const src = (f?: AxisFacts) => ({ k: catFig(), m: { figure: catFig(), revision: 'm2', ...(f && { axisFacts: { x: f } }) } })
  expect(active(composeRecipe(recipe, src(facts(['b']))))).toEqual([])
  expect(active(composeRecipe(recipe, src()))).toEqual([])
  expect(active(composeRecipe(recipe, src(facts(['a']))))).toEqual([id])
  expect(active(composeRecipe(recipe, { k: catFig(), m: catFig() }))).toEqual([id]) // same revisions reuse the saved facts
  expect(active(composeRecipe(createRecipe(['a']), sources()))).toEqual([])
})

it('suspends a link whose member has no source, and one pointed at by a source constraint', () => {
  const { recipe } = linkAxes(createRecipe(['a', 'b']), [member('p2'), member('p3', facts(), 'b')])
  const missing = composeRecipe(recipe, { a: fig() })
  expect(active(missing)).toEqual([]); expect(missing.warnings).toContainEqual(expect.objectContaining({ code: 'link-skipped' }))
  const pointed = { data: [{ x: [1], y: [1] }], layout: { yaxis: { scaleanchor: 'x' } } }
  const out = composeRecipe(recipe, { a: pointed, b: fig() })
  expect(active(out)).toEqual([]); expect((out.layout.xaxis2 as any).matches).toBeUndefined()
})

it('M2 fix: stores a clean copy of each member, so the recipe parses and is not aliased', () => {
  const extra = { ...member('p2'), label: 'B' } as any, plain = member('p3')
  const { recipe } = linkAxes(createRecipe(['a', 'a']), [extra, plain])
  expect(recipe.links![0]!.members[0]).toEqual({ panel: 'p2', axis: 'x', revision: 'a', facts: { type: 'linear' } })
  expect(() => parseRecipe(recipe)).not.toThrow()
  ;(plain.facts as any).type = 'log'
  expect(recipe.links![0]!.members[1]!.facts.type).toBe('linear')
})

it('M2 fix: a category axis whose order is unknown blocks linking and suspends a link', () => {
  const typeOnly = { type: 'category' } as AxisFacts
  expect(() => linkAxes(createRecipe(['a', 'a']), [member('p2', typeOnly), member('p3', typeOnly)]))
    .toThrow(expect.objectContaining({ code: 'incompatible-axes' }))
  const { recipe } = linkAxes(createRecipe(['k', 'm']), [member('p2', facts(['a']), 'k'), member('p3', facts(['a']), 'm')])
  const refreshed = composeRecipe(recipe, {
    k: { figure: catFig(), revision: 'k2', axisFacts: { x: typeOnly } },
    m: { figure: catFig(), revision: 'm2', axisFacts: { x: typeOnly } },
  })
  expect(active(refreshed)).toEqual([]); expect(refreshed.warnings).toContainEqual(expect.objectContaining({ code: 'link-skipped' }))
})

it('accepts disabled source constraints on a recipe link', () => {
  const {recipe,id} = linkAxes(createRecipe(['a','a']), [member('p2'),member('p3')])
  const out = composeRecipe(recipe, { a: fig({}, { xaxis: { scaleanchor: false, matches: false } }) })
  expect(active(out)).toEqual([id]); expect(out.layout.xaxis2).toMatchObject({ matches: 'x', scaleanchor: false })
})

it('ignores matches-shaped keys in non-axis layout objects', () => {
  const { recipe, id } = linkAxes(createRecipe(['a','a']), [member('p2'),member('p3')])
  const out = composeRecipe(recipe, { a: fig({}, { legend: { matches: 'x' } }) })
  expect(active(out)).toEqual([id])
})
