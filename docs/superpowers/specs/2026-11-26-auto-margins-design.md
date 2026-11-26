# js-patchwork: margins sized to the outer tick labels — design

**Builds on:** `main` at `f8e95bf` (v0.3, axis collection merged).
**Date:** 2026-11-26
**Status:** Builder-checked. Waiting for the maintainer's approval.

## 1. Intent

The R comparison has one partial case, `long-axis-labels`. R measures the long y tick labels first and leaves enough room for them and for one vertical `disp` title centred across both rows. js-patchwork keeps the figure's left margin at a fixed 60 px. The long labels run past the figure's edge, so only their endings show. `sharedTitle` then finds no room for one title (`src/compose.ts`, the `edge × plot width + margin.l < need` check) and keeps one title per row.

Changing only the left margin proves the cause. At 260 px on the same 960 × 640 figure, js-patchwork draws one shared title on both Plotly versions (`e2e/03-parity.e2e.ts`, the self-check after the default-margin comparison). The missing feature is margin sizing. Shared titles already work when they have room.

The fix is one rule: size the outer margin before deciding whether a title can be shared. Today the composer asks whether `disp` fits in the margin it already has. On a margin the caller did not set, it should ask how much room the outer labels and their title need.

This design merges two reviews. B wrote the margin rule and its acceptance test. A found that the margin can only be as good as the label estimate it is sized from, and that the estimate has two gaps that would make it too small.

## 2. Goals, non-goals, anti-goals

**Goals**
1. **Room for outer labels.** On every figure, a left or right margin the caller did not set grows to fit the outer y tick labels, and their title, of the plots that face it. This applies with or without axis collection: the maintainer chose "any overflowing labels" over "shared titles only".
2. **`long-axis-labels` matches R** on both Plotly versions at the default margin: one shared `disp` title, every tick label fully visible.
3. **One decision everywhere.** The margin comes from the core's text-width estimate, so `compose()`, `composeRecipe()` in Node, the editor and export draw the same figure.
4. **The estimate is fixed first.** Its two known gaps are closed, so the margin is never sized too small for a label the estimate claims to know (section 5).

