import { expect, it } from 'vitest'
import { createRecipe } from '../../src/recipe/create'
import { allocateId, idNumber, isAxisId } from '../../src/recipe/ids'
import { parseRecipe } from '../../src/recipe/parse'

it('accepts createRecipe output before and after a JSON round trip', () => {
  const r = createRecipe(['a', 'b'])
  expect(parseRecipe(r)).toBe(r)
  expect(parseRecipe(JSON.parse(JSON.stringify(r)))).toEqual(r)
})

it.each([
  ['format', { format: 'x' }, 'bad-format', 'format'],
  ['version', { version: 2 }, 'unknown-version', 'version'],
  ['counter', { nextId: 2 }, 'bad-value', 'nextId'],
  ['children', { root: { kind: 'composition', id: 'g1', layout: {}, children: 'x' } }, 'bad-node', 'root.children'],
  ['unknown key', { root: { kind: 'composition', id: 'g1', layout: {}, children: [{ kind: 'panel', id: 'p2', source: 'a', colour: 1 }] } }, 'bad-value', 'root.children[0].colour'],
  ['id pattern', { root: { kind: 'composition', id: 'g1', layout: {}, children: [{ kind: 'panel', id: 'x2', source: 'a' }] } }, 'bad-value', 'root.children[0].id'],
  ['range', { root: { kind: 'composition', id: 'g1', layout: {}, children: [{ kind: 'panel', id: 'p2', source: 'a', axes: { y: { range: [1] } } }] } }, 'bad-value', 'root.children[0].axes.y.range'],
  ['style key', { root: { kind: 'composition', id: 'g1', layout: {}, children: [{ kind: 'panel', id: 'p2', source: 'a', axes: { x: { style: { colour: 'red' } } } }] } }, 'bad-value', 'root.children[0].axes.x.style.colour'],
  ['axis key', { root: { kind: 'composition', id: 'g1', layout: {}, children: [{ kind: 'panel', id: 'p2', source: 'a', axes: { z: {} } }] } }, 'bad-value', 'root.children[0].axes.z'],
  ['mergeLegends', { root: { kind: 'composition', id: 'g1', layout: { mergeLegends: 'no' }, children: [] } }, 'bad-value', 'root.layout.mergeLegends'],
  ['axes value', { root: { kind: 'composition', id: 'g1', layout: { axes: 'all' }, children: [] } }, 'bad-value', 'root.layout.axes'],
  ['axisTitles value', { root: { kind: 'composition', id: 'g1', layout: { axisTitles: true }, children: [] } }, 'bad-value', 'root.layout.axisTitles'],
  ['duplicate', { nextId: 9, pageNotes: [{ id: 'n7', text: 't', x: 0, y: 0 }, { id: 'n7', text: 'u', x: 1, y: 1 }] }, 'duplicate-id', 'pageNotes[1].id'],
])('rejects a bad %s', (_, patch, code, path) => {
  expect(() => parseRecipe({ ...createRecipe(['a']), ...patch })).toThrow(expect.objectContaining({ code, path }))
})

const comp = (layout: object, children: object[] = []) => ({ root: { kind: 'composition', id: 'g1', layout, children } })
it.each([
  ['ragged design', comp({ design: 'AB\nC' }), 'root.layout.design'],
  ['non-rectangular design', comp({ design: 'AB\nBA' }), 'root.layout.design'],
  ['inverted area', comp({ design: [{ t: 2, l: 1, b: 1, r: 1 }] }), 'root.layout.design[0]'],
  ['grid too small for its children', { ...comp({ nrow: 1, ncol: 1 }, [{ kind: 'panel', id: 'p2', source: 'a' }, { kind: 'panel', id: 'p3', source: 'a' }]), nextId: 4 }, 'root.layout'],
  ['grid fixed by weights too small for its children (M6 fix)', { ...comp({ widths: [1, 1], heights: [1] , nrow: 1 }, [2, 3, 4].map(n => ({ kind: 'panel', id: `p${n}`, source: 'a' }))), nextId: 5 }, 'root.layout'],
  ['grid fixed by width and height weights too small (M6 fix)', { ...comp({ widths: [1, 1], heights: [1, 1] }, [2, 3, 4, 5, 6].map(n => ({ kind: 'panel', id: `p${n}`, source: 'a' }))), nextId: 7 }, 'root.layout'],
  ['negative margin', { options: { margin: { t: -5 } } }, 'options.margin.t'],
  ['pixel-sized gap', { options: { gap: { y: 20 } } }, 'options.gap.y'],
  ['gap consumes whole axis', { options: { gap: { x: 1 } } }, 'options.gap.x'],
  ['negative gap', { options: { gap: { x: -0.1 } } }, 'options.gap.x'],
  ['zero width', { options: { width: 0 } }, 'options.width'],
])('M1 fix: rejects a hand-edited %s at its path, before compose can fail without one', (_, patch, path) => {
  expect(() => parseRecipe({ ...createRecipe(['a']), ...patch })).toThrow(expect.objectContaining({ code: 'bad-value', path }))
})

it.each([
  [null, 'bad-format', ''], [7, 'bad-format', ''],
  [{ format: 'js-patchwork.recipe' }, 'unknown-version', 'version'],
  [{ ...createRecipe(['a']), root: null }, 'bad-node', 'root'],
  [{ ...createRecipe(['a']), links: [{ id: 'l9' }] }, 'bad-value', 'links[0].members'],
])('reports the failing field in malformed input %#', (json, code, path) => {
  expect(() => parseRecipe(json)).toThrow(expect.objectContaining({ name: 'RecipeError', code, path }))
})

