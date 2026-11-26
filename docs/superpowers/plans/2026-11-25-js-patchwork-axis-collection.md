# js-patchwork axis and axis-title collection — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Draw a repeated axis or axis title once across a group, as patchwork's `axes = "collect"` and `axis_titles = "collect"` do. Collect only where the scale is provably the same, link each collected run, and give the freed room back to the plots.

**Architecture:**
- **Pure rules** in a new `src/collect/` folder:
  - options;
  - axis and title runs over a compact per-side grid;
  - scale and drawing proofs;
  - gutter savings.
- **Compose** decides collection per group inside its layout walk, before track geometry. It then lays out with one gap per boundary, and at assembly hides labels, writes `matches` ties, draws shared titles and records `meta.compose.collectedAxes`.
- **Recipe links** are validated before compose, so a link can prove a run. Recipe links and collection ties are written by one tie emitter.
- **The editor** spreads zooms and title edits through what the metadata records.

**Tech Stack:** As v0.3.
- TypeScript 5.9.3, tsup 9.0.0, Vitest 5.1.1, Node 22, playwright-core 1.57.0.
- plotly.js-dist-min 2.35.2 (`plotly2`) and 4.3.0 (`plotly4`).
- R 4.6.0 with patchwork 1.3.2 for the head-to-head.

**Spec:** [`docs/superpowers/specs/2026-11-25-axis-collection-design.md`](../specs/2026-11-25-axis-collection-design.md), reviewed for build planning at `ac28616`. Section numbers (§) below are the spec's. Read the whole spec before Task 1: the plan argues from it, and the spec wins any conflict.

## Global Constraints

From the spec (§3) and the v0.3 plan:
- **Dependencies and DOM:** zero runtime dependencies. No DOM or Plotly in `src/` outside `src/editor/`, and only `src/editor/plotly-facts.ts` reads `_fullLayout`.
- **Purity:** immutability. Operations never change their inputs, and sources stay raw and frozen.
- **Browsers:** both pinned bundles (`plotly2`, `plotly4`) in every browser test.
- **Licence:** MIT. patchwork's rule is ported, not copied; we read patchwork 1.3.2's `collect_axes` and `collect_axis_titles` to learn the rule, and the code is our own.
- **New public API is limited to:**
  - `LayoutSpec.axes` and `LayoutSpec.axisTitles`;
  - the recipe edit `setAxisCollection`;
  - the editor command `collectAxes`;
  - the read-only meta field `meta.compose.collectedAxes` and its type;
  - one new `ComposeWarningCode`, `axes-kept`.

  The new annotation owner kind `axis-title` is part of that meta type. `equalSizes` and `makeUniform` keep their signatures.
- **Recipe format:** keep `RECIPE_FORMAT` and `version: 1`; the new layout keys are optional, as `mergeLegends` is.
- **No collection, no change:** with collection unset, the figure output is identical to today's, with no new metadata and no data scans. The 2 ms compose test (`test/recipe/perf.test.ts`) and the no-copy tests keep passing.
- **Workflow:**
  - test first;
  - one commit per task, ending `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`;
  - **no push without the maintainer's go-ahead**.
- **The `npm run e2e` rules stand.** It is headed, needs R and takes about 11 minutes. Run it from a clean `bench/out`, never alongside tsup or render tests, and revert the report's timing-only churn.
- **The JSON-text colour-scale release blocker** (open-issues record) is not part of this plan. It must be fixed before release.

## Review Focus

1. **A member whose source already hides its tick labels** (`showticklabels: false`) or the whole axis (`visible: false`), or locks it (`fixedrange: true`). It keeps its settings, never becomes the kept representative, and breaks the run. Test: Task 4, `ineligible axes break runs and keep their settings`.
2. **A missing source inside a collected group.** The empty panel breaks runs, and compose neither throws nor hides a neighbour's labels. Test: Task 7, `a missing source breaks a run`.
3. **A group with collection on and nothing to collect** (one panel, or all axes unlike). It returns `collectedAxes: []`, no warning, and gaps identical to `'keep'`. Test: Task 7, `collection with nothing to collect changes nothing but the meta field`.
4. **Undoing `collectAxes`.** The figure is deep-equal to the one before the command, including the gaps, labels and `matches`. Test: Task 10, `undo restores the figure exactly`.
5. **A zero or very small explicit gap** (`gap: { x: 0 }` or 2 px). It never grows and never goes negative, and no plot moves into a neighbour. Test: Task 8, `a zero or tight gap never grows`.

---

## Milestones

Each milestone ends at the v0.2 **gate**:
- two `feature-dev:code-reviewer` agents in parallel (A: bugs and failure modes; B: conformance to the spec);
- triage;
- Critical and Important findings fixed test-first;
- Minor findings ledgered;
- `Milestone M<n>: complete`.

The maintainer's standing authorization for gate fixes applies.

| Milestone | Tasks | What exists at the gate | Gate verification |
|---|---|---|---|
| **M1 — Rules** | 1–4 | options and recipe edit; axis and title runs; scale, drawing and title proofs | `npm test && npm run typecheck` |
| **M2 — Compose** | 5–9 | per-boundary gaps; links validated before compose; collection in compose; freed room; shared titles | `npm test && npm run typecheck && npm run test:render`, then `npm run e2e` |
| **M3 — Editor** | 10–13 | `collectAxes`; zoom, autoscale and lifecycle; title editing and placeholders; projected size checks | as M2 |
| **M4 — Parity and docs** | 14–15 | the three R cases at match; the acceptance walkthrough; README | as M2 |

Command shorthands:
- **Node:** `npx vitest run <file>`.
- **Render:** `npm run build && npx vitest run --config vitest.render.config.ts <file>`. Render tests load `dist/`, so rebuild before each run.

---

## M1 — Rules

### Task 1: Options, validation and `setAxisCollection`

**Files:**
- Create: `src/collect/options.ts`
- Modify:
  - `src/types.ts:14-28` (`LayoutSpec`);
  - `src/tree.ts:13-33` (raw validation);
  - `src/recipe/parse.ts:45-73` (`layoutSpec`, allowed keys at line 46);
  - `src/recipe/structure.ts` (after `setMergeLegends`, line 159);
  - `src/recipe/index.ts`;
  - `test/recipe/perf.test.ts:27-29` (export list).
- Test:
  - `test/collect/options.test.ts`;
  - `test/recipe/parse.test.ts` (the `it.each` table, lines 12-26);
  - `test/recipe/structure.test.ts`.

**Interfaces:**
- Produces, in `src/types.ts`:
  - `type AxisCollection = 'keep' | 'collect' | 'collect_x' | 'collect_y'`;
  - `LayoutSpec.axes?: AxisCollection`;
  - `LayoutSpec.axisTitles?: AxisCollection`.
- Produces, in `src/collect/options.ts`:
  - `isAxisCollection(v: unknown): v is AxisCollection`;
  - `collects(setting: AxisCollection | undefined, letter: 'x' | 'y'): boolean`;
  - `effectiveCollection(layout: LayoutSpec): { axes: AxisCollection; titles: AxisCollection }`. Missing `axes` is `'keep'`; missing `axisTitles` follows `axes`.
- Produces, in `src/recipe/structure.ts`: `setAxisCollection(r: Recipe, id: string, axes: AxisCollection | undefined, axisTitles?: AxisCollection | undefined): Recipe`.

- [ ] **Step 1: Write the failing tests**

```ts
// test/collect/options.test.ts
it('titles follow axes unless set', () => {
  expect(effectiveCollection({})).toEqual({ axes: 'keep', titles: 'keep' })
  expect(effectiveCollection({ axes: 'collect' })).toEqual({ axes: 'collect', titles: 'collect' })
  expect(effectiveCollection({ axes: 'collect', axisTitles: 'keep' })).toEqual({ axes: 'collect', titles: 'keep' })
  expect(effectiveCollection({ axisTitles: 'collect_x' })).toEqual({ axes: 'keep', titles: 'collect_x' })
})
it('collect_x and collect_y collect one letter', () => {
  expect([collects('collect_x', 'x'), collects('collect_x', 'y'), collects('collect', 'y'), collects(undefined, 'x')]).toEqual([true, false, true, false])
})
it('raw compose refuses an unknown value', () => {
  expect(() => compose(wrap([fig({})], { axes: 'all' as never }))).toThrow(TypeError)
  expect(() => compose(wrap([fig({})], { axisTitles: 'collect ' as never }))).toThrow(/axisTitles/)
})
// test/recipe/parse.test.ts: two rows in the existing table
['an unknown axes value', { layout: { axes: 'all' } }, 'bad-value', 'root.layout.axes'],
['an unknown axisTitles value', { layout: { axisTitles: true } }, 'bad-value', 'root.layout.axisTitles'],
// test/recipe/structure.test.ts
it('setAxisCollection replaces only the two options', () => {
  const r = { ...recipeOf(tRow), root: { ...recipeOf(tRow).root, layout: { ncol: 2, guides: 'collect' as const } } }
  const on = setAxisCollection(r, 'g1', 'collect')
  expect(on.root.layout).toEqual({ ncol: 2, guides: 'collect', axes: 'collect' })
  expect(setAxisCollection(on, 'g1', 'collect', 'keep').root.layout).toEqual({ ncol: 2, guides: 'collect', axes: 'collect', axisTitles: 'keep' })
  expect(setAxisCollection(on, 'g1', undefined, 'collect').root.layout).toEqual({ ncol: 2, guides: 'collect', axisTitles: 'collect' })
  expect(setAxisCollection(on, 'g1', undefined, undefined).root.layout).toEqual({ ncol: 2, guides: 'collect' })
  expect(() => setAxisCollection(r, 'p2', 'collect')).toThrow(expect.objectContaining({ code: 'bad-value' }))
  expect(() => setAxisCollection(r, 'g1', 'both' as never)).toThrow(expect.objectContaining({ code: 'bad-value' }))
})
it('an old recipe parses unchanged', () => expect(parseRecipe(JSON.parse(JSON.stringify(recipeOf(tRow))))).toEqual(recipeOf(tRow)))
```

