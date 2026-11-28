import { layoutFor, type LayoutChoice } from '../src/recipe/layouts'
import { group, js, type Case } from './cases'

/**
 * A layout picker comparison case (layout picker, Task 14): R's `free()` on each plot JS isolates. `peers` are the
 * reading-order numbers of the plots whose drawn widths must agree within 1 px in both renderers.
 */
export type PickerCase = Case & { peers: number[] }

/** The layout keys `layoutFor` writes, without its metadata. */
function preset(choice: LayoutChoice, n: number) {
  const { slots: _slots, choice: _choice, ...layout } = layoutFor(choice, n)
  return layout
}

/**
 * Declared before they were measured (spec gate 5); two were revised to partial after measurement, each accepting one
 * named difference (maintainer review, 2026-11-28). Recorded apart from the 41 original declarations, whose tally they
 * leave unchanged. JS takes each layout from the picker's own presets.
 */
export const PICKER_CASES: ReadonlyArray<PickerCase> = [
  {
    id: 'picker-full-3in2', group: 'picker', mirrors: 'Full last row: AB / CC, the short row isolated',
    r: 'wrap_plots(p1, p2, free(p1), design = "AB\\nCC")',
    js: js(group(['p1', 'p2', 'p1'], preset({ kind: 'grid', columns: 2, lastRow: 'full' }, 3))), required: [], peers: [1, 2],
    expected: 'partial', allowed: ['p3 relative height'],
    reason: 'R free() also frees the top and bottom edges, so the bottom plot draws at 0.79 of the top plots\' height (214.7 vs 270.3 px; with side = "lr" all three are 242.5 px). JS isolates guide space only: three equal heights. Revised after measurement.',
  },
  {
    id: 'picker-centre-legend', group: 'picker', mirrors: 'Centred last row with its own long legend: AABB / #CC#',
    r: 'wrap_plots(p1, p1, free(p_l2), design = "AABB\\n#CC#")',
    js: js(group(['p1', 'p1', 'p_l2'], preset({ kind: 'grid', columns: 2, lastRow: 'center' }, 3))), required: ['guides.owners'], expected: 'match', peers: [1, 2],
  },
  {
    // Left:right column widths 1:2 — the picker's "featured right, 2:1" (the featured column twice the other).
    id: 'picker-featured-1to2', group: 'picker', mirrors: 'Featured right, left:right column widths 1:2: AC / BC',
    r: 'wrap_plots(p1, p2, p1, design = "AC\\nBC", widths = c(1, 2))',
    js: js(group(['p1', 'p2', 'p1'], preset({ kind: 'featured', side: 'right', proportion: '2:1' }, 3))), required: [], expected: 'match', peers: [],
  },
  {
    id: 'picker-centre-5', group: 'picker', mirrors: 'Five plots, two centred with legends: AABBCC / #DDEE#',
    r: 'wrap_plots(p1, p1, p1, free(p_l1), free(p_l1), design = "AABBCC\\n#DDEE#")',
    js: js(group(['p1', 'p1', 'p1', 'p_l1', 'p_l1'], preset({ kind: 'grid', columns: 3, lastRow: 'center' }, 5))), required: ['guides.owners'], peers: [1, 2, 3],
    expected: 'partial', allowed: ['peers'],
    reason: 'R draws the middle top plot wider (255.3 / 262.6 / 255.3 px), even with side = "lr"; JS keeps the three equal within 1 px. Revised after measurement.',
  },
]
