// Layout picker, Tasks 7–9: recognising, applying and cleaning up after a group's layout (spec §1, §3).
import { describe, expect, it } from 'vitest'
import { currentChoice, sameArrangement } from '../../src/recipe/arrange'
import type { LayoutChoice } from '../../src/recipe/layouts'
import type { RecipeNode } from '../../src/recipe/types'
import type { LayoutSpec } from '../../src/types'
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
    const started = performance.now()
    expect(currentChoice(r, 'g1')).toBeUndefined()
    expect(performance.now() - started).toBeLessThan(200)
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
