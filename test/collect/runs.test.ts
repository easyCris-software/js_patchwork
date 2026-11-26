// Axis and title runs over the compact per-side grid (axis-collection plan, Tasks 2-3; spec §4, §6.1, §6.4).
// The fixtures are patchwork 1.3.2's results for the R comparison's three partial cases and the reference cases.
import { describe, expect, it } from 'vitest'
import { axisRuns, titleRuns, trackRuns, type AxisRun, type RunCell } from '../../src/collect/runs'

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

  it('a spanning panel counts once, and a run needs two distinct members (axes)', () => {
    expect(axisRuns([cell('w', 1, 1, 1, 2), cell('v', 2, 1, 2, 2)], 'bottom', () => 'A')).toEqual([{ side: 'bottom', kept: 'v', members: ['w', 'v'] }])
    expect(axisRuns([cell('solo', 1, 1, 2, 2)], 'left', () => 'A')).toEqual([])
  })
})

describe('trackRuns (M4 gate)', () => {
  it('cuts a stretched title run back to one run per track, each keeping its own title', () => {
    const grid = [cell('p1', 1, 1), cell('p2', 1, 2), cell('p3', 2, 1), cell('p4', 2, 2)]
    expect(trackRuns(grid, titleRuns(grid, 'left', () => 'disp')[0]!)).toEqual([
      { side: 'left', kept: 'p1', members: ['p1', 'p2'], tracks: { first: 1, last: 1 } },
      { side: 'left', kept: 'p3', members: ['p3', 'p4'], tracks: { first: 2, last: 2 } }])
    expect(trackRuns(grid, titleRuns(grid, 'bottom', () => 'mpg')[0]!)).toEqual([
      { side: 'bottom', kept: 'p3', members: ['p1', 'p3'], tracks: { first: 1, last: 1 } },
      { side: 'bottom', kept: 'p4', members: ['p2', 'p4'], tracks: { first: 2, last: 2 } }])
    expect(trackRuns(grid, titleRuns(grid, 'right', () => 'disp')[0]!).map(r => r.kept)).toEqual(['p2', 'p4'])
    expect(trackRuns(grid, titleRuns(grid, 'top', () => 'mpg')[0]!).map(r => r.kept)).toEqual(['p1', 'p2'])
  })

  it('a panel across tracks and a track with one member keep their own titles; empty cells do not split a track', () => {
    // multi-cell-collect: p2 and p3 span both rows, so the y tracks hold p1 p4 p5 (row 1) and p6 p7 p8 (row 2).
    expect(trackRuns(multi, titleRuns(multi, 'left', () => 'disp')[0]!)).toEqual([
      { side: 'left', kept: 'p1', members: ['p1', 'p4', 'p5'], tracks: { first: 1, last: 1 } },
      { side: 'left', kept: 'p6', members: ['p6', 'p7', 'p8'], tracks: { first: 2, last: 2 } }])
    // empty-areas-collect, "#AB\nC#D\nEF#": column 3 holds B and D across the empty bottom cell; columns 1 and 2 too.
    const empty = [cell('A', 1, 2), cell('B', 1, 3), cell('C', 2, 1), cell('D', 2, 3), cell('E', 3, 1), cell('F', 3, 2)]
    expect(trackRuns(empty, titleRuns(empty, 'bottom', () => 'mpg')[0]!).map(r => [r.kept, r.members])).toEqual([['E', ['C', 'E']], ['F', ['A', 'F']], ['D', ['B', 'D']]])
    expect(trackRuns([cell('a', 1, 1), cell('b', 1, 2)], titleRuns([cell('a', 1, 1), cell('b', 1, 2)], 'bottom', () => 'mpg')[0]!)).toEqual([])
  })
})

