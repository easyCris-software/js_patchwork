import { expect, it } from 'vitest'
import { createRecipe } from '../../src/recipe/create'
import { parseRecipe } from '../../src/recipe/parse'
import { equalSizes } from '../../src/recipe/sizes'
import { addPanel, movePanel, removePanel, replaceSource, setAxisCollection, setMergeLegends, setTrackSizes, swapNodes } from '../../src/recipe/structure'
import { allPanels, findNode, findPanel, updatePanel } from '../../src/recipe/tree'
import type { RecipePanel } from '../../src/recipe/types'
import { deepFreeze } from '../helpers'
import { ids, kinds, m, note, recipeOf, tCol, tDesign, tRow } from './fixtures'

it('swaps two panels or a panel and a spacer, even across compositions', () => {
  const r = deepFreeze(recipeOf(tRow('p2', tCol('p3', 's4'))))
  expect(swapNodes(r, 'p2', 's4')).toEqual(recipeOf(tRow('s4', tCol('p3', 'p2'))))
  expect(swapNodes(r, 'p2', 'p2')).toBe(r)
  expect(() => swapNodes(r, 'p2', 'g1')).toThrow(expect.objectContaining({ code: 'bad-value' }))
  expect(() => swapNodes(r, 'p2', 'p9')).toThrow(expect.objectContaining({ code: 'unknown-id' }))
})

it('inserts into a flowing grid, or appends', () => {
  const r = deepFreeze(createRecipe(['a', 'b']))
  expect(ids(addPanel(r, 'c', { at: 1 }).recipe)).toEqual(['p2', 'p4', 'p3'])
  expect(ids(addPanel(r, 'c').recipe)).toEqual(['p2', 'p3', 'p4'])
  expect(() => addPanel(r, 'c', { at: 3 })).toThrow(expect.objectContaining({ code: 'bad-value' }))
  expect(addPanel(createRecipe([]), 'a')).toMatchObject({ id: 'p2' })
  const nested = deepFreeze(recipeOf(tRow('p2', tCol('p3'))))
  expect(addPanel(nested, 'b', { into: 'g4', at: 0 }).recipe.root.children[1]).toMatchObject({ id: 'g4', children: [{ id: 'p5', source: 'b' }, { id: 'p3' }] })
  expect(() => addPanel(nested, 'b', { into: 'p2' })).toThrow(expect.objectContaining({ code: 'bad-value' }))
})

it('fills vacant slots of a design and refuses occupied slots or a full grid', () => {
  const r = deepFreeze(recipeOf(tDesign('AB\nCD', 'p2', 's3')))
  expect(ids(addPanel(r, 'x').recipe)).toEqual(['p2', 'p4'])
  expect(() => addPanel(r, 'x', { at: 0 })).toThrow(expect.objectContaining({ code: 'slot-occupied' }))
  expect(ids(addPanel(r, 'x', { at: 3 }).recipe)).toEqual(['p2', 's3', 's4', 'p5'])
  expect(() => addPanel(r, 'x', { at: 4 })).toThrow(expect.objectContaining({ code: 'bad-value' }))
  const full = deepFreeze(recipeOf(tDesign('A', 'p2')))
  expect(() => addPanel(full, 'x')).toThrow(expect.objectContaining({ code: 'grid-full' }))
  const emptied = removePanel(full, 'p2')
  const refilled = addPanel(emptied, 'y').recipe
  expect(kinds(refilled)).toEqual(['panel']); expect(() => addPanel(refilled, 'z')).toThrow(expect.objectContaining({ code: 'grid-full' }))
  const grid = deepFreeze({ ...createRecipe(['a'], { nrow: 1, ncol: 2 }) })
  expect(ids(addPanel(grid, 'b').recipe)).toEqual(['p2', 'p3'])
  expect(() => addPanel(addPanel(grid, 'b').recipe, 'c')).toThrow(expect.objectContaining({ code: 'grid-full' }))
})

