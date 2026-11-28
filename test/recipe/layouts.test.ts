// Layout picker, Task 1: the catalogue, validation and grid designs (spec §2).
import { describe, expect, it } from 'vitest'
import { createRecipe } from '../../src/recipe/create'
import { layoutChoices, layoutFor, type LastRow, type LayoutChoice } from '../../src/recipe/layouts'
import { parseRecipe } from '../../src/recipe/parse'

const code = (c: string) => expect.objectContaining({ code: c })

describe('layoutChoices', () => {
  it('lists grids by columns, one row past four, then featured sides', () => {
    expect(layoutChoices(3)).toEqual([
      { kind: 'grid', columns: 1 }, { kind: 'grid', columns: 2 }, { kind: 'grid', columns: 3 },
      { kind: 'featured', side: 'left' }, { kind: 'featured', side: 'right' }, { kind: 'featured', side: 'top' }, { kind: 'featured', side: 'bottom' }])
    expect(layoutChoices(7).map(f => (f.kind === 'grid' ? f.columns : f.side))).toEqual([1, 2, 3, 4, 7])
    expect(layoutChoices(6).map(f => (f.kind === 'grid' ? f.columns : f.side))).toEqual([1, 2, 3, 4, 6, 'left', 'right', 'top', 'bottom'])
    expect(layoutChoices(4).map(f => (f.kind === 'grid' ? f.columns : f.side))).toEqual([1, 2, 3, 4, 'left', 'right', 'top', 'bottom'])
    expect(layoutChoices(1)).toEqual([{ kind: 'grid', columns: 1 }])
    expect(layoutChoices(2)).toEqual([{ kind: 'grid', columns: 1 }, { kind: 'grid', columns: 2 }])
    for (const n of [0, 27, 2.5, NaN, -1, Infinity]) expect(layoutChoices(n)).toEqual([])
  })
})

describe('grid designs', () => {
  const d = (columns: number, lastRow: LastRow, n: number) => layoutFor({ kind: 'grid', columns, lastRow }, n).design
  it('places a short last row left, centre, right or full', () => {
    expect([d(2, 'left', 3), d(2, 'center', 3), d(2, 'right', 3), d(2, 'full', 3)]).toEqual(['AB\nCD', 'AABB\n#CC#', 'AB\n#C', 'AB\nCC'])
    expect(d(3, 'center', 5)).toBe('AABBCC\n#DDEE#')
    expect(d(3, 'center', 4)).toBe('ABC\n#D#') // even offset: c tracks
    expect(d(4, 'center', 6)).toBe('ABCD\n#EF#')
    expect(d(4, 'center', 5)).toBe('AABBCCDD\n###EE###')
    expect(d(4, 'full', 7)).toBe('AAABBBCCCDDD\nEEEEFFFFGGGG')
    expect(d(3, 'right', 4)).toBe('ABC\n##D')
  })
  it('fills complete rows row by row, one column or one row alike', () => {
    expect(d(3, 'left', 3)).toBe('ABC')
    expect(d(1, 'left', 3)).toBe('A\nB\nC')
    expect(d(2, 'left', 4)).toBe('AB\nCD')
    expect(layoutFor({ kind: 'grid', columns: 1 }, 1).design).toBe('A')
  })
  it('normalises a complete last row to left', () => {
    expect(layoutFor({ kind: 'grid', columns: 2, lastRow: 'center' }, 4)).toMatchObject({ design: 'AB\nCD', choice: { kind: 'grid', columns: 2, lastRow: 'left', proportion: 'equal' } })
    expect(layoutFor({ kind: 'grid', columns: 3 }, 3).choice).toEqual({ kind: 'grid', columns: 3, lastRow: 'left', proportion: 'equal' })
    expect(layoutFor({ kind: 'grid', columns: 2, lastRow: 'right' }, 3).choice).toEqual({ kind: 'grid', columns: 2, lastRow: 'right', proportion: 'equal' })
  })
  it('counts slots, refusing a variant past 26 letters and keeping its family', () => {
    expect(layoutFor({ kind: 'grid', columns: 2, lastRow: 'left' }, 3).slots).toBe(4)
    expect(layoutFor({ kind: 'grid', columns: 2, lastRow: 'center' }, 3).slots).toBe(3)
    expect(() => layoutFor({ kind: 'grid', columns: 4, lastRow: 'left' }, 26)).toThrow(expect.objectContaining({ code: 'too-many-cells', message: expect.stringContaining('28') }))
    expect(layoutFor({ kind: 'grid', columns: 4, lastRow: 'right' }, 26).slots).toBe(26)
    expect(layoutFor({ kind: 'grid', columns: 26 }, 26).design).toBe('ABCDEFGHIJKLMNOPQRSTUVWXYZ')
  })
  it('writes no weights or isolation for equal grids yet', () => {
    const preset = layoutFor({ kind: 'grid', columns: 2, lastRow: 'left' }, 3)
    expect('widths' in preset || 'heights' in preset).toBe(false)
  })
})

