// Layout picker, Tasks 7–9: recognising, applying and cleaning up after a group's layout (spec §1, §3).
import { describe, expect, it } from 'vitest'
import { arrangeGroup, currentChoice, sameArrangement, withoutGuides } from '../../src/recipe/arrange'
import { allPanels, findPanel } from '../../src/recipe/tree'
import { parseRecipe } from '../../src/recipe/parse'
import { layoutFor, type LayoutChoice } from '../../src/recipe/layouts'
import type { Recipe, RecipeComposition, RecipeNode, RecipePanel } from '../../src/recipe/types'
import type { LayoutSpec } from '../../src/types'
import { deepFreeze } from '../helpers'
import { recipeOf } from './fixtures'

/** A recipe whose root has `layout` over `items` ('p…' panels, 's…' spacers, nested `{ tree }` groups). */
const root = (layout: LayoutSpec, ...items: unknown[]) => recipeOf({ tree: true, layout, items } as never)
const grid = (columns: number, lastRow = 'left', proportion = 'equal'): LayoutChoice => ({ kind: 'grid', columns, lastRow, proportion } as LayoutChoice)
const three = ['p2', 'p3', 'p4']

describe('currentChoice', () => {
  it.each([
    ['the default flow of three', {}, three, grid(3)],
    ['one row of three', { nrow: 1 }, three, grid(3)],
    ['a flowing two columns, with no trailing slot', { ncol: 2 }, three, undefined],
    ['a fixed 2 × 2 with its trailing slot', { nrow: 2, ncol: 2 }, three, grid(2)],
    ['weights implying three columns', { widths: [4, 2, 2] }, three, grid(3, 'left', '2:1')],
    ['scaled weights near overflow', { widths: [1e308, 5e307, 5e307] }, three, grid(3, 'left', '2:1')],
    ['recycled weights 2, 1, 2', { ncol: 3, widths: [2, 1] }, three, undefined],
    ['a full row without isolation', { design: 'AB\nCC' }, three, undefined],
    ['a full row labelled with digits', { design: '12\n33', free: [2] }, three, grid(2, 'full')],
    ['a spacer standing for the vacancy', { design: 'AB\nCD' }, [...three, 's5'], grid(2)],
    ['an interior blank', {}, ['p2', 's3', 'p4'], undefined],
    ['a design that drops a plot', { design: 'AB' }, three, undefined],
    ['one row filled by column', { nrow: 1, byrow: false }, three, grid(3)],
    ['one column filled by column', { ncol: 1, byrow: false }, three, grid(1)],
    ['a 2 × 2 filled by column', { ncol: 2, byrow: false }, ['p2', 'p3', 'p4', 'p5'], undefined],
    ['overlapping areas', { design: [{ t: 1, l: 1, b: 1, r: 1 }, { t: 1, l: 1, b: 1, r: 1 }] }, ['p2', 'p3'], undefined],
    ['a full row of three under three', { design: 'ABC\nDDD', free: [3] }, ['p2', 'p3', 'p4', 'p5'], grid(3, 'full')],
    ['a plot and an empty group', {}, ['p2', { tree: true, layout: {}, items: [] }], grid(2)],
  ])('recognises %s', (_label, layout, items, expected) => {
    const r = root(layout as LayoutSpec, ...items)
    expect(currentChoice(r, 'g1')).toEqual(expected)
  })
  it('prefers a valid alias the host names, and ignores a stale or invalid one', () => {
    const r = root({ design: 'ABC\nDDD', free: [3] }, 'p2', 'p3', 'p4', 'p5')
    expect(currentChoice(r, 'g1', { kind: 'featured', side: 'bottom' })).toEqual({ kind: 'featured', side: 'bottom', proportion: 'equal' })
    expect(currentChoice(r, 'g1', { kind: 'featured', side: 'top' })).toEqual(grid(3, 'full'))
    expect(currentChoice(r, 'g1', { kind: 'grid', columns: 9 })).toEqual(grid(3, 'full'))
    expect(currentChoice(r, 'g1', null as never)).toEqual(grid(3, 'full'))
  })
  it('has no choice for no cells, more than 26, a panel id or an unknown group', () => {
    expect(currentChoice(root({}), 'g1')).toBeUndefined()
    expect(currentChoice(root({}, 's2', 's3'), 'g1')).toBeUndefined()
    expect(currentChoice(root({}, ...Array.from({ length: 27 }, (_, i) => `p${i + 2}`)), 'g1')).toBeUndefined()
    expect(currentChoice(root({}, ...three), 'p2')).toBeUndefined()
    expect(currentChoice(root({}, ...three), 'g9')).toBeUndefined()
  })
  it('never materialises a huge fixed grid to compare it with a preset', () => {
    const r = root({ nrow: 100_000, ncol: 100_000 }, ...three)
    expect(currentChoice(r, 'g1')).toBeUndefined() // a regression would run out of memory or time out
  })
})