it('removes a panel: reflows a grid, leaves a spacer in a design, drops its links', () => {
  const r = deepFreeze({ ...createRecipe(['a', 'b', 'c']), links: [{ id: 'l9', members: [m('p2'), m('p3')] }], nextId: 10 })
  const out = removePanel(r, 'p2')
  expect(ids(out)).toEqual(['p3', 'p4']); expect(out.links).toBeUndefined()
  expect(kinds(removePanel(recipeOf(tDesign('AB', 'p2', 'p3')), 'p2'))).toEqual(['spacer', 'panel'])
  expect(removePanel(createRecipe(['a']), 'p2').root.children).toEqual([])
  const three = deepFreeze({ ...createRecipe(['a', 'b', 'c']), links: [{ id: 'l9', members: [m('p2'), m('p3'), m('p4')] }], nextId: 10 })
  expect(removePanel(three, 'p2').links).toEqual([{ id: 'l9', members: [m('p3'), m('p4')] }])
  expect(() => removePanel(r, 'g1')).toThrow(expect.objectContaining({ code: 'unknown-id' }))
})

it('with keepSlot, removes a panel but keeps its slot as a blank in its own group (editor usability, Task 9)', () => {
  const flowing = deepFreeze(createRecipe(['a', 'b', 'c']))
  const out = removePanel(flowing, 'p3', { keepSlot: true })
  expect(out.root.children.map(c => `${c.kind} ${c.id}`)).toEqual(['panel p2', 'spacer s5', 'panel p4'])
  expect(out.nextId).toBe(6)
  // Fixed grids keep the slot too, and an explicit design still does.
  for (const layout of [{ ncol: 3 }, { nrow: 1, ncol: 3 }]) expect(kinds(removePanel(deepFreeze(createRecipe(['a', 'b', 'c'], layout)), 'p3', { keepSlot: true }))).toEqual(['panel', 'spacer', 'panel'])
  expect(kinds(removePanel(recipeOf(tDesign('AB', 'p2', 'p3')), 'p2', { keepSlot: true }))).toEqual(['spacer', 'panel'])
  // In a nested group the blank stays in that group.
  const nested = deepFreeze(recipeOf(tRow('p2', tCol('p3', 'p4'))))
  expect(removePanel(nested, 'p3', { keepSlot: true }).root.children[1]).toMatchObject({ kind: 'composition', children: [{ kind: 'spacer' }, { id: 'p4' }] })
  // Only that occurrence goes; the source key stays for the other.
  expect(allPanels(removePanel(deepFreeze(createRecipe(['a', 'a'])), 'p2', { keepSlot: true })).map(p => [p.id, p.source])).toEqual([['p3', 'a']])
  // Its notes and link memberships go with it.
  const linked = deepFreeze({ ...updatePanel(createRecipe(['a', 'b', 'c']), 'p3', p => ({ ...p, notes: [note('n9')] })), links: [{ id: 'l9', members: [m('p3'), m('p4')] }], nextId: 10 })
  const gone = removePanel(linked, 'p3', { keepSlot: true })
  expect(gone.links).toBeUndefined(); expect(JSON.stringify(gone)).not.toContain('n9')
  // The blank takes a new plot where the old one was.
  const refilled = addPanel(out, 'd', { into: out.root.id, at: 1 }).recipe
  expect(kinds(refilled)).toEqual(['panel', 'panel', 'panel']); expect(refilled.root.children[1]).toMatchObject({ source: 'd' })
  // Without keepSlot a flowing grid still reflows.
  expect(ids(removePanel(flowing, 'p3'))).toEqual(['p2', 'p4'])
})

