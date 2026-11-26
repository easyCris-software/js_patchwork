# Margins Sized to the Outer Tick Labels Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Default left and right margins grow to fit the measured outer y tick labels and their title, so `long-axis-labels` draws one shared `disp` title and matches R.

**Architecture:**
- **The estimate.** `src/collect/room.ts` fixes its two estimate gaps. It reports whether a width was measured from text or guessed, and gains `edgeNeed`, the margin's view of one plot's edge.
- **The sizing.** A new pure module `src/collect/margins.ts` turns per-plot needs into margins and cap warnings.
- **The wiring.** `composeTree` composes once at the caller's (or default) margins, sizes the margins from what that pass placed, and composes a second time only when a margin changed.

**Tech Stack:** TypeScript, vitest (Node), vitest with playwright-core Chromium (render), headed e2e with R (parity). Bundles are plotly.js-dist-min 2.35.2 and 4.3.0.

**Spec:** `docs/superpowers/specs/2026-11-26-auto-margins-design.md` (bd05826, `feat/auto-margins`).

## Global Constraints

- Zero runtime dependencies.
- Every browser check runs on `plotly2` (2.35.2) and `plotly4` (4.3.0).
- `DEFAULT_MARGIN` stays `{ t: 40, r: 20, b: 50, l: 60 }`. A margin never goes below it.
- Only measured text widens a margin: `ticktext`, category strings and `categoryarray` entries. The plain-number guess never does, and that includes numbers written as text.
- Unknown means today's margin: a plot that faces a side and gives an unknown estimate keeps that side at its default.
- Cap: a side grows to at most one third of the figure width, and a capped side warns `margin-capped`.
- A side the caller set, through `ComposeOptions.margin` or the recipe's `options.margin`, is used exactly as given.
- The figure's `width` and `height` never change, and no data range changes.
- Only the left and right sides are sized. Top and bottom are unchanged.
- Test first, per CLAUDE.md: write each test, watch it fail for the stated reason, then implement.
- **Commits:** in this checkout the Bash tool rejects `git commit`. Write the message to a file and run `git commit -F <file>` from PowerShell.
- **Push:** never push or merge without the maintainer's go-ahead.
- **Speed:** `test/recipe/perf.test.ts` stays green.

## Review Focus

Inputs the spec implies that no acceptance case names. Each has its test in the task named.
1. **Both sides grow at once.** A rightmost plot has long labels on a right axis, and the left column has long labels too. Both margins grow and every label is inside the figure (Task 4, `both sides`).
2. **A long-label plot inside a nested group** at the figure's edge. Its margin still grows (Task 4, `nested`).
3. **A long-label axis that is hidden** (`visible: false`) or shows no tick labels. No growth (Task 2, `hidden axes`).
4. **A figure narrower than three times the default margin** (width 150). The margin stays at the 60 px default and never drops to the 50 px cap (Task 3, `narrow`).
5. **A margin set only in the recipe** (`recipe.options.margin.l`). It is kept, and the other side is still sized (Task 4, `recipe margin`).

## Milestones

| Milestone | Tasks | Gate |
|---|---|---|
| M1 Estimate | 1–2 | two `feature-dev:code-reviewer` reviewers (bugs and failure modes; conformance to the spec), test-first fixes |
| M2 Compose | 3–4 | the same |
| M3 Browser, editor, parity, docs | 5–7 | the same, then the final whole-branch review |

---

### Task 1: The y-label estimate says what it measured, and closes its two gaps

**Files:**
- Modify: `src/collect/room.ts:67-101` (`yLabelWidth`) and its callers in `edgeRoom`.
- Test: `test/collect/room.test.ts`.

**Interfaces:**
- Produces, in `src/collect/room.ts`:
  - `export interface LabelEstimate { width: number; measured: boolean }`;
  - `function yLabelEstimate(figure: Figure, axis: Obj, base: number): LabelEstimate | undefined`, which replaces `yLabelWidth`. `edgeRoom` uses `.width`, so its numbers change only where the two fixes apply.
- **What counts as measured:** `measured` is true for `ticktext`, category strings and `categoryarray` entries. It is false for the plain-number guess (`0.6 × size × 4`), including the numeric-text case below.

- [ ] **Step 1: Write the failing tests** (names and assertions):