describe('sameArrangement', () => {
  const kids = (...ids: string[]): RecipeNode[] => ids.map(id => (id[0] === 's' ? { kind: 'spacer', id } : { kind: 'panel', id, source: 'a' }))
  it('compares placement, blanks, weights and isolation, not labels or other keys', () => {
    const cells = kids('p2', 'p3', 'p4')
    expect(sameArrangement({ layout: { design: 'AB\nCC', free: [2] }, children: cells }, { layout: { design: 'xy\nzz', free: [2], guides: 'collect' }, children: cells })).toBe(true)
    expect(sameArrangement({ layout: { design: 'AB\nCC', free: [2] }, children: cells }, { layout: { design: 'AB\nCC' }, children: cells })).toBe(false)
    expect(sameArrangement({ layout: { design: 'AB\nCC', widths: [2, 1] }, children: cells }, { layout: { design: 'AB\nCC', widths: [4, 2] }, children: cells })).toBe(true)
    expect(sameArrangement({ layout: { design: 'AB\nCD' }, children: cells }, { layout: { design: 'AB\nCD' }, children: kids('p2', 'p3', 'p4', 's5') })).toBe(true)
    expect(sameArrangement({ layout: { design: 'AB\nCD' }, children: cells }, { layout: { design: 'AB\nC#' }, children: cells })).toBe(false)
    expect(sameArrangement({ layout: {}, children: cells }, { layout: {}, children: kids('p3', 'p2', 'p4') })).toBe(false)
  })
})

