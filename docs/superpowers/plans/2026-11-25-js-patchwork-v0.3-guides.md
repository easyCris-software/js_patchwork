# js-patchwork v0.3: guides that match what users see — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Guide layout reads the same displayed state everywhere, agrees with Plotly on empty and encoded data, is guarded by tests that can actually fail, and checks crowded guides against what was really drawn. Then axis collection is designed as the next R parity milestone.

**Architecture:**
- **M1** feeds final (recipe) visibility and placed panels into every guide decision compose makes: validation, legend style, pooling, paper conversion, warnings.
- **M2** ports Plotly's per-type data rules (drops, pie slices, typed-array specs, valid colour scales) into `src/data.ts` and `src/guides.ts`, with `Plotly.validate` as the oracle on both bundles.
- **M3** tightens the test suite.
- **M4** improves the Node estimate with measured character widths and Plotly's own layout rules. The editor then measures drawn legends and corrects once, through the same bounded mechanism as `drawnMargins`.
- **M5** is a design pass: axis and axis-title collection gets its own spec and plan.

**Tech Stack:** As v0.2.
- TypeScript 5.9.3, tsup 9.0.0, Vitest 5.1.1, Node 22, playwright-core 1.57.0.
- plotly.js-dist-min 2.35.2 (`plotly2`) and 4.3.0 (`plotly4`).
- R 4.6.0 with patchwork 1.3.2 for the head-to-head.
- New dev dependencies, M3 only: `@stryker-mutator/core`, `@stryker-mutator/vitest-runner`, `@stryker-mutator/typescript-checker`, pinned to the versions current at install.

**Spec:** [`docs/benchmarks/v0.2-guide-decisions.md`](../../benchmarks/v0.2-guide-decisions.md), the decision record, as amended on 2026-11-25 with facts verified while writing this plan. Its evidence is in [`docs/research/2026-11-25-v0.2-known-issues-evidence.md`](../../research/2026-11-25-v0.2-known-issues-evidence.md). Item ids (T1–T26, K1–K18) are the record's.

## K4 decision (maintainer, 2026-11-25)

**K4 pooling.** Today the estimate and the drawn figure both pool duplicate legend entries on the *source's* visibility. So a duplicate hidden in the source and revealed by the recipe draws as a second identical entry. Pooling on *final* visibility would fix that, but split a pooled entry into two greyed ones after a legend click in the editor.

The maintainer chose **merge by default, tell the user, and offer a way to unmerge**:
- Pool regardless of `true` vs `legendonly`. Only `visible: false` and dropped traces stay out. The shown entry is the first member that is finally visible, otherwise the first. A click then never restructures a legend. A source with a hidden duplicate beside a visible twin now shows one entry instead of two; spec §8 and the README say so.
- **Tell:** a pooled entry whose members differ in final visibility raises the warning `legends-merged`.
- **Unmerge:** `mergeLegends: false` on the group that starts a collect scope keeps its identical entries apart; the recipe edit is `setMergeLegends`.

## Global Constraints

Everything in the v0.2 plan's Global Constraints applies:
- zero runtime dependencies;
- no DOM or Plotly in `src/` outside `src/editor/`;
- only `src/editor/plotly-facts.ts` reads `_fullLayout`;
- immutability;
- both bundles in every browser test;
- one commit per task, and **no push without the maintainer's go-ahead**;
- MIT, with no copied patchwork or plotly.js code (port rules, write our own).