Also add `'setAxisCollection'` to the expected export list in `test/recipe/perf.test.ts`.

- [ ] **Step 2: Run them and watch them fail.** Run `npx vitest run test/collect/options.test.ts test/recipe/parse.test.ts test/recipe/structure.test.ts test/recipe/perf.test.ts`. Expected: FAIL, because `effectiveCollection` and `setAxisCollection` are not defined and the parse rows do not throw.

- [ ] **Step 3: Implement.**
  - Add the type and fields to `src/types.ts`, and add `axes` and `axisTitles` to the allowed list at `parse.ts:46`. Check each with `optional(layout, key, path, ...)` and the message "expected keep, collect, collect_x or collect_y".
  - In `src/tree.ts`, `toNode` and `wrap` throw `TypeError('layout.<key> must be keep, collect, collect_x or collect_y')`.
  - `setAxisCollection` follows the `setMergeLegends` pattern (`composition(r, id)`, `replaceAt`): it removes both keys, then writes back the ones given. Export it from `src/recipe/index.ts`.

- [ ] **Step 4: Run them and watch them pass.** Run the same command. Expected: PASS. Then run `npm test`: the full suite still passes.

- [ ] **Step 5: Commit** with `feat(collect): axes and axisTitles options and setAxisCollection`.

### Task 2: Axis runs over the compact per-side grid

**Files:**
- Create: `src/collect/runs.ts`
- Test: `test/collect/runs.test.ts`

**Interfaces:**
- Produces, in `src/collect/runs.ts`:
  - `type Side = 'bottom' | 'top' | 'left' | 'right'`;
  - `interface RunCell { id: string; area: Area; kind: 'panel' | 'barrier' }`;
  - `interface AxisRun { side: Side; kept: string; members: readonly string[] }`, where `members` includes `kept`, in reading order;
  - `axisRuns(cells: readonly RunCell[], side: Side, identity: (id: string) => string | null): AxisRun[]`.

The rules for `axisRuns`:
- `identity` gives the drawing key, or `null` for a represented panel that cannot collect.
- `axisRuns` appends the span key itself: column span for x, row span for y.
- Spacers and vacancies are not passed, and a track nothing represents on that side is absent from the compact grid (§4).
- Barriers (nested groups, and overlapping design areas, which the caller marks) occupy their cells and break runs.
- A spanning panel counts once.
- Only runs with two or more distinct members are returned.
- The kept member is the bottommost for bottom, topmost for top, leftmost for left and rightmost for right.

- [ ] **Step 1: Write the failing tests.** These are the R fixtures, with areas as `{t, l, b, r}`, 1-based. Every identity is `'A'` unless the test says otherwise.

```ts
const cell = (id: string, t: number, l: number, b = t, r = l): RunCell => ({ id, area: { t, l, b, r }, kind: 'panel' })
const hidden = (runs: AxisRun[]) => runs.flatMap(r => r.members.filter(m => m !== r.kept)).sort()
// multi-cell-collect, design "12345\n62378"
const multi = [cell('p1',1,1), cell('p2',1,2,2,2), cell('p3',1,3,2,3), cell('p4',1,4), cell('p5',1,5), cell('p6',2,1), cell('p7',2,4), cell('p8',2,5)]
it('multi-cell-collect: x keeps the bottom of each column, y keeps the leftmost of a same-span run', () => {
  expect(axisRuns(multi, 'bottom', () => 'A').map(r => r.kept)).toEqual(['p6', 'p7', 'p8'])
  expect(hidden(axisRuns(multi, 'bottom', () => 'A'))).toEqual(['p1', 'p4', 'p5'])
  expect(hidden(axisRuns(multi, 'left', () => 'A'))).toEqual(['p3', 'p5', 'p8'])
  expect(axisRuns(multi, 'left', () => 'A').find(r => r.members.includes('p2'))).toEqual({ side: 'left', kept: 'p2', members: ['p2', 'p3'] })
})
it('long-axis-labels: an unlike plot breaks its column and row', () => {
  const grid = [cell('p1',1,1), cell('p2',1,2), cell('p3',2,1), cell('p4',2,2)], id = (p: string) => (p === 'p4' ? 'B' : 'A')
  expect(axisRuns(grid, 'bottom', id)).toEqual([{ side: 'bottom', kept: 'p3', members: ['p1', 'p3'] }])
  expect(axisRuns(grid, 'left', id)).toEqual([{ side: 'left', kept: 'p1', members: ['p1', 'p2'] }])
})
it('empty-areas-collect: an empty cell breaks an axis run', () => {
  const grid = [cell('A',1,2), cell('B',1,3), cell('C',2,1), cell('D',2,3), cell('E',3,1), cell('F',3,2)]
  expect(hidden(axisRuns(grid, 'bottom', () => 'A'))).toEqual(['B', 'C'])
  expect(hidden(axisRuns(grid, 'left', () => 'A'))).toEqual(['B', 'F'])
})
it('a wholly empty track is absent; a hole in a represented track breaks the run', () => {
  expect(axisRuns([cell('A',1,1), cell('B',1,3)], 'left', () => 'A')).toEqual([{ side: 'left', kept: 'A', members: ['A', 'B'] }])
  const holed = [cell('A',1,1), cell('B',1,2), cell('C',1,3), cell('D',2,1), cell('F',2,3)]
  expect(hidden(axisRuns(holed, 'left', () => 'A'))).toEqual(['B', 'C'])
  expect(hidden(axisRuns(holed, 'bottom', () => 'A'))).toEqual(['A', 'C'])
})
it('top and right keep the topmost and rightmost', () => {
  expect(axisRuns([cell('a',1,1), cell('b',2,1)], 'top', () => 'A')[0]!.kept).toBe('a')
  expect(axisRuns([cell('a',1,1), cell('b',1,2)], 'right', () => 'A')[0]!.kept).toBe('b')
})
it('barriers, null identities and overlapping areas break runs', () => {
  const col = [cell('a',1,1), { id: 'g', area: { t: 2, l: 1, b: 2, r: 1 }, kind: 'barrier' as const }, cell('c',3,1)]
  expect(axisRuns(col, 'bottom', () => 'A')).toEqual([])
  expect(axisRuns([cell('a',1,1), cell('b',2,1), cell('c',3,1)], 'bottom', p => (p === 'b' ? null : 'A'))).toEqual([])
})
```

- [ ] **Step 2: Run** `npx vitest run test/collect/runs.test.ts`. Expected: FAIL, because `axisRuns` is not defined.
- [ ] **Step 3: Implement `axisRuns`.** Build the compact grid from the distinct track endpoints of the represented cells on that side, as R's `grob_layout` does:
  - for bottom/top x, the rows are each panel's `b` (bottom) or `t` (top), and the columns are `l` and `r`;
  - transpose for y.

  Then find maximal runs of equal keys along the collection direction (down columns for x, along rows for y), merging equal runs that share both endpoints across the other direction.
- [ ] **Step 4: Run it again.** Expected: PASS.
- [ ] **Step 5: Commit** with `feat(collect): axis runs over the compact per-side grid`.

### Task 3: Title runs and rectangles

**Files:**
- Modify: `src/collect/runs.ts`
- Test: `test/collect/runs.test.ts`

**Interfaces:**
- Produces:
  - `interface TitleRun extends AxisRun { tracks: { first: number; last: number } }`, where `tracks` are the physical columns (x) or rows (y) the members span;
  - `titleRuns(cells: readonly RunCell[], side: Side, identity: (id: string) => string | null): TitleRun[]`.

The rules for `titleRuns`:
- `identity` gives the title key, or `null` for an explicitly untitled panel. There is no span key.
- Runs go down columns for x and join a neighbouring column only when the key and both row endpoints agree. Transpose for y.
- **The shortcut:** when every represented cell has the same key, and there is no barrier and no `null`, the result is one run over the whole grid, whatever empty cells lie between.
- **The kept member:** for x, the first occupied column on the retained bottom (or top) row; for y, the first occupied row on the retained left (or right) column.

- [ ] **Step 1: Write the failing tests.**