```ts
const left = (figure: Figure) => edgeRoom(figure, 'left', { labels: false, title: true })
it('numbers written as text are estimated as numbers, as Plotly draws them (release review)', () => {
  const numbers = left({ data: [{ x: [1, 2], y: [1, 2] }] })
  expect(left({ data: [{ x: [1, 2], y: ['1', '2'] }] })).toBe(numbers)
  expect(left({ data: [{ x: [1, 2], y: ['1', '2'] }], layout: { yaxis: { type: 'linear' } } })).toBe(numbers)
  // Strict typing keeps them category text, and an explicit category axis draws them as written.
  expect(left({ data: [{ x: [1, 2], y: ['1', '2'] }], layout: { autotypenumbers: 'strict' } })).toBeLessThan(numbers!)
  expect(left({ data: [{ x: [1, 2], y: ['1', '2'] }], layout: { yaxis: { type: 'category' } } })).toBeLessThan(numbers!)
})
it('categoryarray entries missing from the data are measured (release review)', () => {
  const long = 'a very long category name'
  const listed = left({ data: [{ x: [1, 2], y: ['a', 'b'] }], layout: { yaxis: { type: 'category', categoryarray: ['a', long, 'b'] } } })
  expect(listed).toBe(left({ data: [{ x: [1, 2, 3], y: ['a', long, 'b'] }], layout: { yaxis: { type: 'category' } } }))
  // Another order ignores the array.
  expect(left({ data: [{ x: [1, 2], y: ['a', 'b'] }], layout: { yaxis: { type: 'category', categoryorder: 'category ascending', categoryarray: ['a', long, 'b'] } } }))
    .toBeLessThan(listed!)
})
it("ticktext is measured only for array ticks with a non-empty string at every tick value (release review declines)", () => {
  const room = (yaxis: Layout) => left({ data: [], layout: { yaxis } })
  expect(room({ tickmode: 'auto', tickvals: [0], ticktext: ['one'] })).toBeUndefined()
  expect(room({ tickvals: [0, 1], ticktext: ['one', ''] })).toBeUndefined()
  expect(room({ tickvals: [0, 1], ticktext: ['one', 2] })).toBeUndefined()
  expect(room({ tickvals: [0], ticktext: ['one'] })).toBeGreaterThan(0)
})
```

- [ ] **Step 2: Run, and expect three failures.**
  - Run: `npx vitest run test/collect/room.test.ts`.
  - Expected: the numeric-text and `categoryarray` tests fail, because both measure only the data strings. The declines test passes already: it pins behaviour that shipped untested, and the gate reviewer confirms it would fail if a decline is removed.
- [ ] **Step 3: Implement `yLabelEstimate`.**
  - **Numeric text.** Unless `axis.type` is `'category'` or `'multicategory'`, or `figure.layout.autotypenumbers === 'strict'`, any data string for which `isNumeric` (from `src/data.ts`) holds gives `{ width: max(widest(strings), 0.6 × size × 4), measured: false }`. That needs `formatted(axis)` to be false; when it is true, the result is undefined.
  - **`categoryarray`.** On a category axis, or one with string data, when `Array.isArray(axis.categoryarray)` and `categoryorder` is `undefined` or `'array'`, add its string entries to the measured strings.
- [ ] **Step 4: Run the file, then the whole unit suite.**
  - Run: `npx vitest run`.
  - Expected: all pass. A test whose expected room changes may only do so because of one of the two fixes. Ledger each such test as a ruling.
- [ ] **Step 5: Commit** `fix(collect): y labels: numeric text as numbers, categoryarray measured, measured flag`.

### Task 2: `edgeNeed`, the margin's view of one plot's edge

**Files:**
- Modify: `src/collect/room.ts`, and `src/compose.ts:986-1001` (`sharedTitle` uses the extracted helper).
- Test: `test/collect/room.test.ts`.

**Interfaces:**
- Consumes: `LabelEstimate` (Task 1).
- Produces, in `src/collect/room.ts`:
  - `export function titleClearance(labelsRoom: number, title: Obj, base: number): { offset: number; need: number; font: Obj } | undefined`. It is moved, unchanged, out of `sharedTitle`: `font = { size: titleSize(base), ...title.font }`. It is undefined when `numberOf(font.size)` is. `offset` is `room − 3`, or `room − 6 + standoff`, and `need = offset + 1.3 × size + 2`.
  - `export interface EdgeNeed { room: number; measured: boolean }`.
  - `export function edgeNeed(figure: Figure, side: 'left' | 'right', hidden: { labels: boolean; title: boolean }, base = 12): EdgeNeed | undefined`.
