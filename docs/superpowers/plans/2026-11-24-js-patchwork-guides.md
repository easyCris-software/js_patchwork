# js-patchwork guides: colour bars and draggable guides — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** js-patchwork draws each panel's continuous colour bar beside its own panel, with room set aside the way R patchwork sets it aside. Identical bars in a collected scope are shown once. In the editor, the legend and every colour bar can be dragged, and the dropped position is saved in the recipe.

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
- **M2 (Tasks 8–9):** the legend position is stored and dragged.
- **M3 (Tasks 10–12):** colour-bar positions are stored and dragged, plus `resetGuides()`, docs and the headed run.
- **M4 is outlined only** and waits for the maintainer's go-ahead: per-panel discrete legends and shared colour scales.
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

## Feature map: what Plotly already does, what we do, what this plan adds

The Plotly column was measured on 2026-11-24 in headless Chromium on 2.35.2 and 4.3.0, by schema reads, renders and real drags. The two versions differed only where a row says so.

| Guide feature | Plotly 2.35.2 and 4.3.0 | js-patchwork today | This plan |
|---|---|---|---|
| Does a trace draw a bar? | Depends on type, visibility, mode and colouring. The resolved `showscale` is **not** a reliable oracle, because `legendonly` heatmaps and scatters resolve `true` but draw nothing. The full truth table is in Design. | `showscale: true` and the heatmap-family default are refused. An implied bar (`colorbar: {}`) slips through to the figure's right edge. | M1, Task 3: a per-type rule table, pinned against the drawn `g.colorbar` count on both bundles |
| Legacy title strings (`colorbar.title: "mpg"`, `titlefont`), as written by R's ggplotly | Plotly 2 draws the title; **Plotly 4 drops it**. The ticks (15, 20, 25, 30) draw on both. | Passed through unchanged | M1, Task 4: normalized on a copy |
| Colour bar geometry | `x`, `y`, `xref` and `yref` (`paper` or `container`), anchors, `xpad` and `ypad` (10), `len` and `lenmode`, `thickness` (30 px) and `thicknessmode`, `orientation` (`v` or `h`), and `title.side` | Nothing is written | M1, Task 4 |
| Room for guides | Auto-margin works only at the figure's outer edges: a bar at x=1.02 widened the right margin from 20 to 93 px, and a bar inside the plot area got nothing. There is never any room between panels. | No room. Plotly's auto-margin shrinks every panel. | M1, Task 5: room is added to the track, so the plotting areas keep their weights. In R, `p3_bar \| p1` has panels of 392 and 393 px. |
| Collected guides | Not a Plotly concept. R patchwork drops a guide only when its whole drawn form is `all.equal` to an earlier one (`patchwork:::collapse_guides`). | Legend entries are deduplicated per scope. | M1, Task 6: the drawn representation is compared, conservatively. |
| Figure legend position | `legend.x` and `legend.y` (no schema limits), `xref` and `yref`, anchors, orientation | Plotly's default (x=1.02). A source's `layout.legend` is dropped (`src/merge.ts:17`). | M2 |
| Legend drag (`edits.legendPosition`) | `plotly_relayout {"legend.x", "legend.y"}` in page fractions, which can be negative, with the anchors unchanged | The flag is off. | M2, Task 9 |
| Colour bar drag (`edits.colorbarPosition`) | `plotly_restyle [{"marker.colorbar.x", "marker.colorbar.y"}, [i]]`, or `colorbar.x` and `colorbar.y` for the heatmap family | The flag is off, and those restyle keys are ignored (`src/editor/map-events.ts:262`). | M3, Task 11 |
| Several legends (`legend2`…) | Drawn as `g.legend` and `g.legend2`. Dragging `legend2` emits `legend2.x` and `legend2.y`. | Refused (`src/remap.ts:339`, `:371`, `:376`). | M4 (go-ahead needed) |
| Shared colour scale (`coloraxis`) | One bar for many traces | Refused (`src/remap.ts:336`, `:370`). | M4 (go-ahead needed) |
| Title text edits (`legendText`, `colorbarTitleText`) | Available | Off | Not planned |
| Default overlap | Plotly's default legend and a default bar both sit at x=1.02 and overlap. | Happens via the loophole. | M1 removes it: bars sit in panel strips, and the legend stays outside. |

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
- `coloraxis`, until M4;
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
  - `len`, `lenmode`, `thickness` and `thicknessmode`.