```ts
it('one shared title spans the whole grid, across empty cells (empty-areas-collect)', () => {
  const grid = [cell('A',1,2), cell('B',1,3), cell('C',2,1), cell('D',2,3), cell('E',3,1), cell('F',3,2)]
  expect(titleRuns(grid, 'bottom', () => 'mpg')).toEqual([{ side: 'bottom', kept: 'E', members: ['A', 'B', 'C', 'D', 'E', 'F'], tracks: { first: 1, last: 3 } }])
  expect(titleRuns(grid, 'left', () => 'disp')[0]).toMatchObject({ kept: 'C', tracks: { first: 1, last: 3 } })
})
it('multi-cell and long-axis-labels: titles collect where axes do not', () => {
  expect(titleRuns(multi, 'bottom', () => 'mpg')[0]).toMatchObject({ kept: 'p6', tracks: { first: 1, last: 5 } })
  expect(titleRuns(multi, 'left', () => 'disp')[0]).toMatchObject({ kept: 'p1', tracks: { first: 1, last: 2 } })
  const grid = [cell('p1',1,1), cell('p2',1,2), cell('p3',2,1), cell('p4',2,2)]
  expect(titleRuns(grid, 'bottom', () => 'mpg')[0]).toMatchObject({ kept: 'p3', members: ['p1', 'p2', 'p3', 'p4'] })
})
it('a spacer or empty track between two titled plots: one title across both', () => {
  expect(titleRuns([cell('A',1,1), cell('B',1,3)], 'bottom', () => 'mpg')).toEqual([{ side: 'bottom', kept: 'A', members: ['A', 'B'], tracks: { first: 1, last: 3 } }])
})
it('an untitled middle plot breaks the run, and the shortcut does not apply', () => {
  expect(titleRuns([cell('a',1,1), cell('b',1,2), cell('c',1,3)], 'bottom', p => (p === 'b' ? null : 'mpg'))).toEqual([])
})
it('A A / A B: x merges down the first column, y across the first row; no L-shape', () => {
  const grid = [cell('p1',1,1), cell('p2',1,2), cell('p3',2,1), cell('p4',2,2)], id = (p: string) => (p === 'p4' ? 'B' : 'A')
  expect(titleRuns(grid, 'bottom', id)).toEqual([{ side: 'bottom', kept: 'p3', members: ['p1', 'p3'], tracks: { first: 1, last: 1 } }])
  expect(titleRuns(grid, 'left', id)).toEqual([{ side: 'left', kept: 'p1', members: ['p1', 'p2'], tracks: { first: 1, last: 1 } }])
})
it('a barrier keeps the shortcut off', () => {
  const g = { id: 'g', area: { t: 1, l: 2, b: 1, r: 2 }, kind: 'barrier' as const }
  expect(titleRuns([cell('a',1,1), g, cell('c',1,3)], 'bottom', () => 'mpg')).toEqual([])
})
```

- [ ] **Step 2: Run** `npx vitest run test/collect/runs.test.ts`. Expected: FAIL, because `titleRuns` is not defined.
- [ ] **Step 3: Implement `titleRuns`** in `src/collect/runs.ts`, reusing Task 2's compact grid.
- [ ] **Step 4: Run it again.** Expected: PASS.
- [ ] **Step 5: Commit** with `feat(collect): title runs and rectangles`.

### Task 4: Scale, drawing and title proofs

**Files:**
- Create: `src/collect/proof.ts`
- Test: `test/collect/proof.test.ts`

**Interfaces:**
- Consumes:
  - `checkAxisCompatibility(reference: AxisFacts, target: AxisFacts): Problem[]` (`src/recipe/facts.ts:32`);
  - `AxisFacts` (`src/recipe/types.ts:22`).
- Produces, in `src/collect/proof.ts`:
  - `interface AxisInput { panel: string; figure: Figure; axis: string; facts?: AxisFacts; visible: (traceIndex: number) => true | 'legendonly' | false; link?: string }`. Here `axis` is a source id such as `'x'` or `'x2'`, and `link` is the id of the active link component holding this axis;
  - `eligibleAxis(figure: Figure, axis: string): boolean`;
  - `drawingKey(input: AxisInput): string | null`, the tick, label and appearance key without range or title; `null` when the axis is ineligible;
  - `type RangeProof = { kind: 'fixed'; range: readonly [number | string, number | string] } | { kind: 'link'; component: string } | { kind: 'auto'; key: string } | { kind: 'none' }`;
  - `rangeProof(input: AxisInput, options: { toggleSafe: boolean }): RangeProof`; *amended 2026-11-26 (spec §6.2): `toggleSafe` is gone, the toggle guard applies on every path, and the options are `{ pooled?, calendar? }`*;
  - `sameScale(a: RangeProof, b: RangeProof): boolean`;
  - `titleKey(axisObject: unknown): string | null`.

**What `eligibleAxis` rejects.** It is false for:
- an axis that `overlaying`s another, or that another axis of the same panel overlays;
- a panel with two axes of that letter;
- an axis whose source sets `matches` or `scaleanchor`, or that another axis in the same source targets;
- `anchor: 'free'` or an explicit `position`;
- `visible: false`, `showticklabels: false` or `fixedrange: true`;
- `mirror` set to `'ticks'`, `'all'` or `'allticks'`, or `minor.ticks` set. Hiding the major ticks would change those visible edges (§6.3).

**The type.** Members compare their type and category order with `checkAxisCompatibility`. The type comes from an explicit `type`, from the source's `axisFacts`, or from identical traces (the `'auto'` proof). Unknown facts are not proof (§6.2), so a fixed range on an axis of unknown type gives `'none'`.

**What `rangeProof` returns:**
- `'fixed'` only on an axis of known type, for two finite numbers, or identical strings on an explicit `type: 'date'` axis, with `autorange` not truthy.
- `'link'` when `link` is set.
- `'auto'` only when all of these hold:
  - every trace drawn on the axis is `scatter` or `scattergl`;
  - no shape, annotation or image refers to the axis;
  - there is no `rangebreaks`, no category type, and no partial range;
  - for raw `compose()` (`toggleSafe: false`), no trace on the axis shows a legend entry.

  The key is the stable JSON of those traces (without `uid` and axis refs), with their final visibility.
- `'none'` otherwise.

- [ ] **Step 1: Write the failing tests.**

```ts
const panel = (layout: Layout = {}, trace: Trace = { type: 'scatter', mode: 'markers', x: [1, 2], y: [3, 4] }): AxisInput =>
  ({ panel: 'p', figure: { data: [trace], layout }, axis: 'x', visible: () => true })
it('fixed ranges prove a scale only when equal, finite, of a known type and not reversed against each other', () => {
  const fixed = (range: unknown) => rangeProof(panel({ xaxis: { type: 'linear', range } }), { toggleSafe: true })
  expect(sameScale(fixed([0, 10]), fixed([0, 10]))).toBe(true)
  expect(sameScale(fixed([0, 10]), fixed([10, 0]))).toBe(false)
  expect(fixed([null, 10]).kind).toBe('none')
  expect(rangeProof(panel({ xaxis: { type: 'linear', range: [0, 10], autorange: 'min' } }), { toggleSafe: true }).kind).toBe('none')
  expect(rangeProof(panel({ xaxis: { range: [0, 10] } }), { toggleSafe: true }).kind).toBe('none') // unknown type
  expect(drawingKey(panel({ xaxis: { mirror: 'ticks' } }))).toBeNull()
  expect(sameScale(rangeProof(panel({ xaxis: { type: 'log', range: [0, 2] } }), { toggleSafe: true }), rangeProof(panel({ xaxis: { type: 'log', range: [0, 2] } }), { toggleSafe: true }))).toBe(true)
})
it('identical simple scatter proves an autorange; a decoration reaching x = 100 does not', () => {
  expect(sameScale(rangeProof(panel(), { toggleSafe: true }), rangeProof(panel(), { toggleSafe: true }))).toBe(true)
  const shaped = panel({ shapes: [{ type: 'line', xref: 'x', yref: 'y', x0: 1, x1: 100, y0: 3, y1: 4 }] })
  expect(rangeProof(shaped, { toggleSafe: true }).kind).toBe('none')
  expect(rangeProof(panel({}, { type: 'histogram', x: [1, 2] }), { toggleSafe: true }).kind).toBe('none')
  expect(rangeProof(panel({ xaxis: { rangebreaks: [{ bounds: [1, 2] }] } }), { toggleSafe: true }).kind).toBe('none')
})
it('final visibility enters the autorange key; raw compose declines toggleable traces', () => {
  const hiddenTrace = { ...panel(), visible: () => 'legendonly' as const }
  expect(sameScale(rangeProof(panel(), { toggleSafe: true }), rangeProof(hiddenTrace, { toggleSafe: true }))).toBe(false)
  const listed = panel({ showlegend: true }, { type: 'scatter', x: [1, 2], y: [3, 4], name: 'a' })
  expect(rangeProof(listed, { toggleSafe: false }).kind).toBe('none')
  expect(rangeProof(listed, { toggleSafe: true }).kind).toBe('auto')
})
it('an active link proves the scale but not the drawing', () => {
  expect(sameScale({ kind: 'link', component: 'l1' }, { kind: 'link', component: 'l1' })).toBe(true)
  expect(drawingKey(panel({ xaxis: { tickformat: '.1f' } }))).not.toBe(drawingKey(panel({ xaxis: { tickformat: '.2f' } })))
})
it('the drawing key: a red tick font differs; a title or a domain does not enter it', () => {
  expect(drawingKey(panel({ xaxis: { tickfont: { color: 'red' } } }))).not.toBe(drawingKey(panel()))
  expect(drawingKey(panel({ xaxis: { title: { text: 'a' }, domain: [0, 0.5] } }))).toBe(drawingKey(panel()))
})
it('ineligible axes break runs and keep their settings', () => {
  for (const xaxis of [{ visible: false }, { showticklabels: false }, { fixedrange: true }, { anchor: 'free', position: 0.1 }, { matches: 'x2' }])
    expect(drawingKey(panel({ xaxis }))).toBeNull()
  const twin = { data: [{ type: 'scatter', x: [1], y: [1] }, { type: 'scatter', x: [1], y: [1], yaxis: 'y2' }], layout: { yaxis2: { overlaying: 'y' } } }
  expect(eligibleAxis(twin, 'y')).toBe(false)
  expect(eligibleAxis({ data: [], layout: { xaxis2: { scaleanchor: 'x' } } }, 'x')).toBe(false)
})
it('title keys read a string as { text } and compare font and standoff', () => {
  expect(titleKey({ title: 'mpg' })).toBe(titleKey({ title: { text: 'mpg' } }))
  expect(titleKey({ title: { text: 'mpg', font: { size: 16 } } })).not.toBe(titleKey({ title: { text: 'mpg' } }))
  expect(titleKey({ title: { text: '' } })).toBeNull()
})
```