- **What `edgeNeed` returns:**
  - **Unknown** wherever `edgeRoom` is unknown. It is also unknown when `axesOn(figure, side)` holds more than one axis, or when an axis on that side has `ticklabelposition` containing `'inside'`, `anchor === 'free'` or a `position`.
  - **`room`** is `max(edgeRoom(figure, side, hidden, base), need)`. Here `need` is `titleClearance(edgeRoom(figure, side, { ...hidden, title: true }, base), title, base).need`, counted when that axis's title is shown and not hidden.
  - **`measured`** is true when a shown axis's labels gave a measured estimate.
  - `edgeRoom` itself is unchanged.

- [ ] **Step 1: Write the failing tests:**

```ts
const long = { tickvals: [1], ticktext: ['a long axis label signifying 100'], title: { text: 'disp' } }
it('edgeNeed: measured text, the plain-number guess, and unknown edges', () => {
  expect(edgeNeed({ data: [{ x: [1], y: [1] }], layout: { yaxis: long } }, 'left', NONE)).toMatchObject({ measured: true })
  expect(edgeNeed({ data: [{ x: [1], y: [1] }], layout: { yaxis: { ticks: 'outside', title: { text: 'disp' } } } }, 'left', NONE)).toMatchObject({ measured: false })
  expect(edgeNeed({ data: [{ x: [1], y: [1] }], layout: { yaxis: { ...long, ticklabelposition: 'inside' } } }, 'left', NONE)).toBeUndefined()
  expect(edgeNeed({ data: [{ x: [1], y: [1] }, { x: [1], y: [1], yaxis: 'y2' }], layout: { yaxis: long, yaxis2: { ...long, overlaying: 'y' } } }, 'left', NONE)).toBeUndefined()
})
it('edgeNeed counts a title standoff as the shared title does', () => {
  const far = { ...long, title: { text: 'disp', standoff: 40 } }
  const figure = { data: [{ x: [1], y: [1] }], layout: { yaxis: far } }
  const labels = edgeRoom(figure, 'left', { labels: false, title: true })!
  expect(edgeNeed(figure, 'left', NONE)!.room).toBeGreaterThanOrEqual(titleClearance(labels, far.title, 12)!.need)
})
it('hidden axes need no room (Review Focus 3)', () => {
  for (const extra of [{ visible: false }, { showticklabels: false, title: { text: '' } }])
    expect(edgeNeed({ data: [{ x: [1], y: [1] }], layout: { yaxis: { ...long, ...extra } } }, 'left', NONE)).toMatchObject({ measured: false })
})
```

`NONE` is `{ labels: false, title: false }`.
- [ ] **Step 2: Run** `npx vitest run test/collect/room.test.ts`. Expected: FAIL, because `edgeNeed` is not exported.
- [ ] **Step 3: Implement** `titleClearance` (moved), `edgeNeed`, and `sharedTitle` calling `titleClearance`.
- [ ] **Step 4: Run** `npx vitest run`. Expected: all pass. `sharedTitle`'s browser tests are rerun at the M1 gate with `npm run test:render`.
- [ ] **Step 5: Commit** `feat(collect): edgeNeed, a plot edge's room for the margin`.

**M1 gate.**
- Run `npm run typecheck`, `npx vitest run` and `npm run test:render`.
- Two reviewers, test-first fixes, and a ledger line.

### Task 3: `sizeMargins`, from needs to margins

**Files:**
- Create: `src/collect/margins.ts`.
- Test: `test/collect/margins.test.ts`.

**Interfaces:**
- Consumes: `EdgeNeed` (Task 2).
- Produces:

```ts
export interface MarginPanel { id: string; edge: number; touches: boolean; need: EdgeNeed | undefined }
export interface SizedMargins { l: number; r: number; capped: Array<{ side: 'left' | 'right'; needed: number; panels: string[] }> }
export function sizeMargins(input: {
  width: number; set: { l?: number; r?: number }; defaults: { l: number; r: number }
  left: readonly MarginPanel[]; right: readonly MarginPanel[]
}): SizedMargins
```