- When any part cannot be resolved, the bar is **unique**: it is never merged.
- **Representative.** The first trace in panel creation order whose bar draws after the recipe's visibility is applied. The others with the same identity get `showscale: false`. Hiding the representative hands the bar to the next visible one.
- **Strip.** A `collect` scope's distinct bars stand in one strip on the scope's right. That strip is added before the scope's children are laid out, as a track strip is added at the top level.

**Dragged positions (M2 and M3).** The maintainer chose that a dragged guide stays where it was dropped, as a page position.
- **Legend:**
  - `Recipe.legend?: { x: number; y: number }` (page fractions);
  - applied as `layout.legend.x` and `layout.legend.y`;
  - anchors are left to Plotly's defaults, which are the ones its drag used.
- **Colour bar:**
  - `RecipePanel.colorbars?: Record<string, { x: number; y: number }>`, keyed by the trace owner key;
  - applied as `x`, `y`, `xref: 'paper'` and `yref: 'paper'`;
  - a dragged bar floats: its strip is not reserved, and its `len` stays the automatic one.
- **Floating bars are an internal parameter of `composeTree`, not a public `ComposeOptions` field.** The public surface is the recipe setters and the editor's `resetGuides()`.
- **Bounds.**
  - In the editor, a drop is clamped so its anchor point stays inside the figure's container, using the live plot area.
  - `composeRecipe` also clamps a stored position to the container bounds it can compute from its own size and margins. A hand-edited `1e9` therefore can't put a guide off the page.
- **Reset.** `resetGuides()` (history cause `reset-guides`) removes `legend` and every `colorbars` entry in one history step.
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
- **Naming.** Data keys use Plotly's spelling (`colorbars`, matching Plotly's `colorbar`). Functions and prose use the repo's British spelling (`setColourBarPosition`, `visibleColourBars`), as `src/` already does with `COLOUR_BAR_BY_DEFAULT` beside `edits.colorbarPosition`. The README states the rule (Task 12).
- **New public names:**
  - `setLegendPosition`, `setColourBarPosition`;
  - `Recipe.legend`, `RecipePanel.colorbars`;
  - `PanelMeta.cell`;
  - the editor method `resetGuides(): CommandResult`, run through the editor's existing `run` guard, so it answers `not-ready` mid-render.
- **New feature ids:**
  - compose: `compose-colour-bars`, `compose-collected-colour-bars`;
  - editor: `editor-legend-drag`, `editor-colorbar-drag`, `editor-reset-guides`.
  - Coverage counts go from `[19, 34, 3]` to `[21, 37, 3]` as each id lands.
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
2. **R-generated figures on Plotly 4:** a string `title` vanishes. Test: Task 4, `shows ggplotly's bar title and ticks on both bundles`.
3. **Equal weights with and without a bar.** `p3_bar | p1` must give equal plotting areas within 2 px, as R does (392 and 393 px). Test: Task 5, `keeps equal plotting areas when one panel has a bar` (render, both bundles).
4. **Collection that merges different scales, or loses the bar when the representative is hidden.** Test: Task 6:
   - `keeps bars with different tick labels, ranges or directions apart`;
   - `hands the collected bar to the next visible trace`.
5. **An inverted y in drag mapping.** It shows only when the top and bottom margins differ. Test: Tasks 9 and 11 drag with `options.margin { t: 90, b: 30 }` and check the stored position on the redrawn plot.

---

## Milestones

The 12 tasks run in three milestones, and M4 is outlined. Each milestone ends at the v0.2 plan's **gate** ("Milestones → The gate", steps 1–6, unchanged):
- two `feature-dev:code-reviewer` agents in parallel (A: bugs and failure modes; B: conformance);
- triage;
- Critical and Important findings fixed test-first;
- Minor findings ledgered;
- `Milestone M<n>: complete`.

The maintainer's standing authorization for gate fixes applies (2026-11-23).

