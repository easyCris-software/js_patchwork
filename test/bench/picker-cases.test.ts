// Layout picker, Task 14: the four R comparison cases, declared before they were measured (spec gate 5).
import { expect, it } from 'vitest'
import { CASES } from '../../bench/cases'
import { guideContainers, guideOwners } from '../../bench/compare'
import { PICKER_CASES } from '../../bench/picker-cases'
import { makePlots } from '../../bench/plots'
import * as api from '../../src/index'

it('predeclares the four layout picker cases, apart from the original 41', () => {
  expect(CASES).toHaveLength(41)
  expect(PICKER_CASES.map(c => [c.id, c.r, c.required, c.peers, c.expected])).toEqual([
    ['picker-full-3in2', 'wrap_plots(p1, p2, free(p1), design = "AB\\nCC")', [], [1, 2], 'partial'],
    ['picker-centre-legend', 'wrap_plots(p1, p1, free(p_l2), design = "AABB\\n#CC#")', ['guides.owners'], [1, 2], 'match'],
    ['picker-featured-1to2', 'wrap_plots(p1, p2, p1, design = "AC\\nBC", widths = c(1, 2))', [], [], 'match'],
    ['picker-centre-5', 'wrap_plots(p1, p1, p1, free(p_l1), free(p_l1), design = "AABBCC\\n#DDEE#")', ['guides.owners'], [1, 2, 3], 'partial'],
  ])
  for (const c of PICKER_CASES) { expect(c.group).toBe('picker'); expect(Boolean(c.reason?.trim()), c.id).toBe(c.expected !== 'match') }
  // Revised after measurement (maintainer review): each partial allows exactly one named difference.
  expect(PICKER_CASES.map(c => c.allowed ?? [])).toEqual([['p3 relative height'], [], [], ['peers']])
  expect(new Set([...CASES, ...PICKER_CASES].map(c => c.id)).size).toBe(45)
})

it('builds each JS side with the layout the picker writes', () => {
  const plots = makePlots({ mpg: [21, 22.8], cyl: [6, 4], disp: [160, 108], hp: [110, 93], wt: [2.62, 2.32], gear: [4, 4], qsec: [16.46, 18.61], vs: [0, 1] })
  const layouts = PICKER_CASES.map(c => c.js!(plots, api).recipe.root.layout)
  const preset = (choice: api.LayoutChoice, n: number) => { const { slots: _s, choice: _c, ...layout } = api.layoutFor(choice, n); return layout }
  expect(layouts).toEqual([
    preset({ kind: 'grid', columns: 2, lastRow: 'full' }, 3),
    preset({ kind: 'grid', columns: 2, lastRow: 'center' }, 3),
    preset({ kind: 'featured', side: 'right', proportion: '2:1' }, 3),
    preset({ kind: 'grid', columns: 3, lastRow: 'center' }, 5),
  ])
  expect(layouts[2]).toEqual({ design: 'AC\nBC', widths: [1, 2] })
  expect(plots.p_l2.data.map(t => t.name)).toEqual(['0', '1'])
  expect((plots.p_l2.layout!.legend as { title: { text: string } }).title.text).toBe('a very looooooong legend title')
})

it("names each guide container's owner by reading order, or scope", () => {
  const cells = [{ x0: 0, x1: 100, y0: 0, y1: 100 }, { x0: 100, x1: 200, y0: 0, y1: 100 }]
  const rank = [1, 0] // cell 0 reads second
  const inFirst = { x0: 50, x1: 60, y0: 10, y1: 20 }, inSecond = { x0: 150, x1: 160, y0: 10, y1: 20 }, below = { x0: 150, x1: 160, y0: 30, y1: 40 }
  expect(guideOwners([inSecond, inFirst], cells, rank)).toBe('1,2')
  expect(guideOwners([inFirst, inSecond], cells, rank)).toBe('1,2')
  expect(guideOwners([inSecond, below], cells, rank), 'a stacked legend and bar are one container').toBe('1')
  expect(guideOwners([{ x0: 300, x1: 310, y0: 10, y1: 20 }], cells, rank)).toBe('scope')
  expect(guideOwners([], cells, rank)).toBe('')
  const many = Array.from({ length: 11 }, (_, i) => ({ x0: i * 10, x1: i * 10 + 10, y0: 0, y1: 10 }))
  expect(guideOwners(many.map(c => ({ x0: c.x0 + 2, x1: c.x0 + 4, y0: 2, y1: 4 })), many, many.map((_, i) => i)), 'numbers sort as numbers').toBe('1,2,3,4,5,6,7,8,9,10,11')
  expect(guideContainers([inSecond, below, inFirst], cells)).toBe(2)
})