- **The fields:**
  - `edge` is how far the plot's drawn axis edge stands inside the plot area, as a paper fraction: the x domain start for the left, `1 −` its end for the right.
  - `touches` says whether the plot's cell meets that plot-area edge.
- **The rule, per side not in `set`:**
  - **Unknown:** any panel with `touches && need === undefined` keeps the default.
  - **Otherwise:** each panel with `need?.measured` requires `m = (room − edge × (W − o)) / (1 − edge)`. `W` is the width and `o` is the other side's margin before sizing. With `edge = 0`, `m` is the room. Skip `edge ≥ 1`.
  - **The margin** is `max(default, min(max m, W / 3))`. When `max m > max(default, W / 3)`, it records a `capped` entry with the side, `needed: max m` and the panels.

- [ ] **Step 1: Write the failing tests.** All use `W = 960`, `defaults { l: 60, r: 20 }` and `set {}` unless stated:
  - `measured room at the edge sets the margin`: one panel `{ edge: 0, touches: true, need: { room: 210, measured: true } }` → `l === 210`, `capped` is `[]`.
  - `the default is a floor`: room 40 → 60.
  - `the guess never widens`: room 300, `measured: false` → 60.
  - `an unknown plot at the edge keeps the default`: add `{ touches: true, need: undefined }` → 60.
  - `an unknown plot inside the area is ignored`: `{ edge: 0.5, touches: false, need: undefined }` beside the 210 panel → 210.
  - `room inside the plot area counts`: `{ edge: 0.1, room: 210 }` with `r = 20` → `(210 − 0.1 × 940) / 0.9`.
  - `cap`: room 500 → `l === 320` and `capped` is `[{ side: 'left', needed: 500, panels: [id] }]`.
  - `a set side is kept`: `set: { l: 60 }` with room 300 → 60, nothing capped.
  - `right side mirrors left`: a right panel with room 150 → `r === 150`.
  - `narrow` (Review Focus 4): `W = 150`, room 100 → 60 (the cap is 50, below the default), and `capped` names the side.
- [ ] **Step 2: Run** `npx vitest run test/collect/margins.test.ts`. Expected: FAIL, because the module is missing.
- [ ] **Step 3: Implement** `sizeMargins` in `src/collect/margins.ts`.
- [ ] **Step 4: Run** it. Expected: PASS.
- [ ] **Step 5: Commit** `feat(collect): sizeMargins`.

### Task 4: compose sizes its left and right margins

**Files:**
- Modify:
  - `src/compose.ts:112-131` (`composeTree`, `margin0`), `:884-889` (`base`), and the end of `composeTreeOnce`;
  - `src/types.ts:51-54` (`ComposeWarningCode`).
- Test: `test/collect/margins.test.ts`.

**Interfaces:**
- Consumes: `edgeNeed`, `sizeMargins`.
- Produces:
  - **`ComposeInternal.sizedMargins?: { l?: number; r?: number }`.** `margin0` and `base` read `options.margin?.[side] ?? internal.sizedMargins?.[side] ?? DEFAULT_MARGIN[side]`.
  - **`composeTreeOnce` returns `{ result: ComposeResult; outer: { left: MarginPanel[]; right: MarginPanel[] } }`.** There is one `MarginPanel` per placed panel occurrence with a cartesian x axis:
    - `id` is the panel id, or `#<occurrence>`;
    - `edge` comes from its remapped x axis domain (`domainOf`);
    - `touches` comes from `placed[i].rect` (`x0 ≤ 1e-9` on the left, `x1 ≥ 1 − 1e-9` on the right);
    - `need` is `edgeNeed(figure, side, hiddenOf(i, side), baseFont)`. `hiddenOf` is built from `groupPlans`: labels are hidden for an axis run member that is not kept, and the title for a title run member that is not kept, mapped through `placedOf`.
    - **Guide strips (spec §4 step 1).** A panel whose cell reserves a guide strip on that side is left out of that side's list. That covers its own legend or colour-bar strip, and a collect scope's strip, which compose reserves through `trackStripsOf` and `reserveScope`. Its labels stand between the plot and the strip, not in the margin. Today only the right side has strips.
  - **The two passes.** `composeTree` runs pass 1, then calls `sizeMargins({ width: options.width ?? 700, set: options.margin ?? {}, defaults: DEFAULT_MARGIN, ...outer })`. When `l` or `r` differs from pass 1's, it runs pass 2 with `sizedMargins`, inside the same `withDataCache`.
  - **Warnings.** It returns pass 2's result (or pass 1's), plus one warning per `capped` entry: `{ code: 'margin-capped', message: 'The <left|right> margin is capped at <cap> px: the outer tick labels of <panels> need <needed> px.', panels }`.