| Milestone | Tasks | What exists at the gate | Gate verification |
|---|---|---|---|
| **M1 — Colour bars drawn per panel** | 1–7 | spec amendment, predeclared acceptance, the detector, legacy titles, placement, track strips, collection, fixtures and walkthroughs | `npm test && npm run typecheck && npm run test:render`, then `npm run e2e` from a clean `bench/out` |
| **M2 — Draggable legend** | 8–9 | `Recipe.legend`, `setLegendPosition`, the legend drag | `npm test && npm run typecheck && npm run test:render`, then `E2E_HEADLESS=1 npm run e2e` (catches registry and coverage mismatches before M3) |
| **M3 — Draggable colour bars** | 10–12 | `RecipePanel.colorbars`, floating bars, bar drag, `resetGuides()`, docs, headed walkthroughs | as M2, then `npm run e2e` |
| **M4 — Per-panel legends and shared colour scales** (outline) | 13–15 | Needs the maintainer's go-ahead after M3 | — |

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
  - §2: per-panel colour bars and draggable guides are in scope; per-panel discrete legends and `guideArea()` stay in v0.3 unless M4 is approved.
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
- **Known limit, recorded in the report.** JS counts a legend and a bar as two containers, where R draws them in one guide box. No predeclared case mixes the two. M4's Task 15 must revisit this measure before predeclaring any legend case.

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
  - `draws identical bars once in a collected scope`;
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

## M2 — Draggable legend

### Task 8: `Recipe.legend` and `setLegendPosition`

**Files:**
- Modify: `src/recipe/types.ts`, `src/recipe/parse.ts` (the top-level whitelist at `:247`), `src/recipe/edits.ts`, `src/recipe/compose-recipe.ts` (before `applyLinks`), `src/recipe/index.ts`
- Tests: `test/recipe/parse.test.ts`, `test/recipe/edits.test.ts`, `test/recipe/compose-recipe.test.ts`

**Interfaces:**
- Produces: `Recipe.legend?: { x: number; y: number }`. Parse accepts any finite numbers; otherwise it is `bad-value` at `legend.x` or `legend.y`.
- Produces: `export function setLegendPosition(r: Recipe, at: { x: number; y: number } | undefined): Recipe`
- Produces: `composeRecipe` sets `layout.legend = { ...layout.legend, x, y }`, clamped to the container bounds computed from its size and margins (Design, Bounds).

- [ ] **Step 1: Write the failing tests:**
  - `parses a stored legend position and rejects a non-finite one with a path`;
  - `setLegendPosition stores and clears the position without touching anything else` (deep-frozen);
  - `composeRecipe applies the stored legend position`;
  - `composeRecipe clamps an out-of-figure stored position` (a hand-edited `x: 1e9`).
- [ ] **Step 2: Run** `npx vitest run test/recipe`. Expected: FAIL.
- [ ] **Step 3: Implement** it.
- [ ] **Step 4: Run** `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(recipe): store the legend's position`.

### Task 9: Drag the legend in the editor

**Files:**
- Modify:
  - `src/editor/editor.ts` (`edits.legendPosition: true` at `:133`; `MapContext.pageBounds`);
  - `src/editor/plotly-facts.ts`: `pageBounds(gd)` from `_size` and the element's client size, and its header comment (`:4-5`) lists the new reader so the "only reads" invariant stays true;
  - `src/editor/map-events.ts`.
- Tests: `test/editor/map-events.test.ts`, `test-render/checks/legend.ts`, `test-render/checks/index.ts`, `e2e/features.ts`, `e2e/99-coverage.e2e.ts` (editor count 35)

**Interfaces:**
- Produces: `MapContext.pageBounds?(): { x0: number; x1: number; y0: number; y1: number }`, in paper fractions.
- Produces: `mapEvent` maps relayout `legend.x`/`legend.y` to `setLegendPosition`, clamped, with cause `'legend'`. A missing coordinate is taken from the shown figure. `legend<N>.*` keys set `revert`.

- [ ] **Step 1: Write the failing tests:**
  - **Unit:**
    - `maps a legend drag to setLegendPosition`;
    - `clamps a legend dropped outside the figure`;
    - `reverts a drag of an unknown legend`.
  - **Check `editor-legend-drag`,** both bundles, recipe `options.margin { t: 90, b: 30, r: 200 }`. The wide right margin keeps Plotly's auto-margin from resizing the plot area during the drag. In one session:
    1. drag the legend's background by (−200, +80) px;
    2. the recipe's `legend` equals the event's position;
    3. the redrawn legend's box moved by (−200, +80) px within 6 px, which catches an inverted y;
    4. undo restores Plotly's default;
    5. redo restores the drop.
  - **Then, separately:** save, `setRecipe` (which clears history), and the legend is redrawn at the stored position.