- [ ] **Step 2: Run** `npx vitest run test/collect/proof.test.ts`. Expected: FAIL, because the module is missing.
- [ ] **Step 3: Implement `src/collect/proof.ts`.**
  - The drawing key is the stable JSON of every axis key except: the place keys (`domain`, `anchor`, `position`, `side`, `overlaying`), the range keys (`range`, `autorange`), `title`, `uirevision`, `matches` and `scaleanchor`. Add the effective type and, for category axes, the facts' category order.
  - `titleKey` is the stable JSON of the whole title object, with a string read as `{ text }`. It returns `null` when the text is empty or only whitespace.
  - Reuse `stableJson` from `src/guides.ts` (export it if it is private).
- [ ] **Step 4: Run it again.** Expected: PASS.
- [ ] **Step 5: Commit** with `feat(collect): scale, drawing and title proofs`.

**M1 gate:** `npm test && npm run typecheck`, then the two-reviewer gate.

---

## M2 — Compose

### Task 5: A gap per boundary

**Files:**
- Modify:
  - `src/geometry.ts:11-83` (`resolveGap`, `areaRect`, `areaRects`, `span`);
  - every caller: `src/compose.ts:404, 440, 482` and `src/recipe/sizes.ts:25, 29`.
- Test: `test/geometry.test.ts`

**Interfaces:**
- Produces:
  - `interface Gaps { x: readonly number[]; y: readonly number[] }`, with one entry per boundary (tracks − 1), in paper units;
  - `uniformGaps(gap: { x: number; y: number }, cols: number, rows: number): Gaps`;
  - `areaRects(area, tracks, container, gaps: Gaps, strips?)` and `areaRect(...)` take `Gaps`.

  `resolveGap` is unchanged.

- [ ] **Step 1: Write the failing tests.**

```ts
it('uniform gaps reproduce today\'s rects exactly', () => {
  const tracks = { widths: [1, 2, 1], heights: [1, 1] }, area = { t: 2, l: 2, b: 2, r: 3 }
  expect(areaRects(area, tracks, FULL_RECT, uniformGaps({ x: 0.08, y: 0.1 }, 3, 2))).toEqual(OLD_RECTS) // values captured from the current code before the change
})
it('a narrower boundary widens every track equally and moves only the tracks after it', () => {
  const tracks = { widths: [1, 1, 1], heights: [1] }
  const even = areaRects({ t: 1, l: 3, b: 1, r: 3 }, tracks, FULL_RECT, { x: [0.1, 0.1], y: [] }).rect
  const shrunk = areaRects({ t: 1, l: 3, b: 1, r: 3 }, tracks, FULL_RECT, { x: [0.02, 0.1], y: [] }).rect
  expect(shrunk.x1 - shrunk.x0).toBeCloseTo((even.x1 - even.x0) + 0.08 / 3, 12)
  expect(shrunk.x1).toBeCloseTo(1, 12)
})
```

Capture `OLD_RECTS` by running the current `areaRects` with the scalar gap before editing, and paste the numbers into the test.

- [ ] **Step 2: Run** `npx vitest run test/geometry.test.ts`. Expected: FAIL, because `uniformGaps` and the array gaps are not defined.
- [ ] **Step 3: Implement.** `span` takes `gaps: readonly number[]` and sums the gaps before `first` and between `first` and `last`. Callers wrap the resolved scalar with `uniformGaps`.
- [ ] **Step 4: Run the full suite.** Run `npx vitest run test/geometry.test.ts`, then `npm test`. Expected: all pass, and every existing compose output is unchanged.
- [ ] **Step 5: Commit** with `refactor(geometry): a gap per boundary`.

### Task 6: Validate recipe links before compose; one tie emitter

**Files:**
- Modify:
  - `src/recipe/links.ts:74-121` (`applyLinks`);
  - `src/recipe/compose-recipe.ts:137, 198`;
  - `src/compose.ts:51-76` (`ComposeInternal`) and its assembly at 784-848.
- Create: `src/collect/ties.ts`
- Test: `test/recipe/links.test.ts`, `test/collect/ties.test.ts`

**Interfaces:**
- Produces, in `src/recipe/links.ts`: `interface LinkInput { id: string; members: readonly { panel: string; axis: string; facts?: AxisFacts }[] }`. Members' facts are already resolved for the current revision, as `applyLinks` does today.
- Produces, in `ComposeInternal`: `links?: readonly LinkInput[]`.
- Produces, in `src/compose.ts`, inside compose:
  - `validateLinks(links: readonly LinkInput[], panels: ReadonlyMap<string, Figure>, placed: ReadonlySet<string>): { active: readonly LinkInput[]; warnings: ComposeWarning[] }`. It applies today's rules (placed, axis exists, compatible facts, no source constraint, not a source target), judged on source figures before any tie is written, and returns the same `link-skipped` messages.
- Produces, in `src/collect/ties.ts`: `emitTies(layout: Layout, components: readonly (readonly string[])[]): void`.
  - Components are lists of output axis ids, the reference first.
  - It writes `matches: reference` on every other member. Components that share an axis merge, keeping the first reference.
  - It never writes on a reference, so the ties are acyclic.
- `composeRecipe` passes `internal.links` and no longer calls `applyLinks` after compose. `meta.compose.activeLinkIds` is set by compose.

- [ ] **Step 1: Write the failing tests.**

```ts
// test/collect/ties.test.ts
it('one reference per component; components sharing an axis merge', () => {
  const layout: Layout = { xaxis: {}, xaxis2: {}, xaxis3: {}, xaxis4: {} }
  emitTies(layout, [['x', 'x2'], ['x2', 'x3']])
  expect([layout.xaxis, layout.xaxis2, layout.xaxis3]).toEqual([{}, { matches: 'x' }, { matches: 'x' }])
})
// test/recipe/links.test.ts: everything already there passes unchanged, plus
it('a link is validated before compose, so its members are judged on their source constraints', () => {
  const out = composeRecipe(linkedRecipe, sources) // two linked panels, sources without constraints
  expect(out.layout.meta.compose.activeLinkIds).toEqual(['l3'])
  expect(out.warnings.filter(w => w.code === 'link-skipped')).toEqual([])
})
```

- [ ] **Step 2: Run** `npx vitest run test/collect/ties.test.ts test/recipe/links.test.ts`. Expected: FAIL, because `emitTies` is missing.
- [ ] **Step 3: Implement.**
  - Compose finds the placed panels with a placement-only pre-pass. Reuse `placeChildren`, as `scopePanels` (compose.ts:255) does; it reads no data.
  - It then validates the links and writes their ties through `emitTies` during assembly.
  - `applyLinks` stays exported internally, as a thin wrapper, only if a test still needs it; otherwise delete it.
- [ ] **Step 4: Run** `npm test`. Expected: all pass. The existing links, compose-recipe and editor-link Node tests are unchanged.
- [ ] **Step 5: Commit** with `refactor(links): validate before compose; one tie emitter`.

### Task 7: Collection in compose

**Files:**
- Create: `src/collect/plan.ts`
- Modify:
  - `src/compose.ts` (`walk` 381-484, remap 520-523, assembly 719-848);
  - `src/types.ts` (`ComposeMeta`, `AnnotationOwner`, `ComposeWarningCode`).
- Test: `test/collect/compose.test.ts`
- Create: `test/collect/fixtures.ts`, holding deep-frozen copies of `bench/plots.ts`'s p1, p5l and p6, plus the helpers `logY`, `categoryX`, `fixedX(figure, range)` (which also sets `type: 'linear'`) and `formatted(figure, tickformat)`.

