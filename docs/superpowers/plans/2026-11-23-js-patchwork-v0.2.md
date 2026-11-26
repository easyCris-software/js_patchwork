# js-patchwork v0.2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add saved, editable compositions to `js-patchwork`.
- The core gains a JSON recipe, pure editing operations and `composeRecipe`.
- A new `js-patchwork/editor` entry lets people drag plot cards, label axes, add text, run the four consistency commands, undo, save and export. It works in any plotly.js page.
- A headed end-to-end suite exercises every feature in a visible browser and ends with the R patchwork head-to-head.

**Architecture:**
- **Phase A (Tasks 1–10)** is Node-only.
  - `compose()` gains `panelOrder` and richer ownership metadata.
  - A new `src/recipe/` module adds the recipe types, validation, ids, operations, facts checks, overrides and `composeRecipe`.
  - **Stop at the checkpoint after the M2 gate (Task 10).**
- **Six milestones** (M1–M6) group the tasks. Each ends in a gate: two `feature-dev:code-reviewer` reviews, a test-first fix pass, then the next milestone (see Milestones).
- **Phase B (Tasks 11–18)** builds `src/editor/`.
  - Pure history, render-copy and event-mapping modules are tested in Node.
  - A DOM controller (render queue, card overlay, text, commands) is tested with Playwright against the two pinned Plotly bundles.
- **Phase C (Tasks 19–23)** adds the headed end-to-end suite.
  - A feature registry and one visible walkthrough per feature (v0.1 and v0.2), each with a video and a screenshot.
  - The R patchwork head-to-head: the 41-case parity comparison and the performance comparison, written up as one report.

**Tech Stack:**
- TypeScript 5.9.3, tsup 9.0.0 (ESM + CJS + `.d.ts`), Vitest 5.1.1 and Node 22.
- playwright-core 1.57.0: the Chromium headless shell for render tests, and full Chromium build 1200 for the headed suite. Both are already installed.
- plotly.js-dist-min 2.35.2 (`plotly2`) and 4.3.0 (`plotly4`).
- **For the head-to-head:** the local R 4.6.0 with patchwork 1.3.2, ggplot2 4.0.3, ragg 1.5.2, svglite 2.2.2 and jsonlite 2.0.0.