describe('arrangeGroup', () => {
  const ids = (r: Recipe) => r.root.children.map(c => c.id)
  it('returns the same recipe for a pick that changes nothing', () => {
    const flowing = deepFreeze(root({}, ...three))
    expect(arrangeGroup(flowing, 'g1', { kind: 'grid', columns: 3 })).toBe(flowing)
    const fixed = deepFreeze(root({ nrow: 2, ncol: 2 }, ...three))
    expect(arrangeGroup(fixed, 'g1', { kind: 'grid', columns: 2, lastRow: 'left' })).toBe(fixed)
    const spaced = deepFreeze(root({ design: 'AB\nCD' }, ...three, 's5'))
    expect(arrangeGroup(spaced, 'g1', { kind: 'grid', columns: 2 })).toBe(spaced)
  })
  it('gives a flowing grid its fillable blank', () => {
    const r = deepFreeze(root({ ncol: 2 }, ...three))
    const out = arrangeGroup(r, 'g1', { kind: 'grid', columns: 2, lastRow: 'left' })
    expect(out.root.layout).toEqual({ design: 'AB\nCD' })
    expect(ids(out)).toEqual(three)
    expect(out.nextId).toBe(r.nextId)
  })
  it('compacts old blanks on a real change and places a dropped child', () => {
    expect(arrangeGroup(root({}, 'p2', 's3', 'p4'), 'g1', { kind: 'grid', columns: 2 })).toMatchObject({ root: { layout: { design: 'AB' }, children: [{ id: 'p2' }, { id: 'p4' }] } })
    const dropped = arrangeGroup(root({ design: 'AB' }, ...three), 'g1', { kind: 'grid', columns: 2 })
    expect(dropped.root.layout).toEqual({ design: 'AB\nCD' })
    expect(ids(dropped)).toEqual(three)
  })
  it('replaces only the placement keys', () => {
    const r = root({ ncol: 2, byrow: false, widths: [2, 1], heights: [1, 3], guides: 'collect', mergeLegends: false, tagLevel: 'new', axes: 'collect', axisTitles: 'keep' }, 'p2', 'p3', 'p4', 'p5')
    expect(arrangeGroup(r, 'g1', { kind: 'grid', columns: 2 }).root.layout).toEqual({ design: 'AB\nCD', guides: 'collect', mergeLegends: false, tagLevel: 'new', axes: 'collect', axisTitles: 'keep' })
    const centred = arrangeGroup(root({ design: 'AB', free: [0] }, 'p2', 'p3', 'p4', 'p5', 'p6'), 'g1', { kind: 'grid', columns: 3, lastRow: 'center' })
    expect(centred.root.layout).toEqual({ design: 'AABBCC\n#DDEE#', free: [3, 4] })
    expect('free' in arrangeGroup(centred, 'g1', { kind: 'grid', columns: 3, lastRow: 'left' }).root.layout).toBe(false)
  })
  it('keeps every panel, its edits and the rest of the recipe', () => {
    const panel: RecipePanel = { kind: 'panel', id: 'p2', source: 'a', title: 'T', titlePosition: { x: 0.5, y: 1 }, notes: [{ id: 'n9', text: 'n', x: 0.5, y: 0.5 }], axes: { x: { title: 'X' } }, annotations: { 'name:k': { text: 'k' } } }
    const base = root({}, panel, 'p3', 'p4')
    const r = deepFreeze({ ...base, nextId: 10, annotation: { title: 'Fig' }, pageNotes: [{ id: 'n8', text: 'p', x: 0, y: 0 }], options: { gap: { x: 0.05 } } })
    const out = arrangeGroup(r, 'g1', { kind: 'grid', columns: 1 })
    expect(out.root.children[0]).toBe(panel)
    expect({ ...out, root: undefined }).toEqual({ ...r, root: undefined })
    expect(parseRecipe(JSON.parse(JSON.stringify(out)))).toEqual(out)
  })
  it('rewrites one group and shares everything else', () => {
    const r = deepFreeze(root({ nrow: 1 }, { tree: true, layout: {}, items: ['p2', 'p3', 'p4'] }, { tree: true, layout: { ncol: 1 }, items: ['p5', { tree: true, layout: { ncol: 2 }, items: ['p6', 'p7'] }] }))
    const target = r.root.children[1] as RecipeComposition
    const out = arrangeGroup(r, target.id, { kind: 'grid', columns: 2 })
    expect(out.root.children[0]).toBe(r.root.children[0])
    const after = out.root.children[1] as RecipeComposition
    expect(after.id).toBe(target.id); expect(after.layout).toEqual({ design: 'AB' })
    expect(after.children[1]).toBe(target.children[1]) // the nested group is one cell, untouched
  })
  it('refuses before changing anything', () => {
    const r = deepFreeze(root({}, ...three))
    expect(() => arrangeGroup(r, 'g9', { kind: 'grid', columns: 1 })).toThrow(expect.objectContaining({ code: 'unknown-id' }))
    expect(() => arrangeGroup(r, 'p2', { kind: 'grid', columns: 1 })).toThrow(expect.objectContaining({ code: 'bad-value' }))
    expect(() => arrangeGroup(deepFreeze(root({}, 's2', 's3')), 'g1', { kind: 'grid', columns: 1 })).toThrow(expect.objectContaining({ code: 'need-cells' }))
    expect(() => arrangeGroup(deepFreeze(root({}, ...Array.from({ length: 27 }, (_, i) => `p${i + 2}`))), 'g1', { kind: 'grid', columns: 1 })).toThrow(expect.objectContaining({ code: 'too-many-cells' }))
    expect(() => arrangeGroup(r, 'g1', { kind: 'grid', columns: 2, lastRow: 'center', proportion: '2:1' })).toThrow(expect.objectContaining({ code: 'bad-value' }))
    expect(() => arrangeGroup(r, 'g1', { kind: 'grid', columns: 4 })).toThrow(expect.objectContaining({ code: 'bad-value' }))
  })
})

