import type { LayoutSpec, Recipe, SourceMap } from '../src/index'
import type { Expected } from './compare'
import { BW, type PlotKey, type Plots } from './plots'

type Api = typeof import('../src/index')

export interface Case {
  id: string
  group: 'arithmetic' | 'collect' | 'layout'
  /** patchwork's snapshot title (tests/testthat at 6b1d88c). */
  mirrors: string
  /** An R expression over bench/r/common.R's plots. */
  r: string
  /** Present exactly when `expected` is not `unsupported`. */
  js?: (plots: Plots, api: Api) => { recipe: Recipe; sources: SourceMap }
  /** Observation keys from the vocabulary; `p*.` means every panel. `[]` checks geometry and titles only. */
  required: readonly string[]
  expected: Expected
  /** Required exactly when `expected` is not `match`; shown in the report. */
  reason?: string
  /**
   * The declared verdict against R's second rendering with upstream's p3 guide visible: present exactly on the
   * cases whose R expression uses p3 or pw. Declared before the colour-bar implementation (guides plan, Task 2).
   */
  expectedUpstream?: 'match' | 'partial'
}

/** A recipe tree: a source key, or a group of children with a layout. */
type Tree = PlotKey | { kids: Tree[]; layout?: LayoutSpec }
const group = (kids: Tree[], layout: LayoutSpec = {}): Tree => ({ kids, layout })

/**
 * Builds a recipe from a tree, giving ids in creation order, and applies the bw treatment to the panels
 * whose positions (in creation order, from 0) are listed in `bw`.
 */
function build(api: Api, plots: Plots, tree: Tree, bw: number[] = []): { recipe: Recipe; sources: SourceMap } {
  let n = 0
  const panels: string[] = []
  const node = (t: Tree): unknown => {
    if (typeof t === 'string') { const id = `p${++n}`; panels.push(id); return { kind: 'panel', id, source: t } }
    return { kind: 'composition', id: `g${++n}`, layout: t.layout ?? {}, children: t.kids.map(node) }
  }
  const root = typeof tree === 'string' ? node({ kids: [tree] }) : node(tree)
  let recipe = api.parseRecipe({ format: 'js-patchwork.recipe', version: 1, nextId: n + 1, root })
  const treated = bw.map(i => panels[i]!)
  if (treated.length > 0) recipe = api.setAxisStyle(recipe, treated, 'both', { ...BW })
  return { recipe, sources: { ...plots } }
}
const js = (tree: Tree, bw: number[] = []) => (plots: Plots, api: Api) => build(api, plots, tree, bw)

const pw = group([group([group(['p1', 'p2'], { ncol: 1 }), 'p3'], { nrow: 1 }), 'p4'], { ncol: 1 })
const all4 = ['p1', 'p2', 'p3', 'p4'] as const
/** Each plot's ticks and titles as R reads them, and the titles drawn in all: a stretched title is one (maintainer review). */
const AXES = ['p*.xTicks', 'p*.yTicks', 'p*.xTitle', 'p*.yTitle', 'axisTitles.x', 'axisTitles.y'] as const
/** R's `axes = "collect", axis_titles = "collect"` (axis-collection plan Task 14). */
const COLLECT = { axes: 'collect', axisTitles: 'collect' } as const
const unsupported = (id: string, group: Case['group'], mirrors: string, r: string, reason: string): Case =>
  ({ id, group, mirrors, r, required: [], expected: 'unsupported', reason })

