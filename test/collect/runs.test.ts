// Axis and title runs over the compact per-side grid (axis-collection plan, Tasks 2-3; spec §4, §6.1, §6.4).
// The fixtures are patchwork 1.3.2's results for the R comparison's three partial cases and the reference cases.
import { describe, expect, it } from 'vitest'
import { axisRuns, type AxisRun, type RunCell } from '../../src/collect/runs'

const cell = (id: string, t: number, l: number, b = t, r = l): RunCell => ({ id, area: { t, l, b, r }, kind: 'panel' })
const hidden = (runs: AxisRun[]) => runs.flatMap(r => r.members.filter(m => m !== r.kept)).sort()
// multi-cell-collect, design "12345\n62378"
const multi = [cell('p1', 1, 1), cell('p2', 1, 2, 2, 2), cell('p3', 1, 3, 2, 3), cell('p4', 1, 4), cell('p5', 1, 5), cell('p6', 2, 1), cell('p7', 2, 4), cell('p8', 2, 5)]

describe('axisRuns', () => {
  it('multi-cell-collect: x keeps the bottom of each column, y keeps the leftmost of a same-span run', () => {
    expect(axisRuns(multi, 'bottom', () => 'A').map(r => r.kept)).toEqual(['p6', 'p7', 'p8'])
    expect(hidden(axisRuns(multi, 'bottom', () => 'A'))).toEqual(['p1', 'p4', 'p5'])
    expect(hidden(axisRuns(multi, 'left', () => 'A'))).toEqual(['p3', 'p5', 'p8'])
    expect(axisRuns(multi, 'left', () => 'A').find(r => r.members.includes('p2'))).toEqual({ side: 'left', kept: 'p2', members: ['p2', 'p3'] })
  })

  it('long-axis-labels: an unlike plot breaks its column and row', () => {
    const grid = [cell('p1', 1, 1), cell('p2', 1, 2), cell('p3', 2, 1), cell('p4', 2, 2)], id = (p: string) => (p === 'p4' ? 'B' : 'A')
    expect(axisRuns(grid, 'bottom', id)).toEqual([{ side: 'bottom', kept: 'p3', members: ['p1', 'p3'] }])
    expect(axisRuns(grid, 'left', id)).toEqual([{ side: 'left', kept: 'p1', members: ['p1', 'p2'] }])
  })

  it('empty-areas-collect: an empty cell breaks an axis run', () => {
    const grid = [cell('A', 1, 2), cell('B', 1, 3), cell('C', 2, 1), cell('D', 2, 3), cell('E', 3, 1), cell('F', 3, 2)]
    expect(hidden(axisRuns(grid, 'bottom', () => 'A'))).toEqual(['B', 'C'])
    expect(hidden(axisRuns(grid, 'left', () => 'A'))).toEqual(['B', 'F'])
  })

  it('a wholly empty track is absent; a hole in a represented track breaks the run', () => {
    expect(axisRuns([cell('A', 1, 1), cell('B', 1, 3)], 'left', () => 'A')).toEqual([{ side: 'left', kept: 'A', members: ['A', 'B'] }])
    const holed = [cell('A', 1, 1), cell('B', 1, 2), cell('C', 1, 3), cell('D', 2, 1), cell('F', 2, 3)]
    expect(hidden(axisRuns(holed, 'left', () => 'A'))).toEqual(['B', 'C'])
    expect(hidden(axisRuns(holed, 'bottom', () => 'A'))).toEqual(['A', 'C'])
  })

  it('top and right keep the topmost and rightmost', () => {
    expect(axisRuns([cell('a', 1, 1), cell('b', 2, 1)], 'top', () => 'A')[0]!.kept).toBe('a')
    expect(axisRuns([cell('a', 1, 1), cell('b', 1, 2)], 'right', () => 'A')[0]!.kept).toBe('b')
  })

  it('barriers, null identities and unlike spans break runs', () => {
    const col = [cell('a', 1, 1), { id: 'g', area: { t: 2, l: 1, b: 2, r: 1 }, kind: 'barrier' as const }, cell('c', 3, 1)]
    expect(axisRuns(col, 'bottom', () => 'A')).toEqual([])
    expect(axisRuns([cell('a', 1, 1), cell('b', 2, 1), cell('c', 3, 1)], 'bottom', p => (p === 'b' ? null : 'A'))).toEqual([])
    // a panel spanning two columns never collects its x axis with a one-column neighbour
    expect(axisRuns([cell('w', 1, 1, 1, 2), cell('n', 2, 1)], 'bottom', () => 'A')).toEqual([])
  })

  it('a spanning panel counts once, and a run needs two distinct members', () => {
    expect(axisRuns([cell('w', 1, 1, 1, 2), cell('v', 2, 1, 2, 2)], 'bottom', () => 'A')).toEqual([{ side: 'bottom', kept: 'v', members: ['w', 'v'] }])
    expect(axisRuns([cell('solo', 1, 1, 2, 2)], 'left', () => 'A')).toEqual([])
  })
})