describe('titleRuns', () => {
  it('one shared title spans the whole grid, across empty cells (empty-areas-collect)', () => {
    const grid = [cell('A', 1, 2), cell('B', 1, 3), cell('C', 2, 1), cell('D', 2, 3), cell('E', 3, 1), cell('F', 3, 2)]
    expect(titleRuns(grid, 'bottom', () => 'mpg')).toEqual([{ side: 'bottom', kept: 'E', members: ['A', 'B', 'C', 'D', 'E', 'F'], tracks: { first: 1, last: 3 } }])
    expect(titleRuns(grid, 'left', () => 'disp')[0]).toMatchObject({ kept: 'C', tracks: { first: 1, last: 3 } })
  })

  it('multi-cell and long-axis-labels: titles collect where axes do not', () => {
    expect(titleRuns(multi, 'bottom', () => 'mpg')[0]).toMatchObject({ kept: 'p6', tracks: { first: 1, last: 5 } })
    expect(titleRuns(multi, 'left', () => 'disp')[0]).toMatchObject({ kept: 'p1', tracks: { first: 1, last: 2 } })
    const grid = [cell('p1', 1, 1), cell('p2', 1, 2), cell('p3', 2, 1), cell('p4', 2, 2)]
    expect(titleRuns(grid, 'bottom', () => 'mpg')[0]).toMatchObject({ kept: 'p3', members: ['p1', 'p2', 'p3', 'p4'] })
  })

  it('a spacer or empty track between two titled plots: one title across both', () => {
    expect(titleRuns([cell('A', 1, 1), cell('B', 1, 3)], 'bottom', () => 'mpg')).toEqual([{ side: 'bottom', kept: 'A', members: ['A', 'B'], tracks: { first: 1, last: 3 } }])
  })

  it('an untitled middle plot breaks the run, and the shortcut does not apply', () => {
    expect(titleRuns([cell('a', 1, 1), cell('b', 1, 2), cell('c', 1, 3)], 'bottom', p => (p === 'b' ? null : 'mpg'))).toEqual([])
  })

  it('A A / A B: x merges down the first column, y across the first row; no L-shape', () => {
    const grid = [cell('p1', 1, 1), cell('p2', 1, 2), cell('p3', 2, 1), cell('p4', 2, 2)], id = (p: string) => (p === 'p4' ? 'B' : 'A')
    expect(titleRuns(grid, 'bottom', id)).toEqual([{ side: 'bottom', kept: 'p3', members: ['p1', 'p3'], tracks: { first: 1, last: 1 } }])
    expect(titleRuns(grid, 'left', id)).toEqual([{ side: 'left', kept: 'p1', members: ['p1', 'p2'], tracks: { first: 1, last: 1 } }])
  })

  it('a panel in two title runs keeps its title: both runs are dropped (M1 gate)', () => {
    // P spans columns 1-2: it is the kept bottom of {Q, P} and a hidden member of {R, P, T}
    const grid = [cell('Q', 1, 1), cell('R', 1, 2), cell('U', 1, 3), cell('P', 2, 1, 2, 2), cell('T', 3, 2)]
    expect(titleRuns(grid, 'bottom', p => (p === 'U' ? null : 'mpg'))).toEqual([])
  })

  it('a barrier keeps the shortcut off', () => {
    const g = { id: 'g', area: { t: 1, l: 2, b: 1, r: 2 }, kind: 'barrier' as const }
    expect(titleRuns([cell('a', 1, 1), g, cell('c', 1, 3)], 'bottom', () => 'mpg')).toEqual([])
  })

  it('without the shortcut, matching rectangles still join, and a lone title is no run', () => {
    // A A B / A A B: the x titles of the first two columns join (same rows); the third column is its own run
    const grid = [cell('a', 1, 1), cell('b', 1, 2), cell('c', 1, 3), cell('d', 2, 1), cell('e', 2, 2), cell('f', 2, 3)]
    const id = (p: string) => (p === 'c' || p === 'f' ? 'B' : 'A')
    expect(titleRuns(grid, 'bottom', id)).toEqual([
      { side: 'bottom', kept: 'd', members: ['a', 'b', 'd', 'e'], tracks: { first: 1, last: 2 } },
      { side: 'bottom', kept: 'f', members: ['c', 'f'], tracks: { first: 3, last: 3 } }])
    expect(titleRuns([cell('a', 1, 1)], 'bottom', () => 'mpg')).toEqual([])
  })
})
