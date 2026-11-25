# js-patchwork guides: colour bars and draggable guides — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** js-patchwork draws each panel's continuous colour bar beside its own panel, with room set aside the way R patchwork sets it aside. Identical bars in a collected scope are shown once, where no legend click can leave a drawn trace without its bar. Each plot keeps its own legend beside it, as R patchwork does, and `guides: 'collect'` pools legends. In the editor, every legend and colour bar can be dragged, and the dropped position is saved in the recipe.

**Division of labour:**
- **Plotly** draws guides and drags them; its drag events are already correct on both bundles.
- **js-patchwork decides:**
  - whether a trace really draws a bar;
  - where a bar fits;
  - when two bars are the same guide;
  - how a saved recipe restores a dragged position.

This works for any Plotly host, easyCris included.

**Architecture:**
- **M1 (Tasks 1–7) is compose-only.**
  - It starts by fixing the R acceptance criteria (Task 2).
  - A new `src/guides.ts` then:
    - detects bars with a per-type rule table pinned against what Plotly actually draws;
    - normalizes legacy colour-bar titles;
    - places bars;
    - computes guide identity.
  - Room for a bar is added to its grid track before the weights are shared out, so the plotting areas keep their weights, as in patchwork.
- **M2 (Tasks 8–11, amended after M1):** per-panel legends, as patchwork keeps them. Each legend stands in its plot's guide strip with that plot's colour bars, and collect scopes pool legends.
- **M3 (Tasks 12–14):** legend and colour-bar positions are stored and dragged, plus `resetGuides()`, docs and the headed run.
- **M4, shared colour scales,** was detailed and built after the maintainer's go-ahead (2026-11-24).
- Every milestone ends in the v0.2 gate.

**Tech Stack:** As v0.2.
- TypeScript 5.9.3, tsup 9.0.0, Vitest 5.1.1 and Node 22.
- playwright-core 1.57.0.
- plotly.js-dist-min 2.35.2 (`plotly2`) and 4.3.0 (`plotly4`).
- R 4.6.0 with patchwork 1.3.2 and ggplot2 4.0.3 for the head-to-head.
- R plotly 4.12.1, only to regenerate one committed fixture.

**Spec:** `docs/superpowers/specs/2026-11-23-js-patchwork-v0.2-editor-design.md`, amended by Task 1 with this plan's Design section. Until Task 1 lands, the Design section is the authority wherever the two disagree.

**Review history:**
- This revision merges reviewer B's review (2026-11-24) into the first draft.
- Each B finding was re-checked:
  - by rendering on both bundles;
  - by reading the code;
  - by measuring R's rendering.
- The verdicts are in "Review merge" at the end.
- The M2 amendment was reviewed again after M1; its verdicts are in "Plan review of the M2 amendment".

## Feature map: what Plotly already does, what we do, what this plan adds

The Plotly column was measured on 2026-11-24 in headless Chromium on 2.35.2 and 4.3.0, by schema reads, renders and real drags. The two versions differed only where a row says so.