- [ ] **Step 1: Write the failing tests:**

```ts
const longLabels = (extra: ComposeOptions = {}) => compose(wrap([p5l, p5l, p5l, p6], { ncol: 2, nrow: 2, axes: 'collect', axisTitles: 'collect' }), { ...size, ...extra })
const titled = (out: ComposeResult, text: string) => (out.layout.annotations as Layout[]).filter(a => a.text === text)
it('long-axis-labels shares one y title at the default margin', () => {
  const out = longLabels()
  expect((out.layout.margin as Layout).l).toBeGreaterThan(60)
  expect(titled(out, 'disp')).toHaveLength(1)
  expect(out.warnings.map(w => w.code)).not.toContain('margin-capped')
})
it('keeps a margin the caller set', () => {
  const out = longLabels({ margin: { l: 60 } })
  expect((out.layout.margin as Layout).l).toBe(60)
  expect(titled(out, 'disp')).toHaveLength(0)
  expect(titled(longLabels({ margin: { l: 260 } }), 'disp')).toHaveLength(1)
})
it('plain numbers keep the default margins', () => {
  for (const out of [compose(p1, size), compose(wrap([p1, p1, p1, p6], { ncol: 2, axes: 'collect', axisTitles: 'collect' }), size)])
    expect(out.layout.margin).toMatchObject({ l: 60, r: 20 })
})
it('an unknown plot at the edge keeps the default', () => {
  const dated: Figure = { data: [{ x: [1, 2], y: ['2026-01-01', '2026-02-01'] }], layout: { yaxis: { title: { text: 'when' } } } }
  expect((compose(column([p5l, dated]), size).layout.margin as Layout).l).toBe(60)
})
it('caps a side at a third of the width and warns', () => {
  const huge = { ...p5l, layout: { ...p5l.layout, yaxis: { ...(p5l.layout!.yaxis as Layout), ticktext: ['x'.repeat(400)], tickvals: [100] } } }
  const out = compose(huge, size)
  expect((out.layout.margin as Layout).l).toBe(320)
  expect(out.warnings.filter(w => w.code === 'margin-capped')).toHaveLength(1)
})
it('right axes widen the right margin; a legend strip beside them does not', () => {
  const right = { ...p5l, layout: { ...p5l.layout, yaxis: { ...(p5l.layout!.yaxis as Layout), side: 'right' } } }
  expect((compose(right, size).layout.margin as Layout).r).toBeGreaterThan(20)
  const withLegend = { ...right, data: [...right.data.map(t => ({ ...t, name: 'a' })), { ...right.data[0]!, name: 'b' }] }
  expect((compose(withLegend, size).layout.margin as Layout).r).toBe(20)
})
it('composeRecipe sizes the same margin as compose', () => {
  const recipe = setAxisCollection(createRecipe(['a', 'a', 'a', 'b'], { ncol: 2, nrow: 2 }), 'g1', 'collect', 'collect')
  expect(composeRecipe(recipe, { a: p5l, b: p6 }, size).layout.margin).toEqual(longLabels().layout.margin)
})
it('both sides (Review Focus 1), nested (2), recipe margin (5)', () => {
  const right = { ...p5l, layout: { ...p5l.layout, yaxis: { ...(p5l.layout!.yaxis as Layout), side: 'right' } } }
  const both = compose(row(p5l, right), size).layout.margin as Layout
  expect(both.l).toBeGreaterThan(60); expect(both.r).toBeGreaterThan(20)
  expect((compose(column(row(p5l, p1), p1), size).layout.margin as Layout).l).toBeGreaterThan(60)
  const set = { ...createRecipe(['a']), options: { margin: { l: 70 } } }
  expect((composeRecipe(set, { a: right }, size).layout.margin as Layout)).toMatchObject({ l: 70 })
  expect((composeRecipe(set, { a: right }, size).layout.margin as Layout).r).toBeGreaterThan(20)
})
```

  - **Caveat on the legend case:** if the fixture's legend strip is not where the test assumes, build it so that `compose` places a legend strip in the cell's right part. Check that `outer.right[0].edge > 0`, and ledger the fixture.
  - **Caveat on the recipe case:** if `createRecipe` does not accept `options` by spread, use the recipe's own options setter and ledger it.