- [ ] **Step 2: Run** `npx vitest run test/editor/map-events.test.ts`, then `npm run test:render`. Expected: FAIL.
- [ ] **Step 3: Implement** it.
- [ ] **Step 4: Run** `npm test && npm run typecheck && npm run test:render`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(editor): drag the legend`.

**→ M2 gate.**

---

## M3 — Draggable colour bars

### Task 10: `RecipePanel.colorbars` and floating bars

**Files:**
- Modify: `src/recipe/types.ts`, `src/recipe/parse.ts` (the panel whitelist at `:188`), `src/recipe/edits.ts`, `src/recipe/index.ts` (export `setColourBarPosition`; `src/index.ts:6` re-exports it), `src/recipe/compose-recipe.ts`, `src/compose.ts` (an internal `composeTree` parameter only)
- Tests: `test/recipe/*.test.ts`, `test/compose.test.ts`

**Interfaces:**
- Produces: `RecipePanel.colorbars?: Record<string, { x: number; y: number }>`, keyed by `ownerKey('trace', …)`.
- Produces: `export function setColourBarPosition(r: Recipe, panel: string, key: string, at: { x: number; y: number } | undefined): Recipe`
- Produces: `composeTree(top, options, allowEmptyRoot, internal?: { visibility?, floatingBars?: ReadonlyArray<{ panel: string; trace: number }> })`. `ComposeOptions` is unchanged.

- [ ] **Step 1: Write the failing tests:**
  - `parses stored bar positions per trace owner`;
  - `setColourBarPosition stores and clears one bar`;
  - `a stored bar floats: its track loses the strip and the bar sits at the stored position`;
  - `skips a stored bar whose trace no longer resolves` (`stale-override`, no throw);
  - `a dragged collected bar goes stale when its trace is hidden, and the next representative returns to the strip`;
  - `clamps an out-of-figure stored bar position`;
  - `does not add floatingBars to the public ComposeOptions` (a type-level test).
- [ ] **Step 2: Run** `npx vitest run test/recipe test/compose.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** it.
- [ ] **Step 4: Run** `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(recipe): store dragged colour bar positions`.

### Task 11: Drag colour bars in the editor

**Files:**
- Modify:
  - `src/editor/editor.ts` (`edits.colorbarPosition: true`);
  - `src/editor/map-events.ts` (restyle `colorbar.x|y`, `marker.colorbar.x|y` and `line.colorbar.x|y`, beside `:262`);
  - `test-render/serve.ts` (`DemoRecipe` + `'bars'`), `examples/editor/index.html` (`?recipe=bars`), `e2e/harness.ts`.
- Tests: `test/editor/map-events.test.ts`, `test-render/checks/legend.ts`, `test-render/checks/index.ts`, `e2e/features.ts`, `e2e/99-coverage.e2e.ts` (editor count 36)

**Interfaces:**
- Produces: `mapEvent` maps those restyle keys to `setColourBarPosition`:
  - the event's indices go through `meta.traces` to the owner key;
  - scalar and array values are both accepted;
  - positions are clamped, and the cause is `'colorbar'`.
- In a collected scope only the representative is visible, so it is the one stored.

- [ ] **Step 1: Write the failing tests:**
  - **Unit:**
    - `maps a marker colour bar drag through meta.traces`;
    - `maps a heatmap colour bar drag the same way`;
    - `uses the event's own view to resolve trace indices`.
  - **Check `editor-colorbar-drag`,** both bundles, recipe `bars` with `options.margin { t: 90, b: 30, r: 200 }`. In one session:
    1. drag the bar by (−120, +60) px;
    2. it is stored under the trace's owner key;
    3. the redrawn bar moved by (−120, +60) px within 6 px;
    4. its track lost the strip;
    5. undo restores the automatic placement;
    6. redo restores the drop.
  - **Then, separately:** save and `setRecipe`, and the bar is at the stored position.
- [ ] **Step 2: Run** `npx vitest run test/editor/map-events.test.ts`, then `npm run test:render`. Expected: FAIL.
- [ ] **Step 3: Implement** it.
- [ ] **Step 4: Run** `npm test && npm run typecheck && npm run test:render`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(editor): drag colour bars`.

### Task 12: `resetGuides()`, docs and the headed run

**Files:**
- Modify: `src/editor/types.ts` (`Editor.resetGuides(): CommandResult`), `src/editor/editor.ts` (`resetGuides: () => run('reset-guides', …)`), `README.md`, `e2e/features.ts`, `e2e/99-coverage.e2e.ts` (`[21, 37, 3]`)
- Tests: `test-render/checks/commands.ts`, `test-render/checks/index.ts`

- [ ] **Step 1: Write the failing test.** Check `editor-reset-guides`:
  1. after a legend drag and a bar drag, `resetGuides()` returns `{ ok: true }` and clears both in one step;
  2. one undo brings both back;
  3. called mid-render, it answers `not-ready`.
- [ ] **Step 2: Run** `npm run test:render`. Expected: FAIL (`resetGuides` is not a function).
- [ ] **Step 3: Implement** it, and write the README section:
  - which traces draw bars;
  - room and alignment;
  - collection;
  - dragging and reset;
  - legacy-title normalization;
  - guide space lines up across nesting levels, as in patchwork (a row below leaves a nested group's guide column empty);
  - bars stand clear of their panel's own axis labels;
  - `PanelMeta.cell` (the plotting area plus its strips; a card covers it) beside `PanelMeta.rect`;
  - the naming rule (Plotly spelling in data keys, British spelling in functions);
  - what stays unsupported.
- [ ] **Step 4: Run** `npm test && npm run typecheck && npm run test:render && npm run e2e`. Expected: PASS, coverage included.
- [ ] **Step 5: Commit** `feat(editor): reset guide positions; docs`.

**→ M3 gate.** It is also the final review of this plan's changes: Reviewer B reviews `0f6180d..HEAD`.

---

## M4 — Per-panel legends and shared colour scales (outline; needs the maintainer's go-ahead)

- **Task 13, per-panel discrete legends.**
  - Each panel outside a collect scope gets its own `legendN`, with `trace.legend` and `shape.legend` set to it.
  - Collect scopes share one legend.
  - Legends use the track-strip machinery.
  - Lift the `legend<N>` refusals.
  - The parity JS selector counts `[class^="legend"]`.
  - Dragging stores `RecipePanel.legend`.
- **Task 14, shared colour scales.** `coloraxis*` is renamed per panel and placed like a trace bar; identical colour axes merge in collect scopes.
- **Task 15, the head-to-head.** Predeclare the legend-container outcomes first, as Task 2 does.

---

## Review merge (2026-11-24)

Each of B's claims was re-checked before it was merged.

| B finding | Check | Verdict |
|---|---|---|
| A `legendonly` heatmap resolves `showscale: true` but draws nothing. Lines-only scatter and `coloring: 'none'` draw nothing. Treemap and sunburst draw from `marker.colors`. | Rendered 30 cases on both bundles: all confirmed. Also found: `visible: false`, and funnel, draw nothing; **a scalar `marker.color` with a `colorbar` does draw a bar**, which B didn't mention. | **Agree.** Task 3 uses the drawn count as the oracle. |
| ggplotly's legacy string title disappears on Plotly 4. | Fixture rendered: Plotly 2 shows `mpg` and Plotly 4 shows none; the ticks 15–30 draw on both; a normalized copy restores `mpg` on Plotly 4. | **Agree.** Task 4. |
| The identity would merge different scales, and the representative should be chosen after visibility. | Plan text and `compose-recipe.ts:70` (visibility applied after `composeTree`) confirmed. `patchwork:::collapse_guides` merges only `all.equal` guides. | **Agree.** Task 6. |
| Acceptance before code: the JS fixture lacks the second title; bars are counted as containers; the upstream rows aren't gated; don't update declarations to whatever is measured. | `cases.ts:95`, `03-parity.e2e.ts:45` and `:129-130` confirmed. | **Agree, strongly.** Task 2 now comes before any compose change. |
| Test undo and redo in one session, and reopen separately; use unequal margins. | `setRecipe` calls `history.reset` (`editor.ts:323`). | **Agree.** Tasks 9 and 11. |
| Keep floating-guide layout internal to `composeTree`. | — | **Agree.** Task 10. |
| "Define Equal sizes as equal card cells; a guide reduces the plotting area inside its card." | R `p3_bar \| p1` at 960 × 640: plotting areas of 392 and 393 px, with the bar in extra space. Shrinking inside the cell (this plan's first draft, and B's proposal) would make Plot 3 about 90 px narrower than R's. | **Disagree.** Strips are added to tracks before the weights are shared out, as in patchwork. Equal sizes still means equal plotting areas and stays independent of the sources, which meets B's underlying concern. Task 5. |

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
