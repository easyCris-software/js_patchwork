// Guides plan, Task 2: the colour-bar acceptance is declared before the code that has to meet it.
import { expect, it } from 'vitest'
import { CASES } from '../../bench/cases'
import { checkExpectations, guideContainers, type ParityRow } from '../../bench/compare'
import { makePlots } from '../../bench/plots'
import * as api from '../../src/index'

/** The cases whose R expression uses p3 or pw: R also renders them with upstream's guide visible. */
const UPSTREAM = ['standard-addition', 'adding-to-patchwork', 'add-patchwork-to-plot', 'nest-left', 'nest-right', 'stack-3', 'pack-4',
  'complex', 'add-to-all', 'add-to-level', 'ncol', 'nrow', 'widths', 'heights'].sort()

it('guideContainers counts stacked bars as one container and side-by-side bars as two', () => {
  const R = (x0: number, y0: number, x1: number, y1: number) => ({ x0, y0, x1, y1 })
  const cells = [R(0, 0, 480, 640), R(480, 0, 960, 640)]
  expect(guideContainers([], cells)).toBe(0)
  expect(guideContainers([R(800, 50, 823, 250)], cells)).toBe(1)
  expect(guideContainers([R(800, 50, 823, 250), R(801, 300, 824, 500)], cells)).toBe(1) // stacked, left edges within 2 px
  expect(guideContainers([R(400, 50, 423, 250), R(800, 50, 823, 250)], cells)).toBe(2) // side by side
  expect(guideContainers([R(800, 50, 823, 250), R(800, 200, 823, 400)], cells)).toBe(2) // same edge but overlapping: two places
  expect(guideContainers([R(100, 600, 200, 620), R(250, 601, 350, 621)], cells)).toBe(1) // horizontal bars in one strip
})

it('guideContainers puts a legend and a bar in one strip into one container', () => {
  const R = (x0: number, y0: number, x1: number, y1: number) => ({ x0, y0, x1, y1 })
  const cells = [R(0, 0, 500, 640), R(500, 0, 960, 640)]
  // A legend above a colour bar, both starting at the strip's left edge (R: one guide box).
  expect(guideContainers([R(452, 195, 502, 284), R(452, 299, 482, 434)], cells)).toBe(1)
  // A legend wider than it is tall still joins the bar below it.
  expect(guideContainers([R(452, 195, 590, 243), R(453, 299, 483, 600)], cells)).toBe(1)
})

it("guideContainers keeps stacked panels' guides apart", () => {
  const R = (x0: number, y0: number, x1: number, y1: number) => ({ x0, y0, x1, y1 })
  // pA / pB in R: two guide boxes with equal left edges (908.5), one per panel cell.
  const cells = [R(0, 0, 960, 300), R(0, 320, 960, 640)]
  expect(guideContainers([R(908, 114, 945, 180), R(908, 415, 945, 504)], cells)).toBe(2)
  // A collect scope's strip lies outside every panel cell: its stacked guides stay one container.
  const inner = [R(0, 0, 880, 300), R(0, 320, 880, 640)]
  expect(guideContainers([R(908, 218, 945, 284), R(908, 299, 945, 389)], inner)).toBe(1)
})

it('gates the upstream-guide verdict against its declaration', () => {
  const row = (upstream?: 'match' | 'partial', expectedUpstream?: 'match' | 'partial'): ParityRow => ({
    id: 'complex', group: 'arithmetic', mirrors: '', required: [], expected: 'match', verdict: 'match', notes: [],
    ...(upstream && { upstreamGuide: { verdict: upstream, notes: upstream === 'match' ? [] : ['guides.colorbars: R 1 vs JS 0'] } }),
    ...(expectedUpstream && { expectedUpstream }),
  })
  expect(checkExpectations([row('match', 'match')])).toEqual([])
  expect(checkExpectations([row('partial', 'match')])).toEqual(['complex: upstream guide measured partial, declared match (guides.colorbars: R 1 vs JS 0)'])
  expect(checkExpectations([row(undefined, 'match')])).toEqual(['complex: upstream guide declared match, not measured'])
  expect(checkExpectations([row('match')])).toEqual(['complex: upstream guide measured match, declared nothing'])
})

it('predeclares the colour-bar acceptance', () => {
  const collect = ['collect-normal', 'collect-null-unit', 'collect-multiple-null'].map(id => CASES.find(c => c.id === id)!)
  expect(collect.map(c => [c.expected, c.required, c.reason])).toEqual(Array(3).fill(['match', ['guides.colorbars'], undefined]))
  expect(CASES.filter(c => c.js && /\b(p3|pw)\b/.test(c.r)).map(c => c.id).sort()).toEqual(UPSTREAM)
  expect(CASES.filter(c => c.expectedUpstream !== undefined).map(c => c.id).sort()).toEqual(UPSTREAM)
  for (const id of UPSTREAM) expect(CASES.find(c => c.id === id)!.expectedUpstream, id).toBe('match')
})

it('gives the guide fixtures real colour bars, with the second title R uses', () => {
  const plots = makePlots({ mpg: [21, 22.8], cyl: [6, 4], disp: [160, 108], hp: [110, 93], wt: [2.62, 2.32], gear: [4, 4], qsec: [16.46, 18.61], vs: [0, 1] })
  const marker = (k: keyof typeof plots) => (plots[k].data[0] as { marker: Record<string, any> }).marker
  expect(marker('p3').showscale).toBe(false)
  expect([marker('p3_bar').showscale, marker('p3_bar').colorbar?.title?.text]).toEqual([true, 'mpg'])
  expect([marker('p_guides').colorbar?.len, marker('p_guides').colorbar?.title?.text]).toEqual([1, 'mpg'])
  expect([marker('p_guides_another').colorbar?.len, marker('p_guides_another').colorbar?.title?.text]).toEqual([1, 'another'])
  const multiple = CASES.find(c => c.id === 'collect-multiple-null')!
  expect(multiple.r).toContain('labs(color = "another")')
  expect(JSON.stringify(multiple.js!(plots, api).recipe)).toContain('"source":"p_guides_another"')
})