- [ ] **Step 2: Run** `npx vitest run test/collect/margins.test.ts`. Expected: the margin tests fail, at a 60 px margin or with no shared title.
- [ ] **Step 3: Implement.** Add `'margin-capped'` to `ComposeWarningCode`, then `sizedMargins`, then the `outer` collection, then the two passes in `composeTree`.
- [ ] **Step 4: Run** `npx vitest run` and `npm run typecheck`.
  - Expected: all pass, `test/recipe/perf.test.ts` included.
  - Every other test whose margin or geometry changes must have measured text that overflowed before. Ledger each, with the old and new margins.
- [ ] **Step 5: Commit** `feat(compose): size the left and right margins to the outer tick labels`.

**M2 gate.** Run `npm run typecheck`, `npx vitest run` and `npm run test:render`. Two reviewers, test-first fixes.

### Task 5: What Plotly draws, on both bundles

**Files:**
- Create: `test-render/checks/scale.ts`. Move `scalesOf`, `Build` and `scaleChanges` out of `test-render/axis-collection.test.ts` unchanged, and import them back there.
- Create: `test-render/margins.test.ts`.

**Interfaces:**
- Consumes: `compose`, `scaleChanges(page, build, label): Promise<string[]>`, `openPage` and `useBrowser` from `test-render/serve.ts`.
- The page reads: `_fullLayout._size.l` and `.r`; tick label boxes (`.yaxislayer-above [class*="tick"] text`); `.infolayer .annotation` boxes and text; native title groups `/^g-y\d*title$/`; plot-area offsets from `_fullLayout._plots`.

- [ ] **Step 1: Write the failing tests,** inside `describe.each(['plotly2', 'plotly4'])`, one `it` each:
  1. **`long-axis-labels at the default margin`:**
     - every y tick label box has `l ≥ 0`;
     - exactly one annotation reads `disp` and no native y title reads `disp`;
     - the two left plots' x offsets differ by at most 0.5 px;
     - `scaleChanges(page, axes => compose(wrap([p5l, p5l, p5l, p6], { ncol: 2, nrow: 2, axes, axisTitles: axes }), size), 'long labels')` equals `[]`.
  2. **`no growth where labels fit`:** `_size.l === 60` for `compose(p1, size)` and for `wrap([p1, p1, p1, p6], …collect)`.
  3. **`the caller's margin`:**
     - with `margin: { l: 60 }`, `_size.l === 60`, two native `disp` titles and no `disp` annotation;
     - with `margin: { l: 260 }`, one `disp` annotation.
  4. **`unknown labels`:** a date y axis and a `tickformat: '.3f'` axis beside `p5l` in one column give `_size.l === 60`.
  5. **`cap`:** the 400-character label from Task 4 gives `_size.l === 320`, and the figure's `svg` stays 960 px wide.
  6. **`right side`:** the right-axis fixture gives `_size.r > 20` and every right tick label box has `r ≤ 960`.
  7. **`estimate fixes`.** Two panels, `ncol: 1`, `axisTitles: 'collect_y'`, a title of 'Response across sites and observations', and default margins:
     - `y: ['1', '2']`, and `y: ['a', 'b']` with `categoryarray ['a', 'a very long category name', 'b']`;
     - in both, no annotation box overlaps a tick label box, and every tick label box has `l ≥ 0`.
- [ ] **Step 2: Run** `npm run build && npx vitest run --config vitest.render.config.ts test-render/margins.test.ts`. Expected: cases 1 and 7 fail before Tasks 1–4. If Tasks 1–4 are already in, confirm each case fails with Task 4's pass 2 disabled, then restore it. The others pin behaviour.
- [ ] **Step 3:** No production change is expected. A failure here is a defect in Tasks 1–4: fix it test-first in the owning file.
- [ ] **Step 4: Run** `npm run test:render`. Expected: all pass, `axis-collection.test.ts` included after the move.
- [ ] **Step 5: Commit** `test(render): margins sized to outer labels, on both bundles`.