it('movePanel puts a plot into an empty cell and leaves a blank behind (editor usability, Task 10)', () => {
  // A four-area design holding [p2, p3]: moving p2 to the vacant slot 3 pads blanks and swaps it in.
  const design = deepFreeze({ ...recipeOf(tDesign('AB\nCD', 'p2', 'p3')), links: [{ id: 'l9', members: [m('p2'), m('p3')] }], nextId: 10 })
  const withTitle = deepFreeze(updatePanel(design, 'p2', p => ({ ...p, title: 'Kept', notes: [note('n8')] })))
  const moved = movePanel(withTitle, 'p2', { into: withTitle.root.id, at: 3 })
  expect(kinds(moved)).toEqual(['spacer', 'panel', 'spacer', 'panel'])
  expect(moved.root.children[3]).toMatchObject({ id: 'p2', title: 'Kept', notes: [{ id: 'n8' }] })
  expect(moved.links).toEqual(design.links) // the link stays intact
  // Onto an existing blank: a swap.
  const blank = deepFreeze(recipeOf(tRow('p2', 's3', 'p4')))
  expect(movePanel(blank, 'p4', { into: blank.root.id, at: 1 })).toEqual(swapNodes(blank, 'p4', 's3'))
  // Into an empty nested flowing group's only slot, and back out to the ancestor's blank.
  const nested = deepFreeze(recipeOf(tRow('p2', tCol())))
  const group = nested.root.children[1]!.id
  const inside = movePanel(nested, 'p2', { into: group, at: 0 })
  expect(inside.root.children.map(c => c.kind)).toEqual(['spacer', 'composition'])
  expect(inside.root.children[1]).toMatchObject({ children: [{ id: 'p2' }] })
  const out = movePanel(inside, 'p2', { into: inside.root.id, at: 0 })
  expect(out.root.children[0]).toMatchObject({ id: 'p2' }); expect(out.root.children[1]).toMatchObject({ children: [{ kind: 'spacer' }] })
  // Refusals, with the input untouched.
  expect(() => movePanel(withTitle, 'p9', { into: withTitle.root.id, at: 3 })).toThrow(expect.objectContaining({ code: 'unknown-id' }))
  expect(() => movePanel(withTitle, 'p2', { into: withTitle.root.id, at: 1 })).toThrow(expect.objectContaining({ code: 'slot-occupied' }))
  for (const at of [-1, 1.5, 4]) expect(() => movePanel(withTitle, 'p2', { into: withTitle.root.id, at }), String(at)).toThrow(expect.objectContaining({ code: 'bad-value' }))
  expect(() => movePanel(blank, 's3', { into: blank.root.id, at: 0 })).toThrow(expect.objectContaining({ code: 'bad-value' }))
  expect(() => movePanel(blank, 'p2', { into: blank.root.id, at: 3 }), 'no invisible padding in a flowing group').toThrow(expect.objectContaining({ code: 'bad-value' }))
  // A blank past a design's areas is not drawn: a plot moved there would vanish (maintainer review, 2026-11-27).
  const dropped = deepFreeze(recipeOf(tDesign('AB', 'p2', 'p3', 's4')))
  expect(() => movePanel(dropped, 'p2', { into: dropped.root.id, at: 2 }), 'past the areas').toThrow(expect.objectContaining({ code: 'bad-value', message: '"g1" has 2 slots; there is no slot 2' }))
  const fixed = deepFreeze(recipeOf(tRow('p2', 'p3', 's4')))
  const grid = deepFreeze({ ...fixed, root: { ...fixed.root, layout: { nrow: 1, ncol: 2 } } })
  expect(() => movePanel(grid, 'p2', { into: grid.root.id, at: 2 }), 'past a fixed grid').toThrow(expect.objectContaining({ code: 'bad-value' }))
  expect(withTitle.nextId).toBe(10)
})

it('never reuses an id after a removal', () => {
  const r = removePanel(createRecipe(['a', 'b', 'c']), 'p4')
  expect(addPanel(r, 'd').id).toBe('p5')
})

it('replaces a source, keeping panel-level edits and clearing per-source ones', () => {
  const p: RecipePanel = { kind: 'panel', id: 'p2', source: 'a', title: 'T', axisStyle: { x: { gridcolor: 'red' } }, notes: [note('n3')],
    axes: { y: { title: 'Y' } }, annotations: { 'name:k': { text: 'x' } }, traces: { 'uid:u': { visible: 'legendonly' } } }
  const linked = deepFreeze({ ...recipeOf(tRow(p, 'p4')), links: [{ id: 'l5', members: [m('p2'), m('p4')] }], nextId: 6 })
  const replaced = replaceSource(linked, 'p2', 'b')
  expect(findPanel(replaced, 'p2')).toEqual({ kind: 'panel', id: 'p2', source: 'b', title: 'T', axisStyle: { x: { gridcolor: 'red' } }, notes: [note('n3')] })
  expect(replaced.links).toBeUndefined()
  const same = recipeOf(tRow(p)); expect(replaceSource(same, 'p2', 'a')).toBe(same)
})