Raw `compose()` names panels `panel-1`, `panel-2`, … in child order; recipe fixtures use `recipeOf` ids (`g1`, `p2`, …).

**Interfaces:**
- Consumes:
  - `axisRuns`, `titleRuns`, `RunCell` (Tasks 2–3);
  - `drawingKey`, `rangeProof`, `sameScale`, `titleKey`, `eligibleAxis` (Task 4);
  - `Gaps` (Task 5);
  - `validateLinks`, `emitTies` (Task 6).
- Produces, in `src/types.ts`:
  - `ComposeWarningCode | 'axes-kept'`;
  - `AnnotationOwner | { kind: 'axis-title'; run: string }`;
  - `ComposeMeta.collectedAxes?: CollectedAxisRun[]`, where:

    ```ts
    interface CollectedAxisRun {
      id: string                       // stable within the result: `${group}|${kind}|${side}|${kept panel}`
      kind: 'axes' | 'titles'
      letter: 'x' | 'y'
      side: 'bottom' | 'top' | 'left' | 'right'
      group: string                    // recipe composition id, or `root`, `root.2`, … by child index for raw groups
      kept: { panel: string; axis: string; output: string }
      members: { panel: string; axis: string; output: string }[]   // includes kept
      title?: 'native' | 'annotation'  // titles runs only
    }
    ```

    `collectedAxes` is omitted entirely when no group sets `axes` or `axisTitles`.
- Produces, in `src/collect/plan.ts`: `planGroup(cells: readonly RunCell[], inputs: ReadonlyMap<string, AxisInput[]>, settings: { axes: AxisCollection; titles: AxisCollection }, toggleSafe: boolean): GroupPlan`. Its result is `GroupPlan = { axes: (AxisRun & { letter: 'x' | 'y' })[]; titles: (TitleRun & { letter: 'x' | 'y' })[]; kept: AxisWarning[] }`.

**The rules:**
- **Which axes are compared.** Each side compares each panel's primary axis on that side:
  - bottom x: an x axis with `side` unset or `'bottom'`;
  - top x: `side: 'top'`;
  - left y: `side` unset or `'left'`;
  - right y: `side: 'right'`.
- **When two neighbours share a run.** They need equal drawing keys and `sameScale` proofs.
- **The `axes-kept` warning.** It is raised once per group, naming the panels, when two neighbours have equal drawing keys and compatible facts and the range is the only unproven part. Its message: `Axes of p2 and p3 draw alike but their ranges are not provably equal; link their axes, or copy a range from a fixed one, to collect them.`
  - "Unproven" means at least one range is automatic and no proof holds.
  - Two fixed ranges that differ are proven different. They are unlike, and raise no warning.
- **Checking the final geometry** (§6.1). After the gaps (Task 8) and strips are known, every member of an axis run must have the same plotting-area length along its letter, within 1e-9 of the paper. Drop a run that fails, and lay the group out again without it, once.
- **Bridges** (§6.3). Run ties join link components only when every member of the joined component has a proof against the kept axis: a fixed equal range, or the same autorange key. Otherwise the run is dropped.
- **What a hidden axis becomes:** `showticklabels: false` and `ticks: ''`. Everything else is kept.
- **Titles:**
  - In a title run, every member's native title text is set to `''`. A one-track run keeps the kept member's native title.
  - Wider runs are drawn by Task 9. Until then, they keep the native title on the kept member.
- **`toggleSafe`** is `internal.visibility !== undefined`, which is true on the recipe path. *Amended 2026-11-26 (spec §6.2): removed; the recipe path declines toggleable autorange proofs too.*

- [ ] **Step 1: Write the failing tests.** These use the bench figures, built in `test/collect/fixtures.ts`: p1, p5l and p6 as in `bench/plots.ts`, and a 2 × 2 of p1.

```ts
it('a collected 2 × 2 hides interior labels, ties each run and records it', () => {
  const out = compose(wrap([p1, p1, p1, p1], { ncol: 2, axes: 'collect' }))
  const meta = out.layout.meta.compose
  const axisRuns = meta.collectedAxes!.filter(r => r.kind === 'axes')
  expect(axisRuns.map(r => [r.side, r.kept.panel, r.members.map(m => m.panel)])).toEqual([
    ['bottom', 'panel-3', ['panel-1', 'panel-3']], ['bottom', 'panel-4', ['panel-2', 'panel-4']],
    ['left', 'panel-1', ['panel-1', 'panel-2']], ['left', 'panel-3', ['panel-3', 'panel-4']]])
  const hiddenX = axisRuns.filter(r => r.letter === 'x').flatMap(r => r.members.filter(m => m !== r.kept))
  for (const m of hiddenX) expect(out.layout[keyFromAxisId(m.output)]).toMatchObject({ showticklabels: false, ticks: '', showline: true, mirror: true })
  for (const r of axisRuns) for (const m of r.members) if (m !== r.kept) expect((out.layout[keyFromAxisId(m.output)] as Layout).matches).toBe(r.kept.output)
})
it('collection with nothing to collect changes nothing but the meta field', () => {
  const keep = compose(wrap([p1, p6], { ncol: 2 })), on = compose(wrap([p1, p6], { ncol: 2, axes: 'collect', axisTitles: 'keep' }))
  const { collectedAxes, ...rest } = on.layout.meta.compose
  expect(collectedAxes).toEqual([])
  expect({ ...on, layout: { ...on.layout, meta: { compose: rest } } }).toEqual(keep)
  expect(on.warnings).toEqual(keep.warnings)
  expect(compose(wrap([p1], { axes: 'collect' })).layout.meta.compose.collectedAxes).toEqual([])
})
it('no options, or explicit keep: no new metadata and no change', () => {
  expect('collectedAxes' in compose(wrap([p1, p1], { ncol: 2 })).layout.meta.compose).toBe(false)
  const { collectedAxes, ...rest } = compose(wrap([p1, p1], { ncol: 2, axes: 'keep' })).layout.meta.compose
  expect(collectedAxes).toEqual([])
  expect(rest).toEqual(compose(wrap([p1, p1], { ncol: 2 })).layout.meta.compose)
})
it('unequal plotting lengths keep an autorange run apart', () => {
  const legended = { ...p1, data: [{ ...p1.data[0], name: 'a' }, { ...p1.data[0], name: 'b' }], layout: { ...p1.layout, showlegend: true } }
  const out = compose(wrap([legended, p1], { ncol: 1, axes: 'collect', axisTitles: 'keep' }), size) // the first keeps its own legend strip
  expect(out.layout.meta.compose.collectedAxes!.filter(r => r.kind === 'axes' && r.letter === 'x')).toEqual([])
})
it('autoranged plots with different data keep their labels and raise axes-kept once', () => {
  const other = { ...p1, data: [{ ...p1.data[0], x: [10, 20], y: [1, 2] }] }
  const out = compose(wrap([p1, other, p1, other], { ncol: 2, axes: 'collect', axisTitles: 'keep' }))
  expect(out.warnings.filter(w => w.code === 'axes-kept')).toHaveLength(1)
  expect(out.warnings.find(w => w.code === 'axes-kept')!.panels).toEqual(['panel-1', 'panel-2', 'panel-3', 'panel-4'])
})
it('unlike axes stay drawn and raise no warning', () => {
  const reference = fixedX(p1, [0, 40])
  const cases: Array<[Figure, 'x' | 'y']> = [[logY(reference), 'y'], [formatted(reference, '.2f'), 'y'], [categoryX(p1), 'x'], [fixedX(p1, [0, 50]), 'x']]
  for (const [unlike, letter] of cases) {
    // y runs go along a row (two columns); x runs go down a column (two rows)
    const out = compose(wrap([reference, unlike], { ncol: letter === 'y' ? 2 : 1, axes: 'collect', axisTitles: 'keep' }))
    expect(out.layout.meta.compose.collectedAxes!.filter(r => r.kind === 'axes' && r.letter === letter)).toEqual([])
    expect(out.warnings.map(w => w.code)).not.toContain('axes-kept')
  }
})
it('the x = 100 shape keeps both axes separate and untied', () => {
  const shaped = { ...p1, layout: { ...p1.layout, shapes: [{ type: 'line', xref: 'x', yref: 'y', x0: 1, x1: 100, y0: 100, y1: 100 }] } }
  const out = compose(wrap([p1, shaped], { ncol: 1, axes: 'collect', axisTitles: 'keep' }))
  expect(out.layout.meta.compose.collectedAxes!.filter(r => r.letter === 'x' && r.kind === 'axes')).toEqual([])
  expect(Object.values(out.layout).some(v => isObj(v) && 'matches' in v)).toBe(false)
})
it('a recipe link proves the scale; a link reaching outside the run blocks an autorange bridge', () => {
  // linkedTwoByTwo: p2 and p3 linked on x with different data and equal drawing → collected, one reference
  // externalLink: p2 and p4 identical autorange in a column, p4 linked to p5 (outside the group) whose shape reaches 100 → not collected
})
it('a missing source breaks a run', () => {
  const r = setAxisCollection(recipeOf3Col, 'g1', 'collect')
  const out = composeRecipe(r, { a: p1 }) // p3's source is missing
  expect(out.warnings.map(w => w.code)).toContain('missing-source')
  expect(out.layout.meta.compose.collectedAxes!.flatMap(x => x.members.map(m => m.panel))).not.toContain('p3')
})
it('titles-only collection writes no ties', () => {
  const out = compose(wrap([p1, p1, p1, p1], { ncol: 2, axisTitles: 'collect' }))
  expect(Object.values(out.layout).some(v => isObj(v) && 'matches' in v)).toBe(false)
  expect(out.layout.meta.compose.collectedAxes!.every(r => r.kind === 'titles')).toBe(true)
})
```