export const CASES: ReadonlyArray<Case> = [
  // ---- Arithmetic (test-arithmetic.R).
  { id: 'standard-addition', group: 'arithmetic', mirrors: 'Standard addition: p1 + p2 + p3', r: 'p1 + p2 + p3', js: js(group(['p1', 'p2', 'p3'])), required: [], expected: 'match', expectedUpstream: 'match' },
  { id: 'adding-to-patchwork', group: 'arithmetic', mirrors: 'Adding to patchwork: (p1 + p2) + p3', r: '(p1 + p2) + p3', js: js(group(['p1', 'p2', 'p3'])), required: [], expected: 'match', expectedUpstream: 'match' },
  { id: 'add-patchwork-to-plot', group: 'arithmetic', mirrors: 'Add patchwork to plot: p1 + (p2 + p3)', r: 'p1 + (p2 + p3)', js: js(group(['p1', group(['p2', 'p3'])])), required: [], expected: 'match', expectedUpstream: 'match' },
  unsupported('add-grob', 'arithmetic', 'Add grob: p1 + textGrob("test")', 'p1 + grid::textGrob("test")', 'inserted grobs'),
  { id: 'add-ggplot-elements', group: 'arithmetic', mirrors: 'Add ggplot elements: p1 + p2 + theme_bw()', r: 'p1 + p2 + theme_bw()', js: js(group(['p1', 'p2']), [1]), required: ['p*.grid'], expected: 'match' },
  { id: 'nest-left', group: 'arithmetic', mirrors: 'Nest left-hand side: (p1 + p2) - p3', r: '(p1 + p2) - p3', js: js(group([group(['p1', 'p2']), 'p3'])), required: [], expected: 'match', expectedUpstream: 'match' },
  { id: 'nest-right', group: 'arithmetic', mirrors: 'Nest right-hand side: p1 - (p2 + p3)', r: 'p1 - (p2 + p3)', js: js(group(['p1', group(['p2', 'p3'])])), required: [], expected: 'match', expectedUpstream: 'match' },
  { id: 'stack-3', group: 'arithmetic', mirrors: 'Stack 3 plots: p1 / p2 / p3', r: 'p1 / p2 / p3', js: js(group(['p1', 'p2', 'p3'], { ncol: 1 })), required: [], expected: 'match', expectedUpstream: 'match' },
  { id: 'pack-4', group: 'arithmetic', mirrors: 'Pack 4 plots: p1 | p2 | p3 | p4', r: 'p1 | p2 | p3 | p4', js: js(group([...all4], { nrow: 1 })), required: [], expected: 'match', expectedUpstream: 'match' },
  { id: 'complex', group: 'arithmetic', mirrors: 'Complex composition: ((p1 / p2) | p3) / p4', r: '((p1 / p2) | p3) / p4', js: js(pw), required: [], expected: 'match', expectedUpstream: 'match' },
  { id: 'add-to-all', group: 'arithmetic', mirrors: 'Adding to all subplots: patchwork & theme_bw()', r: 'pw & theme_bw()', js: js(pw, [0, 1, 2, 3]), required: ['p*.grid'], expected: 'match', expectedUpstream: 'match' },
  { id: 'add-to-level', group: 'arithmetic', mirrors: 'Adding to all on level: patchwork * theme_bw()', r: 'pw * theme_bw()', js: js(pw, [3]), required: ['p*.grid'], expected: 'match', expectedUpstream: 'match' },

  // ---- Collecting axes, titles and guides (test-collect.R).
  {
    id: 'multi-cell-collect', group: 'collect', mirrors: 'multi-cell title and axis collection',
    r: 'wrap_plots(rep(list(p1), 8)) + plot_layout(design = "12345\\n62378", axes = "collect", axis_titles = "collect")',
    js: js(group(Array.from({ length: 8 }, () => 'p1' as const), { design: '12345\n62378', ...COLLECT })), required: AXES, expected: 'match',
  },
  {
    id: 'long-axis-labels', group: 'collect', mirrors: 'corrected spacing for long axis labels',
    r: 'p5l + p5l + p5l + p6 + plot_layout(2, 2, axes = "collect", axis_titles = "collect")',
    js: js(group(['p5l', 'p5l', 'p5l', 'p6'], { ncol: 2, nrow: 2, ...COLLECT })), required: AXES, expected: 'partial',
    reason: 'R stretches one y title across both rows; JS draws one per row, as its fixed left margin, which the long labels already overflow, leaves no room for a shared one',
  },
  {
    id: 'empty-areas-collect', group: 'collect', mirrors: 'Empty areas doesn\'t interfere with title collection',
    r: 'wrap_plots(rep(list(p1), 6)) + plot_layout(axes = "collect", axis_titles = "collect", design = "#AB\\nC#D\\nEF#")',
    js: js(group(Array.from({ length: 6 }, () => 'p1' as const), { design: '#AB\nC#D\nEF#', ...COLLECT })), required: AXES, expected: 'match',
  },
  {
    id: 'collect-normal', group: 'collect', mirrors: 'collect normal guides', r: 'wrap_plots(p1 + p3_bar, guides = "collect")',
    js: js(group(['p1', 'p3_bar'], { guides: 'collect' })), required: ['guides.colorbars'], expected: 'match',
  },
  {
    id: 'collect-null-unit', group: 'collect', mirrors: 'collect guides with null unit', r: 'wrap_plots(p1 + p_guides, guides = "collect")',
    js: js(group(['p1', 'p_guides'], { guides: 'collect' })), required: ['guides.colorbars'], expected: 'match',
  },
  {
    id: 'collect-multiple-null', group: 'collect', mirrors: 'collect guides with multiple plots with null unit',
    r: 'wrap_plots(p1 + p_guides + p_guides + labs(color = "another"), guides = "collect")',
    js: js(group(['p1', 'p_guides', 'p_guides_another'], { guides: 'collect' })), required: ['guides.colorbars'], expected: 'match',
  },

  // ---- Layout (test-layout.R).
  { id: 'ncol', group: 'layout', mirrors: 'Setting ncol', r: 'p1 + p2 + p3 + p4 + plot_layout(ncol = 3)', js: js(group([...all4], { ncol: 3 })), required: [], expected: 'match', expectedUpstream: 'match' },
  { id: 'nrow', group: 'layout', mirrors: 'Setting nrow', r: 'p1 + p2 + p3 + p4 + plot_layout(nrow = 3)', js: js(group([...all4], { nrow: 3 })), required: [], expected: 'match', expectedUpstream: 'match' },
  { id: 'widths', group: 'layout', mirrors: 'Setting widths', r: 'p1 + p2 + p3 + p4 + plot_layout(widths = c(1, 2))', js: js(group([...all4], { widths: [1, 2] })), required: [], expected: 'match', expectedUpstream: 'match' },
  { id: 'heights', group: 'layout', mirrors: 'Setting heights', r: 'p1 + p2 + p3 + p4 + plot_layout(heights = c(1, 2))', js: js(group([...all4], { heights: [1, 2] })), required: [], expected: 'match', expectedUpstream: 'match' },
  unsupported('widths-units', 'layout', 'Setting widths as units', 'p1 + p2 + p3 + p4 + plot_layout(widths = grid::unit(3, "cm"))', 'physical units'),
  unsupported('heights-units', 'layout', 'Setting heights as units', 'p1 + p2 + p3 + p4 + plot_layout(heights = grid::unit(3, "cm"))', 'physical units'),
  unsupported('far-1', 'layout', 'FAR optimise space by default 1', 'p1 + p_f + p3 + p4', 'fixed aspect ratios'),
  unsupported('far-2', 'layout', 'FAR optimise space by default 2', 'p1 + p_f + p_f + p4', 'fixed aspect ratios'),
  unsupported('far-3', 'layout', 'FAR optimise space by default 3', 'p_f + p_f + p3 + p4', 'fixed aspect ratios'),
  unsupported('far-off', 'layout', 'FAR space optimisation can be turned off', 'p1 + p2 + p_f + p4 + plot_layout(widths = 1)', 'fixed aspect ratios'),
  unsupported('far-units', 'layout', 'FAR dimensions can be set with units:...', 'p1 + p2 + p_f + plot_layout(widths = unit(c(1, 3, -1), c("null", "cm", "null")))', 'fixed aspect ratios'),
  unsupported('far-legend', 'layout', 'FAR legend justification', 'p_l1 + p_l2 + plot_layout(ncol = 1) & theme(legend.justification = "left", aspect.ratio = 1)', 'fixed aspect ratios'),
  unsupported('inset-basic', 'layout', 'Basic inset works', 'p1 + inset_element(p2, 0.6, 0.6, 1, 1)', 'insets'),
  unsupported('inset-align', 'layout', 'Other alignments work', 'p1 + inset_element(p2, 0, 0.6, 0.4, 1, align_to = "full")', 'insets'),
  unsupported('inset-patchwork', 'layout', 'Patchworks can be inset', 'p1 + inset_element(p2 / p3, 0, 0.6, 0.4, 1)', 'insets'),
  unsupported('inset-grob', 'layout', 'Grobs can be inset', 'p1 + inset_element(grid::circleGrob(), 0, 0.6, 0.4, 1)', 'insets'),
  unsupported('inset-changed', 'layout', 'insets can be changed', 'p1 + inset_element(p2, 0, 0.6, 0.4, 1) + theme_void()', 'insets'),
  unsupported('free-panel', 'layout', 'Free panel works', 'p1 / free(p5, "panel")', 'free()'),
  unsupported('free-panel-side', 'layout', 'Free panel works on one side', 'p1 / free(p5, "panel", "l")', 'free()'),
  unsupported('free-label', 'layout', 'Free label works', 'free(p1, "label") / p5', 'free()'),
  unsupported('free-space', 'layout', 'Free space works', 'plot_spacer() + free(p5, "space", "l") + p1 + p1', 'free()'),
  unsupported('free-nested', 'layout', 'Free can be nested', 'p1 / free(p5 / free(p2, "label"), side = "l")', 'free()'),
  unsupported('free-stacked', 'layout', 'Free can be stacked and nested', 'free(free(p1 + p2 + p3 + p4, "label", "l"), "panel", "t") - p4 + p5 + plot_spacer()', 'free()'),
]