it('sets or clears one composition\'s track sizes', () => {
  expect(setTrackSizes(createRecipe(['a', 'b']), 'g1', { widths: [2, 1] }).root.layout).toEqual({ widths: [2, 1] })
  expect(setTrackSizes(createRecipe(['a', 'b'], { widths: [2, 1], heights: [1] }), 'g1', { widths: null }).root.layout).toEqual({ heights: [1] })
  expect(() => setTrackSizes(createRecipe(['a']), 'g1', { widths: [0] })).toThrow(expect.objectContaining({ code: 'bad-value' }))
  expect(() => setTrackSizes(createRecipe(['a']), 'p2', { widths: [1] })).toThrow(expect.objectContaining({ code: 'bad-value' }))
})

it('sets and clears mergeLegends on a composition (K4)', () => {
  const r = deepFreeze(createRecipe(['a', 'b'], { guides: 'collect' }))
  const apart = setMergeLegends(r, 'g1', false)
  expect(apart.root.layout).toEqual({ guides: 'collect', mergeLegends: false })
  expect(setMergeLegends(apart, 'g1', undefined).root.layout).toEqual({ guides: 'collect' })
  expect(setMergeLegends(apart, 'g1', true).root.layout).toEqual({ guides: 'collect' })
  expect(() => setMergeLegends(r, 'p2', false)).toThrow(expect.objectContaining({ code: 'bad-value' }))
  expect(() => setMergeLegends(r, 'g9', false)).toThrow(expect.objectContaining({ code: 'unknown-id' }))
})

it('setAxisCollection replaces only the two options (axis collection, Task 1)', () => {
  const r = deepFreeze(createRecipe(['a', 'b'], { ncol: 2, guides: 'collect' }))
  const on = setAxisCollection(r, 'g1', 'collect')
  expect(on.root.layout).toEqual({ ncol: 2, guides: 'collect', axes: 'collect' })
  expect(setAxisCollection(on, 'g1', 'collect', 'keep').root.layout).toEqual({ ncol: 2, guides: 'collect', axes: 'collect', axisTitles: 'keep' })
  expect(setAxisCollection(on, 'g1', undefined, 'collect').root.layout).toEqual({ ncol: 2, guides: 'collect', axisTitles: 'collect' })
  expect(setAxisCollection(on, 'g1', undefined, undefined).root.layout).toEqual({ ncol: 2, guides: 'collect' })
  expect(() => setAxisCollection(r, 'p2', 'collect')).toThrow(expect.objectContaining({ code: 'bad-value' }))
  expect(() => setAxisCollection(r, 'g9', 'collect')).toThrow(expect.objectContaining({ code: 'unknown-id' }))
  expect(() => setAxisCollection(r, 'g1', 'both' as never)).toThrow(expect.objectContaining({ code: 'bad-value' }))
  expect(() => setAxisCollection(r, 'g1', 'keep', 'every' as never)).toThrow(expect.objectContaining({ code: 'bad-value' }))
})

it('an old recipe without the new keys parses unchanged', () => {
  const r = recipeOf(tRow('p2', tCol('p3', 's4')))
  expect(parseRecipe(JSON.parse(JSON.stringify(r)))).toEqual(r)
  expect(parseRecipe(setAxisCollection(r, 'g1', 'collect_y', 'collect'))).toBeTruthy()
})

it('M1 fix: fills a spacer slot of a flowing group instead of inserting beside it', () => {
  const r = deepFreeze(recipeOf(tRow('p2', 's3', 'p4')))
  expect(ids(addPanel(r, 'b', { into: 'g1', at: 1 }).recipe)).toEqual(['p2', 'p5', 'p4'])
  expect(ids(addPanel(r, 'b', { into: 'g1', at: 2 }).recipe)).toEqual(['p2', 's3', 'p5', 'p4'])
})