Write the two link cases in the empty test as full fixtures in `test/collect/fixtures.ts`, with these assertions:
- **The linked 2 × 2:** `collectedAxes` holds a bottom run with p2 and p3, every tie points at one reference, and `activeLinkIds` lists the link.
- **The external link:** no axis run contains p4.

- [ ] **Step 2: Run** `npx vitest run test/collect/compose.test.ts`. Expected: FAIL, because `collectedAxes` is undefined.
- [ ] **Step 3: Implement.**
  - **In `walk`:** for a group whose `effectiveCollection` collects anything, build `RunCell`s from `placement.areas`. Overlapping areas and nested groups become barriers; spacers and vacancies are left out. Call `planGroup` before `areaRects`.
  - **Remap:** carry each panel's plan into remap.
  - **At assembly:** hide labels, blank titles, merge run ties with the active link components through `emitTies`, and write `collectedAxes`.
    - Pass the recipe-link components first, each with its own first member's output axis as reference, then the runs, each with its kept axis as reference. That way an explicit link keeps its reference (§6.3).
  - **Never** write a derived tie into a source figure or into `recipe.links`.
- [ ] **Step 4: Run** `npx vitest run test/collect/compose.test.ts`, then `npm test`. Expected: PASS, with `test/recipe/perf.test.ts` still at ≤ 2 ms.
- [ ] **Step 5: Commit** with `feat(collect): collection in compose`.

### Task 8: Give the freed room back