**Non-goals**
- **Top and bottom margins (x labels).** My call. x label heights are unknown in more cases, and one line plus a title fits the 50 px bottom margin in every fixture. The same helper can take them later.
- **Labels the estimate cannot measure.** Dates, formatted numbers (`tickformat`, a prefix or suffix, separators, exponents), aliases, rotated labels and several-line titles stay unknown. Their margin stays where it is today.
- **Plotly's `automargin`.** The maintainer chose the core estimate over browser measurement, so a server and the browser never disagree. Plotly's own margin pushes (`margin.autoexpand`, guides, a source axis's explicit `automargin: true`) still happen on top, as now.
- **Plain numbers wider than four characters** (`12500`, `-0.025`). They keep the existing four-character estimate and its documented limit.

**Anti-goals** (it fails if any of these happen, even when it works)
- A margin the caller set is changed.
- The figure's size changes. The plots get narrower instead.
- A data range changes.
- A margin is sized from a guess. Unknown means today's margin.
- Node and the editor draw different margins for the same recipe.
- A figure whose labels already fit gets extra whitespace.

## 3. Approaches

| | How | Trade-off |
|---|---|---|
| **1. Estimate in compose (chosen)** | Before layout, take the widest outer label plus title room per side from the existing estimate. Widen any side the caller did not set, up to a cap. | Deterministic in Node, the editor and export. Labels the estimate cannot measure keep today's margin. |
| 2. Estimate plus `automargin` | As 1, but outer axes with unknown labels get `automargin: true`. | Fixes dates and formatted numbers in the browser, but server and browser margins can differ. The editor would rely more on its drawn-margin workaround for dragged guides. |
| 3. `automargin` only | Let Plotly measure the drawn labels. | Least code, but Node never knows the margin, so the shared title cannot be placed and the partial stays open. |

The maintainer picked 1. Approach 2 can follow later as an opt-in for formatted labels.

## 4. The rule

For each of the left and right sides whose margin the caller did not set:

1. **The plots that face that side.** These are plots whose drawn axis on that side stands in the margin, with nothing of the figure between the axis and the edge. That excludes a guide strip, another plot and a spacer, but an empty design cell (`#`) does count as nothing, since it is empty plot area. A plot whose axis edge lies inside the plot area, beside empty area, gets that area as room. `sharedTitle` already uses the same "drawn edge" idea (`drawnAxis`): `edge × plot width` of room is inside the plot area.
   - **Plots that count as unknown (my call, builder check 2).** A plot facing the side counts as unknown, which keeps the side at its default (step 5), if it has:
     - tick labels drawn inside the plot (`ticklabelposition` containing `inside`);
     - more than one y axis on that side (overlaying axes, or free or positioned axes).
   - **Why.** `edgeRoom` was written for plots that collection accepts. On these inputs it would over-count room, which leaves extra whitespace, or under-count it, which clips labels.
2. **What each needs.** `edgeRoom(figure, side, hidden, baseFont)` in `src/collect/room.ts` gives tick length, labels, `ticklabelstandoff`, the title and 6 px of padding, all from the existing estimate.
   - **What collection hides.** `hidden` is what collection leaves drawn on that plot. Labels that collection hides take no room, and a member whose title is blanked takes no title room. A run's one shared title takes title room once.
   - **The title's room (my call, builder check 3).** It is the larger of `edgeRoom`'s native title room and `sharedTitle`'s `need`. Both include an explicit `title.standoff`. `sharedTitle` adds the standoff to its need. `edgeRoom` does not add it, and stays unchanged, so the interior gaps that `collectedGaps` sizes from it stay as they are. The standoff is added in the margin rule only.
   - **Why both.** A title with a large standoff would otherwise get a margin that the shared-title check then rejects.
3. **Only measured text widens a margin (the maintainer's decision).** Only plots whose labels on that side are measured text count toward growth:
   - `ticktext`;
   - category strings;
   - `categoryarray` entries.
   
   A plot whose labels come from the four-character plain-number guess, numbers written as text included, counts as needing no more than the default. The guess is deliberately generous. A plain numeric axis with outside ticks and a title comes out at 63.4 px, although such labels fit at 60 px today, so letting the guess widen margins would push nearly every figure a few px wider.
4. **The margin.** The margin is the default (`DEFAULT_MARGIN`: 60 left, 20 right), or the largest need less the room already inside the plot area, whichever is larger. It never goes below the default.
5. **Unknown.** If any plot that faces the side gives `undefined` (unknown labels), that side keeps its default. The rule never guesses.
6. **Cap.** My call: a side grows to at most one third of the figure width. A capped side emits a new warning, `margin-capped`, naming the side, the plots, and the room they needed. `sharedTitle` then decides as it does today, so a title that still does not fit stays one per row.
7. **The caller's margin.** A side the caller set, through the `compose` options or the recipe's `options.margin` (merged per side as `composeRecipe` does today), is used exactly as given. The other sides still follow the rule.

The figure's width and height stay as given. A wider margin narrows the plot area, and every plot narrows with it, so rows stay aligned.

**Where it goes in compose.** `composeTreeOnce` converts pixels to paper units from the margins at its start (`margin0` and `plotPx`, used for guide strips and gaps), so the margin must be known before layout. Which plots face an edge comes out of layout, so the builder may lay out twice when the margin changes: once at the default, then at the sized margin. The second pass cannot change which plots face the edge, because only fractions move. That fits the speed budgets if `test/recipe/perf.test.ts` still passes (its 2 ms fastest-of-30 compose and its 10 ms nine-panel budget). A single pass is better if the builder finds one.

**Editor.** The editor composes through `composeRecipe`, so it gets the same margin.
- **The drawn-margin hint.** The editor keeps a hint of the margins Plotly drew last (`drawnMargins`). When converting a dragged guide, the hint replaces the composed margins: `at = internal.drawnMargins ?? margin`.
- **After a label edit.** When a label edit grows the margin, the first render places a dragged legend or colour bar with the old margins. The editor's existing corrective render (`followMargins`) moves it one render later. It allows one correction per render, shared with legend-size corrections.
- **My call (builder check 4).** That one-render jump is accepted and needs no change. It is how the editor already handles a margin Plotly widens. One editor test pins that the guide ends where it was dropped after such an edit.

## 5. The estimate fixes (A's findings, measured on both bundles)

Both make `yLabelWidth` (`src/collect/room.ts`) return too little. With margins sized from it, both would leave labels clipped.

1. **Numbers written as text.** For example, `y: ['1', '2']` from a CSV. Plotly reads such text as numbers unless `autotypenumbers` is `'strict'`, and with an explicit `type: 'linear'` or `'log'`, and draws labels such as "1.5". The estimate measured "1", and a shared title ran 7.3 px into the labels.
   - **Fix:** unless the axis type is explicitly `category` or `multicategory`, or `autotypenumbers` is `'strict'`, when any data string reads as a number (Plotly's `isNumeric`), the width is the larger of the measured strings and the plain-number estimate. Formatted numbers stay unknown. This holds whichever type Plotly picks.
   - **No margin growth.** Such an axis counts as the plain-number guess, so it widens no margin (section 4, step 3). The fix still keeps a shared title off its labels.
2. **Categories that are only in `categoryarray`.** A `categoryarray` entry missing from the data is drawn when it falls inside the range. For example, `['a', 'a very long category name', 'b']` over data `a` and `b`. The estimate never measured it, and the title overlapped it by 137.6 px.
   - **Fix:** on an axis that is or may be categorical, when `categoryarray` is an array and `categoryorder` is `'array'` or unset (Plotly's default is `'array'` when an array is given), its string entries are measured with the data strings. An entry outside the drawn range is measured too. That over-estimates, which is the safe direction.

Because `yLabelWidth` is being changed, its release-review declines get unit tests of their own: a `tickmode` other than `'array'`, an empty label, and a label that is not a string within the `tickvals` range (open issues, "Tests that could be stronger").

## 6. Acceptance

All browser checks run on plotly.js 2.35.2 and 4.3.0. Each is decided from what Plotly draws.

1. **`long-axis-labels` at the default margin** (960 × 640):
   - every outer y tick label's box lies inside the figure;
   - `disp` is drawn exactly once, shared, and no native y title is visible;
   - both rows' plot-area left edges are equal;
   - every axis's range equals that of an independent composition with axes kept, drawn at the same final panel dimensions (the scale oracle's control).
2. **No growth where labels fit.** Two cases keep exactly the default margins:
   - the same composition with the long labels replaced by plain numbers;
   - a bench-style plot with plain numbers, outside ticks and a y title.
   
   The parity benchmark's existing short-label control (`ticktext` such as "a 100") is measured text. It may grow, by about 9 px.
3. **The caller's margin.** `margin: { l: 60 }` keeps 60 px, and its titles fall back to one per row, as today. `margin: { l: 260 }` still draws one title.
4. **Unknown labels.** A date y axis, and a `tickformat` axis, keep the default margin.
5. **Cap.** Labels longer than one third of the figure width cap the margin there and emit `margin-capped`. The figure size is unchanged.
6. **Right side.** A rightmost plot with `yaxis.side: 'right'` and long labels widens `margin.r`. One with a legend strip to its right does not.
7. **Estimate fixes.** For numeric-text y data and a middle `categoryarray` entry, every label is fully visible, and a shared title touches no label.
8. **One decision.** `composeRecipe` in Node and the editor's figure have the same `layout.margin` for the same recipe, sources and size.
9. **R parity.** In `bench/cases.ts`, `long-axis-labels` becomes `match`, its reason is removed, and the JS self-checks expect one drawn y title at the default margin. The report shows 21 match, 0 partial, 20 unsupported on both bundles.

## 7. Docs to update

- **README:** "Differences from patchwork" (the margin sentence and the partial), the "Checked against R" feature line, and a line that default left and right margins grow to fit outer labels while a set margin is kept.
- **`docs/benchmarks/v0.3-open-issues.md`:**
  - close the `long-axis-labels` row and the two estimate rows;
  - add the cap and `margin-capped` to the decisions table, with its cost: very long labels still clip at the cap.
- **The release note:** the next version's note gets the behaviour change (plots with long outer labels are narrower than before), whichever version ships it.

## 8. Left to the builder

- One layout pass or two, within the speed budgets.
- How the plots facing an edge are found from the layout's rects and domains.
- The warning's exact message.
- Where the tests live, following the existing files: `test/collect/room.test.ts`, `test/compose*.test.ts`, `test-render/axis-collection.test.ts`, `e2e/03-parity.e2e.ts`.