describe('guide reset', () => {
  const at = { x: 0.9, y: 0.9, xanchor: 'left', yanchor: 'top' } as const
  const guided = (id: string): RecipePanel => ({ kind: 'panel', id, source: 'a', legend: at, colorbars: { 'trace:0': at } })
  const kept = (r: Recipe) => allPanels(r).filter(p => p.legend !== undefined || p.colorbars !== undefined).map(p => p.id)
  it('clears only the guides of slots that moved', () => {
    const r = deepFreeze(root({ design: 'AB\nCD' }, guided('p2'), guided('p3'), guided('p4')))
    const out = arrangeGroup(r, 'g1', { kind: 'grid', columns: 2, lastRow: 'right' })
    expect(out.root.layout).toEqual({ design: 'AB\n#C' })
    expect(kept(out)).toEqual(['p2', 'p3'])
    expect(findPanel(out, 'p4')).toEqual({ kind: 'panel', id: 'p4', source: 'a' })
    expect(findPanel(out, 'p2')).toBe(r.root.children[0])
  })
  it('clears the guides of a slot whose isolation changed', () => {
    const out = arrangeGroup(deepFreeze(root({ design: 'AB\nCC' }, guided('p2'), guided('p3'), guided('p4'))), 'g1', { kind: 'grid', columns: 2, lastRow: 'full' })
    expect(out.root.layout).toEqual({ design: 'AB\nCC', free: [2] })
    expect(kept(out)).toEqual(['p2', 'p3'])
  })
  it('clears every guide when every slot moves, and none for a repeat pick', () => {
    const r = deepFreeze(root({}, guided('p2'), guided('p3'), guided('p4')))
    expect(kept(arrangeGroup(r, 'g1', { kind: 'grid', columns: 1 }))).toEqual([])
    expect(arrangeGroup(r, 'g1', { kind: 'grid', columns: 3 })).toBe(r)
  })
  it("clears a moved nested group's subtree, keeping the target group's own legend", () => {
    const base = root({}, guided('p2'), { tree: true, layout: { guides: 'collect' }, items: [guided('p3'), guided('p4')] })
    const r: Recipe = { ...base, root: { ...base.root, legend: at, children: [base.root.children[0]!, { ...(base.root.children[1] as RecipeComposition), legend: at }] } }
    const out = arrangeGroup(deepFreeze(r), 'g1', { kind: 'grid', columns: 1 })
    expect(out.root.legend).toEqual(at)
    const nested = out.root.children[1] as RecipeComposition
    expect(nested.legend).toBeUndefined()
    expect(nested.children.map(c => (c as RecipePanel).colorbars)).toEqual([undefined, undefined])
    expect(nested.layout).toEqual({ guides: 'collect' })
  })
  it('clears the guides of a child the old design dropped', () => {
    const out = arrangeGroup(deepFreeze(root({ design: 'AB' }, 'p2', 'p3', guided('p4'))), 'g1', { kind: 'grid', columns: 2 })
    expect(kept(out)).toEqual([])
  })
  it('compares structurally when explicit gaps leave no room, either way', () => {
    const seven = Array.from({ length: 7 }, (_, i) => guided(`p${i + 2}`))
    const crowded = { ...root({}, ...seven), options: { gap: { x: 0.3 } } }
    const full = arrangeGroup(crowded, 'g1', { kind: 'grid', columns: 4, lastRow: 'full' })
    expect(full.root.layout.design).toBe('AAABBBCCCDDD\nEEEEFFFFGGGG')
    expect(kept(full)).toEqual([])
    const back = arrangeGroup({ ...full, root: { ...full.root, children: seven } }, 'g1', { kind: 'grid', columns: 3 })
    expect(back.root.layout).toEqual({ design: 'ABC\nDEF\nGHI' })
    expect(kept(back)).toEqual([])
  })
})