describe('presets as layouts', () => {
  it('saves and reopens a preset once its metadata is removed, and refuses the metadata', () => {
    const { slots: _slots, choice: _choice, ...layout } = layoutFor({ kind: 'grid', columns: 2, lastRow: 'left' }, 3)
    const recipe = createRecipe(['a', 'b', 'c'], layout)
    expect(parseRecipe(JSON.parse(JSON.stringify(recipe))).root.layout).toEqual({ design: 'AB\nCD' })
    const withMeta = createRecipe(['a', 'b', 'c'], layoutFor({ kind: 'grid', columns: 2 }, 3) as never)
    expect(() => parseRecipe(JSON.parse(JSON.stringify(withMeta)))).toThrow(/unknown key "slots"/)
  })
  it('is exported from the package entry', async () => {
    const api = await import('../../src/index')
    expect(api.layoutFor).toBe(layoutFor)
    expect(api.layoutChoices).toBe(layoutChoices)
  })
})

describe('refusals', () => {
  it('refuses no cells and more than 26', () => {
    expect(() => layoutFor({ kind: 'grid', columns: 1 }, 0)).toThrow(expect.objectContaining({ code: 'need-cells', message: 'There are no plots to lay out here.' }))
    expect(() => layoutFor({ kind: 'grid', columns: 1 }, 27)).toThrow(expect.objectContaining({ code: 'too-many-cells', message: expect.stringContaining('27') }))
  })
  it.each([-1, 2.5, NaN, Infinity, '3' as unknown as number, null as unknown as number])('refuses the count %s', n => {
    expect(() => layoutFor({ kind: 'grid', columns: 1 }, n)).toThrow(code('bad-value'))
  })
  it.each([
    ['columns 0', { kind: 'grid', columns: 0 }],
    ['fractional columns', { kind: 'grid', columns: 2.5 }],
    ['more columns than cells', { kind: 'grid', columns: 4 }],
    ['NaN columns', { kind: 'grid', columns: NaN }],
    ['string columns', { kind: 'grid', columns: '2' }],
    ['missing columns', { kind: 'grid' }],
    ['an unknown last row', { kind: 'grid', columns: 2, lastRow: 'middle' }],
    ['an unknown proportion', { kind: 'grid', columns: 2, proportion: '3:1' }],
    ['an unknown side', { kind: 'featured', side: 'centre' }],
    ['an unknown kind', { kind: 'mosaic', columns: 2 }],
    ['null', null],
    ['a string', 'grid'],
    ['a grid with a side', { kind: 'grid', columns: 2, side: 'left' }],
    ['a featured shape with columns', { kind: 'featured', side: 'left', columns: 2 }],
    ['a featured shape with a last row', { kind: 'featured', side: 'left', lastRow: 'center' }],
  ])('refuses %s', (_label, choice) => {
    expect(() => layoutFor(choice as unknown as LayoutChoice, 3)).toThrow(code('bad-value'))
  })
})