it('validates membership across saved links before resolving sources', () => {
  const m = (panel: string, axis = 'x') => ({ panel, axis, revision: 'r', facts: { type: 'linear' } })
  const r = createRecipe(['a', 'b', 'c'])
  const group = (id: string, ...members: ReturnType<typeof m>[]) => ({ id, members })
  for (const [links, code, path] of [
    [[group('l5', m('p2'), m('p3')), group('l6', m('p3'), m('p4'))], 'bad-value', 'links[1].members[0].axis'],
    [[group('l5', m('p2'), m('p2'))], 'bad-value', 'links[0].members[1].axis'],
    [[group('l5', m('p2'), m('p3', 'x1'))], 'bad-value', 'links[0].members[1].axis'],
    [[group('l5', m('p2'), m('g1'))], 'unknown-id', 'links[0].members[1].panel'],
    [[group('l5', m('p2'), m('p3', 'y'))], 'bad-value', 'links[0].members[1].axis'],
  ] as const) expect(() => parseRecipe({ ...r, nextId: 7, links })).toThrow(expect.objectContaining({ code, path }))
  expect(parseRecipe({ ...r, nextId: 7, links: [group('l5', m('p2'), m('p3', 'x2'))] }).links).toHaveLength(1)
})

it('accepts every optional field of a full recipe', () => {
  const full = {
    format: 'js-patchwork.recipe', version: 1, nextId: 9,
    annotation: { title: 'T', subtitle: 'S', caption: 'C', tagLevels: ['A', ['i', 'ii']], tagPrefix: '(', tagSuffix: ')', tagSep: '.' },
    pageNotes: [{ id: 'n7', text: 'page', x: 0.5, y: 0.9, xanchor: 'left', font: { size: 12 }, borderwidth: 1 }],
    sliceVisibility: { Control: false },
    options: { gap: { x: 0.1 }, margin: { t: 20 }, width: 960, height: 640 },
    links: [{ id: 'l8', members: [
      { panel: 'p2', axis: 'x', revision: 'a', facts: { type: 'category', categories: ['lo', 'hi'], title: 'Dose' } },
      { panel: 'p4', axis: 'x', revision: 'c', facts: { type: 'category', categories: ['lo', 'hi'] } },
    ] }],
    root: { kind: 'composition', id: 'g1', layout: { design: 'AB\nCC', widths: [1, 2], guides: 'collect', mergeLegends: false }, children: [
      { kind: 'panel', id: 'p2', source: 'a', title: null, titleFont: { size: 16 },
        axisStyle: { y: { gridcolor: 'red', showgrid: null } },
        axes: { x: { title: 'Dose (mg)', range: ['lo', 'hi'], rangeFacts: { type: 'category', categories: ['lo', 'hi'] }, style: { tickfont: { size: 9 } } }, y2: { range: 'auto' } },
        annotations: { 'name:k': { text: 'p<0.05', x: 2, y: 'lo', ax: 0, ay: -20 } },
        traces: { 'uid:u-t1': { visible: 'legendonly' } }, shapes: { 'index:["a",0]': { visible: true } },
        notes: [{ id: 'n6', text: 'note', x: 0.2, y: 1.1 }] },
      { kind: 'spacer', id: 's3' },
      { kind: 'composition', id: 'g5', layout: { ncol: 1 }, children: [{ kind: 'panel', id: 'p4', source: 'c' }] },
    ] },
  }
  expect(parseRecipe(full)).toBe(full)
})

it('allocates ids from the counter and recognises canonical axis ids', () => {
  const r = createRecipe(['a'])
  const { id, recipe } = allocateId(r, 'n')
  expect([id, recipe.nextId, r.nextId]).toEqual(['n3', 4, 3])
  expect([idNumber('p12'), idNumber('p0'), idNumber('x2'), idNumber('p012')]).toEqual([12, undefined, undefined, undefined])
  expect(['x', 'y', 'x2', 'y12', 'x10'].every(isAxisId)).toBe(true)
  expect(['x1', 'x02', 'xaxis', 'z', 'x0', ''].some(isAxisId)).toBe(false)
})

// ---- Layout picker, Task 3: `layout.free` on a design (spec §7).
it('accepts layout.free on a design, an empty list and an isolated vacancy', () => {
  const panels = [2, 3, 4].map(n => ({ kind: 'panel', id: `p${n}`, source: 'a' }))
  for (const layout of [{ design: 'AABB\n#CC#', free: [2] }, { design: 'AB\nCD', free: [3, 0] }, { design: 'AB', free: [] }, { design: [{ t: 1, l: 1, b: 1, r: 1 }, { t: 1, l: 2, b: 1, r: 2 }], free: [1] }]) {
    const r = { ...createRecipe(['a']), ...comp(layout, panels), nextId: 5 }
    expect(parseRecipe(r)).toBe(r)
  }
})
it.each([
  ['free without a design', comp({ free: [0] }), 'root.layout.free', 'free needs a design'],
  ['a slot past the design', comp({ design: 'AB', free: [2] }), 'root.layout.free[0]', 'expected a slot index from 0 to 1'],
  ['a repeated slot', comp({ design: 'AB', free: [0, 0] }), 'root.layout.free[1]', 'slot 0 is listed twice'],
  ['a fractional slot', comp({ design: 'AB', free: [0.5] }), 'root.layout.free[0]', 'expected a slot index from 0 to 1'],
  ['a number for the list', comp({ design: 'AB', free: 1 }), 'root.layout.free', 'expected an array of design slot indices'],
  ['an invalid slot on an empty group', comp({ design: 'AB', free: [5] }), 'root.layout.free[0]', 'expected a slot index from 0 to 1'],
])('rejects %s at its path', (_, patch, path, why) => {
  expect(() => parseRecipe({ ...createRecipe(['a']), ...patch })).toThrow(expect.objectContaining({ code: 'bad-value', path, message: `${path}: ${why}` }))
})