| Guide feature | Plotly 2.35.2 and 4.3.0 | js-patchwork today | This plan |
|---|---|---|---|
| Does a trace draw a bar? | Depends on type, visibility, mode and colouring. The resolved `showscale` is **not** a reliable oracle, because `legendonly` heatmaps and scatters resolve `true` but draw nothing. The full truth table is in Design. | `showscale: true` and the heatmap-family default are refused. An implied bar (`colorbar: {}`) slips through to the figure's right edge. | M1, Task 3: a per-type rule table, pinned against the drawn `g.colorbar` count on both bundles |
| Legacy title strings (`colorbar.title: "mpg"`, `titlefont`), as written by R's ggplotly | Plotly 2 draws the title; **Plotly 4 drops it**. The ticks (15, 20, 25, 30) draw on both. | Passed through unchanged | M1, Task 4: normalized on a copy |
| Colour bar geometry | `x`, `y`, `xref` and `yref` (`paper` or `container`), anchors, `xpad` and `ypad` (10), `len` and `lenmode`, `thickness` (30 px) and `thicknessmode`, `orientation` (`v` or `h`), and `title.side` | Nothing is written | M1, Task 4 |
| Room for guides | Auto-margin works only at the figure's outer edges: a bar at x=1.02 widened the right margin from 20 to 93 px, and a bar inside the plot area got nothing. There is never any room between panels. | No room. Plotly's auto-margin shrinks every panel. | M1, Task 5: room is added to the track, so the plotting areas keep their weights. In R, `p3_bar \| p1` has panels of 392 and 393 px. |
| Collected guides | Not a Plotly concept. R patchwork drops a guide only when its whole drawn form is `all.equal` to an earlier one (`patchwork:::collapse_guides`). | Legend entries are deduplicated per scope. | M1, Task 6: the drawn representation is compared, conservatively. |
| Legend per plot (R patchwork's default) | Several legends (`legend`, `legend2`, …), each placed by `x`/`y`; `trace.legend` and `shape.legend` route entries | One legend at the figure edge, holding every plot's entries, even with `guides: 'collect'`. A source's `layout.legend` is dropped (`src/merge.ts:17`). | M2 (Tasks 8–11) |
| Legend drag (`edits.legendPosition`) | `plotly_relayout {"legend.x", "legend.y"}` (or `legend2.x`…) in paper fractions of the plotting area the drag was measured against (outside 0–1 beyond it), with the anchors unchanged (Task 13, measured) | The flag is off. | M3, Task 13 |
| Colour bar drag (`edits.colorbarPosition`) | `plotly_restyle [{"marker.colorbar.x", "marker.colorbar.y"}, [i]]`, or `colorbar.x` and `colorbar.y` for the heatmap family | The flag is off, and those restyle keys are ignored (`src/editor/map-events.ts:262`). | M3, Task 13 |
| A source's own secondary legends (`legend2`…) | Drawn as `g.legend` and `g.legend2`. Dragging `legend2` emits `legend2.x` and `legend2.y`. | Refused (`src/remap.ts:358`, `:392`, `:396`). | Stays refused; compose assigns legend ids itself (M2) |
| Shared colour scale (`coloraxis`) | One bar for many traces | Refused before M4; composed since. | M4 |
| Title text edits (`legendText`, `colorbarTitleText`) | Available | Off | Not planned |
| Default overlap | Plotly's default legend and a default bar both sit at x=1.02 and overlap. | Happens via the loophole. | M1 removes it: bars sit in panel strips. M2 puts each legend in its own plot's strip. |

## Design (amends the v0.2 spec in Task 1)

**Which traces draw a bar.** These cases were measured on both bundles; the drawn count is the oracle.

| Case | Draws a bar |
|---|---|
| heatmap, contour, histogram2d, histogram2dcontour (default) | yes (host: the trace) |
| contour or histogram2dcontour with `contours.coloring: 'none'` | **no** |
| contour with `coloring: 'lines'` | yes |
| any trace with `visible: 'legendonly'` or `false` | **no** (`legendonly` still resolves `showscale: true`) |
| scatter, scattergl, bar or histogram: `marker.colorbar: {}`, or `marker.showscale: true` | yes (host `marker`), **even with a scalar `marker.color`** |
| scatter or scattergl with a `mode` lacking `markers` (`lines`, `text`, `none`) | **no** (marker attributes are not used) |
| scatter or scattergl with **no `mode`** | Plotly picks `lines+markers` below 20 points and `lines` from 20 up. The point count is the shorter of `x` and `y`, or `y` alone. So: **yes below 20 points, no from 20** (measured at 19, 20 and 50 on both bundles) |
| numeric `marker.color` with neither `colorbar` nor `showscale` | no |
| funnel `marker.colorbar` | **no** |
| treemap, sunburst, icicle: `marker.colors` plus `colorbar: {}` or `showscale: true` | yes (host `marker`; note `colors`, plural) |
| treemap `marker.colors` plus `colorscale` only | no |
| parcoords or parcats `line.showscale: true` or `line.colorbar: {}` | yes (host `line`) |
| an `opacity: 0` helper trace with a bar (ggplotly) | yes; the trace is preserved |
| explicit `showscale: false` on the host | no |

- `visibleColourBars(trace, visible)` implements this table for js-patchwork's supported trace list (`src/remap.ts:7`), and only for that list.
- `visible` is the trace's **final** visibility, after the recipe's legend-click overrides.
- A type outside the table never draws.

**Refusals that stay.** Each stays refused with `unsupported-feature`:
- `coloraxis` until M4, which composes it;
- a bar whose `xref` or `yref` is `'container'`, consistent with the annotation rule.

**Legacy titles.** On a copy, never on the source, each bar host's legacy keys become their current form:
- a string `title` becomes `title: { text }`;
- `titlefont` becomes `title.font`;
- `titleside` becomes `title.side`.

Then the legacy keys are removed. Only colour-bar hosts are touched.

**Placement.**
- **Vertical bars** (the default orientation) go in the strip to the right of their panel:
  - `xref`/`yref: 'paper'`;
  - `x` = the strip's left edge, `xanchor: 'left'`;
  - `y` = the panel's vertical centre, `yanchor: 'middle'`;
  - `len` = the source `len` × the panel height (fraction mode). `lenmode: 'pixels'` is kept.
- **Horizontal bars** mirror this, in a strip below the panel.
- **Several bars in one panel** are stacked in the strip with equal shares.
- **Sources that set their own bar position.** If a source sets `x` or `y`, the position is mapped from the source's paper into the panel, as annotations are. The bar floats and gets no strip.

**Room (patchwork semantics).**
- `guideStrip(trace bars, plot)` gives a bar's strip in px: thickness + 2 × `xpad` + a label allowance. The allowance is the larger of:
  - four tick characters: 0.6 × the tick font size (12 by default) × 4;
  - the title: 0.6 × the title font size (14 by default) × its length;
  - or the longest `ticktext` entry, when there is one.
- **Strips are fixed space added to grid tracks before the weights are shared out:**
  - In each composition, a column track's strip is the largest strip among the children whose area ends in that column: a direct panel's own strip, or a nested group's trailing strip (amended at Task 7; see below). A row track's bottom strip is defined the same way.
  - The plotting areas (axis domains) get the composition's space minus gaps and strips, split by the weights. So the weights keep sizing the plotting areas, as in patchwork, and panels in one column share one strip and stay aligned.
  - **Amended at Task 7 (from R's measurement).** A nested group's trailing strips, on its last column and last row, join its parent's tracks, as patchwork aligns guide space across levels. The group is then laid out in its whole cell, with its last strips at least the parent's. In `((p1 / p2) | p3_bar) / p4`, p4's panels end where p3's panel ends and the guide column stays empty below. That inherited floor is sized and capped by the parent and is not capped again (M1 gate).
  - Before a strip's bars, the strip leaves room for the panel's own axis labels on that side: its bottom x axes for horizontal bars, and a right-side y axis for vertical ones (`axisRoom`, M1 gate).
- **Pixels become fractions of the plot area**, which is what paper coordinates measure:
  - the width is `width − margin.l − margin.r`, and the height is `height − margin.t − margin.b`;
  - both use compose's own final margins (title, subtitle and caption bands included), with `options.width`/`height`, or Plotly's default 700 × 450;
  - when the figure shows a legend at Plotly's default place (outside the right edge), Plotly's auto-margin takes the legend's width from the plot area, so a legend allowance is subtracted first: 40 px + 0.6 × 12 × the longest entry's length.

  Dividing by the whole figure width would make strips about 11% too narrow at the defaults.
- **Cap.** The strips of one composition take at most 35% of its width (or height). Beyond that, each strip is scaled down, and the panels involved get a `guides-crowded` warning.
- **Meta.**
  - `PanelMeta.rect` stays "the plotting area".
  - `PanelMeta.cell` (new, additive) is the plotting area plus its strip.
  - The slot rect for a panel (the editor's card) is `cell`, so a card covers its plot and its guide.
- **Equal sizes is unchanged and stays independent of the sources.** It writes equal weights, and equal weights give equal plotting areas within a composition, with or without bars. `src/recipe/sizes.ts`' recipe-only rects keep their relative sizes; their docs say that strips are extra.

**Collected bars.**
- A bar's identity is its drawn representation, compared conservatively, in the spirit of patchwork's `all.equal`. It is built from:
  - orientation;
  - the effective colour scale (with `reversescale` applied);
  - the resolved range: `cmin`/`cmax`/`cmid` or `zmin`/`zmax`/`zmid`, or the data min and max when every value is a finite number;
  - the tick specification: `tickvals`, `ticktext`, `tickformat`, `tickprefix`, `ticksuffix`, `nticks`, `dtick`, `tick0` and `exponentformat`;
  - the title text and font;
  - `len`, `lenmode`, `thickness` and `thicknessmode`;
  - every other setting of the bar except its place (`labelalias`, `tickformatstops`, keys added later), in any key order (M2 review F2).
- When any part cannot be resolved, the bar is **unique**: it is never merged. A `histogram2d` range without `zmin` and `zmax` comes from its bins, so it is never resolved (M2 review F1).
- **Representative.** The first trace in panel creation order whose bar draws after the recipe's visibility is applied. The others with the same identity get `showscale: false`. Hiding the representative hands the bar to the next visible one. *M2 review F4:* a bar merges into an earlier standing one only when that one's trace stays drawn whenever its own is: no legend click can hide it on its own, or the same click hides both (one legend group under `togglegroup`). Otherwise both stand.
- **Strip.** A `collect` scope's distinct bars stand in one strip on the scope's right. That strip is added before the scope's children are laid out, as a track strip is added at the top level.

**Legends (M2, amended after M1).** The measurements behind each rule are at the top of M2.
- **Each plot keeps its own legend beside it,** as R patchwork does by default, and a collect scope pools its plots' legends into one. Each is one Plotly legend: `legend`, `legend2`, … in creation order.
- **Whether a plot shows a legend** is Plotly's own decision for that source drawn alone, with Plotly's counting ported exactly (Task 9). So a single-trace plot shows none, as it would alone.
- **A collect scope** shows its legend when any of the plots its design places lists an entry. It pools every listed entry, and identical entries merge, as today, except under `groupclick: 'toggleitem'` (M2 review F3). A trace Plotly drops for lack of data lists nothing (M2 review L2).
- **Pies keep their own legends.** Each legend's pie-like traces get their own legend group, because Plotly de-duplicates slice labels across legends only within a group. A slice click stays figure-wide.
- **Placement** follows R:
  - a vertical legend stands in its plot's right strip, centred on the plot;
  - with colour bars, the legend goes above them, with one left edge;
  - a horizontal legend goes under the plot;
  - a scope's legend stands in the scope's strip.
- **Room:** a strip is as wide as its legend or its bars, whichever is wider, from a size estimate fitted to Plotly's drawn boxes. The figure-edge legend and M1's legend allowance go away.

**Dragged positions (M3).** The maintainer chose that a dragged guide stays where it was dropped, as a page position.
- **Legend:**
  - `RecipePanel.legend` or, for a collect scope's legend, `RecipeComposition.legend`: `{ x: number; y: number; xanchor: 'left' | 'center' | 'right'; yanchor: 'top' | 'middle' | 'bottom' }`, with `x` and `y` in page fractions;
  - the anchors are the ones the legend had when it was dragged, read from the live layout, because Plotly reports a drag against the current anchors. Compose writes `middle` or `top`, and Plotly's default is `auto`, so a legend redrawn without its anchors would jump by up to its height (M2 plan review, I5);
  - applied to that legend's `x`, `y`, `xanchor` and `yanchor`, converted to paper coordinates with compose's final margins and size (Task 13 ruling: container coordinates keep a guide put, but Plotly's auto-margin then pushes the plotting area clear of it, so a guide dropped over the plot would squeeze it; measured on both bundles);
  - a dragged legend floats and gives up its strip room.
- **Colour bar:**
  - `RecipePanel.colorbars?: Record<string, { x: number; y: number; xanchor: string; yanchor: string }>`, keyed by the trace owner key, with the anchors the bar had when dragged (compose anchors a horizontal bar at `yanchor: 'top'`);
  - applied as `x`, `y`, the anchors, `xref: 'paper'` and `yref: 'paper'`, converted as for legends;
  - a dragged bar floats: its strip is not reserved, and its `len` stays the automatic one: its fraction of its plot's (or collect scope's) span, as if it stood alone in its strip.
- **Floating bars are an internal parameter of `composeTree`, not a public `ComposeOptions` field.** The public surface is the recipe setters and the editor's `resetGuides()`.
- **Bounds.**
  - In the editor, a drop is clamped so its anchor point stays inside the figure's container. It is converted with the plotting area of the render that emitted the event: by the time Plotly emits it, Plotly has redrawn the guide and may have moved the plotting area (Task 13, measured).
  - `composeRecipe` also clamps a stored position to the container bounds it can compute from its own size and margins. A hand-edited `1e9` therefore can't put a guide off the page.
- **Reset.** `resetGuides()` (history cause `reset-guides`) removes every stored legend and colour-bar position in one history step.
- **Staleness.** A stored bar whose trace no longer resolves, or no longer draws a bar, is skipped with `stale-override`.

**Unchanged.**
- The recipe stays at `version: 1`, with optional keys added to the strict whitelists.
- Meta stays at `'0.2'` with additive fields.
- R stays confined to fixtures and the benchmark, and Plotly stays host-supplied.

## Global Constraints

Everything in the v0.2 plan's Global Constraints applies:
- zero runtime dependencies;
- no DOM or Plotly in `src/` outside `src/editor/`;
- only `src/editor/plotly-facts.ts` reads `_fullLayout` (`_size` `l`, `t`, `w`, `h`);
- immutability, and both bundles in every browser test;
- one commit per task, and **no push without the maintainer's go-ahead**;
- MIT, with no copied patchwork code.

Additions:
- **Branch:** `feat/v0.2`, as the maintainer chose on 2026-11-24.
- **`ComposeWarningCode`** gains `guides-crowded`. **No new `RecipeError` codes.**
- **Naming.** Data keys use Plotly's spelling (`colorbars`, matching Plotly's `colorbar`). Functions and prose use the repo's British spelling (`setColourBarPosition`, `visibleColourBars`), as `src/` already does with `visibleColourBars` beside `edits.colorbarPosition`. The README states the rule (Task 14).
- **New public names:**
  - `setLegendPosition`, `setColourBarPosition`;
  - `RecipePanel.legend`, `RecipeComposition.legend`, `RecipePanel.colorbars`;
  - `PanelMeta.cell`, `ComposeMeta.legends`;
  - the editor method `resetGuides(): CommandResult`, run through the editor's existing `run` guard, so it answers `not-ready` mid-render.
- **New feature ids:**
  - compose: `compose-colour-bars`, `compose-collected-colour-bars`, `compose-legends-per-panel`;
  - editor: `editor-legend-drag`, `editor-colorbar-drag`, `editor-reset-guides`.
  - Coverage counts go from `[19, 34, 3]` to `[22, 37, 3]` as each id lands.
- **Fixture:** `test/fixtures/ggplotly-p3-bar.json`, generated once by `bench/r/ggplotly-fixture.R` and committed. Tests never run R for it.
- **Parity acceptance is declared before the code (Task 2).** A declaration may change only through a ledgered Ruling explaining why the predeclared outcome was wrong. "Update to whatever was measured" is not allowed.

## Review Focus

1. **Bars that resolve but don't draw, and bars that draw from unexpected keys:**
   - `legendonly` and `visible: false` traces;
   - `coloring: 'none'`;
   - lines-only scatters, and scatters with no `mode` and 20 or more points;
   - funnel;
   - treemap `marker.colors`;
   - a scalar `marker.color` with a `colorbar`.

   Getting one wrong either reserves an empty strip or lets a bar overlap the next panel. Test: Task 3, `matches the drawn colour bars for every case in the truth table` (render, both bundles).
2. **Which plots show a legend, and what each lists:**
   - heatmap-only plots;
   - single-entry plots, and one trace with `showlegend: true`;
   - a hidden trace beside a shown one;
   - shapes with `showlegend: true`;
   - pies, including two pies with the same labels in two legends;
   - `layout.showlegend: false`.

   Getting it wrong draws an empty legend box with reserved room, hides a legend the plot had, or empties a pie's legend. Tests: Task 9, `matches Plotly's legend decision for every case in the table` and `lists both pies' slices, each in its own legend` (render, both bundles).
3. **Equal weights with and without a bar.** `p3_bar | p1` must give equal plotting areas within 2 px, as R does (392 and 393 px). Test: Task 5, `keeps equal plotting areas when one panel has a bar` (render, both bundles).
4. **Collection that merges different scales or legends, or loses the bar when the representative is hidden.** A `keep` child inside a collect scope keeps its own legend (Task 9). Test: Task 6:
   - `keeps bars with different tick labels, ranges or directions apart`;
   - `hands the collected bar to the next visible trace`.
5. **An inverted y in drag mapping.** It shows only when the top and bottom margins differ. Test: Task 13 drags with `options.margin { t: 90, b: 30, r: 200 }` and checks the redrawn position on both bundles.

---

## Milestones

The 14 tasks run in three milestones (M2 amended after M1 to put per-panel legends before dragging); M4, outlined at first, adds Tasks 15–16 after the go-ahead. Each milestone ends at the v0.2 plan's **gate** ("Milestones → The gate", steps 1–6, unchanged):
- two `feature-dev:code-reviewer` agents in parallel (A: bugs and failure modes; B: conformance);
- triage;
- Critical and Important findings fixed test-first;
- Minor findings ledgered;
- `Milestone M<n>: complete`.

The maintainer's standing authorization for gate fixes applies (2026-11-23).

| Milestone | Tasks | What exists at the gate | Gate verification |
|---|---|---|---|
| **M1 — Colour bars drawn per panel** | 1–7 | spec amendment, predeclared acceptance, the detector, legacy titles, placement, track strips, collection, fixtures and walkthroughs | `npm test && npm run typecheck && npm run test:render`, then `npm run e2e` from a clean `bench/out` |
| **M2 — Per-panel legends** (amended after M1) | 8–11 | predeclared R legend placement, which plots show a legend, one Plotly legend per plot or collect scope, legend room and stacking with bars, test selectors, walkthrough | `npm test && npm run typecheck && npm run test:render`, then `npm run e2e` from a clean `bench/out` |
| **M3 — Draggable guides** | 12–14 | stored legend and bar positions, floating guides, legend and bar drags, `resetGuides()`, docs, headed walkthroughs | as M2 |
| **M4 — Shared colour scales** (detailed after the go-ahead) | 15–16 | shared colour axes renamed, placed and collected; colour-axis bar drags; docs | as M2 |

**The parity run is red from Task 2 until Task 7, by design.**
- Task 2 declares the outcomes M1 must reach, and Task 7 is where they turn green.
- The red run must still complete: Task 2 turns a refused compose into that row's result instead of an abort.
- Tasks 3–6 gate on unit and render tests.
- Between Tasks 3 and 5, a composed bar is drawn but its room is not reserved yet, so it may overlap its neighbour.

**How feature-dev maps onto this plan.**
- Discovery, exploration and questions ran on 2026-11-24: three explorer reports, the Plotly survey, the maintainer's answers, and reviewer B's review, merged.
- The architecture is the Design section.
- Implementation is the tasks, test-first.
- Quality review is the gates.

---

## M1 — Colour bars drawn per panel

### Task 1: Amend the spec; commit the plan

**Files:**
- Modify: `docs/superpowers/specs/2026-11-23-js-patchwork-v0.2-editor-design.md`
  - §2: per-panel colour bars and draggable guides are in scope; per-panel discrete legends and `guideArea()` stay in v0.3 unless M4 is approved. (Since amended: per-panel legends moved into M2, and M4 composes shared colour scales; `guideArea()` stays in v0.3.)
  - §5: the recipe fields `legend` and panel `colorbars`.
  - §9: rows in the drag table for the legend and colour bars.
  - §11: replace "cannot draw colour bars yet", and add the predeclared acceptance.
  - §13: update the deferred list.
- Add: this plan.

- [ ] **Step 1: Write the amendments** from the Design section, citing section numbers in the commit body.
- [ ] **Step 2: Commit** `docs: plan and spec for per-panel colour bars and draggable guides`.

### Task 2: Declare the R acceptance criteria first

**Files:**
- Modify:
  - `bench/plots.ts`: `p3_bar` = p3 with `marker.showscale: true` and `colorbar.title.text 'mpg'`; `p_guides` = `p3_bar` with `colorbar.len: 1`, for R's null-unit key height; and `p_guides_another` = `p_guides` titled `'another'`.
  - `bench/cases.ts`:
    - `collect-multiple-null` uses `['p1', 'p_guides', 'p_guides_another']`;
    - the three collect cases drop `reason: BARS_REASON`, because `e2e/03-parity.e2e.ts:134` requires a reason exactly when `expected !== 'match'`;
    - a new `expectedUpstream` field on the 14 upstream-guide cases, named below.
  - `bench/compare.ts`:
    - `export function barContainers(bars: Rect[]): number`. Bars form one container when their left edges are within 2 px and their boxes don't overlap vertically (for horizontal bars: top edges within 2 px, no horizontal overlap).
    - `Layout.legends` keeps meaning "guide containers, bars included" on both sides, and `compareLayouts` keeps comparing it (`compare.ts:99`). R already counts it that way (`parity.R`, `legends = length(unique(boxOf))`); only the JS measurement changes.
    - `declaredNote` is unchanged: a container note is still declared only for a partial row that requires `guides.colorbars`.
    - `checkExpectations` also gates `upstreamGuide.verdict` against `expectedUpstream`.
  - `e2e/03-parity.e2e.ts`:
    - `:45`: `legends` = `g.legend` groups + `barContainers(the bar boxes)`, instead of adding one per bar;
    - `:117`: a compose error becomes that case's row (`verdict: 'differs'`, note `JS compose failed: <code>`) instead of aborting the run, and the same for the upstream renders;
    - the upstream rows are rendered on the JS side with `p3` replaced by `p3_bar`, and `pw` rebuilt from it;
    - the R self-checks (`standard-addition` legends 0, and `collect-normal` `[colorbars, legends] = [1, 1]`) are unchanged, because they still hold under this meaning.
- Tests: `test/bench/compare.test.ts`, `test/bench/report.test.ts`

**Interfaces:**
- Produces: `Case.expectedUpstream?: Exclude<Verdict, 'unsupported'>`, required exactly when R renders an upstream-guide variant.
- Produces: `checkExpectations` reports `"<id>: upstream guide measured <v>, declared <d>"`.
- Produces: `barContainers(bars: Rect[]): number`.

**Predeclared outcomes**, the acceptance for M1 (their reasons go into the report):
- `collect-normal`, `collect-null-unit` and `collect-multiple-null` become `expected: 'match'` with `required: ['guides.colorbars']`. R draws one, one and two bars, each set in one container, and the containers are compared through `legends`.
- **The 14 upstream-guide cases** are `expectedUpstream: 'match'`. They are exactly the cases whose R expression uses `p3` or `pw`:
  - arithmetic: `standard-addition`, `adding-to-patchwork`, `add-patchwork-to-plot`, `nest-left`, `nest-right`, `stack-3`, `pack-4`, `complex`, `add-to-all`, `add-to-level`;
  - layout: `ncol`, `nrow`, `widths`, `heights`.

  b's measurement showed the bar and its container as their only difference. `long-axis-labels` and `multi-cell-collect` are not among them and keep their `partial` declarations.
- **Known limit, recorded in the report.** JS counts a legend and a bar as two containers, where R draws them in one guide box. No predeclared case mixes the two. M2's Task 8 replaces the measure with `guideContainers`.

Steps:
- [ ] **Step 1: Write the failing tests:**
  - `gates the upstream-guide verdict against its declaration`;
  - `barContainers counts stacked bars as one container and side-by-side bars as two`;
  - `fails the run when a predeclared match measures partial`.
- [ ] **Step 2: Run** `npx vitest run test/bench`. Expected: FAIL.
- [ ] **Step 3: Implement** the fixtures, the measurement, the per-case catch and the gate.
- [ ] **Step 4: Run** `npx vitest run test/bench`. Expected: PASS.
  - Then run `npm run e2e -- e2e/03-parity.e2e.ts` once. Expected: the run completes without aborting.
  - It fails only on the 17 predeclared rows, which measure `differs` (`JS compose failed: unsupported-feature`), because compose still refuses `showscale: true` until Task 3.
  - Record this red run in the ledger as the RED of M1's acceptance.
- [ ] **Step 5: Commit** `test(bench): predeclare the colour-bar acceptance and count bar containers`.

### Task 3: Detect colour bars by what Plotly draws

**Files:**
- Create: `src/guides.ts`, `test/guides.cases.ts`, `test/guides.test.ts`, `test-render/guides.test.ts`
- Modify: `src/remap.ts` (replace the guard at `:343-345`; keep the `coloraxis` and container-ref refusals), `test/remap.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type BarHost = '' | 'marker' | 'line'
  export function visibleColourBars(trace: Trace, visible?: unknown): BarHost[]
  export function barOf(trace: Trace, host: BarHost): Obj | undefined
  ```
  - `visible` defaults to `trace.visible`.
  - `''` is the trace itself.
  - The result implements the Design truth table for the supported trace list.
- Produces: `TRUTH_TABLE`, exported from `test/guides.cases.ts`: every case from the Design table as `{ name, trace, hosts: BarHost[] }`, shared by the unit and render tests.

- [ ] **Step 1: Write the failing tests:**
  - **Unit:** `implements the colour-bar truth table`, one assertion per case.
  - **Render:** `matches the drawn colour bars for every case in the truth table`. On both bundles, render each case alone and assert `visibleColourBars(trace).length === document.querySelectorAll('.infolayer g.colorbar').length`. The drawn count is the oracle; the resolved `showscale` is not used.
  - `composes a trace that draws a bar without throwing`. Placement arrives in Task 4 and room in Task 5, so until Task 5 a composed bar may overlap its neighbour.
  - The truth table includes scatters with no `mode` at 19, 20 and 50 points, and `mode: 'none'` and `'text'`.
- [ ] **Step 2: Run** `npx vitest run test/guides.test.ts`, then `npm run test:render -- test-render/guides.test.ts`. Expected: FAIL (not defined).
- [ ] **Step 3: Implement** the table as per-type rules:
  - mode, including Plotly's default by point count;
  - `coloring`;
  - `colors` versus `color`;
  - funnel;
  - visibility.
- [ ] **Step 4: Run** `npm test && npm run test:render`. Expected: PASS. Rewrite the existing tests that pinned "visible colour bars are not supported", with a Ruling each.
- [ ] **Step 5: Commit** `feat(guides): detect colour bars by what Plotly draws`.

### Task 4: Normalize legacy titles; place bars beside their panel

**Files:**
- Modify: `src/guides.ts`, `src/remap.ts` (the traces map at `:241-264`), `test/guides.test.ts`, `test/remap.test.ts`, `test-render/guides.test.ts`
- Create: `bench/r/ggplotly-fixture.R` (writes the fixture from `ggplotly(p3_bar)` with R plotly 4.12.1; header credits) and `test/fixtures/ggplotly-p3-bar.json` (committed)

**Interfaces:**
- Produces: `export function normalizeBar(bar: Obj): Obj`. It returns a copy with the legacy keys converted (Design), or the same object when there is nothing to convert.
- Produces:
  ```ts
  export interface GuideFrame { panel: Rect; strip: Rect; orientation: 'v' | 'h' }
  export function placeColourBars(bars: Obj[], frame: GuideFrame): Obj[]
  ```
  It writes the Design placement. A source-positioned bar is mapped and marked floating.
- Produces: `remapPanel(figure, rect, alloc, id, frame?: GuideFrame)`. Task 5 always passes `frame`.

- [ ] **Step 1: Write the failing tests:**
  - `normalizes a legacy string title, titlefont and titleside on a copy`;
  - `leaves a current title object untouched`;
  - `places a vertical bar in the strip, centred on the panel, with len scaled to the panel`, with exact numbers;
  - `places a horizontal bar under the panel`;
  - `stacks two bars of one panel`;
  - `maps a source bar's own x and y into the panel and marks it floating`;
  - `keeps lenmode pixels`;
  - `never mutates the source` (deep-frozen);
  - `remapPanel writes the placed bar when given an explicit frame`. This is a unit test; compose passes frames only from Task 5.
  - **Render, both bundles:** `shows ggplotly's bar title and ticks on both bundles`. Composing the fixture alone gives:
    - one bar with title `mpg` and ticks `15`, `20`, `25`, `30`;
    - the opacity-0 helper trace preserved.

    The bar's position inside its cell is asserted in Task 5.
- [ ] **Step 2: Run** `npx vitest run test/guides.test.ts`, then the render test. Expected: FAIL. Without normalization, Plotly 4 shows no title, as measured on 2026-11-24.
- [ ] **Step 3: Implement** it, and generate and commit the fixture: `Rscript bench/r/ggplotly-fixture.R`.
- [ ] **Step 4: Run** `npm test && npm run test:render`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(guides): normalize legacy bar titles and place bars beside their panel`.

### Task 5: Room in the grid tracks (patchwork semantics)

**Files:**
- Modify:
  - `src/guides.ts`;
  - `src/geometry.ts` and `src/placement.ts` (track strips before the weights are shared out);
  - `src/compose.ts` (the walk at `:49-96`, `PanelMeta` at `:152`, slots);
  - `src/types.ts` (`PanelMeta.cell`, `guides-crowded`);
  - `src/recipe/sizes.ts` (a doc note only: the strips are extra).
- Tests: `test/geometry.test.ts`, `test/compose.test.ts`, `test-render/guides.test.ts`

**Interfaces:**
- Produces: `export function guideStrip(bars: Obj[], orientation: 'v' | 'h', plot: { width: number; height: number }): number`, in px, using the Design formula.
- Produces: `areaRect` and the track sizing take an optional `strips: { cols: number[]; rows: number[] }` (fractions of the container). The weights share out the space left after gaps and strips. The cap and `guides-crowded` follow Design.
- Produces: `PanelMeta.cell`. A panel's slot rect equals its `cell`.

- [ ] **Step 1: Write the failing tests:**
  - `adds a column's widest strip after its plotting areas, before the weights are shared`, with exact fractions;
  - `keeps equal plotting areas when one panel has a bar`:
    - unit: `p3_bar | p1` domains are equal widths;
    - render, both bundles: the plotting areas are within 2 px of each other, as R's 392 and 393 px are, and the bar's box is inside p3's cell and clear of p1's tick labels;
  - `clears the neighbour's tick labels with a visible legend at default margins` (render, both bundles). The same `p3_bar | p1` is used with p1 showing a two-entry legend, so Plotly's auto-margin narrows the plot area;
  - `places ggplotly's bar inside its own panel's cell` (render, both bundles; the fixture composed as `p1 | fixture` and `fixture | p1`). This is the regression test for the loophole found on 2026-11-24;
  - `converts strip pixels against the plot area, not the figure width`: a unit test with exact numbers at 700 px and the default margins;
  - `aligns panels in a column to its widest strip`;
  - `caps strips at 35% and warns guides-crowded`: 4 × 1 at 600 px;
  - `leaves compositions without bars exactly as before`: every existing compose and geometry test passes unchanged.
- [ ] **Step 2: Run** `npx vitest run test/geometry.test.ts test/compose.test.ts`, then the render test. Expected: FAIL.
- [ ] **Step 3: Implement** it.
- [ ] **Step 4: Run** `npm test && npm run typecheck && npm run test:render`. Expected: PASS, including every editor card test, since the slots now cover their strips.
- [ ] **Step 5: Commit** `feat(guides): reserve bar room in grid tracks, as patchwork does`.

### Task 6: Collected colour bars

**Files:**
- Modify:
  - `src/guides.ts`;
  - `src/legend.ts` (reuse its scope walk);
  - `src/compose.ts`, and `composeTree`'s internal parameters (final trace visibility from the recipe);
  - `src/recipe/compose-recipe.ts`: it passes trace visibility into `composeTree` instead of applying it only afterwards for bars. Legend representatives are unchanged.
- Tests: `test/guides.test.ts`, `test/legend.test.ts`, `test/recipe/compose-recipe.test.ts`

**Interfaces:**
- Produces: `export function barIdentity(trace: Trace, host: BarHost): string | undefined`. `undefined` means unique, never merged.
- Produces: the representative is the first trace, in creation order, whose bar draws after the final visibility. The others get `showscale: false`.

- [ ] **Step 1: Write the failing tests:**
  - `draws identical bars of unlisted traces once in a collected scope` (named so after the M2 review);
  - `keeps bars with different tick labels, ranges or directions apart`. Cases: two ggplotly-style `[0,1]` bars with different `ticktext`; `reversescale`; different `cmin`;
  - `treats a bar with an unresolvable range as unique`;
  - `hands the collected bar to the next visible trace`. A recipe hides the first `p_guides` trace, and the second still shows its bar;
  - `puts the collected strip beside the scope`;
  - `does not collect across a keep boundary`.
- [ ] **Step 2: Run** `npx vitest run test/guides.test.ts test/legend.test.ts test/recipe/compose-recipe.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** it.
- [ ] **Step 4: Run** `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(guides): collect colour bars that draw the same guide`.

### Task 7: Walkthroughs and the parity run turns green

**Files:**
- Modify: `e2e/features.ts`, `e2e/01-compose.e2e.ts`, `e2e/99-coverage.e2e.ts` (`[21, 34, 3]`)

- [ ] **Step 1: Write the walkthroughs** `compose-colour-bars` (`p3_bar | p1` and `p1 | p3_bar`) and `compose-collected-colour-bars` (`collect-multiple-null`).
- [ ] **Step 2: Run** `npm run e2e` from a clean `bench/out`. Expected: PASS, with the predeclared rows from Task 2 matching. Any predeclared row that doesn't match is debugged as a defect first. Only a demonstrated error in the declaration changes it, via a ledgered Ruling.
- [ ] **Step 3: Commit** `test(guides): colour-bar walkthroughs; parity acceptance met`.

**→ M1 gate.**

---

## M2 — Per-panel legends (amended 2026-11-24, after M1 and its plan review)

**Why this moved ahead of dragging.** After M1, the maintainer pointed out that js-patchwork pools every legend into one box at the figure's right edge, which is not what R patchwork does. This was checked on 2026-11-24.
- **js-patchwork after M1:** one Plotly legend at the figure's right edge holds every plot's entries, whether or not the group collects.
- **The same check found a sizing bug.** M1's legend allowance assumes that figure-edge legend, and it counts heatmaps although Plotly never lists them. In heatmap | heatmap, each bar strip came out 88 px where 78.8 px is needed.

The milestone makes legends follow R:
- each plot keeps its own legend beside it;
- `guides: 'collect'` pools legends, as the user's choice;
- M3 then makes every legend draggable.

**R's placement, measured.** `bench/r/legend-boxes.R` ran on 2026-11-24 at 960 × 640 px. Its numbers are in device px, y down.

| Case | R draws |
|---|---|
| `pA \| pB` (vs; gear) | Two guide boxes. Each legend is centred on its own panel (centres 303.4, panels 303.35). The left edges are 14.6 px right of each panel. The panels are 370.3 and 370.3 px wide. |
| `(pA \| pB)` collected | One box at the right, the two legends stacked and centred as a group (303.4). The panels are 396.1 and 396.1 px wide. |
| `(pA \| pA)` collected | One box, one legend |
| `pA / pB` | Two boxes, each centred on its own panel. **Their left edges are equal (908.5).** |
| `pLB \| p1` (a shape legend and an hp colour bar in one plot) | One box: the legend above the bar, both left edges at 451.8. The panels are 386.3 and 386.3 px wide. |
| `pA` with `legend.position = "bottom"` `\| pB` | pA's legend is under its own panel, centred on it (248.9 vs 248.95). pB's legend is on the right. Both panels are 396.1 × 539.9 px. |
| `(pA \| ((pB \| pC) keep))` collected | Three boxes: pB's beside its panel, and pC's and the scope's collected box **drawn over each other** at x 908.5, y 270.2–336.6 |

**Plotly's legend rule, measured** on 2.35.2 and 4.3.0 (identical on both; the probe scripts are kept with the ledger).
- **Every figure alone:**
  - one listed trace shows no legend, and two show one;
  - `[showlegend: false, scatter]` shows `[scatter]`, because the hidden trace still counts;
  - one trace plus a shape with `showlegend: true` shows both;
  - a shape with `showlegend: true` alone shows its legend;
  - one trace with `showlegend: true` shows;
  - a pie or funnelarea alone shows, and with `showlegend: false` it doesn't;
  - `layout.showlegend: false` and `legend.visible: false` show none;
  - `layout.showlegend: true` shows a single trace, and with nothing listable draws nothing;
  - `visible: false` doesn't count, and `legendonly` does;
  - a shape with `visible: false` doesn't count, and with `legendonly` it does;
  - one trace in a legend group shows none, and two traces in one group show both.
- **Types:**
  - **listed by default:** scatter, scattergl, bar, histogram, box, violin, funnel, waterfall, candlestick, ohlc, pie, funnelarea;
  - **listed only with `showlegend: true`, and not counted otherwise:** heatmap, contour, histogram2d, histogram2dcontour;
  - **never listed, even when asked:** image, treemap, sunburst, icicle, sankey, parcoords, parcats, table, indicator.
- **Several legends:**
  - a secondary legend (`legend2`…) draws with a single entry, where `legend` needs two;
  - with `layout.showlegend: true`, every legend that lists an entry draws, and one whose traces all have `showlegend: false` draws nothing;
  - **`legend2.visible: false` hides every legend on 2.35.2** (it hides only `legend2` on 4.3.0), so compose never writes `visible`;
  - double-clicking an entry isolates within that legend only, and leaves `showlegend: false` traces alone, wherever they are routed;
  - in secondary legends Plotly names the entry text `legend2text` and the toggle `legend2toggle`, so selectors read `g.legend<N> text.legend<N>text`.
- **Pies:**
  - pie labels are de-duplicated across legends **within one legend group**. Two pies with the same labels in `legend` and `legend2` give `legend` [b, a] and draw no `legend2`;
  - with a legend group of their own, each legend lists its labels: [b, a] and [a, b];
  - a slice click still writes the figure-wide `layout.hiddenlabels`.

  So each legend's pies get a group of their own, and a slice click still hides that label in every pie, as v0.2's `sliceVisibility` already records it.
- **Size of the drawn box** (its `bg` rect), on both bundles. The text widths are of `M`, which is wide, and of lowercase letters:

  | Font | Height for 1, 2, 4 and 8 entries | Width for 1, 8 and 24 `M`s | Width for 8 lowercase letters |
  |---|---|---|---|
  | 10 | 29, 48, 86, 162 | 55, 118, 262 | — |
  | 12 | 29, 48, 86, 162 | 56, 132, 306 | 97 |
  | 16 | 34, 58, 106, 201 | 60, 161, 392 | — |

  - A title row adds 19 px at 12 px.
  - A horizontal legend's entries are laid side by side, in one 29 px row.
  - A legend whose box passes the plot area's edge pushes Plotly's auto-margin: at `x = 0.9`, a 24-character entry made the right margin 273 px instead of 20.

### Task 8: Amend the spec; declare the legend acceptance first

**Files:**
- Modify the spec, `docs/superpowers/specs/2026-11-23-js-patchwork-v0.2-editor-design.md`:
  - lines 53 and 571: per-panel discrete legends move from v0.3 into v0.2;
  - line 116: no `legend` at the recipe root. M3's stored positions sit on `RecipePanel.legend` and `RecipeComposition.legend`;
  - line 298: `setLegendPosition(r, owner, at)`;
  - line 402: the drag table maps `legend<N>.x|y` through `meta.legends`;
  - a new "Legends" part of §6, holding this milestone's rules.
- Create `bench/r/legend-boxes.R`, which prints the table above and credits patchwork. Its numbers are copied, with the date, into the new tests.
- Modify:
  - `bench/compare.ts`: `barContainers` becomes `export function guideContainers(boxes: readonly Rect[], cells: readonly Rect[]): number`.
    - Two boxes join only when their centres fall in the same cell, or both fall in none (a collect scope's strip).
    - Within that, they join when their left edges are within 2 px (stacked) or their top edges are within 2 px (side by side).
    - This fixes the deferred M1 finding B11: stacked panels' guides no longer merge.
  - `e2e/03-parity.e2e.ts:45`: `legends` = `guideContainers(legend boxes + bar fills, panel cells)`. A legend box is the `bg` rect of each `g.legend<N>`, and the cells are `meta.panels[].cell` in px.
  - `bench/report.ts`: the guide-containers caveat is updated.
  - `test/bench/guides-acceptance.test.ts`.
- Create `test-render/legends.test.ts`, and `test-render/legend-figures.ts` (pA, pB, pC, pLB and p1 as Plotly figures).
  - pA: two marker traces named `0` and `1`, with `legend.title.text: 'vs'`.
  - pB: three traces, `3`, `4` and `5`, titled `gear`.
  - pC: two traces titled `am`.
  - pLB: two traces named `4` and `6` with numeric `marker.color`; the first has `marker.colorbar: { title: { text: 'hp' } }` and the second `marker.showscale: false`.

**Predeclared outcomes, from R** (render, both bundles, 960 × 640):
1. `pA | pB`:
   - two legends;
   - each is right of its own plotting area and left of the next plotting area (or the figure edge);
   - each is vertically centred on its plotting area within 2 px;
   - the plotting areas are equally wide within 2 px.
2. `(pA | pB)` collected:
   - one legend with all **five** entries (2 vs + 3 gear), right of both plotting areas;
   - it is centred on them within 2 px;
   - the plotting areas are equally wide within 2 px.

   R draws two legend tables in one box; Plotly draws one legend for the box. The count of guide containers, 1, is what's compared.
3. `(pA | pA)` collected: one legend with two entries.
4. `pA / pB`: two legends, each centred on its own plotting area within 2 px, and `guideContainers` counts 2.
5. `pLB | p1`:
   - one guide strip: the legend above the colour bar;
   - their left edges are within 2 px, and the legend's bottom is at or above the bar's top;
   - the plotting areas are equally wide within 2 px.
6. `pA` with `legend.orientation: 'h'` `| pB`:
   - pA's legend is below its plotting area and below its x tick labels, and horizontally centred on it within 2 px;
   - pB's legend is right of its plotting area;
   - the two plotting areas are equal in width and in height within 2 px.
7. `(pA | ((pB | pC) keep))` collected:
   - three legends: pB's and pC's beside their own plotting areas, and pA's in the scope strip;
   - **a declared deviation from R:** pA's legend starts at or right of pC's legend's right edge, where R draws the two over each other.

**Predeclared, js-patchwork's own** (not from R):
8. In `p1 | pLong` (two entries such as "Treatment group, high dose"), Plotly's right margin stays at the composed 20 px, so the estimated strip holds the drawn legend.
9. In `heatmap | heatmap`, each bar strip is `guideStrip`'s 78.8 px within 1 px, with no legend allowance.
10. The 41-case parity run keeps every declaration: 41 of 41, and with the upstream guide 18 match, 3 partial, 0 differs. No bench case draws a discrete legend: `bench/plots.ts:15` gives every trace `showlegend: false`.

Steps:
- [ ] **Step 1: Amend the spec** as listed, and commit it with the R script: `docs(spec): per-panel legends, measured against R`.
- [ ] **Step 2: Write the failing tests:**
  - `guideContainers puts a legend and a bar in one strip into one container`;
  - `guideContainers keeps stacked panels' guides apart`;
  - in `test-render/legends.test.ts`, outcomes 1–9:
    - `gives each plot its own legend beside it`;
    - `pools legends when the group collects`;
    - `merges identical legends when collected`;
    - `keeps stacked plots' legends apart`;
    - `stacks a plot's legend above its colour bar`;
    - `puts a horizontal legend under its plot`;
    - `keeps a keep child's legends inside a collect scope`;
    - `keeps the right margin when the last column's legend has long entries`;
    - `sizes heatmap bar strips without a legend allowance`.
- [ ] **Step 3: Run** `npx vitest run test/bench`, then `npm run test:render -- test-render/legends.test.ts`. Expected: FAIL. `guideContainers` doesn't exist yet, there is one legend at the figure edge, and the strips are 88 px.
- [ ] **Step 4: Implement** `guideContainers` and the measurement change.
- [ ] **Step 5: Run** `npx vitest run test/bench`. Expected: PASS. The render tests stay red until Task 10.
- [ ] **Step 6: Commit** `test(legends): predeclare R's per-panel legend placement`.

### Task 9: Which plots show a legend; one Plotly legend per plot or collect scope

**Files:**
- Modify:
  - `src/guides.ts`: `legendEntries` and `showsLegend`; `legendAllowance` is removed, along with its use in `plotPx`;
  - `src/legend.ts`: export `legendKey`, which the size estimate in Task 10 uses to de-duplicate a scope's entries;
  - `src/compose.ts`: owners, ids, routing, style, pie groups, `layout.showlegend` and `meta.legends`;
  - `src/types.ts`: `LegendMeta` and `ComposeMeta.legends`.
- `src/remap.ts` keeps refusing a source's own `trace.legend`, `shape.legend` and `layout.legend<N>`. Compose writes `legend` after remapping.
- Every selector that assumed a single `g.legend` now reads every legend group, through one helper, `legendTexts`, in `test-render/checks/helpers.ts` (I3):
  - `test-render/checks/helpers.ts:44` (`clickLegend`);
  - `test-render/checks/legend.ts:8`;
  - `test-render/render.test.ts:232-235`;
  - `e2e/01-compose.e2e.ts:226-229` and `:280`.
- Tests: `test/legends.cases.ts`, `test/legends.test.ts`, `test-render/legends.test.ts`, and the rewrites listed in Step 3.

**Interfaces:**
- Produces:
  ```ts
  export interface LegendEntries { texts: string[]; counted: number; listed: boolean }
  export function legendEntries(figure: Figure, visible?: (index: number, trace: Trace) => unknown): LegendEntries
  export function showsLegend(figure: Figure, visible?: (index: number, trace: Trace) => unknown): boolean
  ```
  They port Plotly's counting, exactly as measured above:
  - **Counted:** each trace that isn't `visible: false` and whose type is listed by default counts 1, whatever its `showlegend`. An opt-in type counts 1 only with `showlegend: true`. A shown pie-like trace, or one with `showlegend: true`, counts 1 more. Each shape with `showlegend: true` that isn't `visible: false` counts 2.
  - **Listed** (`texts`): the shown traces' names (`trace <i>` when unnamed), each pie's distinct labels, and the listed shapes' names.
  - **Shows:** `legend.visible !== false` and something is listed, and then `layout.showlegend` when it is set, else `counted > 1`.

  `visible` is the final visibility after the recipe's legend clicks.
- Produces: `export interface LegendMeta { id: string; owner: { kind: 'panel'; panel: string } | { kind: 'scope'; composition: string | null; panels: string[] } }` and `ComposeMeta.legends: LegendMeta[]`.
  - The field is additive.
  - `panels` lists the scope's panel ids in creation order, so an unnamed scope is still identified.
- Produces, in compose (all in creation order):
  - **Owners.** A panel outside every collect scope owns a legend when `showsLegend` is true for its source. A collect scope owns one when any of its panels lists an entry. A source with `layout.showlegend: false` or `legend.visible: false` contributes none.
  - **Ids:** `legend`, `legend2`, … in the order of each owner's first panel.
  - **Routing.** An owner's traces and shapes get `legend: '<id>'`. Every other panel's traces and shapes get `showlegend: false`, **before** `collectLegends` runs, so a hidden first occurrence can't swallow a collected entry. A double-click isolates within one legend, and `showlegend: false` traces are left alone (measured), so no hidden legend id is needed.
  - **Pies.** Each pie-like trace without a source legend group gets `legendgroup: 'js-patchwork:legend:<id>'`, so pies in different legends each list their labels (fixes C1).
  - **Style.** The legend's style is `layout.legend` of the owner's first panel that has one, without `x`, `y`, `xref`, `yref`, `xanchor`, `yanchor` and `visible`. A scope legend keeps `title` only when every contributing panel has the same title text.
  - **`layout.showlegend`** is always written: `true` when any legend exists, `false` otherwise.

Until Task 10 places them, every legend sits at Plotly's default place and may overlap the others, as bars did between M1's Tasks 3 and 5.

Steps:
- [ ] **Step 1: Write the failing tests.**
  - **Unit:**
    - `implements the legend truth table`, with every measured case above in `test/legends.cases.ts`;
    - `routes each plot's traces and shapes to its own legend, in creation order`;
    - `hides the legend of a plot that would show none alone`;
    - `gives a collect scope one legend pooling every listed entry`;
    - `keeps a keep child's legend inside a collect scope`;
    - `carries a source's legend style but not its position or visibility`;
    - `keeps a scope legend's title only when its plots agree`;
    - `gives each legend's pies their own legend group`;
    - `records each legend's owner in meta.legends`;
    - `always writes layout.showlegend`.
  - **Render, both bundles:**
    - `matches Plotly's legend decision for every case in the table`. Each case is drawn raw, alone, and the oracle is whether Plotly draws a legend and what it lists;
    - `lists both pies' slices, each in its own legend`;
    - `isolates within one plot's legend`, which double-clicks an entry of `legend2` and checks that only that legend's traces change.
- [ ] **Step 2: Run** `npx vitest run test/legends.test.ts`, then the render file. Expected: FAIL.
- [ ] **Step 3: Implement** it, and update the tests that pinned the pooled legend, each with a Ruling (I2):
  - **`test/compose.test.ts`, "hides only the legend entries of a panel whose layout hides its legend":** B gets two traces. B alone has one, so it would show no legend.
  - **`test/compose.test.ts`, "switches the legend on…":** two single-trace plots now give `layout.showlegend: false`.
  - **`test/recipe/compose-recipe.test.ts`, "moves a duplicate across a keep/collect boundary on swap":** the bar trace gets `showlegend: true`, so the keep child still owns a legend. The expectations stay unchanged.
  - **`e2e/01-compose.e2e.ts`, `compose-legend-keep`:** the same change, and it reads every legend.
  - **The M1 allowance tests** (`test/guides-gate.test.ts:78-83`, and `test-render/guides.test.ts:123`, "clears the neighbour tick labels…"):
    - the unit test goes with `legendAllowance`;
    - the render test keeps its check that the bar clears the neighbour's tick labels, now with p1's legend in its own strip.
  - **Unchanged:** the collected demo (`editor-legend-collected`), `compose-legend-collect`, and the collect tests at `test/compose.test.ts:31-35` and `test/recipe/compose-recipe.test.ts:64-72`. A scope pools every listed entry, so those stay as they are.
- [ ] **Step 4: Run** `npm test && npm run typecheck && npm run test:render`. Expected: PASS, except Task 8's placement tests, which pass after Task 10.
- [ ] **Step 5: Commit** `feat(legends): one legend per plot, as patchwork keeps them`.

### Task 10: Legend placement and room

**Files:**
- Modify:
  - `src/guides.ts`: `legendSize`, `placeLegend`, and `placeColourBars`, which now spans the strips;
  - `src/compose.ts`: strips, frames, the cap and the warning;
  - `test-render/checks/cards.ts:86-100` and `test-render/checks/text.ts:15-20` (I3).
- Tests: `test/legends.test.ts`, `test-render/legends.test.ts`.

**Interfaces:**
- Produces: `export function legendSize(texts: readonly string[], style: Obj, maxWidth: number): { width: number; height: number }`, in px, fitted to the measured table:
  - an entry is `max(19, 1.5 × font)` tall, where the font is `style.font.size` or 12;
  - the box is `10 + entries × entry` tall, plus one row for a title;
  - its width is the larger of `46 + 0.6 × font × the longest text` and `12 + 0.6 × the title font × the title's length`.

  0.6 em is an average letter, so an all-capitals label can be underestimated: test 8 uses ordinary labels. A horizontal legend (`orientation: 'h'`) lays its entries out in rows no wider than `maxWidth`, the panel's width.
- Changes: `placeColourBars` takes vertical bars' span from `frame.right.y0`–`y1`, and horizontal bars' span from `frame.bottom.x0`–`x1`. Every frame today sets those to the panel's span, so nothing moves. Compose can then give bars the part of a strip that a legend leaves.
- Produces: `export function placeLegend(size: { width: number; height: number }, frame: GuideFrame, plot: { width: number; height: number }, horizontal: boolean, barsBelow: boolean): { legend: Obj; bars: GuideFrame; crowded: boolean }`. It follows R's measured placement:
  - **A vertical legend:**
    - `xref`/`yref` paper;
    - `x` = the right strip's left edge + 10 px, `xanchor: 'left'`;
    - alone, it is centred on the panel (`yanchor: 'middle'`);
    - with vertical bars, it is at the panel's top (`yanchor: 'top'`), and the bars share the strip below it after a 10 px gap. That is R's legend above the bar, with one left edge.
  - **A horizontal legend:** `x` = the panel's centre, `xanchor: 'center'`; `y` = the bottom strip's top edge, `yanchor: 'top'`; horizontal bars go below it.
  - **`crowded`** is true when the legend is taller than the panel, or the bars would get less than a quarter of it. The legend is then anchored at the panel's top, the bars keep a quarter, and the panel gets `guides-crowded`. Plotly 4.3's `legend.maxheight` is left at its default, and 2.35.2 has none.
- Strips: the right strip is the axis room plus the larger of the vertical legend's width + 20 px and the vertical bars' strip. The bottom strip is the axis room, plus the horizontal legend's height + 10 px, plus the horizontal bars' strip. A collect scope's strip is sized the same way, from its pooled entries, de-duplicated with `legendKey`, and its distinct bars.
- **Cap (I6).** Legends count toward the 35% cap. A legend can't shrink, so a capped strip with a legend may overlap. The `guides-crowded` message becomes "Legends and colour bars need more room than 35% of their composition; their strips were narrowed and may overlap."

Steps:
- [ ] **Step 1: Write the failing tests.**
  - **Unit:**
    - `estimates a legend's size from the measured table`, with exact numbers: two one-letter entries give 53.2 × 48, and four at 16 px give `10 + 4 × 24` = 106 tall;
    - `stacks a legend above its panel's bars in one strip`;
    - `places a horizontal legend in the bottom strip`;
    - `keeps equal plotting areas when one panel has a legend`;
    - `warns when a legend is taller than its panel`;
    - `warns when legends and bars pass the 35% cap`.
  - **Render:**
    - Task 8's outcomes;
    - `holds the drawn legend in its estimate for ordinary labels` (both bundles);
    - `redraws legends beside their plots after a resize`, which composes at 700 × 450 and at 960 × 640;
    - `exports every legend to SVG`.
  - **Editor checks (I3), each with a Ruling:**
    - `editorCardsFollowResize` compares each card with its panel's `cell` in px (cards cover the plot and its guide strip, as M1 made them), and checks that the plotting area lies inside the card;
    - `editorPanelNote` clicks at the plotting area's centre, from the axis offsets, instead of the card's.

    Sources b and c each have two traces, so their cards now include a legend strip.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** it.
- [ ] **Step 4: Run** `npm test && npm run typecheck && npm run test:render`. Expected: PASS, including every Task 8 outcome on both bundles.
- [ ] **Step 5: Commit** `feat(legends): place each legend beside its own plot, with room set aside`.

### Task 11: The walkthrough and the headed run

**Files:** `e2e/features.ts` (+ `compose-legends-per-panel`), `e2e/01-compose.e2e.ts` (the walkthrough) and `e2e/99-coverage.e2e.ts` (`[22, 34, 3]`).

Steps:
- [ ] **Step 1: Write the walkthrough** `compose-legends-per-panel`:
  - it draws `pA | pB`, with two legends beside their plots;
  - it draws the same group collected, with one legend;
  - in the first drawing, it clicks an entry in each legend; each click toggles only that trace.
- [ ] **Step 2: Run** `E2E_HEADLESS=1 npm run e2e -- e2e/01-compose.e2e.ts e2e/99-coverage.e2e.ts`. Expected: FAIL, because the feature id is not registered.
- [ ] **Step 3: Register** the feature id and the coverage count.
- [ ] **Step 4: Run** `npm test && npm run typecheck && npm run test:render`, then `npm run e2e` from a clean `bench/out`. Expected: PASS. Every parity declaration is unchanged: 41 of 41, and 18/3/0 with the upstream guide.
- [ ] **Step 5: Commit** `test(legends): per-panel legend walkthrough`.

**→ M2 gate.**

---

## M3 — Draggable guides: every legend and colour bar

### Task 12: Stored legend and colour-bar positions

**Files:**
- Modify:
  - `src/recipe/types.ts` and `src/recipe/parse.ts` (whitelists at `:188` and `:175`);
  - `src/recipe/edits.ts` and `src/recipe/index.ts`;
  - `src/recipe/compose-recipe.ts`;
  - `src/compose.ts`: the internal `ComposeInternal.floating`.
- Tests: `test/recipe/*.test.ts`, `test/compose.test.ts`.

**Interfaces:**
- Produces:
  - `RecipePanel.legend?: GuidePosition`, for a panel's own legend;
  - `RecipeComposition.legend?: GuidePosition`, for the legend of the collect scope this group starts;
  - `RecipePanel.colorbars?: Record<string, GuidePosition>`, keyed by trace owner key;
  - `export interface GuidePosition { x: number; y: number; xanchor: 'left' | 'center' | 'right'; yanchor: 'top' | 'middle' | 'bottom' }`.

  `x` and `y` are page fractions. Parse accepts finite numbers and those anchor names only.
- Produces:
  ```ts
  export function setLegendPosition(r: Recipe, owner: string, at: GuidePosition | undefined): Recipe   // owner: a panel or composition id
  export function setColourBarPosition(r: Recipe, panel: string, key: string, at: GuidePosition | undefined): Recipe
  ```
- Produces: `ComposeInternal.floating`, which lists the dragged legends and bars.
  - A floating guide takes no strip room: its strip shrinks to what the rest of the strip needs.
  - `composeRecipe` writes its stored position, clamped to the container bounds it can compute.
  - A position whose owner no longer resolves, or no longer draws, is skipped with `stale-override`.
  - Nothing is added to `ComposeOptions`.

Steps:
- [ ] **Step 1: Write the failing tests:**
  - `parses stored legend and bar positions and rejects non-finite ones with a path`;
  - `setLegendPosition and setColourBarPosition store and clear without touching anything else` (deep-frozen);
  - `a dragged legend floats and its panel takes back the room`;
  - `a dragged bar floats and its track loses the strip`;
  - `clamps an out-of-figure stored position`;
  - `skips a stored guide whose owner no longer resolves`;
  - `a dragged collected bar goes stale when its trace is hidden, and the next representative returns to the strip`.
- [ ] **Step 2: Run** `npx vitest run test/recipe test/compose.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** it.
- [ ] **Step 4: Run** `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(recipe): store dragged legend and colour-bar positions`.

### Task 13: Drag legends and colour bars in the editor

**Files:**
- Modify:
  - `src/editor/editor.ts` (`edits.legendPosition` and `edits.colorbarPosition` at `:133`; `MapContext.pageBounds`);
  - `src/editor/plotly-facts.ts`: `pageBounds(gd)` from `_size` and the element's client size, and its header comment (`:4-5`) lists the new reader;
  - `src/editor/map-events.ts`:
    - relayout `legend{N}.x|y` goes through `meta.legends` to `setLegendPosition`, with the anchors read from the live layout;
    - restyle `colorbar.x|y`, `marker.colorbar.x|y` and `line.colorbar.x|y` go through `meta.traces` to `setColourBarPosition`;
  - `test-render/serve.ts`, `examples/editor/index.html` and `e2e/harness.ts`: a `bars` demo recipe.
- Tests: `test/editor/map-events.test.ts`, `test-render/checks/legend.ts`, `test-render/checks/index.ts`, `e2e/features.ts` (+ `editor-legend-drag`, `editor-colorbar-drag`), `e2e/99-coverage.e2e.ts` (`[22, 36, 3]`).

Steps:
- [ ] **Step 1: Write the failing tests.**
  - **Unit:**
    - `maps a legend2 drag to setLegendPosition for its owner`;
    - `maps a marker colour bar drag through meta.traces`;
    - `clamps a drop outside the figure`;
    - `uses the event's own view`.
  - **Checks, both bundles,** with `options.margin { t: 90, b: 30, r: 200 }` so auto-margin never resizes the plot area during a drag. Each runs in one session:
    1. drag a panel's legend and, separately, a colour bar;
    2. the redrawn guide moved by the dragged px within 6 px, which catches an inverted y;
    3. its strip room is taken back;
    4. undo restores the automatic place;
    5. redo restores the drop.
  - **Then, separately:** save and `setRecipe` (which clears history) keeps the positions.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** it.
- [ ] **Step 4: Run** `npm test && npm run typecheck && npm run test:render`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(editor): drag legends and colour bars`.

### Task 14: `resetGuides()`, docs and the headed run

**Files:**
- Modify:
  - `src/editor/types.ts` and `src/editor/editor.ts` (`resetGuides: () => run('reset-guides', …)`);
  - `README.md`:
    - per-panel legends and collecting;
    - colour bars: which traces draw them, room and alignment, collection, legacy titles;
    - axis-label room;
    - dragging and reset;
    - `PanelMeta.cell`;
    - the naming rule (Plotly spelling in data keys, British spelling in functions, for example `visibleColourBars` beside `colorbars`);
    - what stays unsupported;
  - `e2e/features.ts` (+ `editor-reset-guides`) and `e2e/99-coverage.e2e.ts` (`[22, 37, 3]`).
- Tests: `test-render/checks/commands.ts`, `test-render/checks/index.ts`.

- [ ] **Step 1: Write the failing test.** Check `editor-reset-guides`:
  1. after a legend drag and a bar drag, `resetGuides()` returns `{ ok: true }` and clears both in one step;
  2. one undo restores them;
  3. called mid-render, it answers `not-ready`.
- [ ] **Step 2: Run** `npm run test:render`. Expected: FAIL.
- [ ] **Step 3: Implement** it, and write the README.
- [ ] **Step 4: Run** `npm test && npm run typecheck && npm run test:render && npm run e2e`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(editor): reset guide positions; docs`.

**→ M3 gate.** It is also the final review of this plan's changes: Reviewer B reviews `0f6180d..HEAD`.

---

## M4 — Shared colour scales (detailed 2026-11-24, after the maintainer's go-ahead)

**Measurements** (probes/probe-coloraxis.mjs and probe-coloraxis2.mjs, plotly.js 2.35.2 and 4.3.0, identical):
- One bar per `layout.coloraxis<N>` that a trace uses, unless the axis sets `showscale: false`. A trace uses an axis through `coloraxis` (heatmap, contour, histogram2d, histogram2dcontour), `marker.coloraxis` with an array `marker.color` on drawn markers, `marker.line.coloraxis` with an array colour, or `line.coloraxis` (parcoords, parcats).
- No bar for: a scalar colour; a lines-only scatter; an axis no trace uses; an axis used only by `visible: false` or empty traces. A `legendonly` trace keeps the bar, even when it is the axis's only trace.
- The automatic range is the union of the visible traces' colour data; explicit `cmin`/`cmax` win. A trace's own `colorscale` and `colorbar` are ignored while it uses an axis.
- A drag of an axis's bar reports `relayout {"coloraxis<N>.colorbar.x", "….y"}`: its value plus the drag's offset in paper fractions, as a trace bar's restyle does.

**Design.**
- **Renamed per panel.** Each panel's colour axes get fresh ids in creation order (`coloraxis`, `coloraxis2`, …), like x and y axes. References are rewritten, and `PanelMeta.colorAxes` (additive) maps source id to output id.
- **Placed like a trace bar.** A panel's drawn colour-axis bars stand in its strip beside its trace bars. They are placed by the same `placeColourBars`, written to `layout[<out>].colorbar`, and their legacy titles are normalized.
- **Collected by re-pointing.** In a collect scope, colour axes that draw the same guide merge into the first in creation order: the later axes' traces point at it, and the later axes are not written. "The same guide" is the same scale with `reversescale`, the same range (explicit, else a range every trace that can be drawn has on its own: legend-only traces included, dropped ones not, review P1; a `histogram2d` automatic range is never known), and every bar setting except its place. Plotly draws an axis's bar whatever its traces' visibility, so one merged axis keeps its bar while any of its traces is drawn. That is the M2 review F4 guarantee, without F4's hideable rule.
- **Dragged.** A colour-axis bar is stored in `RecipePanel.colorbars` under the key `coloraxis:<source id>`. It floats like a trace bar, and its drag is stored on the owner `meta.compose.colorAxes` records for the axis (review P2; `PanelMeta.colorAxes` maps source ids to output ids).
- **Unchanged.** The trace-bar rules stay as they are; there are no new error codes; the recipe stays at version 1 and meta at `'0.2'`.

### Task 15: Shared colour axes in compose

**Files:** `src/remap.ts` (lift the refusals in `validate`; rename; `colorAxes`), `src/axes.ts` (`AxisAllocator.colourAxis()`), `src/guides.ts`, `src/compose.ts`, `src/types.ts`. **Tests:** `test/guides.cases.ts`, `test/colour-axes.test.ts`, `test-render/guides.test.ts`, `test/remap.test.ts`, `test/guides.test.ts`.

**Interfaces:**
- `usedColourAxes(trace: Trace, visible?: unknown): string[]`, in `src/guides.ts`: the source colour-axis ids this trace uses, in the sense measured above. `visible` is the final visibility, and a `visible: false` or empty trace uses none.
- `colourAxisIdentity(axis: Obj, traces: readonly Trace[], id: string): string | undefined`, in `src/guides.ts`: `undefined` means unique. Its range counts the traces as written, legend-only ones included (M4 gate).
- `PanelMeta.colorAxes?: Record<string, string>`.

- [ ] **Step 1: Write the failing tests.**
  - The `COLOUR_AXIS_TABLE` rows (the measured cases), and the render oracle `matches the drawn colour-axis bars for every case` on both bundles.
  - Unit tests:
    - `renames each panel's colour axes and rewrites their references`;
    - `places a panel's colour-axis bar in its strip beside its trace bars`;
    - `reserves no strip for an axis no drawn trace uses`;
    - `merges identical colour axes of a collect scope into the first`;
    - `keeps colour axes with different scales or ranges apart`;
    - `never merges a histogram2d axis with an automatic range`.
  - Render: `two plots on one shared scale draw one bar, which a legend click keeps with its range`, on both bundles: hide the first plot's trace, and one bar remains, reading a range (an axis whose traces are all hidden would read none). Merging needs one range, so it is both plots' range (M4 gate).
  - Rewrite the refusal tests (`remap.test.ts`, `guides.test.ts`).
- [ ] **Step 2: Run** `npx vitest run test/colour-axes.test.ts test/guides.test.ts test/remap.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** it.
- [ ] **Step 4: Run** `npm test && npm run typecheck && npm run test:render`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(guides): shared colour scales per panel, collected by re-pointing`.

### Task 16: Drag colour-axis bars; docs

**Files:** `src/recipe/compose-recipe.ts` (keys `coloraxis:<id>`), `src/compose.ts` (`ComposeInternal.floating.axes`), `src/editor/map-events.ts`, `README.md`, the spec; the editor demo gains an `axes` recipe with a plot on a colour axis (Task 16 ruling). **Tests:** `test/recipe/guides.test.ts`, `test/editor/map-guides.test.ts`, `test-render/checks/legend.ts` (`editor-colour-axis-drag`), `e2e/features.ts` (+ `compose-shared-colour-scales`, `editor-colour-axis-drag`; coverage `[23, 38, 3]`), `e2e/01-compose.e2e.ts`.

- [ ] **Step 1: Write the failing tests:**
  - `a dragged colour-axis bar floats and its strip is given back`;
  - `skips a stored colour-axis bar whose axis no longer draws`;
  - `maps a colour-axis bar drag through meta.colorAxes` (renamed after review P2);
  - the editor check `editor-colour-axis-drag` (both bundles: moved by the dragged px within 6 px, room given back, undo);
  - the compose walkthrough `compose-shared-colour-scales`.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** it, and update the README (shared colour axes leave the limits list) and the spec.
- [ ] **Step 4: Run** `npm test && npm run typecheck && npm run test:render && npm run e2e`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(editor): drag colour-axis bars; docs`.

**Not taken: the outline's head-to-head task.** It applied only if R cases with discrete legends were added, and none were. Colour axes have no R counterpart beyond the continuous scales Task 2 already declares.

**→ M4 gate,** as the earlier gates.

---

## Review merge (2026-11-24)

Each of B's claims was re-checked before it was merged.

| B finding | Check | Verdict |
|---|---|---|
| A `legendonly` heatmap resolves `showscale: true` but draws nothing. Lines-only scatter and `coloring: 'none'` draw nothing. Treemap and sunburst draw from `marker.colors`. | Rendered 30 cases on both bundles: all confirmed. Also found: `visible: false`, and funnel, draw nothing; **a scalar `marker.color` with a `colorbar` does draw a bar**, which B didn't mention. | **Agree.** Task 3 uses the drawn count as the oracle. |
| ggplotly's legacy string title disappears on Plotly 4. | Fixture rendered: Plotly 2 shows `mpg` and Plotly 4 shows none; the ticks 15–30 draw on both; a normalized copy restores `mpg` on Plotly 4. | **Agree.** Task 4. |
| The identity would merge different scales, and the representative should be chosen after visibility. | Plan text and `compose-recipe.ts:70` (visibility applied after `composeTree`) confirmed. `patchwork:::collapse_guides` merges only `all.equal` guides. | **Agree.** Task 6. |
| Acceptance before code: the JS fixture lacks the second title; bars are counted as containers; the upstream rows aren't gated; don't update declarations to whatever is measured. | `cases.ts:95`, `03-parity.e2e.ts:45` and `:129-130` confirmed. | **Agree, strongly.** Task 2 now comes before any compose change. |
| Test undo and redo in one session, and reopen separately; use unequal margins. | `setRecipe` calls `history.reset` (`editor.ts:323`). | **Agree.** Task 13. |
| Keep floating-guide layout internal to `composeTree`. | — | **Agree.** Task 12. |
| "Define Equal sizes as equal card cells; a guide reduces the plotting area inside its card." | R `p3_bar \| p1` at 960 × 640: plotting areas of 392 and 393 px, with the bar in extra space. Shrinking inside the cell (this plan's first draft, and B's proposal) would make Plot 3 about 90 px narrower than R's. | **Disagree.** Strips are added to tracks before the weights are shared out, as in patchwork. Equal sizes still means equal plotting areas and stays independent of the sources, which meets B's underlying concern. Task 5. |

## Plan review of the M2 amendment (feature-dev, 2026-11-24)

One `feature-dev:code-reviewer` agent reviewed the amended M2, M3 and M4: RED, with 1 Critical and 8 Important findings. Each was checked by rendering on both bundles or by measuring R before it was fixed above.

| Finding | Check | Verdict and fix |
|---|---|---|
| C1. Pie labels de-duplicated across legends empty a second pie's legend. | Measured: confirmed with one shared group. With a group per legend, each legend lists its labels. My first check said separate groups don't help, but it read secondary legends with the wrong selector (`legendtext` where Plotly writes `legend2text`), so it was wrong. | **Agree.** Each legend's pie-like traces get their own group (Task 9). The rule I first proposed, one figure-wide pie legend, is dropped, because it rested on that faulty check. |
| I1. `showsLegend` as written was not Plotly's rule. | Measured 74 cases on both bundles. Confirmed: hidden traces count, shapes count, explicit `showlegend: true` counts, treemap, sunburst, icicle and image are never listed, and `layout.showlegend: true` with nothing listable draws nothing. Also found: heatmap, contour, histogram2d and histogram2dcontour list with `showlegend: true`. | **Agree.** The exact counting is ported, and every case is in the truth table (Task 9). |
| I2. Single-entry fixtures and the scope rule were undecided. | Read each test. | **Agree.** A scope pools every listed entry. Each affected test is listed with its Ruling (Task 9, Step 3). |
| I3. The selector fix came too late, and two editor checks would break unlisted. | `helpers.ts:44`; `cards.ts:86-100`; `text.ts:15-20` | **Agree.** The selectors move into Task 9, and the two checks are listed in Task 10. |
| I4. A double-click in one legend would hide legendless plots. | Measured on both bundles: a double-click leaves `showlegend: false` traces visible, in the same legend or another. | **Not reproduced.** No hidden legend id is needed. Task 9's `isolates within one plot's legend` pins it. |
| I5. A dragged legend would jump, because its anchors weren't stored. | Plotly's drag reports positions against the current anchors. | **Agree.** Stored positions carry their anchors (Design, Task 12). |
| I6. Legend size was unbounded by the panel and the cap. | Measured Plotly's drawn sizes and its auto-margin (273 px for a spilling legend). | **Agree.** Size formulas fitted to the measurements, crowding rules and the margin test (Tasks 8 and 10). |
| I7. The spec wasn't amended. | Spec lines 53, 116, 298, 402 and 571 | **Agree.** Task 8, Step 1. |
| I8. Acceptance had no R evidence for a legend with bars, the bottom strip or a keep child, and stacked legends would count as one container. | `bench/r/legend-boxes.R`, measured | **Agree.** Seven R cases are predeclared, the keep case with a declared deviation; `guideContainers` clusters per cell; and "four entries" is corrected to five (Task 8). |

The Minor findings were fixed too: the stale cross-references, the scope owner's `panels` list, and the order of hiding legendless plots before `collectLegends`.

## Plan review (feature-dev, 2026-11-24)

Two `feature-dev:code-reviewer` agents reviewed this plan: A for feasibility and failure modes, B for conformance. Both returned RED, with no Critical findings. Each Important finding was confirmed against the code or by rendering, then fixed in the plan text above:

| Finding | Evidence | Fix |
|---|---|---|
| The predeclared matches were unreachable: `compareLayouts` still compares `legends`, R counts bars as containers, and the upstream required list lacks containers (A2, B1). | `bench/compare.ts:99`, `parity.R` `legends = length(unique(boxOf))`, `e2e/03-parity.e2e.ts:121` | `legends` means "guide containers, bars included" on both sides; JS counts `g.legend` + `barContainers`; the separate `guides.containers` observation is dropped (Task 2). |
| Task 2's red run would abort at the first refused compose (A1). | `e2e/03-parity.e2e.ts:117` has no try/catch | A compose error becomes a `differs` row (Task 2). |
| Strip pixels were converted against the whole figure width (A3). | Paper fractions measure the plot area; default margins take 80 of 700 px | Convert against the plot area, with a legend allowance; unit and render tests (Design, Task 5). |
| An unset scatter `mode` was missing from the truth table (A4). | Measured: no mode at 19 points draws a bar, at 20 or 50 it doesn't; `none` and `text` don't | Added to the table and to Task 3's tests. |
| The 14 upstream cases weren't named (B2). | `bench/cases.ts` | Named in Task 2. |

The Minor findings were folded in as well:
- tests now assert placement only where it exists (Tasks 3 and 4);
- the M2 gate runs e2e headless;
- the three flipped cases drop their reason;
- nested strips are stated in Design and the README;
- `setColourBarPosition` is exported;
- the `plotly-facts.ts` header is updated;
- new tests cover a hidden collected representative, an absurd stored position and drag tolerances;
- the naming rule is stated;
- the `src/merge.ts` line is corrected to `:17`.