it('M1 fix: reports a bad design inside an operation as a RecipeError, not a ComposeError', () => {
  const ragged = { ...createRecipe([]), root: { kind: 'composition' as const, id: 'g1', layout: { design: 'AB\nC' }, children: [] } }
  expect(() => addPanel(ragged, 'a')).toThrow(expect.objectContaining({ name: 'RecipeError', code: 'bad-value' }))
})

it('finds, updates and lists nodes without touching the input', () => {
  const r = deepFreeze(recipeOf(tRow('p2', tCol('p3', 's4'))))
  expect(findNode(r, 's4')).toMatchObject({ node: { id: 's4' }, parent: { id: 'g5' }, index: 1, path: [1, 1] })
  expect(findNode(r, 'g1')).toMatchObject({ parent: null, path: [] })
  expect(findNode(r, 'p9')).toBeUndefined()
  expect(() => findPanel(r, 's4')).toThrow(expect.objectContaining({ code: 'unknown-id' }))
  const updated = updatePanel(r, 'p3', p => ({ ...p, title: 'Three' }))
  expect(findPanel(updated, 'p3').title).toBe('Three')
  expect(updated.root.children[0]).toBe(r.root.children[0])
  expect(allPanels(r).map(p => p.id)).toEqual(['p2', 'p3'])
})

it('M6 fix: counts a grid fixed by width and height weights as full, as placement does', () => {
  const grid = setTrackSizes(setTrackSizes(createRecipe(['a', 'b', 'c']), 'g1', { widths: [1, 1] }), 'g1', { heights: [1, 1] })
  const four = addPanel(grid, 'd').recipe
  expect(allPanels(four)).toHaveLength(4)
  expect(() => addPanel(four, 'e')).toThrow(expect.objectContaining({ code: 'grid-full' }))
})

it('only fills spacers inside declared design areas', () => {
  const r = deepFreeze(recipeOf(tDesign('A', 'p2', 's3')))
  expect(() => addPanel(r, 'b')).toThrow(expect.objectContaining({ code: 'grid-full' }))
})

// ---- Layout picker, Task 3 (Review Focus 4): the other layout edits keep `layout.free` with the group.
it('keeps layout.free through the edits that change weights, swap, remove, add and move', () => {
  const centred = deepFreeze(recipeOf({ ...tDesign('AABB\n#CC#', 'p2', 'p3', 'p4'), layout: { design: 'AABB\n#CC#', free: [2] } }))
  const free = (r: { root: { layout: { free?: number[] } } }) => r.root.layout.free
  expect(free(setTrackSizes(centred, 'g1', { widths: [1, 2, 2, 1] }))).toEqual([2])
  expect(free(swapNodes(centred, 'p2', 'p4'))).toEqual([2])
  const removed = removePanel(centred, 'p4')
  expect(free(removed)).toEqual([2])
  const blank = removed.root.children[2]!
  expect(blank.kind).toBe('spacer')
  expect(free(addPanel(removed, 'b', { into: 'g1', at: 2 }).recipe)).toEqual([2])
  expect(free(movePanel(removed, 'p2', { into: 'g1', at: 2 }))).toEqual([2])
  // Equal sizes changes weights of non-spanning holders and keeps the field.
  const grid = deepFreeze(recipeOf({ ...tDesign('AB\nCD', 'p2', 'p3', 'p4'), layout: { design: 'AB\nCD', free: [2], widths: [2, 1] } }))
  const evened = equalSizes(grid, { panels: ['p2', 'p3'], dimension: 'width' }).recipe
  expect(evened.root.layout).toEqual({ design: 'AB\nCD', free: [2], widths: [2, 2] })
  // A/B of the centred design each span two columns: the pure width command refuses them, as it always has.
  expect(() => equalSizes(centred, { panels: ['p2', 'p3'], dimension: 'width' })).toThrow(expect.objectContaining({ code: 'spans-tracks' }))
})