describe('withoutGuides', () => {
  const at = { x: 0.9, y: 0.9, xanchor: 'left', yanchor: 'top' } as const
  it('returns untouched nodes as they are', () => {
    const plain = deepFreeze(root({}, 'p2', 's3', { tree: true, layout: {}, items: ['p4'] }))
    expect(withoutGuides(plain.root)).toBe(plain.root)
    expect(withoutGuides(plain.root.children[1]!)).toBe(plain.root.children[1])
  })
  it('strips a legend or colour bars alone', () => {
    const legend: RecipePanel = deepFreeze({ kind: 'panel', id: 'p2', source: 'a', title: 'T', legend: at })
    const bars: RecipePanel = deepFreeze({ kind: 'panel', id: 'p3', source: 'a', colorbars: { 'trace:0': at } })
    expect(withoutGuides(legend)).toEqual({ kind: 'panel', id: 'p2', source: 'a', title: 'T' })
    expect(withoutGuides(bars)).toEqual({ kind: 'panel', id: 'p3', source: 'a' })
  })
  it('rebuilds only the path to a guided panel', () => {
    const guided: RecipePanel = { kind: 'panel', id: 'p4', source: 'a', legend: at }
    const r = deepFreeze(root({}, 'p2', { tree: true, layout: {}, items: ['p3', guided] }))
    const out = withoutGuides(r.root) as RecipeComposition
    expect(out).not.toBe(r.root)
    expect(out.children[0]).toBe(r.root.children[0])
    const inner = out.children[1] as RecipeComposition
    expect(inner.children[0]).toBe((r.root.children[1] as RecipeComposition).children[0])
    expect(inner.children[1]).toEqual({ kind: 'panel', id: 'p4', source: 'a' })
  })
})