**Spec:** `docs/superpowers/specs/2026-11-23-js-patchwork-v0.2-editor-design.md` (with v0.1's `docs/superpowers/specs/2026-11-23-js-patchwork-design.md` for everything `compose()` already does).

## Global Constraints

**Branching and commits**
- Create `feat/v0.2` from the reviewed `main` revision. Its first commit contains this plan, the matching revised design and the proven R probe folder (`2026-11-23-js-patchwork-v0.2-r-probe/`).
- Commit after each task. Push only with the maintainer’s go-ahead. Credit actual contributors.

**Checkpoint**
- After the M2 gate (Tasks 6–10), report the Phase A results and **wait for the maintainer's go-ahead before Task 11**.
- Every milestone gate (see Milestones) must record `Milestone M<n>: complete` in the ledger before the next milestone's first task starts.
- Treat abbreviated test bodies in this document as specifications. A task passes only after every named case runs assertions. Expand any comment-only example before its red run and demonstrate that the relevant defect or missing behaviour makes it fail.

**Dependencies, entries and Plotly access**
- **Runtime dependencies stay at zero.** `src/` (outside `src/editor/`) uses no DOM and imports no plotly.js. `src/editor/` may use the DOM. Plotly is always passed in by the host.
- **Two entries:**
  - `js-patchwork` → `src/index.ts`;
  - `js-patchwork/editor` → `src/editor/index.ts`.
- **Supported Plotly:** works with plotly.js 2.x to 4.x. Every browser test runs on both `plotly2` (2.35.2) and `plotly4` (4.3.0).
- **Only `src/editor/plotly-facts.ts` may read `_fullLayout`**, and only these:
  - `_fullLayout._size` (`l`, `t`, `w`, `h`);
  - `_fullLayout[axisKey].type`;
  - `_fullLayout[axisKey]._categories`;
  - `_fullLayout[axisKey].title.text`.

  Card positions come from `_size`, never from `layout.margin`.

**Immutability**
- Inputs are never mutated: sources, recipes and every nested object.
- Operations return new recipes. Unchanged parts may be shared.
- Deep-freeze recipes and source options in tests. Skip populated typed-array views when freezing and snapshot their values to detect changes.
- Give Plotly disposable render and export copies. Clone every layout array and mutable trace option. Only explicitly supported read-only trace coordinate buffers can share storage (Task 11).

**Recipe format**
- `format: 'js-patchwork.recipe'`, `version: 1`.
- **Ids** are `p` (panel), `s` (spacer), `g` (composition), `n` (note) or `l` (link), followed by a positive integer from `nextId`. They match `/^[psgnl][1-9]\d*$/` with the kind's prefix.
- `nextId` is a high-water mark: it is greater than every id number in the recipe and is never lowered.
- **Owner keys:**
  - `name:<name>` for a unique, nonempty annotation or shape `name`;
  - `uid:<uid>` for a unique, nonempty trace `uid`;
  - otherwise `index:` + `JSON.stringify([revision, index])`.
- A bare source figure's revision is its source key.

**Codes**
- **`RecipeError.code`:** `bad-format`, `unknown-version`, `duplicate-id`, `bad-node`, `bad-value`, `unknown-id`, `slot-occupied`, `grid-full`, `spans-tracks`, `incompatible-axes`. Each error carries a `path` such as `root.children[0].axes.y.range`.
- **`ComposeErrorCode`** gains `invalid-panel-order`.
- **`ComposeWarningCode`** gains `missing-source`, `stale-override`, `link-skipped`, `sizes-not-equal`, `tags-follow-order`, `titles-differ`, `render-failed`.
- **Problem codes** (`checkAxisCompatibility`): `type-differs` (blocking), `categories-differ` (blocking), `titles-differ` (warning).

**Additions beyond the spec** (made in this plan, to check while reading)
- An `add` editor event (`{ into, at }`) fires when a blank slot's **Add a plot here** button is used. The host chooses the source.
- `EditorError` with codes `empty-figure` and `destroyed`.
- `ComposeError` code `invalid-panel-order`.
- `RecipeError` code `incompatible-axes`.
- `parseRecipe` is strict: unknown keys are rejected.

**Defaults**
- Undo history limit: 100.
- Range edits on the same axes within 1000 ms merge into one history entry.
- A pointer drag starts at 4 px.
- New notes read `Text`.
- `axisTitlePlaceholders` is `true`.
- The meta version is `'0.2'`.

**Headed suite and benchmark**
- **Running it:**
  - `npm run e2e` is headed by default (`slowMo` 100 ms), and `E2E_HEADLESS=1` runs the same suite headless.
  - The editor demo, benchmark renders and exports are 960 × 640 px. Time performance trials without video or `slowMo`; record the walkthrough separately.
- **Artifacts:**
  - Videos and screenshots go to `e2e/artifacts/<bundle>/<feature-id>/`. Each E2E invocation has its own directory under `bench/out/` for the ledger and benchmark data. Benchmark paths below refer to that run’s directory. The report is published only when the invocation passes.
  - The final report is committed at `docs/benchmarks/v0.2-r-vs-js-patchwork.md`.
- **R:**
  - R runs through `process.env.RSCRIPT ?? 'Rscript'`. The benchmark installs no R packages; a missing package fails with its name.
  - The R scripts are our own. Each names the patchwork snapshot case it mirrors, with credit to patchwork (MIT).
- **Code locations:** `bench/` and `e2e/` are dev-only and outside the package `files`. They may read Plotly internals (`_fullLayout`) the way render tests do.
- **Parity gate:** every case's measured verdict must equal its declared `expected` verdict (Task 21). Changing a declaration needs a ledgered ruling whose reason appears in the report.

**Naming**
- Use `js-patchwork` everywhere. Docs say "compatible with plotly.js" and use no Plotly branding in names.
- MIT licence. No patchwork or easyCris source is copied.

## Review Focus

1. **Big or typed data under the editor.**
   - Nine panels of 100k points, some as `Float64Array`, must never be deep-copied for rendering or export.
   - Tests: Task 10 checks each original coordinate buffer. Task 11 checks ownership of layout and trace options. Task 13 exercises real Plotly range edits on both bundles.
2. **Numeric and string forms of one category** (`1` and `'1'`) are the same category to Plotly. Copying ranges or linking axes must not refuse them.
   - Test: Task 4, `treats numeric and string forms of a category as equal`.
3. **Double-click autoscale.**
   - Plotly sends `autorange: true`. That must clear the override when the source has no fixed range, and record `'auto'` when it has one, so the recipe stays minimal and a source's fixed range can still be overridden.
   - Test: Task 12, `maps a double-click autoscale to 'auto' only over a fixed source range`.
4. **The editor element resizes or the legend grows a margin.** Cards must still sit on their plots within 1 px.
   - Test: Task 14, `keeps cards on their plots after a resize and a legend-widened margin`.
5. **Hand-edited or truncated recipe JSON** must fail with a `RecipeError` that names the path, never a `TypeError` from deep inside `compose`.
   - Test: Task 2, `fails hand-edited recipes with a RecipeError and a path, never a TypeError`.

---

## Milestones

The 23 tasks run in six milestones. Each milestone ends at a **gate**: work stops, two independent reviewers check the milestone's code, the bugs they find are fixed test-first, and work continues with the next milestone.
- The maintainer authorized gate fixes without a further ask (2026-11-23).
- The gates apply whichever execution method runs the plan. Under subagent-driven development they come on top of its per-task reviews.

| Milestone | Tasks | What exists at the gate | Gate verification |
|---|---|---|---|
| **M1 — Recipe model** | 1–5 | `compose()` ordering and ownership metadata; recipe types, parsing, ids and creation; tree and structural operations; sources and axis facts; title, note, range and visibility edits | `npm test && npm run typecheck && npm run build && npm run test:render` |
| **M2 — Composing recipes** | 6–10 | `composeRecipe`, axis links, appearance, equal sizes, the exported API, recipe docs and the speed budget | as M1, **then the maintainer checkpoint** |
| **M3 — Editor core** | 11–14 | history and render copies, event mapping, the editor shell and demo page, cards with selection and drag-to-swap | `npm test && npm run typecheck && npm run test:render` |
| **M4 — Editor features** | 15–18 | text, the four commands, view state, legend clicks, export and save, the acceptance flow, the editor perf report and docs | as M3 |
| **M5 — Headed walkthrough** | 19–20 | the headed harness, the feature registry, and a visible walkthrough of every compose and editor feature on both bundles | as M3, then `npm run e2e -- e2e/01-compose.e2e.ts e2e/02-editor.e2e.ts`. The coverage test is left out because it fails by design until M6 adds the benchmark features |
| **M6 — R head-to-head** | 21–23 | 41-case parity, performance, the report and the full headed run | as M3, then `npm run e2e` from a clean `bench/out` and `e2e/artifacts` |

### The gate

The gate is run by whoever controls the plan. That is the session itself under Native execution, and the controller under subagent-driven execution, never a task's implementer.

1. **Entry.**
   - Every task in the milestone has its `Task <N>: complete` ledger line.
   - The milestone's gate verification passes. A red suite is fixed first, with systematic debugging; it is not a review finding.
2. **Review package.** Run `review-package PLAN_FILE <milestone base> HEAD`.
   - The milestone base is the BASE of its first task: for M1, the plan commit.
   - Ledger it as `Milestone M<n>: base <sha>` when that task starts.
3. **Two reviewers, in parallel.** Dispatch two `feature-dev:code-reviewer` agents with the Agent tool, on the most capable model.
   - Each gets the package path, the plan and spec paths, the milestone's task numbers, the Review Focus section verbatim and the ledger's `Ruling:` lines.
   - Neither sees the other's report.
   - **Reviewer A, bugs and failure modes:** logic errors, edge cases, the Review Focus inputs that reach this milestone's code, error handling, and tests that could never fail.
   - **Reviewer B, conformance:** the code against the spec and this plan; the Interfaces that later tasks consume (names, types and error codes); the Global Constraints (immutability, zero runtime dependencies, Plotly internals only in `plotly-facts.ts`, naming); and project conventions.
   - Both report only findings they are confident of. Each finding has a file and line, a failure scenario and a severity: Critical, Important or Minor.
4. **Triage.** Merge duplicates. Re-grade each finding by what a person using the software would get if it shipped, not by the reviewer's label.
5. **Fix pass.** Fix every Critical and Important finding test-first: write the test that reproduces it, watch it fail, fix the code, then run the gate verification.
   - Commit each fix as `fix(<area>): <what>`, and ledger `M<n>: fixed <finding> — <test> RED→GREEN, suite <passed>/<total>`.
   - A finding left unfixed becomes `M<n>: Ruling: <finding> — <why the code stands> — <cost if wrong>`.
   - Minor findings are not fixed. They are ledgered as `M<n>: minor (deferred): <one line>` and listed in the final message.
6. **Exit.**
   - The gate verification passes after the fix pass.
   - Ledger `Milestone M<n>: complete (<base7>..<head7>, findings <critical>/<important>/<minor>, fixed <k>)`.
   - Continue straight to the next milestone's first task, except after M2.

**One review round per milestone.** A fix is proven by its failing-then-passing test and the green suite, not by a second review.

**The M6 gate is also the final branch review.** Reviewer A reviews M6's own changes, and Reviewer B reviews the whole branch (`main..HEAD`) for problems across milestones.

**A gate stops for the maintainer only when:**
- it is the M2 gate (the checkpoint);
- a finding needs a change to the spec or to an interface a later task consumes, which makes it a design problem rather than a bug;
- or the fix pass cannot get the gate verification to pass.

---

## Phase A — Core (Node)

### Task 1: `compose()` ordering and ownership metadata

**Files:**
- Modify: `src/types.ts`, `src/errors.ts`, `src/remap.ts`, `src/compose.ts`
- Test: `test/compose.test.ts`, `test/remap.test.ts`

**Interfaces:**
- Produces (in `src/types.ts`):
  - `SpacerNode` gains `id?: string`; `CompositionNode` gains `id?: string`.
  - `ComposeOptions` gains `panelOrder?: readonly string[]`.
  - The new types:
    - `AnnotationOwner`, exactly as spec §6;
    - `PanelMeta { id; rect; axes: { x: string[]; y: string[] }; axisMap: Record<string, string>; shapeStart; shapeCount; meta? }`;
     - `SlotMeta { kind: 'panel' | 'spacer' | 'vacancy'; id: string | null; parent: string | null; index: number; rect: Rect; addTarget?: { into: string; at: number } }`. A vacancy is add-only. Real spacer nodes keep their swap identity.
    - `ComposeMeta { version: '0.2'; panels: PanelMeta[]; traces: Array<{ panel: string; index: number }>; annotations: AnnotationOwner[]; slots: SlotMeta[]; activeLinkIds: string[] }`. Initialize `activeLinkIds` to `[]`; Task 7 populates it.
  - `ComposeWarningCode` gains the seven codes in Global Constraints.
- Produces (in `src/errors.ts`): `ComposeErrorCode` gains `'invalid-panel-order'`.
- Produces (in `src/remap.ts`):
  - `discoverAxes(figure: Figure): { x: string[]; y: string[] }`: the sorted source axis ids, as `remapPanel` allocates them.
  - `RemappedPanel` gains `axisMap: Record<string, string>` and `annotationOwners: AnnotationOwner[]`, index-aligned with `annotations`.
- Produces (in `src/compose.ts`): `composeTree(root, options, allowEmptyRoot: boolean): ComposeResult`. It is internal and not exported from `src/index.ts`. `compose()` calls it with `false`, so `compose(wrap([]))` still throws `grid-too-small`.

- [ ] **Step 1: Write the failing tests**

```ts
// test/remap.test.ts
it('discovers source axes the way remapPanel allocates them', () => {
  expect(discoverAxes({ data: [{ type: 'bar', y: [1], yaxis: 'y2' }], layout: { yaxis2: { overlaying: 'y' } } }))
    .toEqual({ x: ['x'], y: ['y', 'y2'] })
  expect(discoverAxes({ data: [] })).toEqual({ x: ['x'], y: ['y'] })
})

// test/compose.test.ts
it('reports owners for every annotation and trace, and each axis map', () => {
  const a = fig({ name: 'a' }, { title: { text: 'A title' }, annotations: [{ text: 'n1', x: 1, y: 3 }] })
  const r = compose(annotate(row(plot(a, { id: 'pa' }), plot({ data: [] }, { id: 'pe' })), { tagLevels: 'A', subtitle: 'S', caption: 'C' }))
  const meta = (r.layout.meta as any).compose
  expect(meta.version).toBe('0.2')
  expect(meta.annotations).toEqual([
    { kind: 'source', panel: 'pa', index: 0 }, { kind: 'internal' }, { kind: 'panel-title', panel: 'pa' },
    { kind: 'tag', panel: 'pa' }, { kind: 'tag', panel: 'pe' }, { kind: 'subtitle' }, { kind: 'caption' },
  ])
  expect(meta.annotations).toHaveLength((r.layout.annotations as unknown[]).length)
  expect(meta.traces).toEqual([{ panel: 'pa', index: 0 }])
  expect(meta.panels.map((p: any) => p.axisMap)).toEqual([{ x: 'x', y: 'y' }, { x: 'x2', y: 'y2' }])
})

it('lists placed panel and spacer slots with their parent and rect', () => {
  const tree = { kind: 'composition', id: 'g1', layout: { ncol: 3 }, children: [
    plot(fig(), { id: 'p2' }), { kind: 'spacer', id: 's3' },
    { kind: 'composition', id: 'g4', layout: {}, children: [plot(fig(), { id: 'p5' })] },
  ] } as const
  const slots = (compose(tree as any).layout.meta as any).compose.slots
  expect(slots.map((s: any) => [s.kind, s.id, s.parent, s.index])).toEqual([
    ['panel', 'p2', 'g1', 0], ['spacer', 's3', 'g1', 1], ['panel', 'p5', 'g4', 0],
  ])
  expect(slots[1].rect.x0).toBeCloseTo((1 - 2 * 0.08) / 3 + 0.08, 9)
})

it('keeps trace order, axis ids and figure settings across a swap when panelOrder pins creation order', () => {
  const a = fig({ name: 'a' }, { font: { size: 10 } }), b = fig({ name: 'b' }, { font: { size: 14 } })
  const before = compose(row(plot(a, { id: 'p1' }), plot(b, { id: 'p2' })), { panelOrder: ['p1', 'p2'] })
  const after = compose(row(plot(b, { id: 'p2' }), plot(a, { id: 'p1' })), { panelOrder: ['p1', 'p2'] })
  for (const r of [before, after]) expect(r.data.map(t => [t.name, t.xaxis])).toEqual([['a', 'x'], ['b', 'x2']])
  expect(after.layout.font).toEqual({ size: 10 })
  expect((after.layout.xaxis as any).domain).toEqual((before.layout.xaxis2 as any).domain)
  expect((after.layout.meta as any).compose.panels.map((p: any) => p.id)).toEqual(['p2', 'p1'])
})

it('refuses a panelOrder that repeats or misses a placed panel, and ignores ids that were not placed', () => {
  const tree = () => row(plot(fig(), { id: 'p1' }), plot(fig(), { id: 'p2' }))
  for (const panelOrder of [['p1', 'p1', 'p2'], ['p1']]) {
    expect(() => compose(tree(), { panelOrder })).toThrow(expect.objectContaining({ code: 'invalid-panel-order' }))
  }
  expect(() => compose(tree(), { panelOrder: ['p9', 'p2', 'p1'] })).not.toThrow()
})
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run test/compose.test.ts test/remap.test.ts`
Expected: FAIL. `discoverAxes` is not exported, `meta.version` is `'0.1'` and `slots` is undefined.

- [ ] **Step 3: Implement the changes**
- **`remap.ts`:** extract the axis-discovery block of `remapPanel` into `discoverAxes`, and use it there. Return `axisMap` from `map`. Return `annotationOwners`: `{ kind: 'source', panel: panelId, index: i }` per source annotation, and `{ kind: 'internal' }` for the hidden empty-panel annotation.
- **`compose.ts`:**
  - Record occupied panel and spacer rectangles and every unused declared design area or fixed-grid slot. Reuse the resolved track sizes and declared areas, including positions beyond the last child. A `#` design hole is outside the declared areas. Flow layouts get no synthetic trailing vacancies. In recipe mode a real spacer or declared vacancy carries `addTarget: {into: parentId, at: index}`. Only actual panel and spacer nodes participate in drag/swap.
  - When `panelOrder` is set, rank the placed entries by it: ids that were not placed are ignored, and a duplicate or a missing placed id throws `invalid-panel-order`. Use the ranked order for axis allocation, `remapPanel`, `mergeFigureSettings`, `collectLegends`, the panel index passed to `namespaceLegendGroup`, and the trace, shape, image and selection concatenation.
  - Tags, titles, cells and `meta.panels` keep tree order.
  - Build `meta.annotations` alongside `annotations`, and `meta.traces` alongside `data`.
  - Move the body into `composeTree`. With `allowEmptyRoot`, an empty flowing root has zero traces and slots and the editor offers `{into: rootId, at: 0}`. An empty fixed root still emits its declared vacancies. Both keep page text and margins.

- [ ] **Step 4: Run the whole unit suite**

Run: `npm test`
Expected: all tests pass. The new ones pass, and every existing v0.1 test still passes unchanged apart from expectations on `meta.version`.

- [ ] **Step 5: Commit**

```bash
git add src/types.ts src/errors.ts src/remap.ts src/compose.ts test/compose.test.ts test/remap.test.ts
git commit -m "feat: compose() reports annotation, trace and slot owners and accepts panelOrder"
```

### Task 2: Recipe types, ids, validation and creation

**Files:**
- Create: `src/recipe/types.ts`, `src/recipe/errors.ts`, `src/recipe/ids.ts`, `src/recipe/parse.ts`, `src/recipe/create.ts`
- Create: `test/recipe/fixtures.ts`
- Test: `test/recipe/parse.test.ts`, `test/recipe/create.test.ts`

**Interfaces:**
- Consumes: `Node`, `Figure`, `LayoutSpec`, `AnnotationSpec`, `Layout` from `src/types.ts`; `isFigure` from `src/tree.ts`.
- Produces (in `types.ts`):
  - every type in spec §5, verbatim: `Recipe`, `RecipeNode`, `RecipeComposition`, `RecipeSpacer`, `RecipePanel`, `AxisOverride` (with `rangeFacts?: AxisFacts`), `Note`, `AnnotationPatch`, `AxisMember`, `AxisLink`;
  - `NoteInput = Omit<Note, 'id'>`;
  - `AxisLinkMember = AxisMember & { revision: string; facts: AxisFacts }`;
  - `AxisFacts`, as spec §8;
  - `Font = Record<string, unknown>`;
  - `SourceEntry = Figure | { figure: Figure; revision: string; axisFacts?: Record<string, AxisFacts> }`;
  - `SourceMap = Record<string, SourceEntry>`;
  - `RECIPE_FORMAT = 'js-patchwork.recipe'`;
  - `TEXT_STYLE_KEYS = ['titleFont', 'tickfont'] as const`;
  - `LINE_STYLE_KEYS`: the 17 `axes` keys of spec §7, in spec order;
  - `AXIS_STYLE_KEYS = [...TEXT_STYLE_KEYS, ...LINE_STYLE_KEYS]`;
  - `AxisStyle = Partial<Record<AxisStyleKey, unknown>>`.
- Produces (in `errors.ts`): `RecipeErrorCode` (Global Constraints) and `class RecipeError extends Error { readonly code: RecipeErrorCode; readonly path: string; constructor(code, message, path = '') }`, with `name = 'RecipeError'`.
- Produces (in `ids.ts`):
  - `idNumber(id: string): number | undefined`;
  - `allocateId(recipe: Recipe, prefix: 'p' | 's' | 'g' | 'n' | 'l'): { id: string; recipe: Recipe }` returns `prefix + nextId` and a recipe with `nextId + 1`;
  - `isAxisId(id: string): boolean`, the canonical source-axis id check below (`x`, `y`, `x2`, `y12`; never `x1`, `x02` or `xaxis`).
- Produces (in `parse.ts`): `parseRecipe(json: unknown): Recipe`. It returns the validated input itself and never copies or mutates it.
- Produces (in `create.ts`):
  - `createRecipe(keys: readonly string[], layout?: LayoutSpec): Recipe`;
  - `toRecipe(node: Node | Figure, sources: SourceMap): Recipe`.
- Produces (in `test/recipe/fixtures.ts`):
  - `treatment()`: one scatter `{ name: 'T1', uid: 'u-t1', x: [1, 2, 3], y: [2, 4, 3] }` with layout title `Treatment response`.
  - `dose()`: bars `{ name: 'D1', x: ['lo', 'mid', 'hi'], y: [1, 3, 2], marker: { color: '#1f77b4' } }` plus a line `{ name: 'D2', yaxis: 'y2' }`. The layout has `yaxis2: { overlaying: 'y', side: 'right' }`.
  - `lines()`: two line traces, `L1` and `L2`.
  - `sources(): SourceMap` returns `{ a: treatment(), b: dose(), c: lines() }`, deep-frozen.

- [ ] **Step 1: Write the failing tests**

```ts
// test/recipe/create.test.ts
it('makes a wrap of panels with ids from one counter', () => {
  expect(createRecipe(['a', 'b', 'c'])).toEqual({
    format: 'js-patchwork.recipe', version: 1, nextId: 5,
    root: { kind: 'composition', id: 'g1', layout: {}, children: [
      { kind: 'panel', id: 'p2', source: 'a' }, { kind: 'panel', id: 'p3', source: 'b' }, { kind: 'panel', id: 'p4', source: 'c' },
    ] },
  })
  expect(createRecipe([]).root.children).toEqual([])
})
it('converts a builder tree by figure identity; a reused figure becomes two panels', () => {
  const s = sources()
  const r = toRecipe(annotate(row(s.a as Figure, column(s.b as Figure, s.a as Figure)), { tagLevels: 'A' }), s)
  expect(r.annotation).toEqual({ tagLevels: 'A' })
  expect(allSources(r)).toEqual(['a', 'b', 'a'])          // test-local depth-first helper
  expect(() => toRecipe(row(fig()), s)).toThrow(expect.objectContaining({ code: 'bad-value' }))
})

// test/recipe/parse.test.ts
it('accepts createRecipe output before and after a JSON round trip', () => {
  const r = createRecipe(['a', 'b'])
  expect(parseRecipe(r)).toBe(r)
  expect(parseRecipe(JSON.parse(JSON.stringify(r)))).toEqual(r)
})
it.each([
  ['format', { format: 'x' }, 'bad-format', 'format'],
  ['version', { version: 2 }, 'unknown-version', 'version'],
  ['counter', { nextId: 2 }, 'bad-value', 'nextId'],
  ['children', { root: { kind: 'composition', id: 'g1', layout: {}, children: 'x' } }, 'bad-node', 'root.children'],
  ['unknown key', { root: { kind: 'composition', id: 'g1', layout: {}, children: [{ kind: 'panel', id: 'p2', source: 'a', colour: 1 }] } }, 'bad-value', 'root.children[0].colour'],
  ['id pattern', { root: { kind: 'composition', id: 'g1', layout: {}, children: [{ kind: 'panel', id: 'x2', source: 'a' }] } }, 'bad-value', 'root.children[0].id'],
  ['range', { root: { kind: 'composition', id: 'g1', layout: {}, children: [{ kind: 'panel', id: 'p2', source: 'a', axes: { y: { range: [1] } } }] } }, 'bad-value', 'root.children[0].axes.y.range'],
  ['style key', { root: { kind: 'composition', id: 'g1', layout: {}, children: [{ kind: 'panel', id: 'p2', source: 'a', axes: { x: { style: { colour: 'red' } } } }] } }, 'bad-value', 'root.children[0].axes.x.style.colour'],
  ['axis key', { root: { kind: 'composition', id: 'g1', layout: {}, children: [{ kind: 'panel', id: 'p2', source: 'a', axes: { z: {} } }] } }, 'bad-value', 'root.children[0].axes.z'],
  ['duplicate', { nextId: 9, pageNotes: [{ id: 'n7', text: 't', x: 0, y: 0 }, { id: 'n7', text: 'u', x: 1, y: 1 }] }, 'duplicate-id', 'pageNotes[1].id'],
])('rejects a bad %s', (_, patch, code, path) => {
  expect(() => parseRecipe({ ...createRecipe(['a']), ...patch })).toThrow(expect.objectContaining({ code, path }))
})
it('fails hand-edited recipes with a RecipeError and a path, never a TypeError', () => {
  for (const json of [null, 7, { format: 'js-patchwork.recipe' }, { ...createRecipe(['a']), root: null }, { ...createRecipe(['a']), links: [{ id: 'l9' }] }]) {
    expect(() => parseRecipe(json)).toThrow(RecipeError)
  }
})
it('validates membership across saved links before resolving sources', () => {
  const m = (panel: string, axis = 'x') => ({ panel, axis, revision: 'r', facts: { type: 'linear' } })
  const r = createRecipe(['a','b','c'])
  const group = (id: string, ...members: ReturnType<typeof m>[]) => ({ id, members })
  for (const [links, code, path] of [
    [[group('l5', m('p2'), m('p3')), group('l6', m('p3'), m('p4'))], 'bad-value', 'links[1].members[0].axis'],
    [[group('l5', m('p2'), m('p2'))], 'bad-value', 'links[0].members[1].axis'],
    [[group('l5', m('p2'), m('p3','x1'))], 'bad-value', 'links[0].members[1].axis'],
    [[group('l5', m('p2'), m('g1'))], 'unknown-id', 'links[0].members[1].panel'],
    [[group('l5', m('p2'), m('p3','y'))], 'bad-value', 'links[0].members[1].axis'],
  ] as const) expect(() => parseRecipe({ ...r, nextId: 7, links })).toThrow(expect.objectContaining({ code, path }))
})
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run test/recipe`
Expected: FAIL, because the modules do not exist.

- [ ] **Step 3: Implement the modules**

**`parseRecipe`**
- Validate every field of spec §5, strictly:
  - Unknown keys are `bad-value` at their path.
  - Accept canonical source-axis ids (`isAxisId`): a bare x/y or x/y followed by the decimal representation of an integer ≥ 2 without leading zeros. Use the same check for override keys, link members and public axis operations (Task 5 onwards). Reject alias `x1` at the offending field before membership lookup.
  - A range is `'auto'` or a pair of finite numbers or strings.
  - Style keys come from `AXIS_STYLE_KEYS`.
  - Note coordinates are finite numbers.
  - A link has at least two distinct members of the same axis letter, each with `panel`, `axis`, `revision` and `facts`. After walking the tree, resolve each panel id to a panel node and allow each `(panel, axis)` only once across the document. Report `unknown-id` at `.panel` or `bad-value` at the offending `.axis`. Source refresh compatibility is decided at compose time.
  - `sliceVisibility` values are booleans.
  - `options` hold numbers only.
- Ids are unique across nodes, notes and links (`duplicate-id`), and `nextId` must exceed every id number.

**`createRecipe` and `toRecipe`**
- `createRecipe` allocates the root first, then each panel.
- `toRecipe` maps each figure to the first key whose entry (or `entry.figure`) is that same object. It always allocates fresh ids, ignoring v0.1 panel ids. It keeps only the root annotation.

- [ ] **Step 4: Run them to make sure they pass**

Run: `npx vitest run test/recipe && npm run typecheck`
Expected: PASS, no type errors.

- [ ] **Step 5: Commit**

```bash
git add src/recipe test/recipe
git commit -m "feat: recipe types, ids, validation and createRecipe/toRecipe"
```

### Task 3: Tree helpers and structural operations

**Files:**
- Create: `src/recipe/tree.ts`, `src/recipe/structure.ts`
- Modify: `test/recipe/fixtures.ts` (the tree helpers below)
- Test: `test/recipe/structure.test.ts`

**Test helpers added to `test/recipe/fixtures.ts`**, used by Tasks 3–12:
- **Tree builders.**
  - `tRow(...items)`, `tCol(...items)` and `tDesign(design: string, ...items)` describe compositions.
  - An item is an id string (`'p…'` is a panel with source `'a'`, `'s…'` is a spacer), a full `RecipePanel` object, or a nested `t*` composition.
- **`recipeOf(tree): Recipe` assigns ids and the counter:**
  - The root is always `g1`.
  - Nested compositions are numbered, depth first, after the largest id number among the items, notes and links.
  - `nextId` is one more than the largest number used.
  - So `recipeOf(tRow('p2', tCol('p3', 's4')))` has the column `g5` and `nextId: 6`.
- **Readers:** `ids(r)` and `kinds(r)` list the root's child ids and kinds.
- **Small builders:** `m(panel, axis = 'x')` builds an `AxisLinkMember` with revision `'a'` and facts `{ type: 'linear' }`; `note(id)` builds `{ id, text: 'Text', x: 0.5, y: 0.5 }`.
- **Figures:** `catFig()` is `{ data: [{ type: 'bar', x: ['a'], y: [1] }] }`.
- **Text:** `annotationTexts(layout)` lists the `text` of `layout.annotations`.
- **Collected bars:** `collectedBarsSources()` is `{ k: bar, m: bar }` for one bar trace `{ type: 'bar', name: 'Ctl', x: ['a'], y: [1], marker: { color: '#000' } }`, and `collectedBarsRecipe()` is `createRecipe(['k', 'm'], { guides: 'collect' })`.

**Interfaces:**
- Consumes: `allocateId` and `RecipeError` (Task 2); `placeChildren` from `src/placement.ts`.
- Produces (in `tree.ts`):
  - `findNode(r, id): { node: RecipeNode; parent: RecipeComposition | null; index: number; path: number[] } | undefined`;
  - `replaceAt(r, path: number[], next: RecipeNode | null): Recipe` (`null` removes; an empty path replaces the root);
  - `findPanel(r, id): RecipePanel`, which throws `unknown-id`;
  - `updatePanel(r, id, fn: (p: RecipePanel) => RecipePanel): Recipe`;
  - `allPanels(r): RecipePanel[]`, depth-first.
- Produces (in `structure.ts`):
  - `swapNodes(r, a: string, b: string): Recipe`;
  - `addPanel(r, source: string, at?: { into?: string; at?: number }): { recipe: Recipe; id: string }`;
  - `removePanel(r, id: string): Recipe`;
  - `replaceSource(r, id: string, source: string): Recipe`;
  - `setTrackSizes(r, composition: string, sizes: { widths?: number[] | null; heights?: number[] | null }): Recipe`.

- [ ] **Step 1: Write the failing tests** (every input is deep-frozen)

```ts
it('swaps two panels or a panel and a spacer, even across compositions', () => {
  const r = deepFreeze(recipeOf(tRow('p2', tCol('p3', 's4'))))
  expect(swapNodes(r, 'p2', 's4')).toEqual(recipeOf(tRow('s4', tCol('p3', 'p2'))))
  expect(() => swapNodes(r, 'p2', 'g1')).toThrow(expect.objectContaining({ code: 'bad-value' }))
  expect(() => swapNodes(r, 'p2', 'p9')).toThrow(expect.objectContaining({ code: 'unknown-id' }))
})
it('inserts into a flowing grid, or appends', () => {
  const r = createRecipe(['a', 'b'])
  expect(ids(addPanel(r, 'c', { at: 1 }).recipe)).toEqual(['p2', 'p4', 'p3'])
  expect(addPanel(createRecipe([]), 'a')).toMatchObject({ id: 'p2' })
})
it('fills vacant slots of a design and refuses occupied slots or a full grid', () => {
  const r = deepFreeze(recipeOf(tDesign('AB\nCD', 'p2', 's3')))     // nextId 4; two areas unused
  expect(ids(addPanel(r, 'x').recipe)).toEqual(['p2', 'p4'])           // the spacer is replaced
  expect(() => addPanel(r, 'x', { at: 0 })).toThrow(expect.objectContaining({ code: 'slot-occupied' }))
  expect(ids(addPanel(r, 'x', { at: 3 }).recipe)).toEqual(['p2', 's3', 's4', 'p5'])   // padded first, then the panel
  const full = recipeOf(tDesign('A', 'p2'))
  expect(() => addPanel(full, 'x')).toThrow(expect.objectContaining({ code: 'grid-full' }))
  const emptied = removePanel(full, 'p2')                                // the one slot becomes a spacer
  const refilled = addPanel(emptied, 'y').recipe
  expect(kinds(refilled)).toEqual(['panel']); expect(() => addPanel(refilled, 'z')).toThrow(expect.objectContaining({ code: 'grid-full' }))
})
it('removes a panel: reflows a grid, leaves a spacer in a design, drops its links', () => {
  const r = { ...createRecipe(['a', 'b', 'c']), links: [{ id: 'l9', members: [m('p2'), m('p3')] }], nextId: 10 }
  const out = removePanel(r, 'p2')
  expect(ids(out)).toEqual(['p3', 'p4']); expect(out.links).toBeUndefined()
  expect(kinds(removePanel(recipeOf(tDesign('AB', 'p2', 'p3')), 'p2'))).toEqual(['spacer', 'panel'])
  expect(removePanel(createRecipe(['a']), 'p2').root.children).toEqual([])
})
it('never reuses an id after a removal', () => {
  const r = removePanel(createRecipe(['a', 'b', 'c']), 'p4')
  expect(addPanel(r, 'd').id).toBe('p5')
})
it('replaces a source, keeping panel-level edits and clearing per-source ones', () => {
  const p = { kind: 'panel', id: 'p2', source: 'a', title: 'T', axisStyle: { x: { gridcolor: 'red' } }, notes: [note('n3')],
    axes: { y: { title: 'Y' } }, annotations: { 'name:k': { text: 'x' } }, traces: { 'uid:u': { visible: 'legendonly' } } }
  const out = findPanel(replaceSource(recipeOf(tRow(p)), 'p2', 'b'), 'p2')
  expect(out).toEqual({ kind: 'panel', id: 'p2', source: 'b', title: 'T', axisStyle: { x: { gridcolor: 'red' } }, notes: [note('n3')] })
  const same = recipeOf(tRow(p)); expect(replaceSource(same, 'p2', 'a')).toBe(same)
})
it('sets or clears one composition\'s track sizes', () => {
  expect(setTrackSizes(createRecipe(['a', 'b']), 'g1', { widths: [2, 1] }).root.layout).toEqual({ widths: [2, 1] })
  expect(() => setTrackSizes(createRecipe(['a']), 'g1', { widths: [0] })).toThrow(expect.objectContaining({ code: 'bad-value' }))
})
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run test/recipe/structure.test.ts`
Expected: FAIL, because the modules do not exist.

- [ ] **Step 3: Implement**

**Capacity**
- A composition is fixed-capacity when it has a `design` (capacity = the number of design areas) or both `nrow` and `ncol` (capacity = `nrow × ncol`).
- In a fixed-capacity composition, child `i` occupies slot `i`. A spacer or an index past the children is vacant.

**`addPanel`**
- With `at` on a fixed-capacity composition:
  - a vacant spacer slot is replaced;
  - past the children, pad with new spacers up to `at`;
  - an occupied slot throws `slot-occupied`;
  - `at ≥ capacity` throws `bad-value`.
- Without `at` on a fixed-capacity composition: replace the first spacer; otherwise append if there is room, else throw `grid-full`.
- On a flowing composition, insert at `at` (`0..children.length`, else `bad-value`) or append.

**`removePanel`**
- In a composition with a `design`, the panel becomes a new spacer. Elsewhere it is spliced out.
- The panel's link memberships are removed, and links left with fewer than two members are dropped.
- Empty compositions are kept.

**`replaceSource`**
- Keeps `id`, `title`, `titleFont`, `axisStyle` and `notes`.
- Drops `axes`, `annotations`, `traces`, `shapes` and the panel's link memberships.

**`swapNodes`**
- Accepts only panel and spacer ids. `a === b` returns `r`.

- [ ] **Step 4: Run them to make sure they pass**

Run: `npx vitest run test/recipe`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/recipe/tree.ts src/recipe/structure.ts test/recipe/structure.test.ts test/recipe/fixtures.ts
git commit -m "feat: swap, add, remove and replace panels in a recipe"
```

### Task 4: Sources, owner keys and axis facts

**Files:**
- Create: `src/recipe/sources.ts`, `src/recipe/facts.ts`
- Test: `test/recipe/sources.test.ts`, `test/recipe/facts.test.ts`

**Interfaces:**
- Consumes: `discoverAxes`, `keyFromAxisId` (Task 1, `src/axes.ts`).
- Produces (in `sources.ts`):
  - `ResolvedSource = { figure: Figure; revision: string; axisFacts: Record<string, AxisFacts> }`;
  - `resolveSource(sources: SourceMap, key: string): ResolvedSource | undefined`;
  - `type OwnerKind = 'annotation' | 'shape' | 'trace'`;
  - `ownerKey(kind: OwnerKind, items: readonly unknown[], index: number, revision: string): string`;
  - `resolveOwner(kind: OwnerKind, items: readonly unknown[], key: string, revision: string): number | undefined`.
- Produces (in `facts.ts`):
  - `type ProblemCode = 'type-differs' | 'categories-differ' | 'titles-differ'`;
  - `interface Problem { code: ProblemCode; blocking: boolean; message: string }`;
  - `checkAxisCompatibility(reference: AxisFacts, target: AxisFacts): Problem[]`;
  - `sameFacts(a: AxisFacts, b: AxisFacts): boolean` (type and categories only);
  - `provableFacts(figure: Figure, axis: string): AxisFacts | undefined`;
  - `currentFacts(source: ResolvedSource, axis: string): AxisFacts | undefined`.

- [ ] **Step 1: Write the failing tests**

```ts
// facts.test.ts
const lin = { type: 'linear' } as const
it('blocks a different type or category order and only warns on different titles', () => {
  expect(codes(checkAxisCompatibility(lin, { type: 'log' }))).toEqual([['type-differs', true]])
  expect(codes(checkAxisCompatibility({ type: 'category', categories: ['a', 'b'] }, { type: 'category', categories: ['b', 'a'] })))
    .toEqual([['categories-differ', true]])
  expect(codes(checkAxisCompatibility({ ...lin, title: 's' }, { ...lin, title: 'ms' }))).toEqual([['titles-differ', false]])
  expect(checkAxisCompatibility({ ...lin, title: 's' }, lin)).toEqual([])
})
it('treats numeric and string forms of a category as equal', () => {
  expect(checkAxisCompatibility({ type: 'category', categories: [1, 2] }, { type: 'category', categories: ['1', '2'] })).toEqual([])
  expect(sameFacts({ type: 'multicategory', categories: [['a', 1]] }, { type: 'multicategory', categories: [['a', '1']] })).toBe(true)
})
it('proves only explicit linear, log and date types', () => {
  expect(provableFacts({ data: [], layout: { yaxis2: { type: 'log' } } }, 'y2')).toEqual({ type: 'log' })
  expect(provableFacts({ data: [], layout: { xaxis: { type: 'category', categoryarray: ['a'] } } }, 'x')).toBeUndefined()
  expect(provableFacts({ data: [] }, 'x')).toBeUndefined()
})

// sources.test.ts
it('resolves a bare figure to its key as revision, and an entry to its own', () => {
  const f = fig()
  expect(resolveSource({ a: f }, 'a')).toEqual({ figure: f, revision: 'a', axisFacts: {} })
  expect(resolveSource({ a: { figure: f, revision: 'r2', axisFacts: { x: lin } } }, 'a')?.revision).toBe('r2')
  expect(resolveSource({}, 'a')).toBeUndefined()
})
it('keys owners by unique name or uid, else by revision and index', () => {
  const notes = [{ name: 'k' }, { name: 'd' }, { name: 'd' }, {}]
  expect([0, 1, 3].map(i => ownerKey('annotation', notes, i, 'r1'))).toEqual(['name:k', 'index:["r1",1]', 'index:["r1",3]'])
  expect(ownerKey('trace', [{ uid: 'u1' }], 0, 'r1')).toBe('uid:u1')
})
it('follows a uid through a reorder and refuses stale keys', () => {
  expect(resolveOwner('trace', [{ uid: 'u2' }, { uid: 'u1' }], 'uid:u1', 'r2')).toBe(1)
  expect(resolveOwner('trace', [{ uid: 'u1' }, { uid: 'u1' }], 'uid:u1', 'r2')).toBeUndefined()
  expect(resolveOwner('annotation', [{}, {}], 'index:["r1",1]', 'r2')).toBeUndefined()
  expect(resolveOwner('annotation', [{}], 'index:["r1",1]', 'r1')).toBeUndefined()
})
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run test/recipe/facts.test.ts test/recipe/sources.test.ts`
Expected: FAIL, because the modules do not exist.

- [ ] **Step 3: Implement**
- **Categories** compare element by element after `String()`, level by level for multicategory.
- **`titles-differ`** applies only when both titles are nonempty after trimming and differ. Its message: `Titled '<target>'; the reference is titled '<reference>'. Check the units.`
- **`provableFacts`** returns `{ type }` only for an explicit `linear`, `log` or `date` on that axis's layout key. Category facts are never provable in core.
- **`currentFacts`** returns `axisFacts[axis] ?? provableFacts(...)`.

- [ ] **Step 4: Run them to make sure they pass**

Run: `npx vitest run test/recipe`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/recipe/sources.ts src/recipe/facts.ts test/recipe/sources.test.ts test/recipe/facts.test.ts
git commit -m "feat: source revisions, stable owner keys and axis compatibility checks"
```

### Task 5: Text, range and visibility operations

**Files:**
- Create: `src/recipe/edits.ts`
- Test: `test/recipe/edits.test.ts`

**Interfaces:**
- Consumes: `findPanel`, `updatePanel`, `allocateId`, `isAxisId` (Tasks 2–3).
- Produces (all pure; unknown ids throw `unknown-id`, bad values throw `bad-value`, including a non-canonical axis id such as `x1`):
  - **Titles and axis titles:**
    - `setPanelTitle(r, panel, text: string | null | undefined): Recipe`;
    - `setAxisTitle(r, panel, axis: string, text: string | null | undefined): Recipe`.
  - **Notes:**
    - `addNote(r, owner: string, note: NoteInput): { recipe: Recipe; id: string }`, where `owner` is a panel id or `'page'`;
    - `updateNote(r, id, patch: Partial<NoteInput>): Recipe`;
    - `removeNote(r, id): Recipe`.
  - **Source annotations and figure text:**
    - `setSourceAnnotation(r, panel, key: string, patch: AnnotationPatch | undefined): Recipe` merges into any existing patch;
    - `setFigureText(r, text: { title?: string | null; subtitle?: string | null; caption?: string | null }): Recipe`.
  - **Ranges:**
    - `setAxisRange(r, panel, axis, range: [number | string, number | string] | 'auto' | undefined, facts?: AxisFacts): Recipe` stores `rangeFacts` as `{ type, categories? }` only;
    - `copyRange(r, { to: Array<AxisMember & { facts?: AxisFacts }>, range }): Recipe`.
  - **Visibility:**
    - `setTraceVisibility(r, panel, key, visible: true | 'legendonly' | undefined): Recipe`;
    - `setShapeVisibility(r, panel, key, visible: true | 'legendonly' | undefined): Recipe`;
    - `setSliceVisibility(r, label: string, visible: boolean | undefined): Recipe`.
  - **Size:** `setFigureSize(r, size: { width?: number | null; height?: number | null }): Recipe`.

- [ ] **Step 1: Write the failing tests**

```ts
it('sets, hides and resets titles; a reset leaves the recipe deep-equal to the original', () => {
  const r = deepFreeze(createRecipe(['a']))
  expect(findPanel(setAxisTitle(r, 'p2', 'y2', 'Dose (mg)'), 'p2').axes).toEqual({ y2: { title: 'Dose (mg)' } })
  expect(findPanel(setPanelTitle(r, 'p2', null), 'p2').title).toBeNull()
  expect(setAxisTitle(setAxisTitle(r, 'p2', 'y', 'Y'), 'p2', 'y', undefined)).toEqual(r)
  expect(() => setAxisTitle(r, 'p2', 'z', 'Z')).toThrow(expect.objectContaining({ code: 'bad-value' }))
})
it('rejects axis aliases instead of rewriting them', () => {
  const r = deepFreeze(createRecipe(['a']))
  for (const alias of ['x1', 'x02', 'xaxis']) {
    expect(() => setAxisTitle(r, 'p2', alias, 'X')).toThrow(expect.objectContaining({ code: 'bad-value' }))
    expect(() => setAxisRange(r, 'p2', alias, [0, 1])).toThrow(expect.objectContaining({ code: 'bad-value' }))
  }
})
it('adds panel and page notes with counter ids, edits and removes them', () => {
  const { recipe, id } = addNote(createRecipe(['a']), 'p2', { text: 'Text', x: 0.5, y: 0.5 })
  expect(id).toBe('n3'); expect(findPanel(recipe, 'p2').notes).toEqual([{ id: 'n3', text: 'Text', x: 0.5, y: 0.5 }])
  const page = addNote(recipe, 'page', { text: 'Page', x: 0.1, y: 0.9 })
  expect(page.recipe.pageNotes).toEqual([{ id: 'n4', text: 'Page', x: 0.1, y: 0.9 }])
  expect(updateNote(page.recipe, 'n3', { x: 0.2 }).root.children[0]).toMatchObject({ notes: [{ id: 'n3', x: 0.2 }] })
  expect(removeNote(page.recipe, 'n4').pageNotes).toBeUndefined()
})
it('stores ranges with the facts they were set against, autorange, and resets', () => {
  const facts = { type: 'category', categories: ['lo', 'hi'], title: 'Dose' } as const
  const r = setAxisRange(createRecipe(['a']), 'p2', 'x', [0, 1], facts)
  expect(findPanel(r, 'p2').axes?.x).toEqual({ range: [0, 1], rangeFacts: { type: 'category', categories: ['lo', 'hi'] } })
  expect(findPanel(setAxisRange(r, 'p2', 'x', 'auto'), 'p2').axes?.x).toEqual({ range: 'auto' })
  expect(findPanel(setAxisRange(r, 'p2', 'x', undefined), 'p2').axes).toBeUndefined()
})
it('copies one range to several members', () => {
  const r = copyRange(createRecipe(['a', 'b']), { to: [{ panel: 'p2', axis: 'x' }, { panel: 'p3', axis: 'x' }], range: [1, 5] })
  expect(allPanels(r).map(p => p.axes?.x?.range)).toEqual([[1, 5], [1, 5]])
})
it('records trace, shape and figure-wide slice visibility, and the figure size', () => {
  const r = setTraceVisibility(createRecipe(['a']), 'p2', 'uid:u-t1', 'legendonly')
  expect(findPanel(r, 'p2').traces).toEqual({ 'uid:u-t1': { visible: 'legendonly' } })
  expect(setSliceVisibility(r, 'Control', false).sliceVisibility).toEqual({ Control: false })
  expect(setFigureSize(r, { width: 800 }).options).toEqual({ width: 800 })
  expect(setFigureSize(setFigureSize(r, { width: 800 }), { width: null }).options).toBeUndefined()
})
it('edits figure texts and source annotation patches', () => {
  const r = setFigureText(createRecipe(['a']), { title: 'Fig', subtitle: 'Sub' })
  expect(setFigureText(r, { subtitle: null }).annotation).toEqual({ title: 'Fig' })
  const p = setSourceAnnotation(setSourceAnnotation(r, 'p2', 'name:k', { text: 'p<0.05' }), 'p2', 'name:k', { x: 2 })
  expect(findPanel(p, 'p2').annotations).toEqual({ 'name:k': { text: 'p<0.05', x: 2 } })
})
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run test/recipe/edits.test.ts`
Expected: FAIL, because `edits.ts` does not exist.

- [ ] **Step 3: Implement**
- Check every axis argument with `isAxisId` before any lookup; `x1`, `x02` and `xaxis` throw `bad-value`. Never rewrite an alias, so a saved recipe and the operation that wrote it always agree.
- Remove empty containers (`axes[id]`, `axes`, `notes`, `annotations`, `traces`, `shapes`, `pageNotes`, `sliceVisibility`, `options`, `annotation`), so a reset is deep-equal to the original.
- `'auto'` clears `rangeFacts`.

- [ ] **Step 4: Run them to make sure they pass**

Run: `npx vitest run test/recipe`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/recipe/edits.ts test/recipe/edits.test.ts
git commit -m "feat: title, note, range and visibility operations"
```

> **Milestone M1 gate. For the controller only; an implementer stops here and reports.** Tasks 1–5 are done. Run the gate in Milestones before Task 6.

### Task 6: `composeRecipe`

**Files:**
- Create: `src/recipe/overrides.ts`, `src/recipe/compose-recipe.ts`
- Test: `test/recipe/compose-recipe.test.ts`

**Interfaces:**
- Consumes: `composeTree`, `discoverAxes`, `keyFromAxisId` (Task 1); `parseRecipe`, `idNumber` (Task 2); `resolveSource`, `resolveOwner`, `ownerKey`, `currentFacts`, `sameFacts` (Task 4).
- Produces:
  - `applyOverrides(panel: RecipePanel, source: ResolvedSource): { figure: Figure; warnings: ComposeWarning[] }`;
  - `composeRecipe(recipe: Recipe, sources: SourceMap, options?: ComposeOptions): ComposeResult`.
- Task 6 composes through notes and visibility. Task 7 introduces `applyLinks` and wires it into the return path in the same change.

- [ ] **Step 1: Write the failing tests**

```ts
const omitMeta = ({ meta, ...rest }: Layout) => rest
it('matches compose() for a recipe without edits', () => {
  const s = sources(), r = createRecipe(['a', 'b'])
  const direct = compose(wrap([plot(s.a as Figure, { id: 'p2' }), plot(s.b as Figure, { id: 'p3' })]), { panelOrder: ['p2', 'p3'] })
  const built = composeRecipe(r, s)
  expect(built.data).toEqual(direct.data); expect(omitMeta(built.layout)).toEqual(omitMeta(direct.layout))
})
it('applies titles, axis titles with their font, ranges, layered style and annotation patches', () => {
  let r = createRecipe(['b'])
  r = setPanelTitle(r, 'p2', 'Dose response'); r = setAxisTitle(r, 'p2', 'y2', 'Dose (mg)')
  r = setAxisRange(r, 'p2', 'y', [0, 10]); r = setAxisRange(r, 'p2', 'y2', 'auto')
  r = updatePanel(r, 'p2', p => ({ ...p, axisStyle: { y: { gridcolor: 'red', zeroline: null } } }))
  const { layout } = composeRecipe(r, sources())
  expect((layout.yaxis as any)).toMatchObject({ range: [0, 10], autorange: false, gridcolor: 'red' })
  expect((layout.yaxis2 as any)).toMatchObject({ autorange: true, title: { text: 'Dose (mg)' }, gridcolor: 'red' })
  expect(annotationTexts(layout)).toContain('Dose response')
})
it('renders a missing source as an empty panel with a warning', () => {
  const out = composeRecipe(createRecipe(['a', 'zz']), sources())
  expect(out.warnings).toContainEqual(expect.objectContaining({ code: 'missing-source', panels: ['p3'] }))
  expect((out.layout.meta as any).compose.panels).toHaveLength(2)
})
it('skips stale owners with a warning and leaves the recipe untouched', () => {
  const r = deepFreeze(setSourceAnnotation(createRecipe(['a']), 'p2', 'index:["old",0]', { text: 'x' }))
  expect(composeRecipe(r, sources()).warnings).toContainEqual(expect.objectContaining({ code: 'stale-override', panels: ['p2'] }))
})
it('keeps a saved zoom across a refresh unless the axis is known to have changed', () => {
  const cat = (cats: string[]) => ({ type: 'category', categories: cats }) as const
  const r = setAxisRange(createRecipe(['b']), 'p2', 'x', [0, 1], cat(['lo', 'mid', 'hi']))
  const at = (facts?: AxisFacts) => composeRecipe(r, { b: { figure: dose(), revision: 'r2', ...(facts && { axisFacts: { x: facts } }) } })
  expect((at(cat(['lo', 'mid', 'hi'])).layout.xaxis as any).range).toEqual([0, 1])
  expect((at().layout.xaxis as any).range).toEqual([0, 1])
  const changed = at(cat(['a', 'b']))
  expect((changed.layout.xaxis as any).range).toBeUndefined()
  expect(changed.warnings).toContainEqual(expect.objectContaining({ code: 'stale-override' }))
})
it('places panel notes in their cell and page notes on the page, with owners', () => {
  let r = createRecipe(['a', 'b'])
  r = addNote(r, 'p3', { text: 'here', x: 0.5, y: 1 }).recipe; r = addNote(r, 'page', { text: 'page', x: 0.1, y: 0.2 }).recipe
  const { layout } = composeRecipe(r, sources()), meta = (layout.meta as any).compose
  const rect = meta.panels[1].rect, notes = (layout.annotations as any[]).slice(-2)
  expect(notes[0]).toMatchObject({ text: 'here', xref: 'paper', yref: 'paper', showarrow: false, x: (rect.x0 + rect.x1) / 2, y: rect.y1 })
  expect(notes[1]).toMatchObject({ text: 'page', x: 0.1, y: 0.2 })
  expect(meta.annotations.slice(-2)).toEqual([{ kind: 'panel-note', panel: 'p3', note: 'n4' }, { kind: 'page-note', note: 'n5' }])
})
it('hides collected duplicates together and keeps one legend entry', () => {
  const bar = { data: [{ type: 'bar', name: 'Ctl', x: ['a'], y: [1], marker: { color: '#000' } }] }
  let r = createRecipe(['k', 'm'], { guides: 'collect' })
  for (const p of ['p2', 'p3']) r = setTraceVisibility(r, p, 'index:' + JSON.stringify([p === 'p2' ? 'k' : 'm', 0]), 'legendonly')
  const { data } = composeRecipe(r, { k: bar, m: bar })
  expect(data.map(t => t.visible)).toEqual(['legendonly', 'legendonly'])
  expect(data.map(t => t.showlegend)).toEqual([undefined, false])
  expect(data[0]!.legendgroup).toBe(data[1]!.legendgroup)
})
it('applies figure-wide slice and shape visibility', () => {
  const pie = { data: [{ type: 'pie', labels: ['Control', 'Dose'], values: [1, 2] }] }
  const r = setSliceVisibility(createRecipe(['p']), 'Control', false)
  expect(composeRecipe(r, { p: pie }).layout.hiddenlabels).toEqual(['Control'])
})
it('composes an empty root without throwing, while compose(wrap([])) still throws', () => {
  const out = composeRecipe(setFigureText(createRecipe([]), { title: 'Empty' }), {})
  expect(out.data).toEqual([]); expect((out.layout.meta as any).compose.slots).toEqual([])
  expect((out.layout.title as any).text).toBe('Empty')
  expect(() => compose(wrap([]))).toThrow(expect.objectContaining({ code: 'grid-too-small' }))
})
it('adds to an unoccupied design area and inside an empty group', () => {
  const fixed = createRecipe(['a'], { design: 'AB' })
  const slots = (r: Recipe) => (composeRecipe(r, sources()).layout.meta as any).compose.slots
  const vacant = slots(fixed).find((s: SlotMeta) => s.kind === 'vacancy')
  expect(vacant.addTarget).toEqual({ into: 'g1', at: 1 })
  expect(vacant.rect.x0).toBeGreaterThan(slots(fixed)[0].rect.x1)
  expect(slots(addPanel(fixed, 'b', vacant.addTarget).recipe)[1].kind).toBe('panel')
  const r = removePanel(recipeOf(tRow('p2', tCol('p3'))), 'p3')
  const nested = slots(r).find((s: SlotMeta) => s.id === 'g4')
  expect(nested).toMatchObject({ kind: 'vacancy', addTarget: { into: 'g4', at: 0 } })
  expect(slots(addPanel(r, 'b', nested.addTarget).recipe)[1].parent).toBe('g4')
})
it('lets recipe options win over host options, merging margin and gap per member', () => {
  const r = { ...createRecipe(['a']), options: { margin: { t: 5 }, width: 600 } }
  const { layout } = composeRecipe(r, sources(), { margin: { l: 9 }, width: 900, height: 400 })
  expect(layout).toMatchObject({ width: 600, height: 400, margin: { t: 5, l: 9 } })
})
it('follows a unique trace uid after refresh and refuses an ambiguous one', () => {
  const r = setTraceVisibility(createRecipe(['a']), 'p2', 'uid:v', 'legendonly')
  const render = (ids: string[]) => composeRecipe(r, { a: { revision: 'updated', figure: {
    data: ids.map(uid => ({ type: 'scatter', uid, x: [0], y: [1] })) } } })
  const refreshed = render(['v','u'])
  expect(refreshed.data.map(t => [t.uid,t.visible])).toEqual([['v','legendonly'],['u',undefined]])
  const ambiguous = render(['v','v'])
  expect(ambiguous.warnings).toContainEqual(expect.objectContaining({ code: 'stale-override', panels: ['p2'] }))
  expect(ambiguous.data.every(t => t.visible !== 'legendonly')).toBe(true)
})
it('moves a duplicate across a keep/collect boundary on swap', () => {
  const r = createRecipe(['a','b','c'], { guides: 'collect' })
  const a = r.root.children[0]!, b = r.root.children[1]!, c = r.root.children[2]!
  const nested = { ...r, nextId: 6, root: { ...r.root, children: [a,b,
    { kind: 'composition' as const, id: 'g5', layout: { guides: 'keep' as const }, children: [c] }] } } satisfies Recipe
  const bar = { data: [{ type: 'bar', name: 'Ctl', marker: { color: '#000' }, x: ['a'], y: [1] }] }
  const src = { a: bar, b: bar, c: bar }
  const before = composeRecipe(nested, src), after = composeRecipe(swapNodes(nested,'p3','p4'), src)
  expect(after.data.map(t => t.showlegend === false)).toEqual([false,false,true])
  expect(before.data.map(t => t.showlegend === false)).toEqual([false,true,false])
  expect(after.data[0]!.legendgroup).toBe(after.data[2]!.legendgroup)
  expect(after.data.map(t => t.xaxis)).toEqual(before.data.map(t => t.xaxis))
})
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run test/recipe/compose-recipe.test.ts`
Expected: FAIL, because `composeRecipe` does not exist.

- [ ] **Step 3: Implement**

**`applyOverrides`** works on shallow copies.
- **Panel title:** `title` replaces the text and keeps the font; `null` deletes it. `titleFont` replaces the font, and `null` deletes it.
- **Axes.** For each override axis in `discoverAxes`:
  - **Title:** `title` sets `title.text` and keeps `title.font`; `null` deletes `title`.
  - **Range:** a pair sets `range` and `autorange: false`, unless `rangeFacts` and `currentFacts` are both known and not `sameFacts` (then warn `stale-override`). `'auto'` sets `autorange: true` and deletes `range`.
  - **Style:** apply `axisStyle[letter]`, then `axes[id].style`, to every axis of that letter. `null` deletes the key, and `titleFont` maps to `title.font`.
  - An axis the source lacks gives `stale-override`.
- **Annotation patches:** applied through `resolveOwner`.

**`composeRecipe`**
- Build the v0.1 tree:
  - a panel becomes `plot(figure, { id })`, or `plot({ data: [] }, { id })` with `missing-source` when its source is missing;
  - a spacer keeps its id;
  - Preserve the geometry and identity of an empty nested group. Its add-only vacancy carries the group id and `{into: groupId, at: 0}`. If the empty group has a fixed design, expose its declared vacancies at their own rectangles and indices instead. Empty groups never become swappable spacers.
- Merge options as in the spec, and set `panelOrder` to every panel id sorted by `idNumber`.
- Call `composeTree(..., true)`.
- Then apply, without mutating the compose output:
  - trace and shape visibility, by owner through `meta.traces` and `shapeStart`/`shapeCount`;
  - `hiddenlabels`: the merged source list, plus labels set `false`, minus labels set `true`;
  - notes, with owners appended to `meta.annotations`.

- [ ] **Step 4: Run them to make sure they pass**

Run: `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/recipe/overrides.ts src/recipe/compose-recipe.ts test/recipe/compose-recipe.test.ts
git commit -m "feat: composeRecipe builds the figure from a recipe and its sources"
```

### Task 7: Axis links

**Files:**
- Create: `src/recipe/links.ts`
- Modify: `src/recipe/compose-recipe.ts` (`applyLinks`)
- Test: `test/recipe/links.test.ts`

**Interfaces:**
- Consumes: `checkAxisCompatibility`, `currentFacts`, `resolveSource` (Task 4); `allocateId` (Task 2).
- Produces:
  - `linkAxes(r, members: AxisLinkMember[]): { recipe: Recipe; id: string }`;
  - `unlinkAxes(r, members: AxisMember[]): Recipe`;
  - `applyLinks(recipe, sources, result: ComposeResult): ComposeResult`. It is internal and not exported from `src/index.ts`. Add assertions on `activeLinkIds` in the successful, suspended and restored cases.

- [ ] **Step 1: Write the failing tests**

```ts
const facts = (cats?: string[]) => (cats ? { type: 'category', categories: cats } : { type: 'linear' }) as AxisFacts
const member = (panel: string, f = facts(), revision = 'a') => ({ panel, axis: 'x', revision, facts: f })
it('links axes with a counter id and merges a member already linked', () => {
  const r = createRecipe(['a', 'a', 'a'])
  const one = linkAxes(r, [member('p2'), member('p3')])
  expect(one.id).toBe('l5')
  const two = linkAxes(one.recipe, [member('p3'), member('p4')])
  expect(two.recipe.links).toHaveLength(1); expect(two.recipe.links![0]!.members.map(m => m.panel)).toEqual(['p2', 'p3', 'p4'])
})
it('refuses incompatible or mixed-letter members', () => {
  expect(() => linkAxes(createRecipe(['a', 'a']), [member('p2', facts(['x'])), member('p3', facts(['y']))]))
    .toThrow(expect.objectContaining({ code: 'incompatible-axes' }))
  expect(() => linkAxes(createRecipe(['a', 'a']), [member('p2'), { ...member('p3'), axis: 'y' }]))
    .toThrow(expect.objectContaining({ code: 'bad-value' }))
})
it('unlinks members and drops a link left with one', () => {
  const { recipe } = linkAxes(createRecipe(['a', 'a', 'a']), [member('p2'), member('p3'), member('p4')])
  expect(unlinkAxes(recipe, [{ panel: 'p4', axis: 'x' }]).links![0]!.members).toHaveLength(2)
  expect(unlinkAxes(recipe, [{ panel: 'p3', axis: 'x' }, { panel: 'p4', axis: 'x' }]).links).toBeUndefined()
})
it('writes matches on every member after the first', () => {
  const { recipe } = linkAxes(createRecipe(['a', 'a']), [member('p2'), member('p3')])
  const { layout } = composeRecipe(recipe, sources())
  expect((layout.xaxis2 as any).matches).toBe('x'); expect((layout.xaxis as any).matches).toBeUndefined()
})
it('suspends a whole three-axis link when a refreshed member is incompatible or unknown, and restores it when compatible', () => {
  const { recipe } = linkAxes(createRecipe(['k', 'm', 'n']), [member('p2', facts(['a']), 'k'), member('p3', facts(['a']), 'm'), member('p4', facts(['a']), 'n')])
  const src = (f?: AxisFacts) => ({ k: catFig(), m: { figure: catFig(), revision: 'm2', ...(f && { axisFacts: { x: f } }) }, n: catFig() })
  for (const s of [src(facts(['b'])), src()]) {
    const out = composeRecipe(recipe, s)
    expect(['xaxis', 'xaxis2', 'xaxis3'].map(k => (out.layout[k] as any).matches)).toEqual([undefined, undefined, undefined])
    expect(out.warnings).toContainEqual(expect.objectContaining({ code: 'link-skipped' }))
  }
  expect((composeRecipe(recipe, src(facts(['a']))).layout.xaxis3 as any).matches).toBe('x')
})
it('skips a link whose member already has matches or scaleanchor, keeping the source constraint', () => {
  const linked = { data: [{ x: [1], y: [1] }], layout: { xaxis: { scaleanchor: 'y' } } }
  const { recipe } = linkAxes(createRecipe(['s', 'a']), [member('p2', facts(), 's'), member('p3')])
  const out = composeRecipe(recipe, { s: linked, a: fig() })
  expect((out.layout.xaxis as any).scaleanchor).toBe('y'); expect((out.layout.xaxis2 as any).matches).toBeUndefined()
})
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run test/recipe/links.test.ts`
Expected: FAIL, because `links.ts` does not exist.

- [ ] **Step 3: Implement**

**`linkAxes`**
- Require canonical axes of the same letter, unique within the argument (`bad-value`), and existing panel nodes (`unknown-id`). Reuse the parser’s axis and membership rules.
- Members already in links merge into one new link, which gets a new id.
- Every member must have no blocking problem against the first (`incompatible-axes`).

**`applyLinks`** validates every member before writing anything. A member fails when any of these holds:
- its panel is not placed;
- `axisMap` lacks its axis;
- its facts are unknown: the same revision uses the saved facts, and otherwise `currentFacts` decides;
- its facts conflict with the first member's;
- its output axis has `matches` or `scaleanchor`;
- another axis points at it with either.

Wire `applyLinks` into `composeRecipe` here. Record successful recipe link ids in `meta.compose.activeLinkIds` on this result (empty list by default). One failing member skips the whole link with `link-skipped`. Source-only constraints never add ids. Assert the list is empty for the suspended fixture and contains exactly its link id when restored.

- [ ] **Step 4: Run them to make sure they pass**

Run: `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/recipe/links.ts src/recipe/compose-recipe.ts test/recipe/links.test.ts
git commit -m "feat: link axes in a recipe and revalidate links on every compose"
```

### Task 8: Appearance — `setAxisStyle` and `matchAppearance`

**Files:**
- Create: `src/recipe/style.ts`
- Test: `test/recipe/style.test.ts`

**Interfaces:**
- Consumes: `discoverAxes` (Task 1); `resolveSource` (Task 4); `updatePanel` (Task 3).
- Produces:
  - `setAxisStyle(r, panels: string[], letter: 'x' | 'y' | 'both', style: AxisStyle): Recipe`;
  - `matchAppearance(r, sources: SourceMap, args: { from: string; to: string[]; parts?: Array<'text' | 'axes'> }): Recipe`.

- [ ] **Step 1: Write the failing tests**

```ts
it('broadcasts a style to both letters and refuses unknown keys', () => {
  const r = setAxisStyle(createRecipe(['a', 'b']), ['p2', 'p3'], 'both', { gridcolor: 'red' })
  expect(allPanels(r).map(p => p.axisStyle)).toEqual([{ x: { gridcolor: 'red' }, y: { gridcolor: 'red' } }, { x: { gridcolor: 'red' }, y: { gridcolor: 'red' } }])
  expect(() => setAxisStyle(r, ['p2'], 'x', { colour: 'red' } as any)).toThrow(expect.objectContaining({ code: 'bad-value' }))
})
it('copies styling but never content, writing null for keys the reference leaves unset', () => {
  const s = { ...sources(), r: { data: [{ x: [1], y: [1] }], layout: { xaxis: { gridcolor: 'blue', linewidth: 2, range: [0, 9], tickformat: '.0%', title: { text: 'Ref', font: { size: 16 } } } } } }
  const out = findPanel(matchAppearance(createRecipe(['r', 'a']), s, { from: 'p2', to: ['p3'] }), 'p3')
  expect(out.axisStyle!.x).toMatchObject({ gridcolor: 'blue', linewidth: 2, titleFont: { size: 16 }, showgrid: null, tickfont: null })
  for (const key of ['range', 'tickformat', 'type', 'title']) expect(out.axisStyle!.x).not.toHaveProperty(key)
})
it('clears copied keys from a target axis override, keeping its other style, title and range', () => {
  let r = createRecipe(['a', 'b'])
  r = updatePanel(r, 'p3', p => ({ ...p, axes: { y2: { title: 'Dose (mg)', range: [0, 5], style: { gridcolor: 'red', tickfont: { size: 20 } } } } }))
  const y2 = findPanel(matchAppearance(r, sources(), { from: 'p2', to: ['p3'], parts: ['axes'] }), 'p3').axes!.y2!
  expect(y2).toEqual({ title: 'Dose (mg)', range: [0, 5], style: { tickfont: { size: 20 } } })
})
it('makes the composed target axes look like the reference', () => {
  const s = { ...sources(), r: { data: [{ x: [1], y: [1] }], layout: { xaxis: { gridcolor: 'blue', showline: true } } } }
  const { layout } = composeRecipe(matchAppearance(createRecipe(['r', 'a']), s, { from: 'p2', to: ['p3'] }), s)
  for (const key of ['gridcolor', 'showline']) expect((layout.xaxis2 as any)[key]).toEqual((layout.xaxis as any)[key])
})
it('copies the panel title font with the text part only', () => { /* the reference's title.font lands in target.titleFont; parts ['axes'] leaves titleFont absent */ })
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run test/recipe/style.test.ts`
Expected: FAIL, because `style.ts` does not exist.

- [ ] **Step 3: Implement**
- **The reference's effective style** for each letter is built from its first axis of that letter (`discoverAxes`):
  1. the source axis values;
  2. then its `axisStyle[letter]`;
  3. then `axes[first].style`.

  For each key of the selected parts, keep the value, or `null` when unset. `titleFont` comes from `title.font`.
- **Writing the targets:**
  - Merge the result into each target's `axisStyle[letter]`.
  - Delete the copied keys from every target `axes[*].style` of that letter.
  - With `text`, set `titleFont` from the reference's effective panel title font: `panel.titleFont`, else `source.layout.title.font`, else `null`.
- A missing reference source throws `bad-value`.

- [ ] **Step 4: Run them to make sure they pass**

Run: `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/recipe/style.ts test/recipe/style.test.ts
git commit -m "feat: broadcast axis styles and match one panel's appearance"
```

### Task 9: Equal sizes

**Files:**
- Create: `src/recipe/sizes.ts`
- Test: `test/recipe/sizes.test.ts`

**Interfaces:**
- Consumes:
  - `placeChildren`, `trackSizes` (`src/placement.ts`);
  - `areaRect`, `resolveGap`, `FULL_RECT` (`src/geometry.ts`);
  - `DEFAULT_GAP` (`src/compose.ts`);
  - `findNode` (Task 3).
- Produces: `equalSizes(r, args: { panels: string[]; dimension: 'width' | 'height' | 'both' }): { recipe: Recipe; warnings: ComposeWarning[] }`.

- [ ] **Step 1: Write the failing tests**

```ts
it("sets the holders' tracks to the first panel's weight", () => {
  const r = setTrackSizes(createRecipe(['a', 'b', 'c']), 'g1', { widths: [2, 1, 1] })
  const out = equalSizes(r, { panels: ['p2', 'p3', 'p4'], dimension: 'width' })
  expect(out.recipe.root.layout.widths).toEqual([2, 2, 2]); expect(out.warnings).toEqual([])
})
it('preserves a recycled weight when the selected tracks already match', () => {
  const r = setTrackSizes(createRecipe(['a', 'b', 'c', 'd']), 'g1', { heights: [3] })     // 2×2, heights recycle to [3, 3]
  expect(equalSizes(r, { panels: ['p2', 'p4'], dimension: 'both' }).recipe.root.layout).toEqual({ heights: [3] })
})
it('works through the lowest common group and warns when nesting keeps sizes apart', () => {
  const r = recipeOf(tRow('p2', tCol('p3', 'p4')))        // root g1, column g5
  const out = equalSizes(r, { panels: ['p2', 'p3'], dimension: 'height' })
  expect(out.warnings).toContainEqual(expect.objectContaining({ code: 'sizes-not-equal', panels: ['p2', 'p3'] }))
  expect(equalSizes(r, { panels: ['p2', 'p3'], dimension: 'width' }).warnings).toEqual([])
})
it('refuses a holder spanning several tracks, one panel, or unknown ids', () => {
  const span = recipeOf(tDesign('AA\nBC', 'p2', 'p3', 'p4'))
  expect(() => equalSizes(span, { panels: ['p2', 'p3'], dimension: 'width' })).toThrow(expect.objectContaining({ code: 'spans-tracks' }))
  expect(() => equalSizes(span, { panels: ['p3'], dimension: 'width' })).toThrow(expect.objectContaining({ code: 'bad-value' }))
  expect(() => equalSizes(span, { panels: ['p3', 'p9'], dimension: 'width' })).toThrow(expect.objectContaining({ code: 'unknown-id' }))
})
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run test/recipe/sizes.test.ts`
Expected: FAIL, because `sizes.ts` does not exist.

- [ ] **Step 3: Implement**
- **Holders:** find the lowest composition containing every panel, then each panel's holder, the child of that composition that contains it.
- **Tracks:** get each holder's area from `placeChildren(layout, children.length)`. A holder spanning more than one track along the dimension throws `spans-tracks`.
- **Weights:** compare the expanded weights from `trackSizes`; write a vector only if a selected weight actually changes. An already uniform flowing layout stays flowing.
- **Check:** recompute every panel's rect with the same walk `compose` uses: `placeChildren`, `trackSizes`, `resolveGap` with `recipe.options.gap ?? DEFAULT_GAP`, and `areaRect` from `FULL_RECT`. Panels whose size along the dimension differs by more than `1e-9` get `sizes-not-equal`.

- [ ] **Step 4: Run them to make sure they pass**

Run: `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/recipe/sizes.ts test/recipe/sizes.test.ts
git commit -m "feat: equalize panel sizes through the lowest common group"
```

### Task 10: Core exports and recipe docs

**Files:**
- Create: `src/recipe/index.ts`, `test/recipe/perf.test.ts`
- Modify: `src/index.ts`, `README.md`

**Interfaces:**
- Produces, exported from `js-patchwork`:
  - the recipe types;
  - `RECIPE_FORMAT`, `AXIS_STYLE_KEYS`, `TEXT_STYLE_KEYS`, `LINE_STYLE_KEYS`;
  - `RecipeError`, `type RecipeErrorCode`;
  - `parseRecipe`, `createRecipe`, `toRecipe`, `composeRecipe`, `checkAxisCompatibility`, `type Problem`, `type AxisFacts`;
  - every operation from Tasks 3, 5, 7, 8 and 9;
  - the new meta types from Task 1.

- [ ] **Step 1: Write the failing tests**

```ts
// test/recipe/perf.test.ts
it('exports the recipe API from the package entry', async () => {
  const api = await import('../../src/index')
  for (const name of ['composeRecipe', 'createRecipe', 'parseRecipe', 'swapNodes', 'equalSizes', 'matchAppearance', 'linkAxes', 'checkAxisCompatibility', 'RecipeError'])
    expect(api).toHaveProperty(name)
})
it('composes nine panels of 100k points in at most 2 ms (median of 30 runs)', () => {
  const sources = Object.fromEntries(Array.from({ length: 9 }, (_, panel) => {
    const x = Array.from({ length: 100_000 }, (_, i) => i + panel)
    return [`s${panel}`, { data: [{ type: 'scattergl', x, y: Float64Array.from(x, Math.sin) }] }]
  }))
  const recipe = createRecipe(Object.keys(sources))
  for (let i = 0; i < 5; i++) composeRecipe(recipe, sources)
  const times = Array.from({ length: 30 }, () => { const t = performance.now(); composeRecipe(recipe, sources); return performance.now() - t })
  expect(times.sort((a, b) => a - b)[15]).toBeLessThanOrEqual(2)
  const out = composeRecipe(recipe, sources)
  for (const [i, source] of Object.values(sources).entries()) {
    expect(out.data[i]!.x).toBe(source.data[0]!.x)
    expect(out.data[i]!.y).toBe(source.data[0]!.y)
  }
})
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run test/recipe/perf.test.ts`
Expected: FAIL on the exports.

- [ ] **Step 3: Export the API and document it**
- Export everything listed above.
- Add a **Recipes** section to `README.md`:
  - what a recipe is, with a create, edit and compose example;
  - source revisions and `axisFacts`;
  - naming source annotations and giving traces a `uid`, so edits survive data refreshes;
  - saving and reopening with `parseRecipe`;
  - that `toRecipe` allocates fresh ids.
- Keep the README's plain style.

- [ ] **Step 4: Run the full Phase A check**

Run: `npm test && npm run typecheck && npm run build && npm run test:render`
Expected: everything passes. `dist/index.d.ts` exports `composeRecipe`. The v0.1 render tests stay at 14 passing.

- [ ] **Step 5: Commit**

```bash
git add src/index.ts src/recipe/index.ts test/recipe/perf.test.ts README.md
git commit -m "feat: export the recipe API and document recipes"
```

> **Milestone M2 gate, then the CHECKPOINT. For the controller only; an implementer stops after Step 5 and reports.**
> Run the gate in Milestones for Tasks 6–10. Then report to the maintainer:
> - the task commits;
> - the test counts;
> - the `composeRecipe` median time;
> - both gates' findings, fixes, rulings and deferred minors.
>
> **Wait for their go-ahead before Task 11.** Nothing is pushed.

---

## Phase B — Editor

### Task 11: History and render copies (pure)

**Files:**
- Create: `src/editor/history.ts`, `src/editor/render-copy.ts`
- Test: `test/editor/history.test.ts`, `test/editor/render-copy.test.ts`. Update `test/helpers.ts` so `deepFreeze` skips typed-array views.

**Interfaces:**
- Consumes: `Recipe`, `SourceMap`, `ComposeResult`, `resolveSource`, `ownerKey` (Phase A).
- Produces (in `history.ts`): `class History`, with:
  - `constructor(initial: Recipe, limit = 100)`;
  - `current: Recipe`, `canUndo: boolean`, `canRedo: boolean`;
  - `push(recipe: Recipe, cause: string, opts?: { coalesceKey?: string; now?: number }): Recipe`;
  - `undo(): Recipe | undefined`, `redo(): Recipe | undefined`;
  - `reset(recipe: Recipe): void`.

  Every returned recipe has `nextId = max(its own, the high-water mark)`.
- Produces (in `render-copy.ts`):
  - `copyOptions<T>(value: T): T` for owned option trees, and a trace copy that knows which fields are read-only coordinates;
  - `interface RenderState { document: string; selectionEpoch: number; generation: number }`;
  - `renderCopy(figure: ComposeResult, recipe: Recipe, sources: SourceMap, state: RenderState): { data: Trace[]; layout: Layout }`;
  - `exportCopy(figure: { data: Trace[]; layout: Layout }): { data: Trace[]; layout: Layout }`.

- [ ] **Step 1: Write the failing tests**

```ts
// history.test.ts
it('never hands out an undone id again, before or after saving', () => {
  const h = new History(createRecipe(['a', 'b', 'c']))                    // nextId 5
  h.push(addPanel(h.current, 'd').recipe, 'add')                          // p5, nextId 6
  const undone = h.undo()!
  expect(allPanels(undone).map(p => p.id)).toEqual(['p2', 'p3', 'p4']); expect(undone.nextId).toBe(6)
  expect(addPanel(undone, 'e').id).toBe('p6')                              // branch before saving
  const reopened = new History(parseRecipe(JSON.parse(JSON.stringify(undone))))
  expect(addPanel(reopened.current, 'e').id).toBe('p6')                    // save, reopen, add
  expect(allPanels(h.redo()!).map(p => p.id)).toContain('p5')              // ordinary redo still restores p5
})
it('clears redo on a new edit, merges range edits within 1 s, and keeps at most the limit', () => {
  const h = new History(createRecipe(['a']), 3)
  h.push(setAxisRange(h.current, 'p2', 'x', [0, 1]), 'zoom', { coalesceKey: 'range:x', now: 0 })
  h.push(setAxisRange(h.current, 'p2', 'x', [0, 2]), 'zoom', { coalesceKey: 'range:x', now: 900 })
  expect(h.undo()).toEqual(createRecipe(['a']))
  h.redo(); h.push(setPanelTitle(h.current, 'p2', 'T'), 'title'); expect(h.canRedo).toBe(false)
  for (let i = 0; i < 5; i++) h.push(setPanelTitle(h.current, 'p2', String(i)), 'title')
  let steps = 0; while (h.undo()) steps++; expect(steps).toBe(3)
})

// render-copy.test.ts
it('shares trace coordinates and owns mutable options on both copy paths', () => {
  const x = [1,2], y = new Float64Array([3,4]), range = [0,10], colors = ['red','blue']
  const src = { a: { data: [{ type: 'scatter', x, y, marker: { color: colors } }], layout: { xaxis: { range } } } }
  const recipe = createRecipe(['a']), figure = deepFreeze(composeRecipe(recipe, src))
  for (const out of [renderCopy(figure, recipe, src, { document: 'd', selectionEpoch: 0, generation: 1 }), exportCopy(figure)]) {
    expect(out.data[0]!.x).toBe(x); expect(out.data[0]!.y).toBe(y)
    const axis = out.layout.xaxis as { range: number[] }
    axis.range[0] = 2
    expect((figure.layout.xaxis as {range: number[]}).range).toEqual([0,10])
    expect(range).toEqual([0,10])
    expect((out.data[0]!.marker as {color: string[]}).color).not.toBe(colors)
  }
  expect(Array.from(y)).toEqual([3,4])
})
it('adds stable uids and axis revisions only to the render copy', () => {
  const s = sources(), r = createRecipe(['a', 'a']), canonical = deepFreeze(composeRecipe(r, s))
  const copy = renderCopy(canonical, r, s, { document: 'd1', selectionEpoch: 0, generation: 7 })
  expect(copy.data.map(t => t.uid)).toEqual(['p2|a|uid:u-t1', 'p3|a|uid:u-t1'])
  expect(copy.layout).toMatchObject({ uirevision: 'd1', selectionrevision: 'd1|0', editrevision: 7 })
  expect((copy.layout.xaxis as any).uirevision).toBe('p2|x|a')
  expect(canonical.data[0]!.uid).toBe('u-t1'); expect(canonical.layout).not.toHaveProperty('uirevision')
  const swapped = swapNodes(r, 'p2', 'p3')
  expect(renderCopy(composeRecipe(swapped, s), swapped, s, { document: 'd1', selectionEpoch: 0, generation: 8 }).data.map(t => t.uid))
    .toEqual(copy.data.map(t => t.uid))
})
it('exports canonical options and preserves source identity', () => {
  const r = createRecipe(['a']), s = sources(), figure = composeRecipe(r,s)
  const copy = exportCopy(figure)
  expect(copy).toEqual({ data: figure.data, layout: figure.layout })
  expect(copy.layout).not.toBe(figure.layout); expect(copy.data[0]!.uid).toBe('u-t1')
  expect(copy.data[0]!.x).toBe(figure.data[0]!.x)
})
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run test/editor`
Expected: FAIL, because the modules do not exist.

- [ ] **Step 3: Implement**

**`copyOptions`**
- Clone objects, arrays and typed-array views in all layout fields and mutable trace options. This includes ranges, domains, visibility lists, annotation arrays and style arrays.
- Use the same copy routine for render and export. At the trace root, retain the original read-only `x` and `y` data buffers by field, without scanning their points. Qualify additional shared trace fields with a mutation test before allowing them.

**`renderCopy`**
- Apply the trace-aware copy to `data` and `copyOptions` to the entire layout.
- Sets each trace's `uid` to `` `${panel}|${sourceKey}|${traceKey}` ``, using `meta.traces` and `ownerKey('trace', …)`.
- Sets each output axis's `uirevision` to `` `${panel}|${sourceAxis}|${revision}` ``, through `meta.panels[].axisMap`.
- Sets `layout.uirevision = state.document`, `layout.selectionrevision = ` `` `${document}|${selectionEpoch}` `` and `layout.editrevision = state.generation`.
- **Why `editrevision` changes on every render:** the recipe stays the source of truth. A text position that should snap back does snap back, because Plotly never keeps a GUI edit over our input.

- [ ] **Step 4: Run them to make sure they pass**

Run: `npx vitest run test/editor && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/editor/history.ts src/editor/render-copy.ts test/editor
git commit -m "feat(editor): undo history with an id high-water mark, and render copies"
```

### Task 12: Mapping Plotly events to operations (pure)

**Files:**
- Create: `src/editor/map-events.ts`
- Test: `test/editor/map-events.test.ts`, with these local helpers:
  - `context(recipe, s = sources())` returns `{ recipe, figure: composeRecipe(recipe, s), sources: s, facts: () => undefined }`;
  - `ownerIndex(ctx, owner)` is the index of the deep-equal entry in `meta.compose.annotations`;
  - `panelRect(ctx, id)` is that panel's meta `rect`;
  - `relayout(data)` is `{ type: 'relayout', data }`.

**Interfaces:**
- Consumes: Phase A operations, `ownerKey`, `resolveSource`, `keyFromAxisId`, `ComposeMeta`.
- Produces:
  - **The event type:**

    ```ts
    type PlotlyEvent =
      | { type: 'relayout'; data: Record<string, unknown> }
      | { type: 'restyle'; data: [Record<string, unknown>, number[]] }
      | { type: 'update'; data: { data: [Record<string, unknown>, number[]] | undefined; layout: Record<string, unknown> } }
    ```

  - `interface MapContext`:
    - `recipe: Recipe`;
    - `figure: ComposeResult` (the canonical figure the event's render showed); Derive active recipe link ids from this figure's compose metadata.
    - `sources: SourceMap`;
    - `facts(outputAxis: string): AxisFacts | undefined`.
  - `interface MappedEvent`:
    - `apply: ((r: Recipe) => Recipe) | null`;
    - `cause: string`;
    - `coalesceKey?: string`;
    - `revert: boolean`;
    - `warnings: ComposeWarning[]`.
  - `mapEvent(event: PlotlyEvent, ctx: MapContext): MappedEvent`. One event becomes one `apply`, which becomes one history entry.

- [ ] **Step 1: Write the failing tests** (`ctx` is built from `composeRecipe` of the fixtures)

```ts
it('maps note text, note drags in panel-local coordinates, and an emptied note to a removal', () => {
  const { recipe } = addNote(createRecipe(['a', 'b']), 'p3', { text: 'Text', x: 0.5, y: 0.5 }), ctx = context(recipe)
  const i = ownerIndex(ctx, { kind: 'panel-note', panel: 'p3', note: 'n4' }), rect = panelRect(ctx, 'p3')
  const moved = mapEvent(relayout({ [`annotations[${i}].x`]: rect.x0 + 0.25 * (rect.x1 - rect.x0), [`annotations[${i}].y`]: rect.y1 }), ctx)
  expect(findPanel(moved.apply!(recipe), 'p3').notes![0]).toMatchObject({ x: 0.25, y: 1 })
  expect(findPanel(mapEvent(relayout({ [`annotations[${i}].text`]: '' }), ctx).apply!(recipe), 'p3').notes).toBeUndefined()
})
it('maps axis-title, figure-title and source-annotation edits', () => { /* yaxis key of p3's y2 → setAxisTitle(p3, 'y2'); 'title.text' → setFigureText */ })
it('reverts layout-placed text moves and tag edits, warning on tags', () => {
  const ctx = context({ ...createRecipe(['a']), annotation: { tagLevels: 'A' } })
  const tag = ownerIndex(ctx, { kind: 'tag', panel: 'p2' }), title = ownerIndex(ctx, { kind: 'panel-title', panel: 'p2' })
  expect(mapEvent(relayout({ [`annotations[${tag}].text`]: 'Z' }), ctx)).toMatchObject({ apply: null, revert: true, warnings: [expect.objectContaining({ code: 'tags-follow-order' })] })
  expect(mapEvent(relayout({ [`annotations[${title}].x`]: 0.3 }), ctx)).toMatchObject({ apply: null, revert: true })
})
it('ignores the internal empty-axis annotation and still maps a note after it', () => {
  const { recipe } = addNote(createRecipe(['zz']), 'page', { text: 'Text', x: 0.5, y: 0.5 }), ctx = context(recipe)
  expect(mapEvent(relayout({ 'annotations[0].text': 'x' }), ctx).apply).toBeNull()
  const i = ownerIndex(ctx, { kind: 'page-note', note: 'n3' })
  expect(mapEvent(relayout({ [`annotations[${i}].text`]: 'Hi' }), ctx).apply!(recipe).pageNotes![0]!.text).toBe('Hi')
})
it('saves a zoom only on axes actively linked in this render', () => {
  const panels = ['p2','p3','p4'], src = { a: fig(), b: fig(), c: fig() }
  const members = panels.map((panel,i) => ({ panel, axis: 'x', revision: Object.keys(src)[i]!, facts: {type:'linear'} as const }))
  const r = linkAxes(createRecipe(Object.keys(src)), members).recipe
  const changed = { ...src, b: { figure: fig(), revision: 'b2', axisFacts: { x: { type: 'log' as const } } } }
  const zoom = relayout({ 'xaxis.range[0]': 2, 'xaxis.range[1]': 7 })
  for (const [sources, expected] of [[src, [[2,7],[2,7],[2,7]]], [changed, [[2,7],undefined,undefined]]] as const) {
    const ctx = context(r, sources), edit = mapEvent(zoom, ctx)
    const saved = parseRecipe(JSON.parse(JSON.stringify(edit.apply!(r))))
    expect(panels.map(id => findPanel(saved,id).axes?.x?.range)).toEqual(expected)
    const reopened = composeRecipe(saved,sources)
    expect(['xaxis','xaxis2','xaxis3'].map(k => (reopened.layout[k] as any).range)).toEqual(expected)
    expect(edit.coalesceKey).toBeTruthy()
  }
})
it("maps a double-click autoscale to 'auto' only over a fixed source range", () => {
  const s = { ...sources(), f: { data: [{ x: [1], y: [1] }], layout: { xaxis: { range: [0, 9] } } } }
  const r = setAxisRange(setAxisRange(createRecipe(['a', 'f']), 'p2', 'x', [0, 1]), 'p3', 'x', [0, 2]), ctx = context(r, s)
  const out = mapEvent(relayout({ 'xaxis.autorange': true, 'xaxis2.autorange': true }), ctx).apply!(r)
  expect(findPanel(out, 'p2').axes).toBeUndefined(); expect(findPanel(out, 'p3').axes!.x!.range).toBe('auto')
})
it('maps one collected legend click to every trace it toggled, across panels, in one apply', () => {
  const ctx = context(collectedBarsRecipe(), collectedBarsSources())
  const out = mapEvent({ type: 'restyle', data: [{ visible: 'legendonly' }, [0, 1]] }, ctx)
  expect(allPanels(out.apply!(ctx.recipe)).map(p => p.traces)).toEqual([{ 'index:["k",0]': { visible: 'legendonly' } }, { 'index:["m",0]': { visible: 'legendonly' } }])
  expect(out.cause).toBe('legend')
})
it('diffs hiddenlabels into slice visibility and maps shape and trace toggles from one update together', () => {
  // Two pies sharing the label 'Control':
  //   relayout { hiddenlabels: ['Control'] } → recipe.sliceVisibility { Control: false }.
  // A panel with a legend-grouped shape and trace:
  //   { type: 'update', data: { data: [{ visible: 'legendonly' }, [0]], layout: { 'shapes[0].visible': 'legendonly' } } }
  //   → one apply sets both the trace override and the shape override; cause 'legend'.
})
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run test/editor/map-events.test.ts`
Expected: FAIL, because `map-events.ts` does not exist.

- [ ] **Step 3: Implement the table in spec §9 ("Mapping Plotly edits to operations")**
- **Cause names:** `edit-text`, `move-text`, `axis-title`, `figure-title`, `zoom`, `legend`.
- **Text:**
  - Panel titles: empty text → `null`.
  - Axis titles: empty text → `null`.
- **Ranges:**
  - `autorange: true` → `'auto'` when the source axis has a fixed `range` and no `autorange: true`. Otherwise `undefined`.
  - A range pair → `setAxisRange` with `ctx.facts(outputAxis)`.
  - Read `activeLinkIds` from the confirmed figure in this event’s `MapContext`. Propagate a range/autorange only to members of those recipe links. A skipped link or source-defined `matches` never expands the edit. Save each affected member’s own facts and commit one history entry.
- **Visibility:**
  - A restyle `visible: true` on a trace the source shows by default → `undefined`.
  - `hiddenlabels` and shape changes diff against `ctx.figure.layout`.
- Unknown keys (`dragmode`, `hovermode`, `selections`, …) map to nothing.

- [ ] **Step 4: Run them to make sure they pass**

Run: `npx vitest run test/editor`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/editor/map-events.ts test/editor/map-events.test.ts
git commit -m "feat(editor): map Plotly edit, zoom and legend events to recipe operations"
```

### Task 13: Editor shell — entry, render queue, live facts, demo page

**Files:**
- Create: `src/editor/index.ts`, `src/editor/types.ts`, `src/editor/plotly-facts.ts`, `src/editor/renderer.ts`, `src/editor/editor.ts`
- Create: `examples/editor/index.html`, `examples/editor/sources.js`
- Create: `test-render/serve.ts`, `test-render/editor.test.ts`
- Modify: `tsup.config.ts` (entries `src/index.ts` and `src/editor/index.ts`)
- Modify: `package.json`:
  - add the `exports["./editor"]` import and require conditions, with types, like `.`;
  - change `test:render` to `tsup && vitest run --config vitest.render.config.ts`.
- Modify: `test-render/render.test.ts` (use `serve.ts`)

**Interfaces:**
- Consumes: Tasks 10–12.
- Produces (in `types.ts`):
  - **`PlotlyLike`:**
    - `react(el: HTMLElement, data: unknown[], layout: unknown, config?: unknown): Promise<unknown>`;
    - `purge(el: HTMLElement): void`;
    - `toImage(figure: { data: unknown[]; layout: unknown }, opts: { format: 'png' | 'svg' | 'jpeg' | 'webp'; width?: number; height?: number; scale?: number }): Promise<string>`.
  - **`EditorOptions`:**
    - `plotly: PlotlyLike`, `recipe: Recipe`, `sources: SourceMap`;
    - `composeOptions?: ComposeOptions`, `plotlyConfig?: Record<string, unknown>`;
    - `axisTitlePlaceholders?: boolean`, `historyLimit?: number`.
  - **`EditorEvents`:**
    - `change: { recipe: Recipe; cause: string }`;
    - `selection: { ids: string[] }`;
    - `warning: ComposeWarning`;
    - `render: { generation: number; ms: number }`;
    - `add: { into: string; at: number }`.
  - **`CommandResult`:** `{ ok: true; warnings: ComposeWarning[] } | { ok: false; code: string; reason: string }`.
  - **`class EditorError extends Error`** with `code: 'empty-figure' | 'destroyed'`.
  - **`Editor`:** this task provides `recipe`, `figure`, `selection`, `canUndo`, `canRedo`, `apply`, `setRecipe`, `setSources`, `undo`, `redo`, `on` and `destroy`.
    - The type grows in Tasks 14–17 until it matches spec §9.
    - After `destroy()`, every method throws `EditorError('destroyed')`.
    - `apply(fn)` rethrows anything `fn` throws and leaves the history unchanged.
- Produces (in `plotly-facts.ts`):
  - `plotArea(gd): { l: number; t: number; w: number; h: number }`;
  - `liveAxisFacts(gd, axisKey: string): AxisFacts | undefined`;
  - `liveRange(gd, axisKey: string): [number | string, number | string] | undefined`, read from `gd.layout[axisKey].range`, which Plotly fills on render.
- Produces (in `renderer.ts`): `class Renderer`, with:
  - `request(job: () => { data; layout; config }): Promise<View>`, which serializes and coalesces to the latest job;
  - `current: View | undefined`, where `View = { generation: number; figure: ComposeResult }`;
  - `transitioning: boolean`;
  - `dispose()`.
- Produces (in `editor.ts`): `createEditor(element: HTMLElement, options: EditorOptions): Editor`.
  - It creates two children in `element`: `div.jsp-plot` (the Plotly graph div, 100% × 100%) and `div.jsp-overlay`.
  - `element` gets `position: relative` when it is `static`.
- Produces (in `examples/editor/sources.js`), all JSON-safe:
  - `export function sources()` returns the three acceptance sources of spec §11:
    - A: the scatter titled `Treatment response`;
    - B: the bars with `yaxis2` overlaying `y`;
    - C: two line traces named `L1` and `L2`, with uids `c1` and `c2`.
  - `export function rangedSources()` returns `{ r }`: one scatter with `x: [0, 5, 10]`, `y: [1, 3, 2]` and `layout.xaxis.range: [0, 10]`, for the range-ownership test.
  - `export function collectedSources()` returns `{ k, m }`, the same single black bar `Ctl`.
  - `export function pieSources()` returns two pies sharing the label `Control`, plus one scatter panel with a shape and a trace in the same `legendgroup`.

**The demo page** (`examples/editor/index.html`)
- **Loading.** It loads the Plotly bundle chosen by `?plotly=` exactly as `examples/browser/index.html` does, and imports `../../dist/index.js`, `../../dist/editor.js` and `./sources.js`.
- **Recipe.** `?recipe=` picks `default` (`createRecipe(['a','b','c'])` with `annotation.tagLevels = 'A'`), `collected` (`createRecipe(['k','m'], { guides: 'collect' })`), `pies` or `ranged` (`createRecipe(['r'])` over `rangedSources()`).
- **Freezing.** It deep-freezes the recipe and sources, keeps an unfrozen `sources()` copy as `window.__pristine`, and creates the editor on `#editor` (960 × 640).
- **Test hooks:**
  - `window.__editor`, `window.__api` (the core module), `window.__sources` and `window.__ready`;
  - `window.__reactCalls`, counted through a wrapping `PlotlyLike`;
  - `window.__lastRender = { width }`, set on every `render` event;
  - `window.__tagOwner(text)`, which returns the panel id whose tag annotation reads `text`;
  - With `?delay=1`, `window.__armNextRender(): { started: Promise<void>; release(): void; oldRelayout(event: Record<string, unknown>): void }`, called **after** `__ready`, arms a one-shot gate in the wrapping `PlotlyLike`.
    - The next `react` call resolves `started` when it begins, and does not complete until `release()`.
    - `oldRelayout` calls the `plotly_relayout` handler the editor had registered when the gate was armed, so a test can deliver a late event to the old listener.
  - `window.__nextConfirmedRenderFor(source: string): Promise<void>` resolves on the first `render` event after which every panel of `editor.figure` comes from `source`. Call it before the replacement it waits for.
  - `window.__currentViewSnapshot()` returns `{ sourceKeys: string[]; canonicalNames: string[]; liveNames: string[]; xOwnerSource: string; liveTitle: string; savedAxisTitle: string | undefined; canUndo: boolean }`. In order:
    - the recipe's panel sources;
    - trace names in `editor.figure` and in `gd.data`;
    - the source of the panel that owns output axis `x`;
    - the rendered x-axis title text;
    - the first panel's `axes.x.title` in the recipe;
    - `editor.canUndo`.

**Browser test helpers** (in `test-render/serve.ts`)
- The static server from `render.test.ts`, moved here.
- `withEditor(bundle, check, opts?: { delay?: boolean; recipe?: 'default' | 'collected' | 'pies' | 'ranged' })`. It opens the demo, waits for `__ready`, records page errors, console errors and failed requests, and expects none.
- `exerciseIndexedRelayout(page, { initial, next }): Promise<{ originalSourceRange; previousCanonicalRange; previousRecipeRange; savedRange; liveRange; afterUndo }>`, for the `ranged` recipe. All six are `[number, number] | undefined`.
  - In the page, it keeps references to the frozen source, the current `editor.figure` and the current `editor.recipe`, and asserts the source's x range equals `initial`.
  - It calls `Plotly.relayout(gd, { 'xaxis.range[0]': next[0], 'xaxis.range[1]': next[1] })`, which edits the range array in place, and waits for the resulting `change`.
  - It reads, in order: the kept source's `layout.xaxis.range`; the kept figure's `layout.xaxis.range`; the kept recipe's `p2.axes.x.range`; the new recipe's `p2.axes.x.range`; and `gd.layout.xaxis.range`.
  - It then calls `editor.undo()`, waits for its `render` event, and reads `gd.layout.xaxis.range` as `afterUndo`.

- [ ] **Step 1: Write the failing browser tests** (`describe.each(['plotly2', 'plotly4'])`)

```ts
it('renders the recipe; editor.figure deep-equals composeRecipe in Node at the element size', () =>
  withEditor(bundle, async page => {
    const { figure, recipe, sources, size } = await page.evaluate(() => ({ figure: __editor.figure, recipe: __editor.recipe, sources: __sources, size: [960, 640] }))
    expect(figure).toEqual(JSON.parse(JSON.stringify(composeRecipe(recipe, sources, { width: size[0], height: size[1] }))))
  }))
it('records an edit, undoes and redoes it, and emits change events', () => withEditor(bundle, async page => { /* apply(setPanelTitle) → change cause; undo restores; redo reapplies */ }))
it('ignores an old completion and a late event after document replacement', () =>
  withEditor(bundle, async page => {
    const actual = await page.evaluate(async () => {
      const { started, release, oldRelayout } = __armNextRender()
      __editor.apply((r: any) => __api.setPanelTitle(r, 'p2', 'Old'))
      await started
      const confirmed = __nextConfirmedRenderFor('c')
      __editor.setRecipe(__api.createRecipe(['c']))
      release(); await confirmed
      oldRelayout({ 'xaxis.title.text': 'Stale edit' })
      return __currentViewSnapshot() // recipe, canonical names/axis owner, live gd.data names/title, history
    })
    expect(actual.sourceKeys).toEqual(['c'])
    expect(actual.canonicalNames).toEqual(['L1','L2']); expect(actual.liveNames).toEqual(['L1','L2'])
    expect(actual.xOwnerSource).toBe('c'); expect(actual.liveTitle).not.toBe('Stale edit')
    expect(actual.savedAxisTitle).toBeUndefined(); expect(actual.canUndo).toBe(false)
  }, { delay: true }))
it('owns the axis range during real Plotly edits', () => withEditor(bundle, async page => {
  const result = await exerciseIndexedRelayout(page, { initial: [0,10], next: [2,7] })
  expect(result.originalSourceRange).toEqual([0,10]); expect(result.previousCanonicalRange).toEqual([0,10])
  expect(result.previousRecipeRange).toBeUndefined(); expect(result.savedRange).toEqual([2,7])
  expect(result.liveRange).toEqual([2,7]); expect(result.afterUndo).toEqual([0,10])
}, { recipe: 'ranged' }))
it('destroy purges the plot and removes overlays and listeners', () => withEditor(bundle, async page => { /* children gone; apply after destroy throws EditorError 'destroyed' */ }))
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npm run test:render -- test-render/editor.test.ts`
Expected: FAIL, because `dist/editor.js` does not exist.

- [ ] **Step 3: Implement the shell**

**Rendering**
- Every change runs `composeRecipe`, using the host `composeOptions` plus the element's pixel size unless the recipe sets one.
- Render a disposable copy of the candidate. Publish `editor.figure`, owner maps, listeners and active link ids together when the latest generation succeeds.
- `plotlyConfig` is merged with the editor's `edits`: `annotationPosition: true`, `annotationText: true` and `axisTitleText: axisTitlePlaceholders`.

**Events**
- Plotly events are taken from `gd.on('plotly_relayout' | 'plotly_restyle' | 'plotly_update')`.
- A listener captures its view generation. Ignore events while transitioning, after disposal, or when its generation differs from `renderer.current`, including callbacks delivered after a replacement has finished.
- Each event's `apply` goes through `History.push` (with its `coalesceKey`); `revert` re-renders.

**History, sources and resizing**
- `setRecipe` resets the history, the selection and `document` (a new random id).
- `setSources` re-renders without history. It bumps `selectionEpoch` when a panel's source or revision changed.
- A `ResizeObserver` on `element` re-renders.

**Errors**
- If the latest `react` rejects, emit a `render-failed` warning and discard the incomplete drawing and its owner map. Commands need a confirmed drawing, and export reports `render-failed` until a subsequent render succeeds. The canonical `editor.figure` continues to describe the current recipe.

- [ ] **Step 4: Run them to make sure they pass**

Run: `npm run test:render`
Expected: PASS on both bundles, with the 14 v0.1 render tests still passing.

- [ ] **Step 5: Commit**

```bash
git add src/editor tsup.config.ts package.json examples/editor test-render
git commit -m "feat(editor): createEditor renders recipes with a serialized render queue"
```

### Task 14: Cards — overlay, selection, drag-to-swap, keyboard

**Files:**
- Create: `src/editor/overlay.ts`
- Modify: `src/editor/editor.ts`, `examples/editor/index.html` (no toolbar yet), `test-render/serve.ts` (the card helpers below)
- Test: `test-render/editor-cards.test.ts`

**Interfaces:**
- Consumes: `plotArea` (Task 13); `meta.compose.slots`, `panels`, `annotations` (Task 1); `swapNodes` (Task 3).
- Produces:
  - `editor.select(ids: string[], opts?: { add?: boolean }): void`, which emits `selection`;
  - `createOverlay(root: HTMLElement, handlers: { swap(a: string, b: string): void; select(id: string, add: boolean): void; add(into: string, at: number): void }): { update(view: OverlayView): void; destroy(): void }`;
  - `OverlayView = { area: { l; t; w; h }; slots: SlotMeta[]; labels: Record<string, string>; selection: string[]; emptyRoot?: string }`.
- **DOM contract** (tests select by these):
  - `.jsp-card[data-slot-id]` for real nodes; add-only targets with no node id use their `{into, at}` address;
  - `.jsp-handle`, a `<button>` with an `aria-label`;
  - `.jsp-selected` on selected cards;
  - `.jsp-reference` on the first selected card;
  - `.jsp-drop-target` on the card under the pointer while dragging;
  - `.jsp-preview` for the drag preview;
  - `.jsp-add`, a `<button>` on blank slots and on an empty root, carrying its address as `data-into` and `data-at`.

- [ ] **Step 1: Write the failing browser tests**

```ts
it('keeps cards on their plots after a resize and a legend-widened margin', () => withEditor(bundle, async page => {
  const check = () => page.evaluate(() => [...document.querySelectorAll('.jsp-card[data-slot-id^="p"]')].map(card => {
    const gd = document.querySelector('.jsp-plot') as any, id = card.getAttribute('data-slot-id')!
    const panel = gd.layout.meta.compose.panels.find((p: any) => p.id === id), xa = gd._fullLayout[`xaxis${panel.axes.x[0].slice(1)}`]
    const r = card.getBoundingClientRect(), g = gd.getBoundingClientRect()
    return Math.abs(r.left - g.left - xa._offset) + Math.abs(r.width - xa._length)
  }))
  for (const d of await check()) expect(d).toBeLessThan(1)
  await page.evaluate(() => { (document.getElementById('editor') as HTMLElement).style.width = '700px' })
  await page.waitForFunction(() => (window as any).__lastRender?.width === 700)
  for (const d of await check()) expect(d).toBeLessThan(1)
}))
it('selects with a click, adds with shift, and marks the first as reference', () => withEditor(bundle, async page => { /* selection event ids ['p3'], then ['p3','p2']; .jsp-reference on p3 */ }))
it('swaps B onto A with a drag: tags stay by position, colours and settings do not change, nothing renders mid-drag', () =>
  withEditor(bundle, async page => {
    const before = await page.evaluate(() => ({ colors: __renderedTraceColorsByUid(), calls: __reactCalls }))
    await dragHandle(page, 'p3', 'p2', { steps: 12, assertBetweenSteps: async () => expect(await page.evaluate(() => __reactCalls)).toBe(before.calls) })
    const after = await page.evaluate(() => ({ colors: __renderedTraceColorsByUid(), calls: __reactCalls, tagOn: __tagOwner('A') }))
    expect(Object.keys(before.colors).length).toBeGreaterThanOrEqual(2)
    expect(new Set(Object.values(before.colors)).size).toBeGreaterThanOrEqual(2)
    expect(after.colors).toEqual(before.colors); expect(after.calls).toBe(before.calls + 1); expect(after.tagOn).toBe('p3')
  }))
it('cancels a drag with Escape', () => withEditor(bundle, async page => { /* recipe unchanged, no extra react call */ }))
it('selects with Enter and swaps with Alt+Arrow from the keyboard', () => withEditor(bundle, async page => { /* focus p2 handle, Enter → selected; Alt+ArrowRight → p2 and p3 swap */ }))
it('zooms when dragging inside a plotting area and never moves a card', () => withEditor(bundle, async page => { /* drag inside p2 plot area → recipe p2.axes.x.range set; slots unchanged */ }))
it.each(['empty-root','vacant-B','empty-nested-group'])('adds at the displayed destination: %s', which =>
  withEditor(bundle, async page => {
    const { into, at, panelIdsBefore } = await showVacancyFixture(page, which)
    // The fixture registers a host listener that passes the event payload directly to addPanel.
    await activateAddButton(page, which, which === 'empty-nested-group' ? 'keyboard' : 'pointer')
    expect(await readLastAddEvent(page)).toEqual({ into, at })
    expect(await readChildSource(page, into, at)).toBe('new')
    expect(await existingPanelIds(page)).toEqual(expect.arrayContaining(panelIdsBefore))
  }))
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npm run test:render -- test-render/editor-cards.test.ts`
Expected: FAIL: there are no `.jsp-card` elements.

**Browser helpers** (add to `test-render/serve.ts`, except the page hook):
- **`__renderedTraceColorsByUid()`** (demo page hook): reads resolved `_fullData` or SVG swatches, keyed by occurrence UID. Exercise two automatically coloured scatter series and require concrete, distinct colours before the swap. Configure this fixture so reading absent source colours would fail.
- **`dragHandle(page, from: string, to: string, opts?: { steps?: number; assertBetweenSteps?: () => Promise<void> })`:** presses the mouse on `from`'s `.jsp-handle` and makes `steps` (default 8) real pointer moves to the centre of `to`'s card. It awaits `assertBetweenSteps` after each move, then releases.
- **`showVacancyFixture(page, which): Promise<{ into: string; at: number; panelIdsBefore: string[] }>`:**
  - It loads one recipe with `editor.setRecipe` and adds a source `new` (a copy of A) with `setSources`.
  - It registers `editor.on('add', e => { window.__lastAdd = e; editor.apply(r => addPanel(r, 'new', e).recipe) })` and waits for the render.
  - The fixtures:

    | `which` | recipe | returns |
    |---|---|---|
    | `empty-root` | `createRecipe([])` | `{ into: 'g1', at: 0 }`, `[]` |
    | `vacant-B` | `createRecipe(['a'], { design: 'AB' })` | `{ into: 'g1', at: 1 }`, `['p2']` |
    | `empty-nested-group` | `parseRecipe` of root `g1` holding panel `p2` (source `a`) and an empty flowing composition `g3`, `nextId: 4` | `{ into: 'g3', at: 0 }`, `['p2']` |
- **`activateAddButton(page, which, via: 'pointer' | 'keyboard')`:** finds the `.jsp-add` whose `data-into`/`data-at` equal the fixture's address. It clicks it, or focuses it and presses Enter.
- **`readLastAddEvent(page)`** returns `window.__lastAdd`.
- **`readChildSource(page, into, at)`** returns the `source` of child `at` of composition `into` in `editor.recipe`.
- **`existingPanelIds(page)`** lists the recipe's panel ids in tree order.

- [ ] **Step 3: Implement the overlay**

**Layout**
- A card box is `left = l + x0·w`, `top = t + (1 − y1)·h`, `width = (x1 − x0)·w`, `height = (y1 − y0)·h`, relative to the overlay.
- The overlay root has `pointer-events: none`. Handles and add buttons have `pointer-events: auto`.
- The handle sits at the card's top-right, outside the plotting area. It shows on `:hover`, `.jsp-selected` and `:focus-visible`.

**Labels**
- A panel handle's label is `` `Panel ${tag || id}${title ? ', ' + title : ''}: select or move` ``.
- Every add button emits its slot’s `addTarget`; a slotless empty root emits `{into: rootId, at: 0}`. The label is `Add a plot here`. Add-only vacancies have no swap handle. The nested fixture sets `into` to the child group; the `AB` fixture asks for B at index 1.

**Pointer**
- Movement under 4 px is a click: it selects, and Shift, Ctrl or Cmd toggles.
- A drag shows `.jsp-preview` following the pointer and marks the card under it with `.jsp-drop-target`.
- Dropping swaps. Esc cancels.

**Keyboard**
- Enter or Space toggles the selection.
- Alt+Arrow swaps with the nearest card centre in that direction.

**Refresh**
- `update` runs after each `render` and on resize.
- The demo page sets `window.__lastRender` to `{ width }` on every `render` event.

- [ ] **Step 4: Run them to make sure they pass**

Run: `npm run test:render`
Expected: PASS on both bundles.

- [ ] **Step 5: Commit**

```bash
git add src/editor/overlay.ts src/editor/editor.ts examples/editor test-render/editor-cards.test.ts test-render/serve.ts
git commit -m "feat(editor): plot cards with selection, drag-to-swap and keyboard moves"
```

> **Milestone M3 gate. For the controller only; an implementer stops here and reports.** Tasks 11–14 are done. Run the gate in Milestones before Task 15.

### Task 15: Text — notes, axis labels, titles

**Files:**
- Modify: `src/editor/editor.ts`, `src/editor/overlay.ts` (add-text mode), `examples/editor/index.html` (an **Add text** button)
- Modify: `test-render/serve.ts`. Add `clickText(page, text, opts?: { panel?: string; side?: 'left' | 'right' })`, which clicks the centre of the first SVG text whose content is `text`. When `panel` is given, it picks the match nearest that panel's card (and `side`).
- Test: `test-render/editor-text.test.ts`

**Interfaces:**
- Consumes: `addNote`, `mapEvent` (Tasks 5 and 12); `plotArea` (Task 13).
- Produces: `editor.startText(): void` and `editor.cancelText(): void`. The overlay gains a `.jsp-text-mode` class on its root while waiting for the click.

- [ ] **Step 1: Write the failing browser tests**

```ts
it("labels B's secondary axis by clicking its placeholder; the source stays unchanged", () => withEditor(bundle, async page => {
  await clickText(page, 'Click to enter Y axis title', { panel: 'p3', side: 'right' }); await page.keyboard.type('Dose (mg)'); await page.keyboard.press('Enter')
  expect(await page.evaluate(() => __api.findPanel(__editor.recipe, 'p3').axes.y2.title)).toBe('Dose (mg)')
  expect(await page.evaluate(() => JSON.stringify(__sources.b) === JSON.stringify(__pristine.b))).toBe(true)
}))
it('adds a panel note inside a plot and a page note elsewhere, edits one and removes one by clearing it', () => withEditor(bundle, async page => { /* startText + click inside p3 → p3.notes n…; startText + click in the right margin → pageNotes; click note, type; clear → removed */ }))
it('moves a panel note with its panel across a swap; the page note stays and A keeps its title', () => withEditor(bundle, async page => {
  // Drag the panel note to a known spot. Swap B and C. The note's paper position equals
  // B's new rect at the same local position (±1e-9). The page note's paper x, y are unchanged.
  // The annotations still contain 'Treatment response'.
}))
it('snaps a dragged panel title back and reverts an edited tag with a warning', () => withEditor(bundle, async page => { /* recipe unchanged; warning code 'tags-follow-order' */ }))
it('shows no duplicate title or subtitle placeholders and lets every figure text be clicked to edit', () => withEditor(bundle, async page => {
  // With annotation { title: 'Fig', subtitle: 'Sub', caption: 'Cap' }:
  // - no text matches /Click to enter Plot (title|subtitle)/;
  // - clicking and editing each of Fig, Sub and Cap updates recipe.annotation.
}))
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npm run test:render -- test-render/editor-text.test.ts`
Expected: FAIL: `startText` is not a function, and title edits are not recorded.

- [ ] **Step 3: Implement**

**Add-text mode**
- In add-text mode the overlay root takes pointer events with a crosshair cursor, and the next click converts pixels to paper: `x = (px − l)/w`, `y = 1 − (py − t)/h`.
- A click inside a panel's plot rect makes a panel note at local `((x − x0)/(x1 − x0), (y − y0)/(y1 − y0))`. Anywhere else makes a page note at `(x, y)`.
- Esc and `cancelText` leave the mode.

**Plotly `edits` flags**
- Choose the flags that meet the last test: figure title, subtitle and caption are editable, with no duplicate placeholders.
- Record the choice as a ledger ruling.

- [ ] **Step 4: Run them to make sure they pass**

Run: `npm run test:render`
Expected: PASS on both bundles.

- [ ] **Step 5: Commit**

```bash
git add src/editor examples/editor test-render/editor-text.test.ts test-render/serve.ts
git commit -m "feat(editor): click-to-add notes, axis labels and figure text editing"
```

### Task 16: Commands

**Files:**
- Create: `src/editor/commands.ts`
- Modify: `src/editor/editor.ts`, `examples/editor/index.html` (buttons: Match appearance, Equal widths, Make uniform, Copy x range, Link x, Unlink x)
- Test: `test-render/editor-commands.test.ts`

**Interfaces:**
- Consumes:
  - `matchAppearance`, `equalSizes`, `copyRange`, `linkAxes`, `unlinkAxes`, `checkAxisCompatibility`, `discoverAxes`, `resolveSource` (Phase A);
  - `liveAxisFacts`, `liveRange` (Task 13).
- Produces: the `Editor` methods `matchAppearance(parts?)`, `equalSizes(dimension)`, `makeUniform()`, `copyRange(letter)`, `linkAxes(letter)`, `unlinkAxes(letter)`. Each returns a `CommandResult`.

**Failure codes**
- `need-selection`: fewer than two panels are selected (one for `unlinkAxes`).
- `type-differs` or `categories-differ`: from the compatibility check.
- `missing-axis`.
- A caught `RecipeError`'s own code.

- [ ] **Step 1: Write the failing browser tests**

```ts
it("matches C's appearance to A without touching C's series colours", () => withEditor(bundle, async page => { /* setAxisStyle A gridcolor; select A then C; matchAppearance → C axes gridcolor equal; C trace colours unchanged */ }))
it('evens widths after setTrackSizes([2,1,1])', () => withEditor(bundle, async page => { /* card widths equal within 1 px */ }))
it('copies a numeric x range, and refuses category axes with different categories without changing anything', () =>
  withEditor(bundle, async page => {
    // Compatible: A then C → ok; C's x range equals A's live range.
    // A then B (category vs linear) → { ok: false, code: 'type-differs' }; recipe and canUndo unchanged.
  }))
it('links x axes so zooming one moves the other, and unlinks them', () => withEditor(bundle, async page => { /* real drag-zoom on A; C range follows; unlink; zoom A; C stays */ }))
it('suspends a three-axis link when a refreshed source becomes incompatible, and restores it', () => withEditor(bundle, async page => { /* setSources with new revision and axisFacts → warning link-skipped, no matches; compatible revision → matches back */ }))
it('runs Make uniform as one undoable step', () => withEditor(bundle, async page => { /* one undo restores both style and sizes */ }))
it("prefixes a titles-differ warning with the panel and axis", () => withEditor(bundle, async page => { /* warnings[0].message starts with "Panel C's x axis: " */ }))
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npm run test:render -- test-render/editor-commands.test.ts`
Expected: FAIL: the commands are not functions.

- [ ] **Step 3: Implement**
- **Axes and reference:** each command uses each selected panel's first source axis of the letter (`discoverAxes`) and its output key through `axisMap`. The reference is the first selected panel.
- **Facts and revisions:** facts come from `liveAxisFacts`. Link revisions come from `resolveSource`.
- **All or nothing:** check every target before changing anything.
- **Make uniform:** compute `equalSizes(matchAppearance(r))` in one `apply`. Any `RecipeError` returns `ok: false`, and nothing changes.

- [ ] **Step 4: Run them to make sure they pass**

Run: `npm run test:render`
Expected: PASS on both bundles.

- [ ] **Step 5: Commit**

```bash
git add src/editor/commands.ts src/editor/editor.ts examples/editor test-render/editor-commands.test.ts
git commit -m "feat(editor): match appearance, equal sizes, copy range and link axes commands"
```

### Task 17: View state, legend clicks, export, save and the acceptance flow

**Files:**
- Modify: `src/editor/editor.ts`, `examples/editor/index.html` (buttons: Undo, Redo, Save, Reopen, Export SVG)
- Test: `test-render/editor-acceptance.test.ts`

**Interfaces:**
- Consumes: `exportCopy`, `renderCopy` (Task 11); `mapEvent` (Task 12).
- Produces: `editor.exportImage(opts: { format: 'png' | 'svg' | 'jpeg' | 'webp'; scale?: number }): Promise<string>`.
  - It waits for the pending render.
  - It rejects with `EditorError('empty-figure')` when there are no panels.
  - Otherwise it calls `plotly.toImage(exportCopy(editor.figure), { format, width, height, scale })` at the figure's size.

- [ ] **Step 1: Write the failing browser tests**

```ts
it('runs the acceptance flow of spec §11, steps 1–10, with real input', () => withEditor(bundle, async page => {
  // 1.  Drag B onto A.
  // 2.  Type 'Dose (mg)' into B's y2 placeholder.
  // 3.  Add a panel note on B and a page note.
  // 4.  Swap B with C.
  // 5.  Undo, then redo.
  // 6.  Hide L2 with a legend click, switch to pan, edit a note.
  //     → L2 stays hidden and dragmode stays 'pan'.
  // 7.  Save, destroy, reopen at 960×640.
  //     → editor.figure deep-equals the pre-save figure and Node composeRecipe.
  // 8.  exportImage svg.
  //     → 960×640, has both notes and 'Dose (mg)', no 'L2' trace path,
  //       no 'Click to enter', no 'jsp-' markup.
  // 9.  The commands, as in Task 16.
  // 10. Drag inside A zooms and moves no card.
}))
it('hides two collected identical bars with one click, keeps it through save and reopen, and undoes the whole gesture', () => withEditor(bundle, async page => { /* one legend entry throughout; one click reveals both */ }, { recipe: 'collected' }))
it('keeps a shared pie label hidden through reopen and SVG, and undoes a grouped shape and trace toggle together', () => withEditor(bundle, async page => {
  // Click the 'Control' legend entry.
  //   → recipe.sliceVisibility { Control: false };
  //   → after save and reopen, layout.hiddenlabels is ['Control'];
  //   → the exported SVG has no 'Control' slice text.
  // Click the grouped shape-and-trace entry.
  //   → both are 'legendonly' in editor.figure;
  //   → one undo restores both, and canUndo shows a single entry was used.
}, { recipe: 'pies' }))
it('exports canonical styling while a point selection is active, and leaves sources, recipe and figure untouched', () => withEditor(bundle, async page => {
  // Box-select points on A, then export.
  // → the SVG's marker opacity is the canonical value;
  // → JSON snapshots of sources, recipe and editor.figure are identical before and after.
}))
it('keeps a selection and zoom with their panel through a swap, and never hands them to another panel', () => withEditor(bundle, async page => {
  // Select a point and zoom on A, then swap.
  // → A's selectedpoints and range survive.
  // Remove A, so B takes over A's old output axis id.
  // → B has no selectedpoints and keeps its own range.
}))
it('keeps a saved zoom through a refresh with the same categories and skips it, with a warning, when they change', () => withEditor(bundle, async page => { /* setSources revision r2 with axisFacts equal → range kept; different → warning stale-override, recipe still holds the range */ }))
it('reports empty-figure when exporting an editor with no panels, while saving still works', () => withEditor(bundle, async page => {
  // setRecipe(createRecipe([]))
  //   → exportImage({ format: 'svg' }) rejects with code 'empty-figure';
  //   → JSON.parse(JSON.stringify(editor.recipe)) passes parseRecipe.
}))
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npm run test:render -- test-render/editor-acceptance.test.ts`
Expected: FAIL: `exportImage` is not a function, and a legend click is not recorded.

- [ ] **Step 3: Implement**

**Wiring**
- Wire `plotly_restyle` and `plotly_update` legend events through `mapEvent`. A single gesture becomes one `apply`.
- When `setSources` or a remove/replace changes owners, bump `selectionEpoch` (the renderer's `selectionrevision`), as Task 13 does.

**Export**
- Implement `exportImage` as specified above.
- **Fix in place:** if the selection export test shows Plotly copying transient selection styling into the canonical figure, fix it in `renderCopy`/`exportCopy`, and record a ledger ruling.

- [ ] **Step 4: Run them to make sure they pass**

Run: `npm run test:render`
Expected: PASS on both bundles.

- [ ] **Step 5: Commit**

```bash
git add src/editor examples/editor test-render/editor-acceptance.test.ts
git commit -m "feat(editor): saved legend visibility, view state, export and the acceptance flow"
```

### Task 18: Performance report, editor docs and release checks

**Files:**
- Create: `test-render/editor-perf.test.ts`
- Modify: `README.md`

**Interfaces:**
- Consumes: the whole editor.

- [ ] **Step 1: Write the perf test**

On both bundles, open the editor with nine sources of 100k `scattergl` points. Then:
- drag-swap two cards;
- measure the time from `pointerup` to the next `render` event;
- `console.log` it as `drop-to-afterplot <bundle> <ms>`;
- assert only that it is a finite number;
- assert `__reactCalls` rose by exactly 1 across the drag.

- [ ] **Step 2: Run it**

Run: `npm run test:render -- test-render/editor-perf.test.ts`
Expected: PASS. Two timing lines are printed; put them in the final report.

- [ ] **Step 3: Document the editor in `README.md`**

The **Editor** section covers:
- the `createEditor` options;
- the events;
- the commands and what each never changes;
- text ownership;
- save, reopen and export;
- that Plotly is passed in;
- a short React wrapper example as prose plus about 10 lines of code;
- "compatible with plotly.js 2.x–4.x".

- [ ] **Step 4: Run the release checks**

Run: `npm test && npm run typecheck && npm run test:render && npm pack --dry-run`
Expected:
- Everything passes.
- The pack lists `dist/editor.js`, `dist/editor.cjs`, `dist/editor.d.ts` and `dist/editor.d.cts`.
- No `src/` file outside `src/editor/plotly-facts.ts` contains `_fullLayout`. Check with `grep -rn "_fullLayout" src`.

- [ ] **Step 5: Commit**

```bash
git add test-render/editor-perf.test.ts README.md
git commit -m "docs: document the editor; report drop-to-render timings"
```

> **Milestone M4 gate. For the controller only; an implementer stops here and reports.** Tasks 15–18 are done. Run the gate in Milestones before Task 19.

---

## Phase C — Headed end-to-end suite and the R head-to-head

### Task 19: Headed harness, feature registry and every v0.1 composition feature

**Files:**
- Create: `vitest.e2e.config.ts`, `e2e/harness.ts`, `e2e/features.ts`, `e2e/01-compose.e2e.ts`, `e2e/99-coverage.e2e.ts`
- Modify:
  - `package.json`: add the script `"e2e": "tsup && vitest run --config vitest.e2e.config.ts"`;
  - `tsconfig.json`: include `e2e` and `bench`;
  - `.gitignore`: add `e2e/artifacts/` and `bench/out/`;
  - `examples/browser/index.html`: also set `window.__api` to the whole core module.

**Interfaces:**
- Consumes: `test-render/serve.ts` (Task 13).
- Produces (in `vitest.e2e.config.ts`):
  - `include: ['e2e/**/*.e2e.ts']`, `fileParallelism: false`;
  - a sequencer that runs files in name order;
  - `testTimeout: 600_000` and a once-per-invocation coverage reset (global setup).
- Produces (in `e2e/features.ts`): `FEATURES: ReadonlyArray<{ id: string; area: 'compose' | 'editor' | 'benchmark'; title: string }>` with exactly these ids:
  - **compose:** `compose-grid-defaults`, `compose-nrow-ncol-byrow`, `compose-widths-heights`, `compose-design-areas`, `compose-nesting`, `compose-spacers`, `compose-gaps`, `compose-tags`, `compose-figure-text`, `compose-panel-titles`, `compose-legend-collect`, `compose-legend-keep`, `compose-secondary-axis`, `compose-domain-traces`, `compose-brackets`, `compose-paper-annotations`, `compose-empty-panel`, `compose-refusals`, `compose-export`
  - **editor:** `editor-select`, `editor-swap-drag`, `editor-swap-keyboard`, `editor-add-action`, `editor-add-remove-replace`, `editor-cards-follow-resize`, `editor-zoom-inside-plot`, `editor-axis-title`, `editor-panel-note`, `editor-page-note`, `editor-note-follows-panel`, `editor-note-clear-removes`, `editor-panel-title-edit`, `editor-figure-text-edit`, `editor-layout-text-snaps-back`, `editor-tag-reverts`, `editor-match-appearance`, `editor-equal-sizes`, `editor-make-uniform`, `editor-copy-range`, `editor-copy-range-refused`, `editor-link-axes`, `editor-link-suspended`, `editor-legend-collected`, `editor-legend-slices`, `editor-legend-shape-trace`, `editor-undo-redo`, `editor-save-reopen`, `editor-export`, `editor-export-empty`, `editor-source-refresh`, `editor-missing-source`, `editor-view-state`, `editor-selection-isolation`
  - **benchmark:** `benchmark-parity`, `benchmark-performance`, `benchmark-report`
- Produces (in `e2e/harness.ts`):
  - `launch(): Promise<Browser>`: headed unless `E2E_HEADLESS === '1'`.
  - `feature(id: string, bundle: 'plotly2' | 'plotly4', page: 'compose' | 'editor', run: (page: Page) => Promise<void>, opts?: { recipe?: 'default' | 'collected' | 'pies'; delay?: boolean }): Promise<void>`. It:
    - throws for an id not in `FEATURES`;
    - opens a fresh context, recording video to `e2e/artifacts/<bundle>/<id>/`;
    - loads `examples/browser/index.html` or `examples/editor/index.html`;
    - runs the check;
    - saves `final.png`;
    - expects no page errors;
    - records `{ id, bundle }` only after success. Vitest global setup creates an empty coverage ledger once per invocation; the final coverage test reads only that run. Seed an older successful ledger, omit one walkthrough, and verify coverage fails.

- [ ] **Step 1: Write the coverage test and the compose walkthroughs**

```ts
// e2e/99-coverage.e2e.ts — runs last
it('has a passing walkthrough for every registered feature on both Plotly versions', async () => {
  const covered = JSON.parse(await readFile('e2e/artifacts/covered.json', 'utf8')) as Array<{ id: string; bundle: string }>
  for (const { id, area } of FEATURES) {
    const bundles = area === 'benchmark' ? ['plotly2'] : ['plotly2', 'plotly4']
    for (const bundle of bundles) expect(covered, `${id} on ${bundle}`).toContainEqual({ id, bundle })
  }
})
```

`e2e/01-compose.e2e.ts` uses `describe.each(['plotly2', 'plotly4'])`, with one `it` per compose id.
- Each check builds figures in the page:
  1. compose with `window.__api`;
  2. `Plotly.react('chart', …)`;
  3. pause 400 ms when headed, so a viewer sees the result;
  4. assert from the rendered chart (`_fullLayout` offsets and lengths, DOM text and legend items).
- **Required assertions:**
  - **`compose-grid-defaults`:** for 1–9 panels, the distinct rendered columns are `1,2,3,2,3,3,3,3,3`.
  - **`compose-nrow-ncol-byrow`:** four panels with `nrow: 3` allocate three row tracks and two columns. Default row-major placement occupies rows 1 and 2. With `byrow: false` panel 2 is below panel 1 and all three row tracks are occupied. Check occupied axis positions independently from allocated track counts.
  - **`compose-widths-heights`:** `widths: [1, 2]` makes column 2 twice column 1's pixel width, ±1 px.
  - **`compose-design-areas`:**
    - `'AB\nCC'` gives panel 3 the full width;
    - `'A#\nBB'` leaves the top-right cell empty;
    - `area()` overlaps render both panels.
  - **`compose-nesting`:** `row(column(a, b), c)` stacks a over b, beside a full-height c.
  - **`compose-spacers`:** a spacer cell has no axes.
  - **`compose-gaps`:** `gap: { x: 0.2 }` measures 0.2 × the plot width between columns, ±1 px.
  - **`compose-tags`:** levels `['A','1']`, a nested `'new'`, prefix `'Fig. '`, sep `'.'` and suffix `':'` show `Fig. A.1:`, `Fig. A.2:` and `Fig. B:`.
  - **`compose-figure-text`:** title, subtitle and caption are visible and do not overlap.
  - **`compose-panel-titles`:** a 30 px top-row title clears the subtitle.
  - **`compose-legend-collect`:** two identical entries show one legend item. Clicking it hides both traces.
  - **`compose-legend-keep`:** a `keep` child keeps its own entry.
  - **`compose-secondary-axis`:** `y2` overlays inside its cell on the right.
  - **`compose-domain-traces`:** the pie sits inside its cell.
  - **`compose-brackets`:** the bracket sits at its data coordinates, ±1 px.
  - **`compose-paper-annotations`:** a paper (0.5, 0.5) note lands at the cell centre.
  - **`compose-empty-panel`:** an empty panel shows both axes.
  - **`compose-refusals`:** a stacked next to a grouped bar throws `mode-conflict`, and a polar panel throws `unsupported-subplot`. Both are caught and shown on the page.
  - **`compose-export`:** a PNG of exactly 960 × 640, and an SVG holding every panel's marks.

- [ ] **Step 2: Run it to make sure it fails**

Run: `npm run e2e -- e2e/01-compose.e2e.ts e2e/99-coverage.e2e.ts`
Expected: FAIL. The harness does not exist; once it does, coverage fails while editor and benchmark ids are uncovered.

- [ ] **Step 3: Implement the harness, the registry and the compose checks**

- [ ] **Step 4: Run the compose walkthroughs headed**

Run: `npm run e2e -- e2e/01-compose.e2e.ts`
Expected:
- A visible Chromium window walks through all 19 compose features on both bundles.
- All pass, and `e2e/artifacts/plotly2/compose-tags/` holds a `.webm` and `final.png`.

- [ ] **Step 5: Commit**

```bash
git add vitest.e2e.config.ts e2e package.json tsconfig.json .gitignore examples/browser/index.html
git commit -m "test(e2e): headed harness, feature registry and every composition feature"
```

### Task 20: Every editor feature, headed

**Files:**
- Create: `e2e/02-editor.e2e.ts`, `test-render/checks/` (shared check functions)
- Modify: `test-render/editor-cards.test.ts`, `editor-text.test.ts`, `editor-commands.test.ts` and `editor-acceptance.test.ts`, to call the shared checks

**Interfaces:**
- Consumes: `feature` (Task 19); `withEditor`, `dragHandle`, `clickText` (Tasks 13–15).
- Produces: `test-render/checks/*.ts`. Each Task 14–17 browser check body becomes an exported `async (page: Page) => void`, named after its feature id (for example, `editorSwapDrag`).
  - The headless render tests and the headed walkthrough call the same function, so the two can never drift apart.

- [ ] **Step 1: Write the walkthroughs**

`e2e/02-editor.e2e.ts` uses `describe.each(['plotly2', 'plotly4'])`, with one `feature(id, bundle, 'editor', checks.<name>, opts)` per editor id in `FEATURES`.
- `editor-legend-collected` uses `{ recipe: 'collected' }`.
- `editor-legend-slices` and `editor-legend-shape-trace` use `{ recipe: 'pies' }`.
- `editor-selection-isolation` uses `{ delay: true }` for its late-render part.

Each check is the one already written in Tasks 14–17, with the acceptance flow split into its ten numbered steps under the matching ids.

- [ ] **Step 2: Run it to make sure it fails**

Run: `npm run e2e -- e2e/02-editor.e2e.ts`
Expected: FAIL. The `test-render/checks/` exports do not exist yet.

- [ ] **Step 3: Move the check bodies into `test-render/checks/`, unchanged, and import them in both places**

- [ ] **Step 4: Run both the headless and the headed versions**

Run: `npm run test:render && npm run e2e -- e2e/02-editor.e2e.ts`
Expected:
- Both pass on both bundles.
- The headed run visibly drags cards, types axis titles and notes, clicks legend entries and runs each command.

- [ ] **Step 5: Commit**

```bash
git add e2e/02-editor.e2e.ts test-render
git commit -m "test(e2e): headed walkthrough of every editor feature, sharing checks with render tests"
```

> **Milestone M5 gate. For the controller only; an implementer stops here and reports.** Tasks 19–20 are done. Run the gate in Milestones before Task 21.

### Task 21: R parity — the 41 cases

**Files:**
- Create: `bench/cases.ts`, `bench/plots.ts`, `bench/compare.ts`
- Create: `bench/r/common.R`, `bench/r/parity.R`
- Create: `e2e/03-parity.e2e.ts`
- Test: `test/bench/compare.test.ts`

**Interfaces:**
- Consumes: the core API (Phase A) and `feature` (Task 19).
- Produces (in `bench/compare.ts`, pure):
  - `type Rect = { x0: number; y0: number; x1: number; y1: number }` in pixels, y down;
  - `interface Layout { panels: Rect[]; titles: Array<{ text: string; x: number; y: number }>; legends: number; observations: Record<string, string | number | boolean> }`. Both render adapters emit the same named observations, from the vocabulary below, with panels numbered in reading order.
  - `type Verdict = 'match' | 'partial' | 'differs' | 'unsupported'` and `type Expected = Exclude<Verdict, 'differs'>`. No case may be declared to differ;
  - `compareLayouts(r: Layout, js: Layout, required: readonly string[]): { verdict: Exclude<Verdict, 'unsupported'>; notes: string[] }`.
    - Task 21's geometry-only unit fixtures pass `[]`. Each registered benchmark case declares the observations that demonstrate its feature.
    - A required key may start `p*.`, meaning that key on every panel `p1…pn` of the R layout.
    - Structure is checked first. A `differs` verdict returns before any observation is read, so a panel-count mismatch reports `differs` instead of a missing key.
    - Otherwise, a required key missing on either side throws an `Error` naming the key and the side, because a missing measurement fails the run.
  - `interface ParityRow { id: string; group: 'arithmetic' | 'collect' | 'layout'; mirrors: string; required: readonly string[]; expected: Expected; verdict: Verdict; notes: string[]; reason?: string }`;
  - `checkExpectations(rows: readonly ParityRow[]): string[]` returns one message per row whose `verdict` is not its `expected`, in row order: `` `${id}: expected ${expected}, measured ${verdict}` ``, plus `` ` (${notes.join('; ')})` `` when there are notes. An empty list passes.
- **Observation vocabulary.** These keys are the only ones, with `k` the panel's reading-order position from 1. A facet counts as a panel, so p4 contributes three.

  | key | value | R: forced grob tree at 960 × 640 | JS: the rendered page |
  |---|---|---|---|
  | `p<k>.grid` | `'on'` or `'off'` | `on` when panel k's subtree draws a `panel.grid.major…` polyline; a `zeroGrob` there means `off` | `on` when panel k's subplot group `g.subplot.<xy>` has a `path.xgrid` or `path.ygrid` in its `.gridlayer` |
  | `p<k>.xTicks`, `p<k>.yTicks` | boolean | the `axis-b` (or `axis-l`) cell associated with panel k (rule below) is at least 1 px tall (or wide) and holds at least one non-empty `GRID.text` | `.xaxislayer-above .xtick text` (or `.yaxislayer-above .ytick text`) in panel k's subplot group has non-empty text |
  | `p<k>.xTitle`, `p<k>.yTitle` | string, `''` when absent | the text of the associated `xlab-b` (or `ylab-l`) cell | the text of `g.g-<axis>title` for panel k's own x (or y) axis, for example `g-x2title` |
  | `guides.colorbars` | count | `bar.<t>-<r>-<b>-<l>` cells inside guide-box cells; each colour-bar guide has exactly one | `g.colorbar` groups in `.infolayer` |

  - **Reading the R tree.** After `print()` and `grid.force()`, `grid.ls(viewports = TRUE, grobs = TRUE, print = FALSE, fullNames = FALSE)` lists every grob with its viewport path and grob path.
    - Each gtable cell is drawn in a viewport named `<cell>.<t>-<r>-<b>-<l>`: top row, right column, bottom row, left column. Cells under the same parent viewport path belong to one table.
    - Nested compositions become nested tables named `patchwork-table-…`, and a faceted plot's panels sit in a nested table of their own.
    - Text comes from `grid.get(gPath(…))$label` on the `GRID.text` grobs under a cell.
    - Rectangles come from `downViewport` to the viewport, then `deviceLoc` of its corners, at 96 px per inch, with y flipped.
  - **Panels:**
    - In R, a panel is a viewport that draws a `panel.background..rect`. Its cell is the viewport directly above that one.
    - In JS, a panel is a `_fullLayout._plots` subplot that does not overlay another. Its rectangle comes from its axes' `_offset` and `_length`.
  - **Associating axis cells with panels in R.**
    - A panel's `axis-b` and `xlab-b` are the cells in its table that meet three conditions:
      - their column span contains the panel's;
      - they start below the panel;
      - they start above the next panel below whose columns overlap its own.
    - Its `axis-l` and `ylab-l` follow the same rule to the left.
    - Collected axes have no cell at all. A collected axis title is one cell spanning every panel it labels, so it counts for each panel whose edge faces it. "Same span" or "nearest cell" rules fail on both.
    - **Limit:** facet panels sit in their own nested table, which this rule does not reach. Axis and title keys are only required in the three axis-collection cases, which have no facets.
  - **Legend containers (`Layout.legends`):**
    - In R, every plot has a guide-box cell on each side even with no legend, so count only the guide-box cells that contain a guide table (`guides.<t>-<r>-<b>-<l>`). One box counts once, however many guides it holds.
    - In JS, count rendered `g.legend` groups plus `g.colorbar` groups.
  - **Titles:**
    - In R, the text of the outermost `title` or `title-<i>` cells outside guide boxes. A faceted plot's title cell wraps an inner title table, which must not be counted again.
    - In JS, the panel title annotations.
  - **No discrete-entry key yet.** None of the 21 buildable cases draws a discrete legend. Add a key for discrete entries together with the first case that needs one.
- **Comparison rules** (spec §11):
  - **Reading order:** sort panels by centre into row bands and column bands, with tolerance 5% of the figure height or width.
  - **`differs`:**
    - the panel count differs;
    - the (row band, column band) sequences differ;
    - or the plot-title texts in reading order differ.
  - **`partial`:**
    - any panel's width or height, relative to the largest panel's, differs by more than 0.15;
    - legend containers differ or a required observation differs (identify the panel, feature and values in `notes`). A deliberately omitted feature in an otherwise comparable case earns at most `partial`.
  - **`match`:** structure, geometry and every required observation agree. Missing R evidence or an unexpected measurement failure on either side fails the harness. Represent deliberate JS omissions as observed absence. A case with no meaningful JS counterpart is `unsupported` with its reason.
  - **The gate:** the run passes only when `checkExpectations` returns no messages, so every measured verdict equals its declaration. A better result than declared fails too: it usually means a measurement is wrong.
- Produces (in `bench/cases.ts`): `CASES: ReadonlyArray<Case>`, where `Case` has:
  - `id: string`;
  - `group: 'arithmetic' | 'collect' | 'layout'`;
  - `mirrors: string` (patchwork's snapshot title);
  - `r: string` (an R expression over `common.R`'s plots);
  - `js?: (plots: Plots, api: typeof import('../src/index')) => { recipe: Recipe; sources: SourceMap }`;
   - `required: readonly string[]` (observation keys from the vocabulary; `[]` means geometry and titles only);
   - `expected: Expected`. `js` is present exactly when `expected` is not `unsupported`;
   - `reason?: string`, required exactly when `expected` is not `match`. It is shown in the report.

  Changing an `expected` value needs a ledgered `Ruling:` with the measured evidence, and the new reason goes in `reason`.

  There are exactly these 41. The R expressions use `common.R`'s plots, and `bw` means the bw treatment described under `plots.ts`.

| group | id | `r` | js | `required` | `expected` (`reason`) |
|---|---|---|---|---|---|
| arithmetic | standard-addition | `p1 + p2 + p3` | wrap | `[]` | match |
| arithmetic | adding-to-patchwork | `(p1 + p2) + p3` | wrap of 3 | `[]` | match |
| arithmetic | add-patchwork-to-plot | `p1 + (p2 + p3)` | nested wrap | `[]` | match |
| arithmetic | add-grob | `p1 + grid::textGrob("test")` | — | — | unsupported (inserted grobs) |
| arithmetic | add-ggplot-elements | `p1 + p2 + theme_bw()` | wrap; bw on the last panel | `['p*.grid']` | match |
| arithmetic | nest-left | `(p1 + p2) - p3` | `wrap([wrap([p1, p2]), p3])` | `[]` | match |
| arithmetic | nest-right | `p1 - (p2 + p3)` | `wrap([p1, wrap([p2, p3])])` | `[]` | match |
| arithmetic | stack-3 | `p1 / p2 / p3` | column | `[]` | match |
| arithmetic | pack-4 | `p1 \| p2 \| p3 \| p4` | row | `[]` | match |
| arithmetic | complex | `((p1 / p2) \| p3) / p4` | nested column/row | `[]` | match |
| arithmetic | add-to-all | `pw & theme_bw()` | complex; bw on every panel | `['p*.grid']` | match |
| arithmetic | add-to-level | `pw * theme_bw()` | complex; bw on p4's three facets only | `['p*.grid']` | match |
| collect | multi-cell-collect | 8 × p1, `design = "12345\n62378"`, axes and titles collected | design | `['p*.xTicks', 'p*.yTicks', 'p*.xTitle', 'p*.yTitle']` | partial (JS draws every panel's axes; axis collection is v0.3) |
| collect | long-axis-labels | `p5l + p5l + p5l + p6`, 2 × 2, axes and titles collected | 2 × 2 grid | as above | partial (as above) |
| collect | empty-areas-collect | 6 × p1, `design = "#AB\nC#D\nEF#"`, axes and titles collected | design | as above | partial (as above) |
| collect | collect-normal | `wrap_plots(p1 + p3_bar, guides = "collect")` | collect | `['guides.colorbars']` | partial (js-patchwork draws no colour bars) |
| collect | collect-null-unit | `wrap_plots(p1 + p_guides, guides = "collect")` | collect | `['guides.colorbars']` | partial (as above) |
| collect | collect-multiple-null | `wrap_plots(p1 + p_guides + p_guides + labs(color = "another"), guides = "collect")` | collect | `['guides.colorbars']` | partial (as above) |
| layout | ncol | `p1 + p2 + p3 + p4 + plot_layout(ncol = 3)` | `ncol: 3` | `[]` | match |
| layout | nrow | `… + plot_layout(nrow = 3)` | `nrow: 3` | `[]` | match |
| layout | widths | `… + plot_layout(widths = c(1, 2))` | `widths: [1, 2]` | `[]` | match |
| layout | heights | `… + plot_layout(heights = c(1, 2))` | `heights: [1, 2]` | `[]` | match |
| layout | widths-units, heights-units | `unit(3, "cm")` | — | — | unsupported (physical units) |
| layout | far-1, far-2, far-3, far-off, far-units, far-legend | fixed-aspect cases | — | — | unsupported (fixed aspect ratios) |
| layout | inset-basic, inset-align, inset-patchwork, inset-grob, inset-changed | `inset_element(…)` | — | — | unsupported (insets) |
| layout | free-panel, free-panel-side, free-label, free-space, free-nested, free-stacked | `free(…)` | — | — | unsupported (`free()`) |

  The declared tally is 15 `match`, 6 `partial` and 20 `unsupported`.

- **Writing the `r` expressions:**
  - `pw` is `((p1 / p2) | p3) / p4`.
  - Cells written as code are the exact expressions.
  - Cells written as descriptions (the collect, fixed-aspect, inset and `free()` rows) must be written into `cases.ts` exactly as the named snapshot test builds them. The tests are `tests/testthat/test-*.R` at 6b1d88c, in the [upstream patchwork test directory](https://github.com/thomasp85/patchwork/tree/6b1d88c/tests/testthat).
- Produces (in `bench/plots.ts`): `makePlots(mtcars): Plots`, with Plotly figures for:
  - **`p1`:** points with x = mpg and y = disp, titled `Plot 1`.
  - **`p2`:** one box per gear, with x = gear (numeric 3, 4 and 5) and y = disp, titled `Plot 2`.
  - **`p3`:** points with x = hp and y = wt, coloured by mpg, with `showscale: false`, titled `Plot 3`.
  - **`p4`:** bars counting gear (x = gear), in three facets by cyl (4, 6, 8) as three domain-split x axes sharing y, titled `Plot 4`.
  - **`p5l`:** p1 with y tick labels `a long axis label signifying <v>`.
  - **`p6`:** p1 with red tick labels on both axes, titled `Interrupting plot`.
  - **`p3_bar` and `p_guides`:** p3. js-patchwork cannot draw the colour bar, so the guide-collection cases measure 0 bars on the JS side.

  **Treatments:**
  - **Baseline**, on every axis: `showgrid: false`, a white plot background, and a `#333333` frame (`showline: true`, `mirror: true`).
  - **bw:** applied with `setAxisStyle` to both axes of each treated panel, as `showgrid: true` with `gridcolor: '#ebebeb'`. A theme case must change only the treated panels.
- Produces (in `bench/r/common.R`):
  - the plots p1, p2, p4, p5l, p6, `p_f`, `p_l1`, `p_l2`, `p5` (free) and `p_guides`, exactly as patchwork's `helper-setup.R` and the named tests define them, under `theme_test()` with `panel.grid` blank;
  - **`p3_bar`**, patchwork's p3 unchanged, with its colour bar, and `p3 <- p3_bar + guides(colour = "none")`. `p_guides` is built from `p3_bar`, so only the three guide-collection cases draw colour bars (spec §11);
  - `write_mtcars(path)`.
- Produces (in `bench/r/parity.R <out-dir>`), which reads `<out-dir>/cases.json` and, for each case:
  1. evaluates `r`;
  2. draws it with `ragg::agg_png` at 960 × 640 px and 96 dpi;
  3. calls `grid::grid.force()`;
   4. records panel rectangles and titles and counts legend containers. It then fills every key in the case's `required` list, using the vocabulary's R column, with `p*.` expanded to every panel. One guide box can contain several guides.

  Write `<out-dir>/r-parity.json` with the observations and PNG per case. A missing R observation is a failed measurement.

- [ ] **Step 1: Write the failing unit tests**

```ts
// test/bench/compare.test.ts
const L = (panels: number[][], titles: string[] = [], legends = 0) => ({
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
  expect([tally('match'), tally('partial'), tally('unsupported')]).toEqual([15, 6, 20])
})
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run test/bench`
Expected: FAIL, because `bench/compare.ts` and `bench/cases.ts` do not exist.

- [ ] **Step 3: Implement `compare.ts`, `cases.ts`, `plots.ts` and the two R scripts**

**The R routes are already proven.** `docs/superpowers/plans/2026-11-23-js-patchwork-v0.2-r-probe/` (`setup.R`, `probe.R`) implements every R column of the vocabulary.
- On 2026-11-23 it read all 21 buildable cases correctly with R 4.6.0, ggplot2 4.0.3 and patchwork 1.3.2. Every R self-check below passed.
- Start `parity.R` from it, and keep its rules unless the spike shows they have stopped working.
- Run it with `Rscript docs/superpowers/plans/2026-11-23-js-patchwork-v0.2-r-probe/probe.R docs/superpowers/plans/2026-11-23-js-patchwork-v0.2-r-probe`.

**Spike check, before writing every case.** Run `Rscript bench/r/parity.R bench/out` on these four cases alone. Each one proves one route of the vocabulary:

| case | R must report |
|---|---|
| `standard-addition` | exactly 3 non-overlapping panels inside the device, titled `Plot 1`–`Plot 3` in reading order, and 0 legend containers |
| `add-ggplot-elements` | `p1.grid = 'off'` and `p2.grid = 'on'` |
| `multi-cell-collect` | `yTicks` true only on design areas 1, 2, 4, 6 and 7 (columns 1, 2 and 4), and `xTicks` true only on areas 2, 3, 6, 7 and 8 (bottom edge on row 2), as the comment in patchwork's test says. patchwork 1.3.2 draws one shared y title and one shared x title, despite that comment's mention of titles, so only ticks are checked |
| `collect-normal` | `guides.colorbars = 1` and 1 legend container |

If a route fails, for example after an R package update, rule on another one (a different viewport or grob name, never a pixel probe) and ledger it before writing the other cases.

**R self-checks.** These restate the comments and definitions in patchwork's tests, so they check the R measurements on their own, before any comparison with JS. `03-parity.e2e.ts` asserts them on every run; if one fails, suspect the R route before the expectation.
- the four spike rows above;
- `add-to-all`: `grid` is `'on'` on all six panels;
- `add-to-level`: `grid` is `'on'` on exactly p4's three facet panels;
- `long-axis-labels`: the upper-left panel has no x tick labels and the other three do; the upper-right panel has no y tick labels;
- `collect-null-unit` and `collect-multiple-null`: `guides.colorbars` is 1 and 2;
- every case without `p3_bar` or `p_guides`: 0 colour bars.

The separate upstream-guide comparison renders each measured layout that uses `p3` or `pw` again with the original R guide visible. The suite confirms the extra guide was drawn, compares the same JS result against that rendering and prints both verdicts by case. Cases unaffected by that fixture change keep their original verdict in both columns.

- [ ] **Step 4: Write and run the headed parity walkthrough**

`e2e/03-parity.e2e.ts`, `feature('benchmark-parity', 'plotly2', 'compose', …)`:
1. Run `common.R` to write `bench/out/mtcars.json`, write `bench/out/cases.json` from `CASES`, then run `parity.R`.
2. Fail with `R not found — set RSCRIPT` if R cannot start.
3. For every expressible case:
   - compose it in Node with `composeRecipe(…, { width: 960, height: 640 })`;
   - render it in the headed page and hold it for 300 ms;
   - measure subplot rectangles, title order and legend containers, and fill every `required` key from the vocabulary's JS column. For a hidden JS colour bar record zero, even when its containing panel matches.
   - save `bench/out/js/<id>.png`.
4. Assert the R self-checks. Compare each case, and write `bench/out/parity.json`: an array of `ParityRow`, with `unsupported` rows taking `verdict: 'unsupported'` and their `reason`.
5. Validate all 41 distinct case ids, required evidence and reasons. Then assert `checkExpectations(rows)` is empty. `parity.json` is written first, so the evidence and the report survive a failure. Never change a declaration to reach a target count.

Run: `npx vitest run test/bench && npm run e2e -- e2e/03-parity.e2e.ts`
Expected:
- PASS.
- `bench/out/parity.json` has 41 rows: 15 `match`, 6 `partial` and 20 `unsupported`, each equal to its declaration.
- Turning off the bw treatment in a supported theme case, or dropping the expected collected guide in a fixture, makes `checkExpectations` report that case even with identical panel geometry.

- [ ] **Step 5: Commit**

```bash
git add bench test/bench e2e/03-parity.e2e.ts
git commit -m "test(bench): 41-case layout parity against R patchwork, run headed"
```

### Task 22: R vs js-patchwork performance

**Files:**
- Create: `bench/data.ts`, `bench/r/perf.R`, `e2e/04-performance.e2e.ts`
- Test: `test/bench/data.test.ts`

**Interfaces:**
- Produces (in `bench/data.ts`): `points(panel: number, n = 100_000): { x: number[]; y: number[] }` with `x[i] = i` and `y[i] = Math.sin(i / 1000) + (i % 7) / 10 + panel`. `perf.R` builds the same values with `0:(n - 1)`.
- Produces (in `bench/data.ts`), the shape of both `r-perf.json` and `js-perf.json`: `interface PerfFile { engine: 'r' | 'js'; versions: Record<string, string>; rows: Array<{ dataset: 'mtcars-3' | 'dense-9'; inputToSvgMs: number; outputKind: 'vector' | 'raster' | 'mixed'; diagnostics: Record<string, number> }> }`.
- Both runners use the same numeric input, dimensions (960 × 640), panel definitions and mark types for the timed workload. Record renderer and rasterisation choices. Warm dependencies once; take the median of five independent repetitions. Rebuild from in-memory data on each repetition, with no reused figure or graph.
- **Comparable measure — `inputToSvgMs`.** Start immediately before constructing the plots and composition from prepared data; stop when a complete, nonempty UTF-8 SVG is in memory. In R, build and print to a fresh `svglite::svgstring()` device, close it and obtain the SVG string. In JS, build sources and recipe, compose, render to a fresh graph, await `toImage({format:'svg', width:960, height:640})` and decode the URL to SVG text. Validate dimensions and graphic content outside the timer; purge/close each graph/device. Exclude disk I/O, Chromium startup, video recording, screenshots and automation delays. For dense WebGL output record any embedded raster; if the two sides encode materially different output, report the two timings with a reason and omit the ratio.
- **Diagnostics.** Record R's `patchworkGrobMs` and `rHeapHighWaterMiB` (`gc(reset=TRUE)` per repetition), and JS's `composeRecipeMs`, `firstAfterplotMs` and `jsHeapSampleMiB` (CDP samples after render/export). Give each measure its own label. Neither heap estimate measures peak process memory.
- Write `r-perf.json` and `js-perf.json` with versions and one row per dataset containing `dataset`, `inputToSvgMs`, `outputKind` and engine-specific diagnostics. The headed walkthrough shows one untimed example; run timed trials in a separate unrecorded context without slow motion. Validate every timing is positive and every diagnostic is finite before generating the report.

- [ ] **Step 1: Write the failing test**

```ts
// test/bench/data.test.ts
it('generates the shared dense dataset from the documented formula', () => {
  const { x, y } = points(2, 10)
  expect(x).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
  expect(y[8]).toBeCloseTo(Math.sin(0.008) + 0.1 + 2, 12)
})
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npx vitest run test/bench/data.test.ts`
Expected: FAIL, because `bench/data.ts` does not exist.

- [ ] **Step 3: Implement `data.ts`, `perf.R` and the walkthrough**

- [ ] **Step 4: Run them**

Run: `npx vitest run test/bench && npm run e2e -- e2e/04-performance.e2e.ts`
Expected:
- PASS.
- Both JSON files hold finite numbers for both datasets.
- The untimed dense example is visible. Timed workers run without the walkthrough's video recorder.

- [ ] **Step 5: Commit**

```bash
git add bench/data.ts bench/r/perf.R e2e/04-performance.e2e.ts test/bench/data.test.ts
git commit -m "test(bench): compose, render, export and memory against R patchwork, run headed"
```

### Task 23: The report and the full headed run

**Files:**
- Create: `bench/report.ts`, `e2e/05-report.e2e.ts`
- Create: `docs/benchmarks/v0.2-r-vs-js-patchwork.md` (generated)
- Modify: `README.md`. Add a short "Tests and benchmarks" section covering `npm test`, `npm run test:render`, `npm run e2e`, `E2E_HEADLESS=1` and `RSCRIPT`.
- Test: `test/bench/report.test.ts`

**Interfaces:**
- Consumes: `ParityRow` and `checkExpectations` (Task 21, `bench/compare.ts`); `PerfFile` (Task 22, `bench/data.ts`).
- Produces: `renderReport(input: { parity: ParityRow[]; rPerf: PerfFile; jsPerf: PerfFile; environment: Record<string, string> }): string`.
- The Markdown it returns has these sections, in order:
  1. **Summary:**
     - counts by measured verdict;
     - the line `` `${n} of ${total} verdicts match their declarations` ``, followed by each message from `checkExpectations` (Task 21);
     - any eligible same-output timing comparison.
  2. **Parity by case:** id, group, reference, required features, expected verdict, measured verdict and reasons.
  3. **Performance:** the only ratio is JS/R `inputToSvgMs` for equivalent output. Show per-engine diagnostics with their units in separate columns or tables. Mark incomparable outputs with the specific reason.
  4. **Usability:** the editor features from `FEATURES`, which have no R equivalent.
  5. **Environment.**
  6. **Caveats:**
     - R’s heap high-water estimate and Chromium’s two JS heap samples cover different allocations and omit native memory. Publish them separately; no peak-memory or speed ratio from those figures.
     - layout parity is semantic, not pixel-level;
     - the cases are our own re-creations of patchwork's snapshot tests.
- Produces (in `e2e/05-report.e2e.ts`): `feature('benchmark-report', 'plotly2', 'compose', …)`. It reads the `bench/out` files, writes the report, and asserts it contains 41 parity rows and both datasets.

- [ ] **Step 1: Write the failing test**

```ts
// test/bench/report.test.ts
it('writes every section with one row per case', () => {
  const md = renderReport(sampleInput())          // test-local: 41 parity rows, two perf files
  for (const heading of ['## Summary', '## Parity by case', '## Performance', '## Usability', '## Environment', '## Caveats'])
    expect(md).toContain(heading)
  expect(md.match(/^\| (arithmetic|collect|layout) \|/gm)).toHaveLength(41)
  const rows = performanceRows(md) // test-local Markdown table reader
  expect(rows.find(r => r.dataset === 'mtcars-3' && r.measure === 'inputToSvgMs')?.ratio).toBe('0.50')
  expect(rows.filter(r => r.ratio && r.ratio !== '—')).toHaveLength(1)
  expect(md).toMatch(/raster.*vector|vector.*raster/i) // fixture: dense output kinds differ
  expect(md).toContain('41 of 41 verdicts match their declarations')
  const off = sampleInput(); off.parity[0] = { ...off.parity[0]!, expected: 'match', verdict: 'partial' }
  const offMd = renderReport(off)
  expect(offMd).toContain('40 of 41 verdicts match their declarations')
  expect(offMd).toContain(checkExpectations(off.parity)[0]!)
  // sampleInput supplies 20 ms JS / 40 ms R for mtcars-3 and positive diagnostics on both sides.
})
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npx vitest run test/bench/report.test.ts`
Expected: FAIL, because `bench/report.ts` does not exist.

- [ ] **Step 3: Implement `renderReport` and the walkthrough**

- [ ] **Step 4: Run everything, headed, from a clean `bench/out` and `e2e/artifacts`**

Run: `npm test && npm run typecheck && npm run test:render && npm run e2e`
Expected:
- **Unit and render tests pass.**
- **The headed run** shows every feature on both bundles, then the parity cases and the performance runs.
- **The coverage test** passes, because every registered feature was covered.
- **The report is written** to `docs/benchmarks/v0.2-r-vs-js-patchwork.md`.

Put the report's Summary in the final message.

- [ ] **Step 5: Commit**

```bash
git add bench/report.ts e2e/05-report.e2e.ts test/bench/report.test.ts docs/benchmarks README.md
git commit -m "docs: R patchwork vs js-patchwork report from the headed end-to-end run"
```

> **Milestone M6 gate, which is also the final branch review. For the controller only; an implementer stops here and reports.** Tasks 21–23 are done. Run the gate in Milestones: Reviewer A covers M6's changes and Reviewer B the whole branch. If a fix changes what the benchmark measures, rerun `npm run e2e` so the committed report matches the final code.