Additions:
- **Branch:** `feat/v0.3` (created 2026-11-25 at `4cc3084`).
- **No new `RecipeError` codes, and one new `ComposeWarningCode`, `legends-merged`** (Task 3, the maintainer's K4 decision). New crowding cases reuse `guides-crowded` with their own messages.
- **No new public API** except `LayoutSpec.mergeLegends` and the recipe edit `setMergeLegends` (Task 3, the K4 decision), the read-only meta field `LegendMeta.estimate` that Task 18 records (amended at the M4 gate: `LegendMeta` is a public type), and one internal option, `ComposeInternal.measuredLegends` (Task 18), which `src/index.ts` does not export.
- **Final visibility is the only visibility.** After M1, every place compose reads a trace's visibility reads `finalVisible` (or the `visible` callback remap receives). Review Focus 1's three-direction tables pin it; reviewer B checks for any remaining direct `trace.visible` read in `src/compose.ts` and `src/remap.ts`.
- **Plotly is the oracle for data rules** (M2): every new drop or listing rule gets a positive and a negative fixture that passes on both bundles.
- **The `npm run e2e` rules stand.** It is headed, needs R and takes about 11 minutes. Run it from a clean `bench/out`, never alongside tsup or render tests, and revert the report's timing-only churn.

## Review Focus

1. **Recipe visibility flipping either way:** source `legendonly` → recipe `true`, source `true` → recipe `legendonly`, and source `false` → recipe `true`. The same figure must be refused, pooled and placed identically whichever side set the visibility. Tests: Tasks 1 and 3, a three-direction table each.
2. **Typed-array specs as plotly.py actually writes them:** a string `shape` with a space (`"3, 4"`), a number `shape`, a 3-D `shape`, long dtype names, and `bdata` as an ArrayBuffer. Test: Task 6, `accepts typed-array specs exactly as Plotly does`.
3. **Pie values with zeros, negatives, NaN and duplicate labels,** with and without `labels`. A pie whose values are all zero or negative is dropped. Test: Task 8, rows in `DROP_TABLE` and `LEGEND_TABLE`.
4. **A figure that mixes a dragged (floated) bar with an undrawn container-referenced source bar:** only the floated one is converted, and every number in the output is finite. Test: Task 4, `converts only the bars compose floated`.
5. **A single panel with a long horizontal legend** has no neighbour to overlap, so it must not warn. Test: Task 16, `does not warn for a lone panel's horizontal legend`.

---

## Milestones

Each milestone ends at the v0.2 **gate**:
- two `feature-dev:code-reviewer` agents in parallel (A: bugs and failure modes; B: conformance to the decision record);
- triage;
- Critical and Important findings fixed test-first;
- Minor findings ledgered;
- `Milestone M<n>: complete`.

The maintainer's standing authorization for gate fixes applies.

| Milestone | Tasks | What exists at the gate | Gate verification |
|---|---|---|---|
| **M1 — Guide layout from what is displayed** | 1–5 | final visibility in validation, legend style and pooling; floated-only conversion; crowded and stale warnings naming real panels | `npm test && npm run typecheck && npm run test:render`, then `npm run e2e` from a clean `bench/out` |
| **M2 — Plotly's data rules** | 6–10 | typed-array acceptance, heatmap z, pie slices and keys, hierarchy, parcoords and histogram drops, valid colour scales, object-safe identity keys, the `Plotly.validate` oracle | as M1 |
| **M3 — Tests that can fail** | 11–14 | strict console expectations, derived stroke slack, the weak tests rewritten, legend2 and schema completeness, a mutation report | as M1, plus `npm run mutate` once |
| **M4 — Rendered guides** | 15–19 | measured character widths, horizontal-legend overlap warning, colour-bar title room, group gaps, stacked bars, `legend.maxheight`, measured legend correction in the editor, exact drag anchors | as M1 |
| **M5 — Axis collection design** | 20 | spec and plan for axis and axis-title collection; no code | the maintainer approves the spec |

---

## M1 — Guide layout from what is displayed

### Task 1: The container-bar refusal reads final visibility (K13)

**Files:**
- Modify: `src/remap.ts` (`validate` and its call at `:159`; loops at `:395` and `:427`)
- Test: `test/remap.test.ts`

**Interfaces:**
- Consumes: `remapPanel`'s existing `visible?: (index: number, trace: Trace) => unknown` (`src/remap.ts:149`).
- Produces: `validate(figure, layout, fail, visible?: (index: number, trace: Trace) => unknown)`, which passes `visible` to `visibleColourBars(trace, visible ? visible(i, trace) : trace.visible)` and `drawnColourAxes(figure, visible)`.

- [ ] **Step 1: Write the failing test** `refuses container-referenced bars by final visibility (K13)`, in `test/remap.test.ts`. A three-row table, each composed through `composeRecipe` with `setTraceVisibility`:
  - a heatmap with `colorbar: { xref: 'container', x: 0.9, y: 0.5 }`, source `legendonly`, recipe `true` → throws `expect.objectContaining({ code: 'unsupported-feature' })`;
  - the same, source `true`, recipe `legendonly` → composes with no throw;
  - a colour axis whose bar has `xref: 'container'`, used by a source `visible: false` trace, recipe `true` → throws `unsupported-feature`.
- [ ] **Step 2: Run** `npx vitest run test/remap.test.ts`. Expected: FAIL. Row 1 composes, row 2 throws, and row 3 composes.
- [ ] **Step 3: Implement** the `visible` parameter and pass it from `remapPanel`'s call.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(remap): refuse container bars by the visibility the recipe gives (K13)`.

### Task 2: A collected legend takes its style from a contributing plot (K2)

**Files:**
- Modify: `src/compose.ts` (`legendStyleOf`, `:143-152`)
- Test: `test/legends.test.ts`

**Interfaces:** none new. `legendStyleOf(nodes, scope)` picks `base` from `nodes.filter(contributes)` when `scope` is true, falling back to `nodes` only when no node contributes.

- [ ] **Step 1: Write the failing test** `takes a scope legend's style from the first plot that lists entries (K2)`:
  - `compose(wrap([plot(heatmapWithLegendStyle), plot(two('a'))], { guides: 'collect' }))`, where `heatmapWithLegendStyle = { data: [{ type: 'heatmap', z: [[0, 1]] }], layout: { legend: { orientation: 'h', bgcolor: '#f00' } } }`;
  - expect `layout.legend.orientation` to be undefined and `layout.legend.bgcolor` to be undefined;
  - repeat with the heatmap second, which gives the same result;
  - repeat with the first plot `layout.showlegend: false`, and its legend style is not used.
- [ ] **Step 2: Run** `npx vitest run test/legends.test.ts`. Expected: FAIL (`'h'`).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(compose): style a collected legend from a plot that lists entries (K2)`.

### Task 3: Pooling holds through legend clicks; warn, and allow unmerging (K4)

Implements the maintainer's K4 decision: merge by default, tell the user, offer a way to unmerge.

**Files:**
- Modify: `src/legend.ts` (`legendKey` `:36-37`; `collectLegends` representative choice `:79-…`)
- Modify: `src/guides.ts` (`legendEntries` key at `:268`)
- Modify: `src/compose.ts` (`legendPlan`'s `pooled` at `:159`; `pooledScope` and the `collectLegends` call at `:553-554`; the new warning)
- Modify: `src/types.ts` (`LayoutSpec.mergeLegends`; `ComposeWarningCode` gains `'legends-merged'`)
- Modify: `src/recipe/parse.ts` (layout key `mergeLegends`, boolean), `src/recipe/structure.ts` (`setMergeLegends`), and their exports in `src/recipe/index.ts`
- Modify: `README.md`, and spec §8 in `docs/superpowers/specs/2026-11-23-js-patchwork-v0.2-editor-design.md` (amend the "hidden traces never pool" line; add the option and the warning)
- Test: `test/legend.test.ts`, `test/legends.test.ts`, `test/recipe/parse.test.ts`, `test/recipe/structure.test.ts`, `test-render/legends.test.ts`

**Interfaces:**
- Produces:
  - `legendKey(trace: Trace)` returns null for `visible === false`, never for `'legendonly'`.
  - `collectLegends(panels: ReadonlyArray<{ traces; mode; scope?; pool?; visible?: (traceIndex: number) => unknown }>)`: the representative of a key is its first member whose `visible` (final, when given) is `true` or undefined, else the first member.
  - compose passes `visible: k => finalVisible(node.id, k, node.figure.data[k])` per panel. Remapped traces keep their source order.
  - `LayoutSpec.mergeLegends?: boolean`. `false` on the group that starts a collect scope turns pooling off for that scope, in both the estimate and `collectLegends`, exactly as `groupclick: 'toggleitem'` does. On any other group it is ignored, like a stored scope `legend`.
  - `setMergeLegends(r: Recipe, composition: string, merge: boolean | undefined): Recipe`. `false` stores `layout.mergeLegends: false`; `true` or `undefined` removes the key. An unknown or non-composition id throws `RecipeError('unknown-id')`.
  - The warning, one per pooled entry whose members' final visibility differs (`true` or undefined against `'legendonly'`): `{ code: 'legends-merged', message: 'Legend entry "<name>" stands for traces shown in <shown panels> and hidden in <hidden panels>; clicking it shows or hides them together. Set mergeLegends: false on group "<id>" to list them apart.', panels: <member panels, creation order> }`. Panels are named `"a", "b"`. Without a group id the last sentence reads `Set mergeLegends: false on the group that collects them to list them apart.`

- [ ] **Step 1: Write the failing tests:**
  - **Unit,** `test/legends.test.ts`, `pools a duplicate the same way whichever side hid it (K4)`. Sources a and b each hold a lines scatter `T` in `#f00`; there is a heatmap c, and the root is a collect scope. Assert one drawn entry `T` and the heatmap bar's `len` for one row (`0.9291`, to 4 digits, the value measured on 2026-11-25) in all three cases:
    - both visible;
    - b `legendonly` in the source and `true` in the recipe;
    - b `true` in the source and `legendonly` in the recipe.
  - **Unit,** `test/legend.test.ts`, rewrite `skips automatic colours, slice legends and hidden traces`. A `legendonly` bar now pools; a `visible: false` one does not. Ledger a Ruling citing this task.
  - **Unit,** `shows the visible member as a pooled entry's representative`: the first member is `legendonly` and the second visible, so the second keeps `showlegend` and the first is hidden from the legend.
  - **Unit,** `test/legends.test.ts`, `warns when a pooled entry merges shown and hidden traces (K4)`: the second case above warns once, `code: 'legends-merged'`, `panels: ['a', 'b']`, with the message's entry name `"T"` and `mergeLegends: false`; the first case raises no `legends-merged` warning.
  - **Unit,** `test/legends.test.ts`, `keeps a scope's entries apart under mergeLegends: false (K4)`: the same figure with `mergeLegends: false` on the collect group draws two `T` entries, sets no collected legend group, raises no `legends-merged` warning, and its bar `len` equals that of a figure whose names are `T` and `U`.
  - **Unit,** `test/recipe/parse.test.ts`: `mergeLegends: false` parses; `mergeLegends: 'no'` throws `bad-value` at `root.layout.mergeLegends`.
  - **Unit,** `test/recipe/structure.test.ts`, `sets and clears mergeLegends on a composition`: `false` stores it; `undefined` and `true` remove the key; a panel id throws `unknown-id`.
  - **Render,** both bundles, `keeps one pooled entry through a click and its undo`:
    - in the editor demo, click the pooled entry: one entry, greyed, and both traces hidden;
    - click again: one entry, and both traces drawn.
- [ ] **Step 2: Run** `npx vitest run test/legend.test.ts test/legends.test.ts test/recipe/parse.test.ts test/recipe/structure.test.ts`. Expected: FAIL. The second case gives two entries and `len` 0.8945; there is no warning, option or edit.
- [ ] **Step 3: Implement.** Amend spec §8 and the README: hidden duplicates pool and `visible: false` ones never do; the warning; the option and the edit.
- [ ] **Step 4: Run** `npm test && npm run typecheck && npm run test:render -- test-render/legends.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(legends): pooled entries hold through clicks, warn when they hide a difference, and can be kept apart (K4)`.

### Task 4: Convert only the bars compose floated (K11)

**Files:**
- Modify: `src/remap.ts` (the floats at `:274` and `:278`; `RemapResult` gains a field)
- Modify: `src/compose.ts` (the floats at `:641` and `:645`; `toPaper` at `:766-782`)
- Test: `test/guides.test.ts`, `test/recipe/guides.test.ts`

**Interfaces:**
- Produces: `remapPanel(...)` returns `floated: ReadonlySet<object>`, the colour-bar objects it created with `floatColourBar`/`floatAt`. Compose unions these with its own floats. `toPaper` converts a bar only when it is in that set; it no longer tests `xref`.

- [ ] **Step 1: Write the failing tests:**
  - `leaves every source colour bar's place as written (K11)`:
    - a `legendonly` heatmap with `colorbar: { xref: 'container' }` keeps `xref: 'container'` and has no `x`/`y`;
    - the same with `showscale: false`;
    - with `x: 0.5, y: 0.5` given, an undrawn source bar keeps `x` 0.5 (not 0.477);
    - an axis used only by a `visible: false` trace keeps its bar unconverted.
  - `converts only the bars compose floated` (Review Focus 4): one figure holds a dragged bar (`setColourBarPosition`) and an undrawn container-referenced source bar. The dragged bar gets paper coordinates as now, and the source bar is untouched.
  - **Finite output:** `JSON.stringify(result)` contains no `null` where the input had none. Test: recursively assert every number in `data` and `layout` is finite (helper `allFinite(value): boolean` in `test/helpers.ts`).
- [ ] **Step 2: Run** `npx vitest run test/guides.test.ts test/recipe/guides.test.ts`. Expected: FAIL (`NaN`, 0.477).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(compose): convert only floated guides to paper coordinates (K11)`.

### Task 5: Warnings name the panels a user can see (K12, T23); the K3 regression

**Files:**
- Modify: `src/compose.ts` (the crowd `placedIndexes` at `:442`; `staleGuide` and its call sites at `:649-669`)
- Test: `test/guides-gate.test.ts`, `test/recipe/guides.test.ts` (update `:112`), `test/guides-review.test.ts` (K3)
- Modify: `docs/benchmarks/v0.2-r-vs-js-patchwork.md` generator's declared differences (K3), and `README.md` "Differences from patchwork"

**Interfaces:**
- Produces:
  - `staleGuide` names an owner by kind:
    - a placed panel: `Panel "<id>"`, panels `[id]`;
    - a panel the design dropped: `Panel "<id>"`, panels `[]`;
    - a composition: `Group "<id>"`, panels = the ids of placed panels under it, in tree order (found by walking `top` to the composition, then its placed panel occurrences).

- [ ] **Step 1: Write the failing tests:**
  - `names panels whose only bars are shared colour axes in a crowded scope (K12)`: a 400×300 collect scope, with one panel whose only bar is a colour axis with a long title and `thickness: 120`. The `guides-crowded` warning has panels `['panel-1']`.
  - **Stale group warning:** rewrite `skips a stored guide whose owner no longer resolves, or no longer draws` (`test/recipe/guides.test.ts:112`, with a Ruling).
    - root g1 → [p2 (two scatters), g3 `{guides:'collect'}` with a stored legend → [p4, p5 heatmaps]] gives `Group "g3": its dragged legend no longer draws` with panels `['p4', 'p5']`;
    - a dropped panel p3 with a stored bar gives `Panel "p3"` with panels `[]`.
  - **K3 regression,** `takes no guide room for a plot dropped inside a nested scope or with only a colour-axis bar (K3)`: rects and legend place are identical with and without the dropped plot, in a nested collect group and with an axis-only dropped plot.
- [ ] **Step 2: Run** `npx vitest run test/guides-gate.test.ts test/recipe/guides.test.ts test/guides-review.test.ts`. Expected: FAIL on the first two (`[]`, `['g3']`). The K3 test passes on arrival, since K3 was fixed in M2 review L3; ledger that as expected.
- [ ] **Step 3: Implement.** Add K3 to the README's differences, and to the R report's declared differences.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(compose): warnings name the panels a user can see (K12, T23)`.

**→ M1 gate.**

---

## M2 — Plotly's data rules

Every rule below was read from plotly.js at v2.35.2 and v4.3.0 (evidence Part D) and is identical on both. Rules are ported, not copied.

### Task 6: Accept typed-array specs exactly as Plotly does (T17)

**Files:**
- Modify: `src/data.ts` (`isTypedArraySpec` `:7-9`, `ITEM_BYTES`/`ARRAYS` `:11-14`, `specShape` `:37-43`)
- Test: `test/data.test.ts` (create if absent; otherwise the existing data tests)

**Interfaces:**
- Produces: `isTypedArraySpec(v)` also requires `shape` to be `undefined`, a string or a number. The dtype tables gain Plotly's nine long aliases: `uint8c→u1c, uint8→u1, int8→i1, uint16→u2, int16→i2, uint32→u4, int32→i4, float32→f4, float64→f8`. `specShape` parses `String(shape).split(',').map(Number)`.

- [ ] **Step 1: Write the failing test** `accepts typed-array specs exactly as Plotly does` (Review Focus 2):
  - `shape: [2, 3]` (an array) is not a spec, so `dataLength` is undefined and a heatmap with it is dropped;
  - `shape: '2, 3'` gives `[2, 3]`;
  - `shape: 6` gives `[6]`;
  - `dtype: 'float64'` decodes like `'f8'`, and `'int32'` like `'i4'`;
  - an unknown dtype is not decoded;
  - `bdata` as an ArrayBuffer is decoded.
- [ ] **Step 2: Run** `npx vitest run test/data.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(data): read typed-array specs as Plotly does (T17)`.

### Task 7: Heatmap z, hierarchy, parcoords and histogram drops (T17, K7, K8)

**Files:**
- Modify: `src/data.ts` (`validZ` `:82-102`; `dropsForNoData` `:109-131`)
- Create: `test/drops.cases.ts`, exporting `DROP_TABLE: ReadonlyArray<{ name: string; trace: Trace; dropped: boolean }>`
- Test: `test/data.test.ts`

**Interfaces:**
- Produces: these `dropsForNoData` rules.
  - **Heatmap and contour, 2-D spec:**
    - an integer dtype with `shape[0] > 0` and `shape[1] > 0` is data;
    - a float dtype (`f4`/`f8` and their aliases) is data when its decoded values hold one finite number; scan with `cachedFor('validZ', spec, …)` and stop at the first finite value.
  - **Sunburst, treemap and icicle:** dropped when `dataLength(labels)` or `dataLength(parents)` is undefined or 0.
  - **Parcoords:** dropped when `dimensions` is not a non-empty array.
  - **Histogram:**
    - x and y count as given when `dataLength` is defined;
    - when exactly one is given and an explicit `orientation` names the missing one (`'v'` needs x, `'h'` needs y), it is dropped;
    - otherwise the current `pairLength` rule holds.

- [ ] **Step 1: Write the failing test** `implements Plotly's drop rules for every case in DROP_TABLE`, one assertion per row. The table has at least these rows, each `dropped` value read from Plotly:

  | Row | Dropped |
  |---|---|
  | heatmap 2-D `f8` spec, all NaN | true |
  | heatmap 2-D `f8` spec, one finite | false |
  | heatmap 2-D `i4` spec, 2×2 | false |
  | heatmap spec with `shape` `[2, 2]` | true |
  | sunburst without labels | true |
  | sunburst with labels and parents | false |
  | treemap `parents: []` | true |
  | icicle `labels: []` | true |
  | parcoords `dimensions: []` | true |
  | parcoords with one dimension | false |
  | histogram, only y, `orientation: 'v'` | true |
  | histogram, only x, `orientation: 'h'` | true |
  | histogram, only y | false |
  | histogram `x: []`, `y: [2, 3, 4]`, `orientation: 'h'` | true |
  | histogram, x omitted, `y: [2, 3, 4]`, `orientation: 'h'` | false |

  Task 8 adds the pie rows.
- [ ] **Step 2: Run** `npx vitest run test/data.test.ts`. Expected: FAIL on the rows the current rules miss.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(data): drop empty traces as Plotly does (T17, K7, K8)`.

### Task 8: Pie slices, labels and legend keys (K5, K6)

**Files:**
- Modify: `src/data.ts` (`dropsForNoData` pie case `:122-123`; `pieLength` `:134`)
- Modify: `src/guides.ts` (`legendEntries` pie labels `:273-274`)
- Modify: `src/compose.ts` (`legendPlan` pie dedupe `:165-166`)
- Test: `test/drops.cases.ts`, `test/legends.cases.ts`, `test/guides.test.ts`, `test/legends.test.ts`

**Interfaces:**
- Produces:
  - `pieSlices(trace: Trace): string[]` in `src/guides.ts`: the distinct labels Plotly draws, for pie and funnelarea. Take `len` = `pieLength(trace)`. Labels come from `labels` when given (an empty label becomes its index), else `String(label0 + i * dlabel)` (`label0` 0, `dlabel` 1 by default). When `values` is given, values are decoded and a slice is skipped when its value is non-finite or negative. Duplicates collapse.
  - `dropsForNoData` (pie, funnelarea): dropped when `len === 0`, or when `values` is given and no value among the first `len` is finite and greater than 0.
  - `legendPlan` de-duplicates pie entries by `<composed group>:<label>`, where the composed group is the entry's `groups[]` value. So pies in different groups that share a label stay two entries.

- [ ] **Step 1: Write the failing tests:**
  - **`DROP_TABLE` rows:**
    - pie `values: [0, 0]` → dropped;
    - pie `values: [-1, 2]` → kept;
    - pie, labels only → kept;
    - pie base64 `f8` values `[1, 2, 3]` without labels → kept.
  - **`LEGEND_TABLE` rows** (`lists` read from Plotly):
    - `pie base64 values, no labels` → `['0', '1', '2']`;
    - `pie values with a negative and a NaN` → only the slices drawn;
    - `pie label0 5 dlabel 2` → `['5', '7', '9']`;
    - `pie duplicate labels` (`labels: ['A', 'A', 'B']`) → `['A', 'B']`;
    - `two pies, same label, different groups` → `['A', 'A']`.
  - **Unit,** `test/legends.test.ts`, `keeps pies in different groups apart in a collected legend's estimate`.
- [ ] **Step 2: Run** `npx vitest run test/guides.test.ts test/legends.test.ts test/data.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test && npm run test:render -- test-render/legends.test.ts`. The render table check covers the new rows. Expected: PASS.
- [ ] **Step 5: Commit** `fix(legends): list pie slices as Plotly does (K5, K6)`.

### Task 9: Only valid colour scales count; identity keys never flatten objects (T16, K10)

**Files:**
- Modify: `src/guides.ts` (`hasColourScale` `:68-69`; the scale part of `barIdentity` `:475` and `colourAxisIdentity` `:523`; `stableJson` `:531-534`)
- Test: `test/colour-axes.test.ts`, `test/guides.test.ts`, `test/guides.cases.ts` (`COLOUR_AXIS_TABLE`)

**Interfaces:**
- Produces: `isValidScale(scale: unknown): boolean`. It is true for an own key of Plotly's 18 names, case-sensitive:

  > Greys, YlGnBu, Greens, YlOrRd, Bluered, RdBu, Reds, Blues, Picnic, Rainbow, Portland, Jet, Hot, Blackbody, Earth, Electric, Viridis, Cividis

  It is also true for an array of at least 2 `[stop, colour]` pairs, whose first stop is 0 and last stop is 1, whose stops don't decrease, and whose colours are non-empty strings. (Plotly also validates the colour text; Ruling: non-empty string, since there is no colour parser in `src/`.) `hasColourScale` uses `isValidScale(container.colorscale)`. Both identities use the scale only when valid, otherwise `default`.
- Produces (K10): `stableJson` returns `undefined` for the whole key when any value is a non-plain object other than an array or typed array, so such a bar is unique and never merges. The exception is a colour bar's `tick0`, which is canonicalised first as Plotly coerces it: numeric is kept, anything else becomes 0 (evidence Part B, K10).

- [ ] **Step 1: Write the failing tests:**
  - **`COLOUR_AXIS_TABLE` rows:**
    - `scalar red marker, invalid scale name, axis ref` → 0 bars;
    - `scalar red marker, 'viridis' lowercase, axis ref` → 0 bars;
    - `scalar red marker, 'Viridis', axis ref` → 1 bar.
  - **Unit:**
    - `isValidScale` accepts the 18 names and a two-stop array;
    - it rejects `'viridis'`, `[[0, 'red']]` and `[[0.2, 'red'], [1, 'blue']]`;
    - two bars with different invalid names have the same identity.
  - **Unit (K10):**
    - two bars differing only in a Date `tick0` (`new Date(1)` vs `new Date(2)`) have the same identity, since Plotly draws both with tick origin 0;
    - a bar with a `Map` in an unknown key has an `undefined` identity.
- [ ] **Step 2: Run** `npx vitest run test/colour-axes.test.ts test/guides.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test && npm run test:render -- test-render/colour-axes.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(guides): count only colour scales Plotly accepts; never flatten objects in identities (T16, K10)`.

### Task 10: `Plotly.validate` is the drop oracle

**Files:**
- Create: `test-render/drops.test.ts`

**Interfaces:**
- Consumes: `DROP_TABLE` (Tasks 7–8), `dropsForNoData` from `src/data.ts`, and the render harness (`useBrowser`, the page-per-bundle pattern of `test-render/guides.test.ts:15-41`).

- [ ] **Step 1: Write the test** `matches Plotly.validate's invisible code for every case in DROP_TABLE`. On both bundles, for each row:
  - `invisible = Plotly.validate([trace], {}).some(e => e.code === 'invisible')`;
  - `expect(dropsForNoData(trace)).toBe(invisible)`;
  - `expect(row.dropped).toBe(invisible)`.
- [ ] **Step 2: Run** `npm run test:render -- test-render/drops.test.ts`. Expected: PASS, because Tasks 7–8 already match. A failure is a finding about a row's declared value; fix it with a Ruling, never by editing the expectation to the measurement without one.
- [ ] **Step 3: Commit** `test(render): Plotly.validate pins every drop rule on both bundles`.

**→ M2 gate.**

---

## M3 — Tests that can fail

### Task 11: Strict console expectations (T25)

**Files:**
- Modify: `test/guides.cases.ts` (the `plotlyLogs` field on `TRUTH_TABLE` and `COLOUR_AXIS_TABLE`)
- Modify: `test-render/guides.test.ts:15-41`, `test-render/colour-axes.test.ts:17-42`

**Interfaces:**
- Produces: `plotlyLogs?: { plotly2?: RegExp; plotly4?: RegExp }`.
  - On a listed bundle, the row must log at least one console error, and every error it logs must match the pattern.
  - On an unlisted bundle, it must log none.
  - Messages are recorded per row and bundle (text and count), not as a `Set` of names.

- [ ] **Step 1: Measure.** Run a probe that prints each tagged row's console errors per bundle, then write the patterns from that output, e.g. `/attribute height: NaN/`.
  - The histogram rows are expected on `plotly2` only (fixed in plotly.js 3.1.1, #7534).
  - Ledger the measured table.
- [ ] **Step 2: Write the strict assertion** in both tests:
  - unexpected errors fail;
  - a listed bundle that logs nothing fails;
  - page errors still fail.

  Check it: remove one pattern, and the test fails.
- [ ] **Step 3: Run** `npm run test:render -- test-render/guides.test.ts test-render/colour-axes.test.ts`. Expected: PASS.
- [ ] **Step 4: Commit** `test(render): pin each tolerated Plotly error by bundle and message`.

### Task 12: Derived stroke slack (T26)

**Files:**
- Modify: `test-render/guides.test.ts` (`measure()` `:88-106`; the assertions at `:117-118` and `:171-172`)

**Interfaces:**
- Produces: `measure()` also returns `slack` per bar: half the largest `stroke-width` among the bar group's `rect` elements, plus 0.01.

- [ ] **Step 1: Replace** `cell.x0 - 1` and `cell.x1 + 1` with `cell.x0 - slack` and `cell.x1 + slack`, with the message `'bar box within its cell, allowing half its border stroke'`. Keep the separate `fills[0].x0 > own.plot.x1` check (ownership).
- [ ] **Step 2: Mutation check.** Set slack to 0, and the ggplotly fixture case fails (its 1.9 px border). Restore.
- [ ] **Step 3: Run** `npm run test:render -- test-render/guides.test.ts`. Expected: PASS.
- [ ] **Step 4: Commit** `test(render): derive the colour-bar stroke slack from the drawn border`.

### Task 13: The weak tests rewritten; legend2 and schema completeness (K15–17)

**Files:**
- Modify: `test/legends.test.ts:184`, `test/guides-review.test.ts:194-206`, `test/editor/map-guides.test.ts`, `test-render/legends.test.ts:80`, `test-render/guides.test.ts` (new test), `test/legends.cases.ts`
- Create: `test-render/schema.test.ts`

- [ ] **Step 1: Write or rewrite each test.** Each must fail under the stated mutation, checked once and ledgered.
  - **Cap warning:** `warns when legends and bars pass the 35% cap` asserts the full message with `toBe`. Mutation: change the second sentence.
  - **Decodes** (`decodes each base64 colour array at most once per composition`):
    - no `atob` argument repeats: `new Set(args).size === args.length`;
    - every argument is one of the fixture's colour `bdata` strings;
    - the same nine panels with plain-array colours decode nothing.

    Mutation: decode twice.
  - **Cross-panel owner,** `stores a merged colour-axis bar drag on its owner in another panel, through save and reopen`. Two panels in a collect scope have identical axes. `panelOrder` puts the second panel first in creation order, so `meta.colorAxes` names it as the owner. The drag is stored there, and a fresh `composeRecipe` puts the bar at the dropped position. Mutation: use the first mapping panel.
  - **Outcome 2,** `pools legends when the group collects`, also asserts `guideContainers(...)` is 1. Mutation: none needed (an added assertion).
  - **Fitting legend,** render, both bundles, `clears the neighbour tick labels when the neighbour's legend fits`: no `guides-crowded` warning, and `bars[0].x1 < p1.ticksLeft`.
  - **Legend2,** a `LEGEND_TABLE` row `trace routed to a visible legend2` with `lists` read from Plotly. The legend decision render test covers it.
  - **Schema completeness** (`test-render/schema.test.ts`), both bundles, `covers every Plotly trace type or excludes it by name`:
    - `Object.keys(Plotly.PlotSchema.get().traces)`, minus the `TRUTH_TABLE` types, minus `EXCLUDED`, is empty;
    - `EXCLUDED` is a `Record<string, string>` of type → reason, built from the README's unsupported list;
    - any other missing type gets a truth-table row instead.
- [ ] **Step 2: Run** `npm test && npm run test:render`. Expected: PASS.
- [ ] **Step 3: Commit** `test: rewrite tests that could not fail; cover legend2 and every Plotly trace type`.

### Task 14: A mutation report on the Node suite

**Files:**
- Create: `stryker.config.json`, `docs/benchmarks/v0.3-mutation-report.md`
- Modify: `package.json` (dev dependencies above; script `"mutate": "stryker run"`)

**Config:**
- `testRunner: 'vitest'`, with `vitest.configFile: 'vitest.config.ts'` (the Node suite; the runner does not support Browser Mode);
- `checkers: ['typescript']`;
- `mutate: ['src/**/*.ts', '!src/editor/**']`;
- `incremental: true`;
- no `thresholds.break`.

- [ ] **Step 1: Install and configure;** run `npm run mutate` once in the background (it can take minutes to hours).
- [ ] **Step 2: Write the report:** the score per file, then the surviving mutants in `src/data.ts`, `src/guides.ts`, `src/legend.ts` and `src/compose.ts`. Triage each:
  - a real gap: add a killing test in this task;
  - an equivalent mutant: say why;
  - out of scope: ledger it.

  Survivors elsewhere are listed, not triaged.
- [ ] **Step 3: Run** `npm test`. Expected: PASS.
- [ ] **Step 4: Commit** `test: mutation report on the Node suite; tests for the gaps it found`.

**→ M3 gate** (also runs `npm run mutate` once, incremental).

---

## M4 — Rendered guides

### Task 15: Measured character widths (T1)

**Files:**
- Create: `scripts/measure-text-widths.ts`, run once through the render harness: in Chromium it measures each ASCII character 32–126 at 100 px with canvas `measureText` in Verdana and in Arial, and writes the per-character maximum, divided by 100, to `src/text-widths.ts`
- Create: `src/text.ts`
- Modify: `src/guides.ts` (`legendSize`: entry, title and heading widths)
- Test: `test/text.test.ts`, `test-render/legends.test.ts`

**Interfaces:**
- Produces:
  - `TEXT_WIDTHS: Readonly<Record<string, number>>`, generated and committed with a header naming the fonts, the browser and the date. Only advance widths are committed, never font data.
  - `textWidth(text: string, size: number): number` sums `TEXT_WIDTHS[ch] ?? 0.7` for each character, times `size`.
  - `legendSize` uses `textWidth` wherever it now uses `0.6 × size × length`.

- [ ] **Step 1: Write the failing tests:**
  - **Unit:**
    - `textWidth('WWWW', 12) > textWidth('iiii', 12)`;
    - `textWidth('', 12) === 0`;
    - a non-ASCII character uses 0.7 em.
  - **Render,** both bundles, `holds the drawn legend in its estimate for capitals, digits and lowercase`. For three legends (capitals, digits, lowercase):
    - estimated width ≥ drawn width;
    - estimated width ≤ drawn width × 1.15.

    The current 0.6 em fails the capitals case.
- [ ] **Step 2: Run** `npx vitest run test/text.test.ts`, then the render test. Expected: FAIL.
- [ ] **Step 3: Generate the table; implement `textWidth`;** use it in `legendSize`.
- [ ] **Step 4: Run** `npm test && npm run test:render`. Update pinned widths, with a Ruling per changed pin. Expected: PASS.
- [ ] **Step 5: Commit** `feat(guides): estimate text with measured character widths (T1)`.

### Task 16: Warn when a horizontal legend overlaps its neighbour (K1)

**Files:**
- Modify: `src/compose.ts` (where a panel's own legend is placed, near the per-panel legend crowding at `:438`)
- Test: `test/legends.test.ts`, `test-render/legends.test.ts`

**Interfaces:**
- Produces: a `guides-crowded` warning, message *"A horizontal legend is wider than its plot's cell and may overlap its neighbour; widen the figure, shorten its labels, or drag it."* It names the panel whose own horizontal legend's estimated width (wrapped at the composed plot-area width, as Plotly wraps it) exceeds its cell's width in px.

- [ ] **Step 1: Write the failing tests:**
  - **Render first,** both bundles, `two adjacent narrow horizontal legends`: a 500 px row of two panels, each with four 12-character entries in a horizontal legend. Their drawn legend boxes overlap (the everyday fixture), and compose warns naming both panels.
  - **Unit:** the same figure warns with panels `['panel-1', 'panel-2']`. `does not warn for a lone panel's horizontal legend` (Review Focus 5).
- [ ] **Step 2: Run.** Expected: FAIL (no warning).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test && npm run test:render -- test-render/legends.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(compose): warn when horizontal legends overlap their neighbours (K1)`.

### Task 17: Colour-bar title room, group gaps, stacked bars and legend `maxheight` (T3, T6, K9, T2)

**Files:**
- Modify: `src/guides.ts` (`guideStrip` `:574-…`, horizontal case)
- Modify: `src/compose.ts` (placed legends)
- Modify: `README.md`
- Test: `test/guides-room.test.ts`, `test-render/guides.test.ts`, `test-render/legends.test.ts`

**Interfaces:**
- Produces:
  - A horizontal strip adds title height only when the normalized `title.side` is `'top'` or `'bottom'`. Plotly's horizontal default is `'right'`, which takes bar length.
  - Every legend compose places carries `maxheight: <its strip's height in px>`. plotly.js 2.35.2 ignores the attribute (verified: absent from that bundle); 4.x uses it to scroll instead of pushing the margins.
  - **T6:** `legendSize` counts groups by Plotly's rule. `tracegroupgap` applies only when the legend is grouped. Once any entry has a non-blank group, every entry without one is a group of its own, with its own gap.

- [ ] **Step 1: Probe the inference first.** Does a horizontal bar at y ≥ 1 with `yanchor: 'bottom'` and no title push the top margin 50% more than with `title.text: ''`?
  - Ledger the result on both bundles.
  - If yes, compose writes `title.text: ''` on such bars that have no title, and this step's test pins it.
  - If no, close the inference.
- [ ] **Step 2: Write the failing tests:**
  - **Unit:** a horizontal bar titled with the default side takes the same strip as an untitled one; with `side: 'top'` it adds the title height.
  - **Render,** both bundles:
    - `fits a titled horizontal bar in its strip`: the drawn bar box is within the bottom strip;
    - on `plotly4` only, `scrolls an oversized legend instead of moving the margins`: `_fullLayout._size` is equal with 5 and with 60 entries.
    - `holds grouped legends at a custom gap` (T6): three one-entry groups at `tracegroupgap` 35 draw 137 px (B's measurement), and a legend mixing two named groups with two ungrouped entries matches its estimate within 1 px.
    - `fits stacked bars in their strip` (K9): two vertical bars in one strip, one with `lenmode: 'pixels'`, draw without overlapping each other and inside the strip. If this fails, stack each bar's drawn length plus border and outline with a 10 px gap, and write each bar's `y`, `yanchor: 'top'` and `len`.
- [ ] **Step 3: Run.** Expected: FAIL.
- [ ] **Step 4: Implement;** README: an oversized legend scrolls in browsers on plotly.js ≥ 3.1, and is clipped in static image exports (`toImage` always draws static).
- [ ] **Step 5: Run** `npm test && npm run test:render`. Expected: PASS.
- [ ] **Step 6: Commit** `fix(guides): room for colour-bar titles, group gaps and stacked bars as Plotly draws them; cap legend height (T3, T6, K9, T2)`.

### Task 18: The editor measures drawn legends and corrects once

**Files:**
- Modify: `src/compose.ts` (`ComposeInternal` `:51-…`; `legendPlan` uses a measured size when given)
- Modify: `src/recipe/compose-recipe.ts` (`composeRecipeDrawn` passes it through)
- Modify: `src/editor/plotly-facts.ts`, `src/editor/editor.ts` (beside `followMargins` `:177-189`)
- Modify: `src/types.ts` (`LegendMeta` gains `estimate: { width: number; height: number }`)
- Test: `test/recipe/guides.test.ts`, `test-render/legends.test.ts`

**Interfaces:**
- Produces:
  - `ComposeInternal.measuredLegends?: ReadonlyMap<string, { width: number; height: number }>`, keyed by legend owner id. When present, a legend's plan uses the measured size instead of its estimate.
  - `LegendMeta.estimate` records the size the plan used.
  - `legendBoxes(gd): Map<string, { width: number; height: number }>` in `plotly-facts.ts`: per drawn legend id, the size of its `.bg` rect.
  - After each render, the editor compares each box with its `estimate`. When any box is wider or taller by more than 1 px, it re-composes once with the measured sizes, sharing `followMargins`' per-recipe-and-size `corrected` guard, so at most one corrective render follows any render.

- [ ] **Step 1: Write the failing tests:**
  - **Unit:** `uses a measured legend size when the editor gives one`. A strip is sized from `{ width: 300, height: 40 }` instead of the estimate, and `meta.compose.legends[0].estimate` equals it.
  - **Render,** both bundles, `gives a legend wider than its estimate its measured room after one render`:
    - use a legend whose labels are 14 wide-glyph characters each (`'WMWMWMWMWMWMWM'`);
    - after `settle()`, the legend box's right edge is ≤ its strip's right edge plus 1 px, and no neighbour tick label intersects it;
    - exactly two renders happened.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test && npm run test:render`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(editor): measure drawn legends and correct their room once`.

### Task 19: Exact anchors for anchorless guides (T22, T20)

**Files:**
- Modify: `src/editor/map-events.ts` (the anchor fallback)
- Test: `test/editor/map-guides.test.ts`, `test-render/guides-margins.test.ts`

**Interfaces:**
- Produces: `resolveAnchors(kind: 'legend' | 'bar', guide: Obj): { xanchor; yanchor }`. Legend `'auto'` and unset anchors resolve by thirds:
  - x ≥ 2/3 → `right`, x ≤ 1/3 → `left`, otherwise `center`;
  - y ≥ 2/3 → `top`, y ≤ 1/3 → `bottom`, otherwise `middle`.

  Bars default by orientation and reference:
  - vertical: `left` (paper) or `right` (container), and `middle`;
  - horizontal: `center`, and `bottom` (paper) or `top` (container).

- [ ] **Step 1: Write the failing tests:**
  - **Unit:** `resolves an anchorless legend's anchors by Plotly's thirds rule` (x 0.9, y 0.1 → `right`, `bottom`), and the four bar cases.
  - **Render,** both bundles, `keeps a dragged guide's anchor and length at two sizes and in a fresh export with long labels`.
- [ ] **Step 2: Run.** Expected: FAIL (left, top).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test && npm run test:render`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(editor): resolve anchorless guides as Plotly does (T22)`.

**→ M4 gate.**

---

## M5 — Axis collection design

### Task 20: Spec and plan for axis and axis-title collection

No code. Use `superpowers:brainstorming` with the maintainer, then `superpowers:writing-plans`.

**Inputs:**
- the decision record's "Scope and the next R milestone";
- the three partial R cases (`multi-cell-collect`, `long-axis-labels`, `empty-areas-collect`);
- patchwork's axis-collection rules.

**The design must settle:**
- what "compatible" means for adjacent axes: scale type, range, direction, units, tick format and title;
- how a hidden interior label keeps its interactive axis;
- the negative case with unlike axes.

**Done when:** the spec is committed and approved, and its plan is saved as `docs/superpowers/plans/<date>-js-patchwork-axis-collection.md`.

---

## Not in this plan

The opt-ins in the decision record wait for a user who needs them:
- the shared colour range (pinned `cmin`/`cmax`);
- `margin.autoexpand: false` ("fixed margins");
- a group-level legend style;
- the T12 relaxation for plotly.express facets.

Also out of scope:
- **Canonicalising equivalent colour spellings** (decision 5: `'black'` vs `'#000000'`, a named scale vs the same scale written as an array). It needs a CSS colour parser and the 18 scales' stop tables in `src/`. Until then such bars stay apart, which is the safe failure: an extra bar, never a recoloured point.
- **Exact server exports (T21):** a host renders in a browser at the target size with the same plotly.js version, as the README already says. No library code changes.
- **Tidying (K18):** done when the touched functions change.
- **Unsupported trace families:** each enters with its own fixture and plan.