// ---- M3 gate: the cases the reviews found uncovered.
describe('arrangement edge cases', () => {
  const at = { x: 0.9, y: 0.9, xanchor: 'left', yanchor: 'top' } as const
  const guided = (id: string): RecipePanel => ({ kind: 'panel', id, source: 'a', legend: at })
  const kept = (r: Recipe) => allPanels(r).filter(p => p.legend !== undefined).map(p => p.id)
  it('keeps the guides of cells whose structure is unchanged when gaps leave no room on both sides', () => {
    const seven = Array.from({ length: 7 }, (_, i) => guided(`p${i + 2}`))
    const r = deepFreeze({ ...root({ design: 'AAABBBCCCDDD\nEEEEFFFFGGGG' }, ...seven), options: { gap: { x: 0.3 } } })
    const out = arrangeGroup(r, 'g1', { kind: 'grid', columns: 4, lastRow: 'full' })
    expect(out.root.layout).toEqual({ design: 'AAABBBCCCDDD\nEEEEFFFFGGGG', free: [4, 5, 6] })
    expect(kept(out)).toEqual(['p2', 'p3', 'p4', 'p5'])
  })
  it('keeps the guides of an unmoved nested group', () => {
    const inner = { tree: true, layout: {}, items: [guided('p3')] }
    const r = deepFreeze(root({ design: 'AB\nCD' }, guided('p2'), inner, 'p4'))
    const out = arrangeGroup(r, 'g1', { kind: 'grid', columns: 2, lastRow: 'right' })
    expect(out.root.children[1]).toBe(r.root.children[1])
    expect(kept(out)).toEqual(['p2', 'p3'])
  })
  it('repairs an old layout compose cannot draw, clearing its guides', () => {
    const r = deepFreeze(root({ nrow: 1, ncol: 2 }, guided('p2'), guided('p3'), guided('p4')))
    const out = arrangeGroup(r, 'g1', { kind: 'grid', columns: 3 })
    expect(out.root.layout).toEqual({ design: 'ABC' })
    expect(kept(out)).toEqual([])
  })
  it('treats a trailing spacer in a flow, and an undrawn spacer past a design, as the blanks they are', () => {
    const kids = (...ids: string[]): RecipeNode[] => ids.map(id => (id[0] === 's' ? { kind: 'spacer', id } : { kind: 'panel', id, source: 'a' }))
    expect(sameArrangement({ layout: {}, children: kids('p2', 'p3', 'p4', 's5') }, { layout: { design: 'AB\nCD' }, children: kids('p2', 'p3', 'p4') })).toBe(true)
    expect(sameArrangement({ layout: { design: 'AB\nCD' }, children: kids('p2', 'p3', 'p4', 's5', 's6') }, { layout: { design: 'AB\nCD' }, children: kids('p2', 'p3', 'p4') })).toBe(true)
    expect(currentChoice(root({}, ...three, 's5'), 'g1')).toEqual(grid(2))
  })
  it('normalises a preferred last row that the grid fills completely', () => {
    expect(currentChoice(root({}, 'p2', 'p3', 'p4', 'p5'), 'g1', { kind: 'grid', columns: 2, lastRow: 'center' })).toEqual(grid(2))
  })
})

// ---- Final review: the preferred family survives a change of its own ratio (spec §2).
describe('preferred family', () => {
  it('keeps the preferred family at another ratio before falling back to catalogue order', () => {
    // Three plots, AB / CC isolated: Full and Featured bottom draw the same picture at equal weights.
    const r = root({ design: 'AB\nCC', free: [2] }, 'p2', 'p3', 'p4')
    expect(currentChoice(r, 'g1', { kind: 'featured', side: 'bottom', proportion: '2:1' })).toEqual({ kind: 'featured', side: 'bottom', proportion: 'equal' })
    expect(currentChoice(r, 'g1', { kind: 'grid', columns: 2, lastRow: 'full', proportion: '1:2' })).toEqual(grid(2, 'full'))
    expect(currentChoice(r, 'g1', { kind: 'featured', side: 'top', proportion: '2:1' }), 'a family that no longer describes it').toEqual(grid(2, 'full'))
    expect(currentChoice(r, 'g1', { kind: 'featured', side: 'nowhere' } as never)).toEqual(grid(2, 'full'))
  })
})

// ---- Maintainer review: a preference only resolves an alias among the catalogue's shapes (spec §3: custom otherwise).
it('reads a programmatic shape outside the catalogue as custom, whatever the host prefers', () => {
  const { slots: _s, choice: _c, ...layout } = layoutFor({ kind: 'grid', columns: 5 }, 7)
  const r = root(layout, 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8')
  expect(currentChoice(r, 'g1')).toBeUndefined()
  expect(currentChoice(r, 'g1', { kind: 'grid', columns: 5 })).toBeUndefined()
  expect(currentChoice(r, 'g1', { kind: 'grid', columns: 5, lastRow: 'right' })).toBeUndefined()
  // In the catalogue, a preferred alias still wins.
  const full = root({ design: 'AB\nCC', free: [2] }, 'p2', 'p3', 'p4')
  expect(currentChoice(full, 'g1', { kind: 'featured', side: 'bottom' })).toEqual({ kind: 'featured', side: 'bottom', proportion: 'equal' })
})