**Files:**
- Create: `src/collect/room.ts`
- Modify:
  - `src/compose.ts` (`walk`: compute `Gaps` from the plan before `areaRects`);
  - `src/guides.ts` (export the per-side pieces `axisRoom` uses, without changing `axisRoom`'s result).
- Test: `test/collect/room.test.ts`, `test-render/axis-collection.test.ts` (new)

**Interfaces:**
- Produces, in `src/collect/room.ts`:
  - `edgeRoom(figure: Figure, side: Side, hidden: { labels: boolean; title: boolean }): number | undefined`. It returns the px a panel's decorations on that side take outside its plotting area: tick length, tick labels, native title and standoff. It returns `undefined` when it cannot be estimated.
    - y tick labels are the widest of: `textWidth` over `ticktext` when given, the category strings for category axes, and 4 characters at 0.6 em.
    - x tick labels are 1.5 em.
    - The title is 1.4 em at the title font, plus its standoff.
  - `headingRoom(figure: Figure, tag?: string): { up: number; left: number }`. This is the room a panel's heading and tag take above it and to its left: the title at its font size × 1.2, and the tag at `textWidth` + 4 px.
  - `shrunkGap(gapPx: number, beforePx: number, survivingPx: number): number`. It returns `min(gapPx, max(0, max(gapPx - (beforePx - survivingPx), survivingPx + 8)))` when `beforePx > survivingPx`, and `gapPx` otherwise.

**The rules at each boundary:**
- `beforePx` and `survivingPx` are the facing sides added together: (the max over the panels before the boundary) + (the max over the panels after it).
  - **Before the boundary:** the bottom x room of the panels ending above it, or the right y room of the panels ending left of it.
  - **After the boundary:** the top x room, panel heading and tag of the panels starting below it, or the left y room and tag of the panels starting right of it.
- An `undefined` estimate, or a nested group or barrier touching the boundary, keeps the gap.
- Guide strips are separate from gaps and keep their space.
- A shared title annotation (Task 9) is charged once, at its kept edge only.
- Convert between paper units and px with the group's container size in px.

- [ ] **Step 1: Write the failing tests.**

```ts
it('shrunkGap: saving, floor and clamps', () => {
  expect(shrunkGap(64, 53, 0)).toBe(11)        // 64 - 53, above the 8 px floor
  expect(shrunkGap(64, 53, 20)).toBe(31)       // 64 - 33
  expect(shrunkGap(30, 53, 20)).toBe(28)       // floor: surviving 20 + 8
  expect(shrunkGap(20, 53, 20)).toBe(20)       // floor above the gap: no growth
  expect(shrunkGap(0, 53, 0)).toBe(0)          // a zero gap stays zero
  expect(shrunkGap(64, 20, 20)).toBe(64)       // nothing removed, nothing shrinks
})
it('a zero or tight gap never grows', () => {
  for (const x of [0, 2 / 960]) {
    const out = compose(wrap([p1, p1], { ncol: 2, axes: 'collect' }), { width: 960, height: 640, gap: { x, y: 0.1 } })
    const [a, b] = out.layout.meta.compose.panels.map(p => p.rect)
    expect(b!.x0 - a!.x1).toBeCloseTo(x, 12)
  }
})
it('collected interior gaps shrink and every plotting area grows equally', () => {
  const keep = compose(wrap([p1, p1, p1, p1], { ncol: 2 }), size), on = compose(wrap([p1, p1, p1, p1], { ncol: 2, axes: 'collect' }), size)
  const w = (o: ComposeResult) => o.layout.meta.compose.panels.map(p => p.rect.x1 - p.rect.x0)
  expect(new Set(w(on).map(v => v.toFixed(12))).size).toBe(1)
  expect(w(on)[0]).toBeGreaterThan(w(keep)[0]!)
})
it('long-axis-labels: the interior gutter frees the long labels down to the surviving short ones', () => {
  // grid p5l p5l / p5l p6 at 960 × 640: the column boundary's before = long label room, surviving = p6's 4-character room
})
```

Write the last test with exact numbers: compute `beforePx` and `survivingPx` from `edgeRoom` for p5l and p6, and assert that the gutter equals `shrunkGap(gapPx, beforePx, survivingPx)` within 1e-6 px.

- [ ] **Step 2: Run** `npx vitest run test/collect/room.test.ts`. Expected: FAIL, because the module is missing.
- [ ] **Step 3: Implement** `room.ts`, and compute each group's `Gaps` from its plan in `walk`.
- [ ] **Step 4: Add the render check** `test-render/axis-collection.test.ts`, `describe.each(['plotly2', 'plotly4'])`:
  - **The geometry check:** on the collected 2 × 2, `_fullLayout` plot areas match `meta.compose.panels[].rect` within 0.5 px.
  - **Headings and tags:** no panel heading or tag bounding box overlaps another panel's plotting area.
  - **Mirror frames:** each hidden-label axis still draws its line, so the axis line path is present in `.xlines-above` or `.ylines-above`.
  - **The independent-range oracle:** for every axis run, delete the `matches` ties on the members in a copy of the figure, draw it at the same size, and expect every member's drawn range to equal the collected drawing's within 1e-9.

  Run `npm run build && npx vitest run --config vitest.render.config.ts test-render/axis-collection.test.ts`. Expected: PASS on both bundles.
- [ ] **Step 5: Commit** with `feat(collect): give freed room back`.

### Task 9: Shared titles

**Files:**
- Modify:
  - `src/collect/plan.ts`;
  - `src/compose.ts` (assembly: annotations and owners, 719-770).
- Test:
  - `test/collect/compose.test.ts`;
  - `test-render/axis-collection.test.ts`.

**Interfaces:**
- Consumes: `TitleRun.tracks` (Task 3), `edgeRoom` (Task 8).
- Produces:
  - a title run spanning more than one track clears every member's native title, the kept member's included;
  - it adds one paper annotation, centred on the members' combined plotting span along the edge, with owner `{ kind: 'axis-title', run: <CollectedAxisRun.id> }` and `title: 'annotation'`;
  - a one-track run keeps the native title (`title: 'native'`).

**Placing the annotation:**
- **x titles:** under the kept row's plotting area, `yanchor: 'top'`, at the bottom tick room plus the standoff.
- **y titles:** left of the kept column's plotting area, `xanchor: 'right'`, `textangle: -90`, at the left tick room plus the standoff.
- It keeps the source title's font.
- **Falling back.** If the annotation would leave the outer margin (`meta` size and `margin`), or the kept edge's `edgeRoom` is `undefined`, fall back to native titles for that run and record `title: 'native'`.

- [ ] **Step 1: Write the failing tests.**

```ts
it('the 2 × 2 draws one x title under the bottom row and one y title beside the left column', () => {
  const out = compose(wrap([p1, p1, p1, p1], { ncol: 2, axes: 'collect' }), size)
  const owners = out.layout.meta.compose.annotations, notes = out.layout.annotations as Layout[]
  const shared = owners.flatMap((o, i) => (o.kind === 'axis-title' ? [notes[i]!] : []))
  expect(shared.map(n => n.text).sort()).toEqual(['disp', 'mpg'])
  const xs = out.layout.meta.compose.panels.filter(p => ['p3', 'p4'].includes(p.id)).map(p => p.rect)
  expect(shared.find(n => n.text === 'mpg')!.x).toBeCloseTo((xs[0]!.x0 + xs[1]!.x1) / 2, 12)
  for (const k of ['xaxis', 'xaxis2', 'xaxis3', 'xaxis4', 'yaxis', 'yaxis2', 'yaxis3', 'yaxis4']) expect((out.layout[k] as Layout).title).toMatchObject({ text: '' })
})
it('a one-track title run keeps the native title on the kept member', () => {
  const out = compose(wrap([p1, p1], { ncol: 1, axes: 'collect' }), size)
  expect(out.layout.meta.compose.collectedAxes!.find(r => r.kind === 'titles' && r.letter === 'x')!.title).toBe('native')
})
```

- [ ] **Step 2: Run** `npx vitest run test/collect/compose.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the shared titles as described above.
- [ ] **Step 4: Add the render checks** to `test-render/axis-collection.test.ts`:
  - each shared title's drawn centre is within 1 px of the centre of its members' plot-area span, measured from the DOM, not the meta;
  - its bounding box overlaps no tick label and stays inside the figure;
  - the hidden members draw no title text.

  Run the render command. Expected: PASS on both bundles.
- [ ] **Step 5: Commit** with `feat(collect): shared titles`.

**M2 gate:** `npm test && npm run typecheck && npm run test:render`, then `npm run e2e`, then the two-reviewer gate.

---

## M3 — Editor

### Task 10: The `collectAxes` command

**Files:**
- Modify:
  - `src/recipe/tree.ts` (add the helper below);
  - `src/recipe/sizes.ts:57-64` (use it);
  - `src/editor/commands.ts`;
  - `src/editor/editor.ts:343-349`;
  - `src/editor/types.ts:83-96`;
  - `examples/editor/index.html` (demo `collect` and a **Collect axes** button);
  - `examples/editor/sources.js`;
  - `test-render/serve.ts:93` (`DemoRecipe`).
- Test:
  - `test/recipe/tree.test.ts`;
  - `test-render/checks/collect.ts` (new);
  - `test-render/checks/index.ts`;
  - `test-render/editor-collect.test.ts` (new).

**Interfaces:**
- Produces, in `src/recipe/tree.ts`: `lowestGroup(r: Recipe, panels: readonly string[]): string`. It returns the id of the lowest composition holding all the panels: the parent for one panel, the root for none.
- Produces, on `Editor`: `collectAxes(axes: AxisCollection | undefined, axisTitles?: AxisCollection | undefined): CommandResult`. It wraps `setAxisCollection(recipe, lowestGroup(recipe, selection), axes, axisTitles)`. A no-op returns `{ ok: true, warnings: [] }` without an undo step, and the command answers `not-ready` while a render is pending.
- Produces, in the demo: `?recipe=collect` opens a 2 × 2 of one plot. Its **Collect axes** button toggles the button's own target between `'keep'` and `'collect'`, the target being `lowestGroup` of the current selection, and shows that target in its title attribute.

- [ ] **Step 1: Write the failing tests.**

```ts
// test/recipe/tree.test.ts
it('lowestGroup: the parent for one panel, the common group for several, the root for none', () => {
  const r = recipeOf(tDesign) // g1 holding p2 and g3 { p4, p5 }
  expect([lowestGroup(r, ['p4']), lowestGroup(r, ['p4', 'p5']), lowestGroup(r, ['p2', 'p4']), lowestGroup(r, [])]).toEqual(['g3', 'g3', 'g1', 'g1'])
})
// test-render/checks/collect.ts (registered as 'editor-collect-command', { recipe: 'collect', delay: true })
export async function editorCollectCommand(page: Page) {
  const before = await page.evaluate(() => JSON.stringify(__editor.figure))
  const on = await command(page, [], 'Collect axes')
  expect(on).toEqual({ ok: true, warnings: [] })
  expect(await page.evaluate(() => __editor.recipe.root.layout.axes)).toBe('collect')
  expect(await page.evaluate(() => __editor.figure.layout.meta.compose.collectedAxes.length)).toBeGreaterThan(0)
  expect(await page.evaluate(() => __editor.collectAxes('collect').ok)).toBe(true) // no-op
  expect(await page.evaluate(() => __editor.canUndo && __editor.recipe.root.layout.axes)).toBe('collect')
  await afterRender(page, () => page.evaluate(() => __editor.undo()))
  expect(await page.evaluate(() => JSON.stringify(__editor.figure))).toBe(before) // undo restores the figure exactly
}
```

Also add a held-render case, using `__armNextRender()` from `test-render/editor-probes.ts`:
1. Arm the next render, then apply any edit.
2. While the render is held, `__editor.collectAxes('collect')` returns `{ ok: false, code: 'not-ready' }`, and the recipe is unchanged.
3. Release the render.
4. The same call now returns `ok: true`.

- [ ] **Step 2: Run** `npx vitest run test/recipe/tree.test.ts`, then the render command for `test-render/editor-collect.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the helper, the command and the demo described above.
- [ ] **Step 4: Run both again.** Expected: PASS on both bundles. Add the `editor-collect-command` id to `e2e/features.ts` and bump `e2e/99-coverage.e2e.ts:16`.
- [ ] **Step 5: Commit** with `feat(editor): collectAxes command`.

### Task 11: Zoom, autoscale and lifecycle

**Files:**
- Modify: `src/editor/map-events.ts:211-256`
- Test:
  - `test/editor/map-events.test.ts`;
  - `test-render/checks/collect.ts`;
  - `test-render/editor-collect.test.ts`.

**Interfaces:**
- Consumes: `meta.compose.collectedAxes` and `meta.compose.activeLinkIds` from the event's confirmed render (`ctx.figure`).
- Produces: `effectiveComponent(ctx: MapContext, panel: string, axis: string): readonly { panel: string; axis: string }[]`, the union of the active recipe links and the axis runs holding the member.

**The rules:**
- A range edit, even one sent for only one output axis, writes `setAxisRange` once for every member of the component, as one push with `coalesceKey = range:<sorted member keys>`.
- On autoscale, each member gets its own decision: `'auto'` when that member's source axis has a fixed range, otherwise `undefined`.
- Stale events stay rejected by `confirmed()`.

- [ ] **Step 1: Write the failing tests.**

```ts
// test/editor/map-events.test.ts
it('a zoom on a hidden member reaches its whole run and the links beyond it', () => {
  const edits = mapEvent(relayout({ 'xaxis.range': [1, 2] }), ctxFor(collectedLinkedFixture)) // p2 hidden member, run p2–p4, p4 linked to p6 outside the group
  expect(rangesOf(edits)).toEqual({ 'p2|x': [1, 2], 'p4|x': [1, 2], 'p6|x': [1, 2] })
})
it('autoscale decides per member', () => {
  const edits = mapEvent(relayout({ 'xaxis.autorange': true }), ctxFor(mixedSourceRanges)) // run p2–p4; p4's source fixes its x range
  expect(rangesOf(edits)).toEqual({ 'p2|x': undefined, 'p4|x': 'auto' })
})
```

Build the fixtures in the test file:
- `ctxFor(fixture)` makes a `MapContext` from `composeRecipe` output.
- `relayout(updates)` makes the Plotly event.
- `rangesOf(edits)` applies the edits to the recipe and reads `axes.<letter>.range` for each member.

Add these browser checks, registered with `{ recipe: 'collect' }`:
- **`editor-collect-zoom`:** in explore mode, `dragZoom` on the kept panel and then on a hidden one each moves the whole run; `canUndo` steps back once per gesture; redo, then **Save** and **Reopen** (`saveAndReopen`), reproduce the ranges; hovering a hidden member shows a hover label.
- **`editor-collect-lifecycle`:**
  - a recipe visibility edit (`applyOp(page, 'setTraceVisibility', …)`) on one member dissolves that run on the next render, and undo collects it again. The member has no legend entry of its own (§6.2), so only the recipe edit can change it;
  - `setSources` with changed data dissolves the run;
  - turning collection off keeps an explicit link and its saved ranges, and `recipe.links` never gains a derived link;
  - an event from before a swap is ignored;
  - **Copy x range from a fixed reference** makes the pair collect. From an automatic reference, the reference stays automatic (no range saved on it), the pair stays apart, and the `axes-kept` text never claims a copy fixed it;
  - **Arrange mode** keeps the run locked: a drag zooms nothing.

- [ ] **Step 2: Run** `npx vitest run test/editor/map-events.test.ts` and the render command for `test-render/editor-collect.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `effectiveComponent` and the per-member autoscale.
- [ ] **Step 4: Run both again.** Expected: PASS on both bundles. Add the two ids to `e2e/features.ts` and bump the coverage count.
- [ ] **Step 5: Commit** with `feat(editor): zoom and autoscale reach the whole collected run`.

### Task 12: Shared title editing and placeholders

**Files:**
- Modify:
  - `src/editor/map-events.ts:148-221` (owner switch and axis titles);
  - `src/editor/render-copy.ts:79-86`;
  - `src/editor/plotly-facts.ts:54-64` (`liveAxisFacts`).
- Test:
  - `test/editor/map-events.test.ts`;
  - `test-render/checks/collect.ts`.

**Interfaces:**
- Produces, in `mapEvent`, three behaviours:
  - an `axis-title` annotation text edit, or a native title edit on the kept member of a title run, maps to `setAxisTitle` on every member of that title run, in one push;
  - an `axis-title` move reverts, as a `panel-title` move does;
  - an edit leaves other runs alone, even ones with the same text.
- Produces, in `renderCopy`: a blanked member's title gets `text: '​'` in the drawn copy only, as the subtitle does. `liveAxisFacts` reads a title that is only whitespace or U+200B as no title.

- [ ] **Step 1: Write the failing tests.**

```ts
it('editing the shared x title sets all four title overrides, in one step', () => {
  const edits = mapEvent(annotationEdit(sharedXIndex, 'Miles per gallon'), ctxFor(collected2x2))
  expect(titlesOf(edits)).toEqual({ 'p2|x': 'Miles per gallon', 'p3|x': 'Miles per gallon', 'p4|x': 'Miles per gallon', 'p5|x': 'Miles per gallon' })
})
it('another run with the same text is not touched', () => {
  const edits = mapEvent(annotationEdit(sharedXIndex, 'km'), ctxFor(twoRunsSameText))
  expect(Object.keys(titlesOf(edits))).toEqual(['p2|x', 'p3|x'])
})
it('a zero-width or blank title is no title', () => {
  expect([blankTitle('​'), blankTitle(' '), blankTitle(undefined), blankTitle('mpg')]).toEqual([true, true, true, false])
})
```

`blankTitle(text: unknown): boolean` is exported from `src/editor/plotly-facts.ts`. `liveAxisFacts` uses it, and the module must stay importable in Node, with no DOM touched at load.

Add the browser check `editor-collect-titles`:
- editing the drawn shared title in the page updates four overrides, and one undo restores each original title;
- dragging the shared title snaps it back;
- the page shows no "Click to enter" text for blanked members;
- the exported SVG shows no "Click to enter";
- Arrange mode still locks the axes.

- [ ] **Step 2: Run** the Node and render commands. Expected: FAIL.
- [ ] **Step 3: Implement** the mapping, render-copy and facts changes described above.
- [ ] **Step 4: Run both again.** Expected: PASS on both bundles. Add the id to `e2e/features.ts` and bump the coverage count.
- [ ] **Step 5: Commit** with `feat(editor): shared axis titles edit together`.

### Task 13: Equal sizes and Make uniform check the projected layout

**Files:**
- Modify: `src/editor/commands.ts:101-119`
- Test: `test-render/checks/collect.ts`

**Interfaces:**
- Produces: after computing the proposed recipe, `equalSizes` and `makeUniform` compose it with the current sources and size (`ctx.figure.layout.width/height`). They replace the recipe-only `sizes-not-equal` warning with one judged from the projected `meta.compose.panels` rects, within 1e-9 of the paper. The core `equalSizes` is unchanged.

- [ ] **Step 1: Write the failing check `editor-collect-sizes`.** In a nested demo where collection shrinks the parent's gap:
  - **Equal widths** on panels across the nesting returns `sizes-not-equal` exactly when the projected widths differ;
  - it returns no warning when they agree.

  Assert against widths measured from the projected figure, and also against the drawn plot areas after the render. Do the same for **Make uniform**.
- [ ] **Step 2: Run** the render command. Expected: FAIL.
- [ ] **Step 3: Implement** the projected check described above.
- [ ] **Step 4: Run it again.** Expected: PASS on both bundles. Add the id to `e2e/features.ts` and bump the coverage count.
- [ ] **Step 5: Commit** with `feat(editor): size commands check the projected layout`.

**M3 gate:** as M2.

---

## M4 — Parity and docs

### Task 14: The three R cases

**Files:**
- Modify:
  - `bench/cases.ts:73-88`;
  - `e2e/03-parity.e2e.ts:17-67` (`measureJs`);
  - `bench/report.ts:41, 83-90`;
  - `test/bench/compare.test.ts:53`;
  - `test/bench/report.test.ts:61`;
  - `docs/benchmarks/v0.2-r-vs-js-patchwork.md` (regenerated).

**Interfaces:**
- **The cases.** The three cases' JS layouts gain `axes: 'collect', axisTitles: 'collect'`, as in R. After measurement, their `expected` becomes `'match'` and `reason` is removed, since line 174 requires a reason exactly when not a match.
- **`measureJs`:**
  - it counts native titles as today;
  - it associates an `axis-title` annotation with a panel only when the annotation's drawn extent spans the panel's projected edge and no sibling panel overlapping that span lies between them, as `bench/r/parity.R:66-87` does;
  - hidden labels read as `xTicks: false`.
- **The shortened-label control** (JS): compose `long-axis-labels` again with the hidden p5l's `ticktext` shortened to 4 characters. The interior gutter (column 2's plot-area left minus column 1's plot-area right) must differ by less than 1 px, and the surviving tick labels' bounding boxes must lie inside their gutter.

- [ ] **Step 1: Write the failing expectations.**
  - In `e2e/03-parity.e2e.ts`, the three rows are `match`, and for `long-axis-labels` the observed titles are x `["","","mpg","mpg"]` and y `["disp","","disp",""]`.
  - Add the JS gutter control assertion beside `rSelfChecks`.
  - Set `test/bench/compare.test.ts:53` to `[21, 0, 20]`.
  - Update `test/bench/report.test.ts:61` to the tally its fixture now produces.
- [ ] **Step 2: Run** `npm run e2e`, from a clean `bench/out` with the machine idle. Expected: FAIL on the three rows until the cases enable collection and `measureJs` reads shared titles.
- [ ] **Step 3: Implement.**
  - Enable collection in the cases and add the `measureJs` association.
  - Update the report: its title says v0.3, and its caveats drop the axis-collection line.
- [ ] **Step 4: Run** `npm run e2e`. Expected:
  - PASS, with the summary reading "21 match, 0 partial, 0 differs, 20 unsupported";
  - every other one of the 38 verdicts unchanged, and the existing geometry, guide and title gates still passing.

  Keep the regenerated report's verdict and caveat changes, and revert its timing-only churn.
- [ ] **Step 5: Commit** with `feat(bench): axis collection brings the three R cases to match`.

### Task 15: Acceptance walkthrough and README

**Files:**
- Modify:
  - `README.md` (API layout options; Recipes table; Editor commands; Legends and colour bars → a new "Axes and axis titles" section; Differences);
  - `e2e/features.ts`;
  - `test-render/checks/index.ts`.
- Test: `test-render/axis-collection.test.ts`, plus every editor check from Tasks 10–13 in the e2e walkthrough.

- [ ] **Step 1: Write the remaining topology checks** in `test-render/axis-collection.test.ts`, both bundles: top and right axes, unequal spans, a slot absent from the compact grid, an explicit spacer, an untitled middle panel, a mixed title rectangle, a nested group and overlapping design areas.
  - Success is decided from native title counts and the observed positions in the DOM, not from the metadata.
  - Add a resize: after `#editor` is resized in the `collect` demo, the gaps are recomputed and the independent-range oracle still holds.
  - Add a collected boundary beside a legend strip (the strip keeps its width), and panels with tags (no tag overlaps a plot).
  - Check that the editor's card overlay boxes match the drawn plot areas within 1 px after the gaps shrink.
  - **A bare `compose()` figure** in `examples/browser` with a toggleable legend is not autorange-collected. Clicking its legend entry leaves the other panel's drawn range unchanged.
- [ ] **Step 2: Run** the render command. Expected: FAIL on any case the implementation misses. Fix test-first.
- [ ] **Step 3: Write the README.**
  - **Options:** `axes` and `axisTitles`, their values and defaults.
  - **What collects and why something doesn't:** the proofs, and `axes-kept`.
  - **Behaviour:** collected axes zoom together, and the room is given back.
  - **Editing:** shared titles edit together, plus `setAxisCollection`, `collectAxes`, `meta.compose.collectedAxes` and the `axis-title` owner.
  - **The R differences:** secondary axes are kept, and every proof is conservative.
- [ ] **Step 4: Run** `npm test && npm run typecheck && npm run test:render`, then `npm run e2e`. Expected: all pass.
- [ ] **Step 5: Commit** with `docs: axis and axis-title collection`.

**M4 gate:** as M2, then the final whole-branch review.

---

## Not in this plan

- **The JSON-text colour-scale release blocker** (open-issues record): it has its own fix before release.
- **Secondary and overlaying axes:** they keep their axes (§2 non-goals) until a fixture needs them.
- **Collection across nesting levels,** shared ranges for unlike axes, and tick-overlap detection (§2 non-goals).
- **Wider autorange proofs** than simple scatter (§6.2). Each enters with a same-result test on both bundles.