### Task 6: The editor draws the same margin

**Files:**
- Test: `test-render/guides-margins.test.ts`. Its fixture is the `margins` demo recipe, with long category y labels (`examples/editor/sources.js:75`).

**Interfaces:**
- Consumes: `withEditor(bundle, check, { recipe: 'margins' })`, `dragGuide`, `settle` and `figureBox` from that file.

- [ ] **Step 1: Write the tests:**
  - **`the editor composes the sized margin`:**
    - `__editor.figure.layout.margin` deep-equals `__api.composeRecipe(__editor.recipe, __sources, { width: gd.clientWidth, height: gd.clientHeight }).layout.margin`;
    - and its `l > 150`, from compose and not from Plotly's automargin.
  - **`a dragged guide ends where it was dropped when a resize caps the margin`:**
    - after the existing drop, set `#editor` to 420 px wide (the cap is 140 px) and `settle`;
    - the guide's centre stays at its figure fraction within 6 px;
    - the composed `margin.l` is 140.
- [ ] **Step 2: Run** `npm run build && npx vitest run --config vitest.render.config.ts test-render/guides-margins.test.ts`.
  - Expected: the first test fails on main without Task 4, because the composed `l` is 60. Verify by disabling pass 2.
  - The second test pins the accepted one-render correction (spec §4, builder check 4).
- [ ] **Step 3:** No production change is expected. Fix any defect test-first.
- [ ] **Step 4: Run** `npm run test:render`. Expected: all pass.
- [ ] **Step 5: Commit** `test(editor): the editor draws compose's sized margins`.

### Task 7: R parity, docs, and the report

**Files:**
- Modify:
  - `bench/cases.ts:82-86`;
  - `e2e/03-parity.e2e.ts:163-175, 222-262` (`jsSelfChecks`);
  - `README.md` ("Features", "Differences from patchwork", "Axes and axis titles");
  - `docs/benchmarks/v0.3-open-issues.md`;
  - `docs/release-0.3.0.md`.
- Regenerated: `docs/benchmarks/v0.2-r-vs-js-patchwork.md`.

- [ ] **Step 1: Change the declarations and self-checks first.**
  - `long-axis-labels` becomes `expected: 'match'`, with no `reason`.
  - In `jsSelfChecks`, `drawnTitles['long-axis-labels']` is `[1, 1]`.
  - The comment about the fixed margin is rewritten.
  - The 260 px check stays as the caller-margin case.
  - **The gutter control.** If `long` and `control` differ by more than 1 px only because their plot areas now differ in width, compose both at the long figure's sized `margin.l`. Ledger the ruling.
- [ ] **Step 2: Run** `npm run e2e`.
  - It is headed, needs R, and takes about 11 minutes. Run it alone, never beside `tsup` or render tests.
  - Expected: all pass on both bundles. The report reads 21 match, 0 partial and 20 unsupported for both the layout fixtures and the upstream guide.
- [ ] **Step 3: Update the docs:**
  - **README:**
    - Features, "Checked against R": all 21 comparable cases match on both bundles.
    - Differences: remove the fixed-margin sentence and the partial.
    - Axes, a line: default left and right margins grow to fit outer tick labels that the estimate measures (tick text and categories), up to a third of the figure width (`margin-capped`). A margin you set is kept. Dates and formatted numbers keep the default.
  - **Open issues:**
    - Remove the `long-axis-labels` row and the two estimate rows (the release review).
    - Add to "Left alone on purpose": "only measured text widens a margin", with its cost: plain numbers wider than four characters still clip. Also add "the cap at a third of the width", with its cost: longer labels clip at the cap.
    - Remove the now-tested declines bullet.
  - **The release note:** while 0.3.0 is unpublished, add the behaviour change (plots with long outer labels are narrower) and replace "one differs" with the new counts. If 0.3.0 has been published, start the next version's note instead.
- [ ] **Step 4: Run** `npm run typecheck`, `npx vitest run` and `npm run test:render`. Expected: all pass.
- [ ] **Step 5: Commit**, as two commits:
  - `test(e2e): long-axis-labels matches R`, with the report;
  - `docs: margins sized to outer labels`.

**M3 gate.** Two reviewers, test-first fixes, then the final whole-branch review, from `main` to `HEAD`.
