import { expect, it } from 'vitest'
import { CASES } from '../../bench/cases'
import { checkExpectations, compareLayouts, type Expected, type Layout, type ParityRow, type Verdict } from '../../bench/compare'

const L = (panels: number[][], titles: string[] = [], legends = 0): Layout => ({
  panels: panels.map(([x0, y0, x1, y1]) => ({ x0: x0!, y0: y0!, x1: x1!, y1: y1! })),
  titles: titles.map((text, i) => ({ text, x: panels[i]![0]!, y: panels[i]![1]! - 10 })), legends, observations: {},
})
const three = L([[60, 40, 330, 590], [360, 40, 630, 590], [660, 40, 930, 590]], ['Plot 1', 'Plot 2', 'Plot 3'])
const geometry = (r: Layout, js: Layout) => compareLayouts(r, js, [])

it('matches identical geometry', () => expect(geometry(three, three).verdict).toBe('match'))
it('is partial when sizes stray by more than 15% or legends differ', () => {
  expect(geometry(three, L([[60, 40, 300, 590], [330, 40, 630, 590], [660, 40, 930, 590]], ['Plot 1', 'Plot 2', 'Plot 3'])).verdict).toBe('partial')
  expect(geometry({ ...three, legends: 1 }, three).verdict).toBe('partial')
})
it('differs on panel count, arrangement or title order', () => {
  expect(geometry(three, L([[60, 40, 330, 590], [360, 40, 630, 590]], ['Plot 1', 'Plot 2'])).verdict).toBe('differs')
  expect(geometry(three, L([[60, 40, 930, 200], [60, 220, 930, 400], [60, 420, 930, 590]], ['Plot 1', 'Plot 2', 'Plot 3'])).verdict).toBe('differs')
  expect(geometry(three, L([[60, 40, 330, 590], [360, 40, 630, 590], [660, 40, 930, 590]], ['Plot 2', 'Plot 1', 'Plot 3'])).verdict).toBe('differs')
})
it.each([
  ['row1.xTitle.visible', false, true],
  ['panel4.theme.grid', 'bw', 'baseline'],
  ['guides.continuous.count', 1, 0],
])('downgrades identical geometry when %s differs', (key, reference, actual) => {
  const obs = (value: string | number | boolean) => ({ ...three, observations: { [String(key)]: value } })
  expect(compareLayouts(obs(reference), obs(actual), [String(key)]).verdict).toBe('partial')
  expect(compareLayouts(obs(reference), obs(reference), [String(key)]).verdict).toBe('match')
})
it('expands p*. to every panel, so one differing panel makes the case partial', () => {
  const grid = (...v: string[]) => ({ ...three, observations: Object.fromEntries(v.map((g, i) => [`p${i + 1}.grid`, g])) })
  expect(compareLayouts(grid('off', 'on', 'off'), grid('off', 'on', 'off'), ['p*.grid']).verdict).toBe('match')
  expect(compareLayouts(grid('off', 'on', 'off'), grid('off', 'off', 'off'), ['p*.grid']).verdict).toBe('partial')
})
it('fails a required observation that one side did not measure', () => {
  expect(() => compareLayouts({ ...three, observations: { 'p1.grid': 'off' } }, three, ['p1.grid'])).toThrow(/p1\.grid/)
})
it('reports every verdict that differs from its declaration, in either direction', () => {
  const row = (id: string, expected: Expected, verdict: Verdict): ParityRow => ({ id, group: 'layout', mirrors: id, required: [], expected, verdict, notes: [] })
  expect(checkExpectations([row('a', 'match', 'match'), row('b', 'partial', 'partial'), row('c', 'unsupported', 'unsupported')])).toEqual([])
  expect(checkExpectations([row('a', 'match', 'partial'), row('b', 'partial', 'match'), { ...row('c', 'match', 'differs'), notes: ['3 panels vs 2'] }]))
    .toEqual(['a: expected match, measured partial', 'b: expected partial, measured match', 'c: expected match, measured differs (3 panels vs 2)'])
})
it('declares every reference case, with a reason unless it is expected to match', () => {
  expect(CASES).toHaveLength(41)
  expect(new Set(CASES.map(c => c.id)).size).toBe(41)
  for (const c of CASES) {
    expect(Boolean(c.js)).toBe(c.expected !== 'unsupported')
    expect(Boolean(c.reason?.trim())).toBe(c.expected !== 'match')
  }
  const tally = (e: Expected) => CASES.filter(c => c.expected === e).length
  // long-axis-labels matches since its automatic left margin fits the long labels and one shared y title (auto-margins plan).
  expect([tally('match'), tally('partial'), tally('unsupported')]).toEqual([21, 0, 20])
})
it('M6 gate fix: reports a partial case whose notes go beyond its declared observations', () => {
  const row = (id: string, required: readonly string[], notes: string[]): ParityRow => ({ id, group: 'collect', mirrors: id, required, expected: 'partial', verdict: 'partial', notes })
  const axes = ['p*.xTicks', 'p*.yTicks', 'p*.xTitle', 'p*.yTitle']
  expect(checkExpectations([
    row('axes', axes, ['p1.xTicks: R false vs JS true', 'p12.yTitle: R "" vs JS "disp"']),
    row('bars', ['guides.colorbars'], ['guides.colorbars: R 1 vs JS 0', 'legend containers: R 1 vs JS 0']),
  ])).toEqual([])
  expect(checkExpectations([
    row('axes', axes, ['p1.xTicks: R false vs JS true', 'p1 relative width: R 1.00 vs JS 0.55']),
    row('axes-legend', axes, ['legend containers: R 0 vs JS 1']),
    row('bars', ['guides.colorbars'], ['guides.colorbars: R 1 vs JS 0', 'p2.grid: R "on" vs JS "off"']),
  ])).toEqual([
    'axes: partial for an undeclared reason (p1 relative width: R 1.00 vs JS 0.55)',
    'axes-legend: partial for an undeclared reason (legend containers: R 0 vs JS 1)',
    'bars: partial for an undeclared reason (p2.grid: R "on" vs JS "off")',
  ])
})

it('accepts only the differences a partial case names, and still reports any other', () => {
  const row = (notes: string[], allowed?: readonly string[]): ParityRow => ({ id: 'full', group: 'picker', mirrors: 'full', required: [], expected: 'partial', verdict: 'partial', notes, ...(allowed && { allowed }) })
  expect(checkExpectations([row(['p3 relative height: R 0.79 vs JS 1.00'], ['p3 relative height'])])).toEqual([])
  expect(checkExpectations([row(['p2 relative height: R 0.79 vs JS 1.00'], ['p3 relative height'])])).toEqual(['full: partial for an undeclared reason (p2 relative height: R 0.79 vs JS 1.00)'])
  expect(checkExpectations([row(['p3 relative height: R 0.79 vs JS 1.00'])])).toEqual(['full: partial for an undeclared reason (p3 relative height: R 0.79 vs JS 1.00)'])
})
