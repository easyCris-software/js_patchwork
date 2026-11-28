# Layout picker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans and execute natively with the two independent milestone reviews. The tasks share interfaces and are sequential. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a person pick a group's grid shape, short-row alignment and proportions in one undoable editor command, with the short row's guide space kept in its own cell.

**Architecture:**
- **Presets.** One pure preset generator (`layoutFor`) turns a choice into a design string, weights and an optional `free` slot list. Both the library and the demo use it.
- **Compose.** A new optional `LayoutSpec.free` field makes compose allocate an isolated slot's guides inside its own cell instead of its column's strip.
- **Recipe edit.** `arrangeGroup` rewrites only the target group's placement keys. It compares arrangements structurally to detect a no-op and to find the guides it must reset.
- **Editor and demo.** The editor wraps `arrangeGroup` as `arrange`, and the demo page adds a Layout panel on top of it.

**Tech Stack:** TypeScript 5.9, vitest 5.1, Playwright 1.57 against plotly2 (2.35.2) and plotly4 (4.3.0), tsup, R 4.6 with patchwork 1.3.2 for the parity bench.

**Spec:** [docs/superpowers/specs/2026-11-27-layout-picker-design.md](../specs/2026-11-27-layout-picker-design.md). The plan argues from it; where they disagree, the spec wins.

**Branch:** `feat/layout-picker` from `main` at `53c6cc2`. The first commit adds the spec and this plan. **Verification commands:**
- one unit file: `npx vitest run <unit-file>`;
- one browser file: `npx tsup && npx vitest run --config vitest.render.config.ts <browser-file>`;
- each milestone: `npm run typecheck`, `npm test` and `npm run test:render`;
- at release only: `npm run e2e` alone, with R available.

**Milestone gate (every milestone, standing approval):**
- Two independent `feature-dev:code-reviewer` reviews of the milestone diff. One checks correctness against the spec sections the milestone names. The other checks conventions and test quality.
- Confirmed findings are fixed test-first.
- The milestone's commands are rerun on the corrected tree.
- No push, merge or npm publish without the maintainer's word.

**Coverage registry:**
- When a shared editor check passes:
  - put the shared body in `test-render/checks/`, and run it from the appropriate headless `*.test.ts` on both bundles (the headed registry alone does not run it in `test:render`);
  - register it in `EDITOR_CHECKS` and in `e2e/features.ts`;
  - update the area count in `e2e/99-coverage.e2e.ts`, in the same commit.
- A compose or benchmark feature gets a headed walkthrough instead:
  - a compose feature: a `walk(id, …)` entry in `e2e/01-compose.e2e.ts`;
  - a benchmark feature: a `feature(id, bundle, 'compose', …)` block in `e2e/03-parity.e2e.ts`.
- The counts are `[23, 82, 1, 3]` today (compose, editor, workflow, benchmark) and `[24, 94, 1, 4]` at the end.

## Global Constraints

- The recipe format stays version 1. `layout.free` is the only new key, and it is optional. A recipe written without it is unchanged.
- Letters are `A`–`Z` only, at most 26 slots per variant. No lowercase letters or digits in generated designs.
- API values use `center`. On-screen text says "Centre".
- Defaults are `lastRow: 'left'` and `proportion: 'equal'`. `equal` writes no `widths` or `heights` key.
- Compose's default shape (`wrapDims`) is unchanged. Existing designs without `free` keep their rendering.
- No panel is lost, recreated or renumbered. `nextId` never lowers. A repeat pick returns the original recipe object.
- No preset name or picker state is persisted.
- The core stays browser-free. No new dependencies.
- Package target 0.5.0. The npm publish stays held. easyCris is not touched.
- Attribute commits to actual contributors; the plan imposes no model-specific trailer.

## Review Focus

1. **Hand-authored designs with other labels.** A design labelled with digits (`'12\n33'`), an `Area[]` design, or overlapping areas is compared by structure, never by its letters. Digit labels are recognised when the structure matches. Overlapping areas are always "Custom layout". Pinned in Task 7.
2. **Column-major groups** (`byrow: false`). Match effective placement. A single row or column can match in either fill order; a true 2×2 column-first layout differs. Drop `byrow` only on a real edit. Pinned in Task 7.
3. **A pick while a render is pending.** It returns `not-ready`. No history, no change event, nothing in the recipe. Pinned in Task 10.
4. **`free` survives the other layout edits.** `setTrackSizes`, Equal sizes, `swapNodes`, `movePanel`, `removePanel` and `addPanel` all keep `layout.free` on the group. Pinned in Task 3.
5. **The current-choice mark follows the recipe after undo and redo.** After Undo the panel marks the earlier shape, never the undone one. Pinned in Task 12.

---

## M1 — Presets

### Task 1: Choices, validation and grid designs

**Files:**
- Create `src/recipe/layouts.ts`.
- Modify `src/recipe/errors.ts` (add codes) and `src/recipe/index.ts` (exports).
- Test: `test/recipe/layouts.test.ts`.

**Interfaces:**
- Produces, in `src/recipe/layouts.ts`, exported from `src/recipe/index.ts`:

  ```ts
  export type LastRow = 'left' | 'center' | 'right' | 'full'
  export type Proportion = 'equal' | '2:1' | '1:2'
  export type FeaturedSide = 'left' | 'right' | 'top' | 'bottom'
  export type LayoutChoice =
    | { kind: 'grid'; columns: number; lastRow?: LastRow; proportion?: Proportion }
    | { kind: 'featured'; side: FeaturedSide; proportion?: Proportion }
  export type LayoutFamily = { kind: 'grid'; columns: number } | { kind: 'featured'; side: FeaturedSide }
  export interface LayoutPreset {
    design: string            // rows joined by '\n'; letter i is cell i; '#' is whitespace
    widths?: number[]         // one weight per column track, full length
    heights?: number[]        // one weight per row track, full length
    free?: number[]           // ascending zero-based design slot indices (§7)
    slots: number             // lettered areas: n cells plus fillable blanks
    choice: LayoutChoice      // normalized within the requested family; alias precedence belongs to currentChoice
  }
  export function layoutChoices(n: number): LayoutFamily[]
  export function layoutFor(choice: LayoutChoice, n: number): LayoutPreset
  ```

- Strip `{ slots, choice, ...layout }` metadata before giving `layout` to `wrap` or persisting it. Test strict save/reopen without `slots` or `choice` in the layout.
- Produces `RecipeErrorCode` additions `'need-cells' | 'too-many-cells'`.

Steps:

- [ ] **Step 1: Verify the clean base and commit the documents on the implementation branch.** If that branch already exists, inspect it and resume rather than recreating it.

  ```powershell
  git switch -c feat/layout-picker 53c6cc2
  git add docs/superpowers/specs/2026-11-27-layout-picker-design.md docs/superpowers/plans/2026-11-28-js-patchwork-layout-picker.md
  git commit -m "docs: layout picker design and plan"
  ```

- [ ] **Step 2: Write the failing tests.**

  ```ts
  describe('layoutChoices', () => {
    it('lists grids by columns, one row past four, then featured sides', () => {
      expect(layoutChoices(3)).toEqual([
        { kind: 'grid', columns: 1 }, { kind: 'grid', columns: 2 }, { kind: 'grid', columns: 3 },
        { kind: 'featured', side: 'left' }, { kind: 'featured', side: 'right' }, { kind: 'featured', side: 'top' }, { kind: 'featured', side: 'bottom' }])
      expect(layoutChoices(7).map(f => f.kind === 'grid' ? f.columns : f.side)).toEqual([1, 2, 3, 4, 7])
      expect(layoutChoices(1)).toEqual([{ kind: 'grid', columns: 1 }])
      for (const n of [0, 27, 2.5, NaN]) expect(layoutChoices(n)).toEqual([])
    })
  })
  describe('grid designs', () => {
    const d = (columns: number, lastRow: LastRow, n: number) => layoutFor({ kind: 'grid', columns, lastRow }, n).design
    it('places a short last row left, centre, right or full', () => {
      expect([d(2, 'left', 3), d(2, 'center', 3), d(2, 'right', 3), d(2, 'full', 3)]).toEqual(['AB\nCD', 'AABB\n#CC#', 'AB\n#C', 'AB\nCC'])
      expect(d(3, 'center', 5)).toBe('AABBCC\n#DDEE#')
      expect(d(3, 'center', 4)).toBe('ABC\n#D#')          // even offset: c tracks
      expect(d(4, 'center', 6)).toBe('ABCD\n#EF#')
      expect(d(4, 'center', 5)).toBe('AABBCCDD\n###EE###')
      expect(d(4, 'full', 7)).toBe('AAABBBCCCDDD\nEEEEFFFFGGGG')
    })
    it('normalises a complete last row to left', () => {
      expect(layoutFor({ kind: 'grid', columns: 2, lastRow: 'center' }, 4)).toMatchObject({ design: 'AB\nCD', choice: { kind: 'grid', columns: 2, lastRow: 'left', proportion: 'equal' } })
    })
    it('counts slots, refusing a variant past 26 letters and keeping its family', () => {
      expect(layoutFor({ kind: 'grid', columns: 2, lastRow: 'left' }, 3).slots).toBe(4)
      expect(() => layoutFor({ kind: 'grid', columns: 4, lastRow: 'left' }, 26)).toThrow(expect.objectContaining({ code: 'too-many-cells', message: expect.stringContaining('28') }))
      expect(layoutFor({ kind: 'grid', columns: 4, lastRow: 'right' }, 26).slots).toBe(26)
    })
  })
  ```

  Refusal table tests:
  - `need-cells`: for n = 0 ("There are no plots to lay out here.").
  - `too-many-cells`: for n = 27, naming 27.
  - `bad-value`:
    - columns 0, 2.5, n + 1, `NaN` or `'2'`;
    - `lastRow: 'middle'`, `proportion: '3:1'`, `side: 'centre'`, `kind: 'mosaic'`, `null`;
    - an option of the other kind, e.g. `{ kind: 'grid', columns: 2, side: 'left' }` or `{ kind: 'featured', side: 'left', columns: 2 }`;
    - negative, fractional, non-finite and non-number counts. Zero alone gets `need-cells`, a positive safe integer past 26 gets `too-many-cells`.

  Every case asserts the code with `expect.objectContaining({ code })`.

- [ ] **Step 3: Run the tests and watch them fail.** Run: `npx vitest run test/recipe/layouts.test.ts`. Expected: FAIL, because `layoutFor` is not exported.

- [ ] **Step 4: Implement grid generation and validation.**
  - Validate in this order:
    1. n: safe integer, 1–26.
    2. The choice: an object whose keys are only those of its kind.
    3. The enums and columns (safe integer, 1–n).
    4. Normalise a complete row to left.
    5. Compute required slots arithmetically; refuse overflow before emitting letters.
    6. Generate tracks.
  - Use `RecipeError` with the codes above, and follow §2's table exactly.
  - `slots` counts distinct letters.
  - `free`, proportions and featured designs come in Task 2. For now, featured and non-equal proportions throw `bad-value`.

- [ ] **Step 5: Run the tests and watch them pass.** Run the same command. Expected: PASS.

- [ ] **Step 6: Commit.** Message: `feat(layouts): grid layout choices and designs`.

### Task 2: Featured shapes, proportions, isolated slots and the full sweep

**Files:**
- Modify `src/recipe/layouts.ts`.
- Test: `test/recipe/layouts.test.ts`, `test/recipe/layouts-sweep.test.ts`.

**Interfaces:**
- Consumes Task 1.
- Produces complete `layoutFor` output, including `widths`, `heights` and `free`.

Steps:

- [ ] **Step 1: Write the failing tests.**

  ```ts
  const f = (side: FeaturedSide, proportion?: Proportion, n = 4) => layoutFor({ kind: 'featured', side, ...(proportion && { proportion }) }, n)
  it('draws the featured shapes, big plot first or last', () => {
    expect(['left', 'right', 'top', 'bottom'].map(s => f(s as FeaturedSide).design)).toEqual(['AB\nAC\nAD', 'AD\nBD\nCD', 'AAA\nBCD', 'ABC\nDDD'])
    expect(() => f('left', undefined, 2)).toThrow(expect.objectContaining({ code: 'bad-value' }))
    expect(() => f('left', undefined, 7)).toThrow(expect.objectContaining({ code: 'bad-value' }))
  })
  it('weights the big plot track', () => {
    expect([f('left', '2:1').widths, f('right', '2:1').widths, f('top', '2:1').heights, f('bottom', '2:1').heights]).toEqual([[2, 1], [1, 2], [2, 1], [1, 2]])
    expect([f('left', '1:2').widths, f('bottom', '1:2').heights]).toEqual([[1, 2], [2, 1]])
  })
  it('weights the first grid column, or the first row of one column', () => {
    const g = (columns: number, lastRow: LastRow, proportion: Proportion, n: number) => layoutFor({ kind: 'grid', columns, lastRow, proportion }, n)
    expect(g(3, 'left', '2:1', 3).widths).toEqual([2, 1, 1])
    expect(g(2, 'full', '2:1', 3)).toMatchObject({ design: 'AB\nCC', widths: [2, 1] })
    expect(g(4, 'full', '2:1', 7).widths).toEqual([2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1])
    expect(g(1, 'left', '2:1', 3).heights).toEqual([2, 1, 1])
    expect('widths' in g(3, 'left', 'equal', 3) || 'heights' in g(3, 'left', 'equal', 3)).toBe(false)
    expect(() => g(2, 'center', '2:1', 3)).toThrow(expect.objectContaining({ code: 'bad-value', message: 'A centred last row needs equal columns.' }))
    expect(g(2, 'center', '2:1', 4).widths).toEqual([2, 1])   // complete row: normalised to left first
    expect(() => layoutFor({ kind: 'grid', columns: 1, proportion: '2:1' }, 1)).toThrow(expect.objectContaining({ code: 'bad-value' }))
  })
  it('isolates the short centred or full row and the featured bottom slot', () => {
    expect(layoutFor({ kind: 'grid', columns: 3, lastRow: 'center' }, 5).free).toEqual([3, 4])
    expect(layoutFor({ kind: 'grid', columns: 2, lastRow: 'full' }, 3).free).toEqual([2])
    expect(f('bottom').free).toEqual([3])
    expect([layoutFor({ kind: 'grid', columns: 2, lastRow: 'left' }, 3).free, layoutFor({ kind: 'grid', columns: 2, lastRow: 'right' }, 3).free, f('top').free]).toEqual([undefined, undefined, undefined])
  })
  it('gives Featured bottom and Full the same equal-weight geometry', () => {
    const { choice: _a, ...full } = layoutFor({ kind: 'grid', columns: 3, lastRow: 'full' }, 4)
    const { choice: _b, ...bottom } = f('bottom')
    expect(full).toEqual(bottom)
  })
  ```

  `layouts-sweep.test.ts` goes through n = 1..26, every c = 1..n, every last-row alignment that applies, every proportion it allows, and featured shapes for n = 3..6. For each variant, `layoutFor` either throws `too-many-cells` or returns a preset. For each preset:
  - `parseDesign(design).length === slots`, and `slots` ≤ 26;
  - the labels are exactly `'A'` up to the `slots`-th letter;
  - `widths.length` is the design's column count, when present;
  - `compose(wrap(n figures, { design, widths, heights, free }))` places n panels with valid rectangles inside [0, 1] and raises no `dropped-panels` warning. run this immediately using design and weights, then include `free` from Task 3. Check height-vector length, non-overlap, positive extents (allow floating-point error at paper edges) and panel order against independently expected rectangles.

  Independently verified sweep: enumerate Left only for complete rows, all four alignments for incomplete rows, applicable ratios per alignment, and all featured sides for n = 3…6. Count calls including aliases. Equal: 1,019 grids + 16 featured = **1,035 successes**, **112 capacity refusals**, all Left. Across all applicable ratios: **2,583 successes and 336 capacity refusals**. Invalid inputs and redundant normalization probes are outside these counts. Check each Left capacity against `ceil(n / c) * c`; totals supplement the geometry assertions.

  The many-track limit: in 7 plots, 4 columns, Full, the gap between A's and B's plotting areas is 0.5/11 of the paper. That is the default-gap cap over 12 tracks, so the picker's gutter is exactly raw compose's.

- [ ] **Step 2: Run the tests and watch them fail.** Run both Task 2 files. The focused examples distinguish wrong orientations/weights even if the sweep counts happen to agree.

- [ ] **Step 3: Implement featured designs, proportions (§2 table) and `free`.**
  - Use the §2 table. For featured, `free` covers only the bottom side.
  - For grids, `free` lists the short last row's slots, for `center` and `full` when k < c.

- [ ] **Step 4: Run the tests and watch them pass.** Run: `npx vitest run test/recipe/layouts.test.ts test/recipe/layouts-sweep.test.ts`. Expected: PASS. All base-geometry sweep assertions run; isolated rendering is checked in M2.

- [ ] **Step 5: Commit.** Message: `feat(layouts): featured shapes, proportions and isolated slots`.

**Gate M1.** Reviewers check §2 and gate 1.

---

## M2 — Free guide space in compose

### Task 3: The `free` field: types, validation, recipe and the other edits

**Files:**
- Modify `src/types.ts` (`LayoutSpec.free`), `src/placement.ts`, `src/recipe/parse.ts:47` (the `layoutSpec` keys) and `README.md` ("Recipes": one line).
- Test: `test/placement.test.ts`, `test/recipe/parse.test.ts`, `test/recipe/structure.test.ts`, `test/compose.test.ts`.

**Interfaces:**
- Produces, in `src/placement.ts`:

  ```ts
  /** Why `layout.free` is invalid: `at` is the offending entry's index, absent for the field itself. */
  export function checkFree(layout: LayoutSpec): { at?: number; why: string } | undefined
  /** The validated isolated slot indices; empty without `free`. Throws ComposeError('invalid-area', 'layout.free[at]: why'). */
  export function freeSlots(layout: LayoutSpec): ReadonlySet<number>
  ```

- `LayoutSpec.free?: number[]` holds zero-based design slot indices in child order.
- Validation messages:
  - no design: `free needs a design`;
  - not an array: `expected an array of design slot indices`;
  - an entry that is not a safe integer in [0, N): `expected a slot index from 0 to N−1`;
  - a repeated entry: `slot K is listed twice`.

Steps:

- [ ] **Step 1: Write the failing tests.**
  - **Parse.** `parseRecipe` accepts `{ design: 'AABB\n#CC#', free: [2] }` and returns the same object. It refuses each of these with `RecipeError('bad-value')` at the exact path:
    - `{ free: [0] }` at `root.layout.free`;
    - `{ design: 'AB', free: [2] }` at `root.layout.free[0]`;
    - `{ design: 'AB', free: [0, 0] }` at `root.layout.free[1]`;
    - `{ design: 'AB', free: [0.5] }` at `root.layout.free[0]`;
    - `{ design: 'AB', free: 1 }` at `root.layout.free`.
  - An empty list with a design acts like omission. Accept unique unsorted indices without mutating the input; emit ascending indices and omit an empty field from generated output. A vacant declared area can be isolated. Reject invalid indices even on an empty group.
  - **Area[] designs.** An `Area[]` design with `free: [1]` is accepted.
  - **Raw compose.** `compose(wrap([f, f], { design: 'AB', free: [2] }))` throws a `ComposeError` with code `invalid-area` and a message starting `layout.free[0]:`.
  - **Review Focus 4.** In `structure.test.ts`, start from a recipe whose root has `{ design: 'AABB\n#CC#', free: [2] }`. Each of these keeps `root.layout.free` deep-equal to `[2]`:
    - `setTrackSizes(…, { widths: [1, 2, 2, 1] })`;
    - the pure `equalSizes` on two non-spanning holders in the requested dimension (use a separate `AB\nCD`, `free: [2]` fixture with unequal column weights and verify the weight edit). The pure width command on A/B of `AABB\n#CC#` correctly throws `spans-tracks`;
    - `swapNodes(p1, p3)`;
    - `removePanel(p3)` (which leaves a spacer);
    - `addPanel` and `movePanel` into vacant slot 2 on independent recipes after Remove. Resolve IDs from fixture children.

- [ ] **Step 2: Run the tests and watch them fail.** Run: `npx vitest run test/placement.test.ts test/recipe/parse.test.ts test/recipe/structure.test.ts test/compose.test.ts`. Expected: FAIL. The parser reports `unknown key "free"`, and compose ignores the field.

- [ ] **Step 3: Implement.**
  - Count explicit design areas, including vacancies. Return immediately for absent `free`. Reuse the design validation; avoid recursive `declaredAreas` calls if wiring validation into placement.
  - Add `'free'` to the parser's allowed keys. Its checker turns a `checkFree` result into `fail('bad-value', at === undefined ? p : join(p, at), why)`.
  - Validate on the normal raw-layout path before the empty-group early return. Reuse the validated set per group/pass during both strip-demand and placement walks (demand may be read first). Avoid per-child parsing or allocations for the unflagged path. Wire the sweep to pass `free`.

- [ ] **Step 4: Run the tests and watch them pass.** Run the same command plus `test/recipe/layouts-sweep.test.ts`. Expected: PASS, with the 1,035 / 112 tallies.

- [ ] **Step 5: Commit.** Message: `feat(compose): accept layout.free on designs`.

### Task 4: An isolated panel keeps its guides in its own cell

**Files:**
- Modify `src/compose.ts`: `trackStripsOf` at about line 468, and the panel branch of `walk`'s child loop at about line 711.
- Test: `test/compose-free.test.ts`; `test/compose-baseline.test.ts` plus its snapshot.

**Interfaces:**
- Consumes `freeSlots` from Task 3.
- Produces compose geometry. For an isolated panel:
  - `PanelMeta.rect` is its slot's plotting area, minus any guide strip it needs beyond what its track already reserves;
  - `PanelMeta.cell` is the full newly allocated slot before deducting its local guide. Changing upstream shared demand can move every track, so do not compare cell coordinates to the old unfreed figure.

Steps:

- [ ] **Step 1: Record the baseline first, at the unchanged compose.**
  - Write `test/compose-baseline.test.ts`. Pin a small projection from plain, guided, nested and collected fixtures, including `AABB\n#CC#` without `free`: relevant rects/cells and guide anchors only. Confirm those numbers against the base commit. Retain the existing broad guide/legend truth tables. Avoid snapshots of arbitrary metadata and never update the baseline to make changed geometry pass.
  - Run it once to write the snapshot.
  - Commit the test and snapshot: `test(compose): pin layouts without free before isolation`.

- [ ] **Step 2: Write the failing tests** in `test/compose-free.test.ts`. They use the default size and `pA()`-style two-entry legends, reused from `test-render/legend-figures.ts` where applicable (it contains pure figure builders).

  ```ts
  const centred = (c: Figure, free?: number[]) => compose(wrap([plain(), plain(), c], { design: 'AABB\n#CC#', ...(free && { free }) }))
  const panels = (r: ComposeResult) => (r.layout.meta as any).compose.panels as PanelMeta[]
  const w = (p: PanelMeta) => p.rect.x1 - p.rect.x0
  it('widens B by exactly C\'s strip without free', () => {
    const ps = panels(centred(twoEntries())); const a = ps[0]!, b = ps[1]!, c = ps[2]!
    expect(w(b) - w(a)).toBeCloseTo(c.cell.x1 - c.rect.x1, 9)
    expect(w(b) - w(a)).toBeGreaterThan(0.05)
  })
  it('keeps A and B equal when C is isolated, and C\'s legend in C\'s cell', () => {
    const r = centred(twoEntries(), [2]); const ps = panels(r); const a = ps[0]!, b = ps[1]!, c = ps[2]!
    expect(Math.abs(w(a) - w(b))).toBeLessThan(1e-9)
    const legend = r.layout[(r.layout.meta as any).compose.legends.find((l: any) => l.owner.panel === c.id).id] as { x: number }
    expect(legend.x).toBeGreaterThanOrEqual(c.rect.x1); expect(legend.x).toBeLessThanOrEqual(c.cell.x1)
  })
  ```

  More cases:
  - **No guide on C.** Its rect equals the rect without `free`.
  - **Vertical colour bar.** `heatmap` on C: A/B equal, and the bar's `x` lies in [C.rect.x1, C.cell.x1].
  - **Horizontal bar** (`colorbar.orientation: 'h'`). C's `rect.y0` rises above its `cell.y0`.
  - **Credit for reserved space.** In `AB\nCC` with legends on B and C and `free: [2]`, where C's legend is narrower than B's, C's `rect.x1` equals B's `rect.x1`.
  - **Crowding.** At 300 × 200 px with a long legend on C, compose raises a `guides-crowded` warning, and C's plotting width stays ≥ 65% of its cell width.

- [ ] **Step 3: Run the tests and watch them fail.** Run: `npx vitest run test/compose-free.test.ts`. Expected: FAIL. A and B differ by C's strip.

- [ ] **Step 4: Implement.**
  - In `trackStripsOf`, reuse this group's established free-slot set and skip only their contribution to this parent's demand. This also keeps their demand out of `trailingOf`.
  - In the panel branch, when the index is isolated and `mode !== 'collect'`:
    - Compute `own = stripOf(child)`.
    - Credit `cell.x1 − rect.x1` and `rect.y0 − cell.y0`.
    - Shrink `rect` by the remainder on each side.
    - Cap the total private demand at 35% of the cell before subtracting existing credit. Shrink by the positive shortfall only; never cap an inherited strip twice or expand a rect to reach 65%. The 65% assertion uses no inherited demand. Attribute a crowded warning to this panel.
    - Build `frame` from the shrunk rect.
  - Leave collect mode and dragged guides unchanged.

- [ ] **Step 5: Run the tests and watch them pass.** Run: `npx vitest run test/compose-free.test.ts test/compose-baseline.test.ts`. Expected: PASS, with the baseline snapshot unchanged.

- [ ] **Step 6: Commit.** Message: `feat(compose): an isolated slot keeps its guides in its own cell`.

### Task 5: Nested groups, collect scopes and dragged guides

**Files:**
- Modify `src/compose.ts`, only if a test fails.
- Test: `test/compose-free.test.ts`, `test/recipe/compose-recipe.test.ts`.

**Interfaces:**
- Consumes Task 4. Produces no new names.

Steps:

- [ ] **Step 1: Write the failing tests.**
  - **Nested group on C.** C is `wrap([twoEntries()])`; its **parent** holds `design: 'AABB\n#CC#', free: [2]`. A/B are equal, and the group's legend lies inside C's cell. For the grandparent leakage regression use a separate design with C actually ending on the tested boundary (e.g. a child `AB\nCC`, free C, plain A/B beside an unflagged peer). Compare the peer's measured geometry with C's guide on/off; turn isolation off and verify the guide changes it. A centred C ends at inner column 3, so testing only the outer trailing strip there proves nothing.
  - **Collect scope.** In the same design with `guides: 'collect'`, `free` changes nothing: every rect is equal with and without it.
  - **Dragged legend.** In a recipe whose C panel has `legend` set, through `composeRecipe`, `free` changes nothing.
  - **Ancestor-collected legend.** The parent collects and the design is a nested child. The legend stays in the ancestor's strip, and it is counted once (`meta.compose.legends.length` is unchanged).
  - **Axis collection.** With `axes: 'collect'` on the centred design and `free: [2]`, check drawn axis ranges and domains against independent axes at the same post-isolation panel sizes. Choose a fixture with a known eligible pair and another where changed domains must suspend collection. Assert actual member panel IDs where appropriate, not stable generated run IDs. C's axes must follow its plotting area.

- [ ] **Step 2: Run the tests.** Run: `npx vitest run test/compose-free.test.ts test/recipe/compose-recipe.test.ts`. Expected: either they fail somewhere specific, or they pass because Task 4 already covers them. If they pass at once, confirm each test can fail: temporarily disable the `trackStripsOf` skip and watch the nested and grandparent cases fail, then restore it.

- [ ] **Step 3: Fix any failure** in `walk` or `trailingOf`. Isolation must apply where trailing demand is gathered as well as where children are placed.

- [ ] **Step 4: Run** `npm test`. Expected: PASS.

- [ ] **Step 5: Commit.** Message: `test(compose): isolation through nesting, scopes and dragged guides`.

### Task 6: Drawn geometry on Plotly 2 and 4

**Files:**
- Create `test-render/measure.ts`: move `measure` out of `test-render/legends.test.ts` unchanged, and import it there.
- Test: `test-render/free-guides.test.ts`.

**Interfaces:**
- Produces `measure(page, figure, size?)` in `test-render/measure.ts`, with the same signature as today.

Steps:

- [ ] **Step 1: Write the failing test.** Use `describe.each(['plotly2', 'plotly4'])`. At 960 × 640, draw `AABB\n#CC#` with C carrying:
  - no guide;
  - `pA()`;
  - `pA({ title: { text: 'a very looooooong legend title' } })`;
  - `heat()`;
  - `heat()` with a horizontal bar.

  Assert in CSS px:
  - with `free: [2]`, |A.plot width − B.plot width| ≤ 1;
  - without isolation a right-side legend or vertical bar on C widens B relative to A; no guide leaves them equal. A horizontal bar reserves bottom space: use a side-by-side control with a horizontal bar on one plot, check the other plot's height is reclaimed by isolation, and measure the bottom bar against its owner's plot and cell. Do not require it to change widths;
  - in uncrowded fixtures explicitly count the expected guide(s) first. Measure the complete legend/colour bar (including its ticks/title, not only `.cbfills`) inside C's cell and clear of its data area, with a 1 CSS px border allowance. Compose and render at the same size. Crowded and collected controls assert their own warning/owner rules.

  On both bundles check the three-plot row, column, four featured orientations and all four incomplete-row alignments with independent expected panel extents (including which plot spans). Pin the mirror direction and the big-to-strip ratio. Include local vs scope-owned guides, crowding, resized figure and repeat on a fresh export. Do not infer a drawn plot's width from a card bounding box.

  Also add the collected and tiny cases from Task 5, drawn. Register feature `compose-free-guides` ("A short row's guides stay in their own cell"), with its headed walkthrough as a `walk('compose-free-guides', …)` entry in `e2e/01-compose.e2e.ts`. The compose count reaches 24.

- [ ] **Step 2: Run.** Run: `npx tsup && npx vitest run --config vitest.render.config.ts test-render/free-guides.test.ts`. Expected: PASS on the Task 4 code. If a bundle draws differently, the failure names it; fix compose test-first.

- [ ] **Step 3: Commit.** Message: `test(render): isolated guide space on both bundles`.

**Gate M2.** Reviewers check §7 and gate 3's compose part. Rerun `test-render/legends.test.ts` too, since `measure` moved.

---

## M3 — Arranging a group in the recipe

### Task 7: Structural equivalence and the current choice

**Files:**
- Create `src/recipe/arrange.ts`.
- Test: `test/recipe/arrange.test.ts`.

**Interfaces:**
- Produces, internal to the package (not exported from `src/recipe/index.ts`):

  ```ts
  /** The group's cells: its panel and composition children, in order. */
  export function cellsOf(group: RecipeComposition): RecipeNode[]
  /** Whether two layouts over the same children place, weight, blank and isolate them alike (§3). */
  export function sameArrangement(a: { layout: LayoutSpec; children: readonly RecipeNode[] }, b: { layout: LayoutSpec; children: readonly RecipeNode[] }): boolean
  /** `prefer` when it describes the group, else the first catalogue variant that does, else undefined. */
  export function currentChoice(r: Recipe, groupId: string, prefer?: LayoutChoice): LayoutChoice | undefined
  ```

- An arrangement is computed with `placeChildren`, `declaredAreas`, `trackSizes` and `freeSlots`. Two arrangements are equal when they share:
  - `ncol` and `nrow`;
  - each cell's id and area, in child order, with no unplaced cell;
  - the same set of fillable areas (spacer areas plus declared areas past the children);
  - the same relative weights within 1e-9 after normalization; scale by the largest positive weight before summing so valid large weights do not overflow. Add a scaled `[1e308, 5e307, 5e307]` example matching `[2, 1, 1]`;
  - the same isolated **slot indices on corresponding declared areas**, including vacancies. Preserve the first matching recipe and any equivalent spacer IDs. Short-circuit recognition for implausible dimensions before materializing fixed-grid vacancies solely to compare a preset.
- The canonical variant order:
  - families in `layoutChoices` order;
  - within a grid family, `lastRow` in the order left, center, right, full;
  - `proportion` in the order equal, 2:1, 1:2;
  - only variants `layoutFor` accepts.

Steps:

- [ ] **Step 1: Write the failing tests.** Use the actual fixture IDs (p1/p2/etc. in this table denote positions, not allocator promises). Each row of this table asserts `currentChoice` on the root of a recipe with those children.

  | Layout and children | Expected |
  |---|---|
  | `{}` with p1 p2 p3 | `{ kind: 'grid', columns: 3, lastRow: 'left', proportion: 'equal' }` |
  | `{ nrow: 1 }` with 3 | grid 3 |
  | `{ ncol: 2 }` with 3 (flowing) | `undefined` |
  | `{ nrow: 2, ncol: 2 }` with 3 | grid 2, left |
  | `{ widths: [4, 2, 2] }` with 3 | grid 3, `2:1` |
  | `{ ncol: 3, widths: [2, 1] }` with 3 (recycled to 2,1,2) | `undefined` |
  | `{ design: 'AB\nCC' }` with 3 | `undefined` (no isolation) |
  | `{ design: '12\n33', free: [2] }` with 3 | grid 2, full |
  | `{ design: 'AB\nCD' }` with p1 p2 p3 s4 | grid 2, left (a spacer equals a vacancy) |
  | `{}` with p1 s2 p3 | `undefined` |
  | `{ design: 'AB' }` with 3 (p3 dropped) | `undefined` |
  | One row or one column with `byrow: false` | same choice as row-first, repeat pick preserves input |
  | `{ ncol: 2, byrow: false }` with 4 | `undefined` (Review Focus 2) |
  | `Area[]` design with two identical areas | `undefined` (Review Focus 1) |
  | `{ design: 'ABC\nDDD', free: [3] }` with 4 | grid 3, full; with `prefer` featured bottom → featured bottom |
  | `{}` with p1 g2(empty) | grid 2 (an empty group is one cell) |

- [ ] **Step 2: Run the tests and watch them fail.** Run: `npx vitest run test/recipe/arrange.test.ts`. Expected: FAIL, because `currentChoice` is not defined.

- [ ] **Step 3: Implement** `cellsOf`, the arrangement record, `sameArrangement` and `currentChoice`.
  - Compute the current arrangement once per lookup. Short-circuit outside 1–26 cells; an invalid, stale or over-capacity `prefer` (including from a different group) is ignored. Consider valid variants only, without throwing while the picker opens. Reuse `layoutFor` over `cellsOf` for candidate layouts; test empty/spacers-only and over-limit groups.
  - It compares the candidate against the group's actual layout and children.

- [ ] **Step 4: Run the tests and watch them pass.** Expected: PASS.

- [ ] **Step 5: Commit.** Message: `feat(recipe): recognise a group's layout structurally`.

### Task 8: `arrangeGroup`

**Files:**
- Modify `src/recipe/arrange.ts` and `src/recipe/index.ts` (export `arrangeGroup`).
- Test: `test/recipe/arrange.test.ts`.

**Interfaces:**
- Produces `export function arrangeGroup(recipe: Recipe, groupId: string, choice: LayoutChoice): Recipe`.
  - A no-op returns `recipe` itself.
  - A real change:
    - replaces the group with `{ ...group, layout: { ...otherKeys, design, widths?, heights?, free? }, children: cellsOf(group) }`;
    - drops the placement keys `design`, `nrow`, `ncol`, `byrow`, `widths`, `heights` and `free`;
    - allocates nothing, so `nextId` is unchanged.

Steps:

- [ ] **Step 1: Write the failing tests.**
  - **No-op.** `arrangeGroup(r, root, { kind: 'grid', columns: 3 })` on the default three returns `r` itself (`toBe`), and so does `{ nrow: 2, ncol: 2 }` with Left.
  - **Fillable blank.** On `{ ncol: 2 }` with three plots, Left gives `design: 'AB\nCD'` with children `[p1, p2, p3]`, no `ncol`, and an unchanged `nextId`.
  - **Compaction.** `[p1, s2, p3]` with grid 2 gives children `[p1, p3]` and `design: 'AB'`.
  - **Keeps.** These survive deep-equal:
    - `guides`, `mergeLegends`, `tagLevel`, `axes` and `axisTitles` on the group;
    - every panel's title, `titlePosition`, notes, axes and annotations;
    - `recipe.annotation`, `pageNotes`, `links` and `options`.
  - **Structural sharing.** A sibling group outside the target is the same object.
  - **Nested group.** A nested group's own layout and children are the same object.
  - **Unplaced child.** A previously dropped child gets an area.
  - **Byrow.** `byrow` disappears.
  - **`free`.** The field is written ascending and is absent for Left.
  - **Refusals.** An unknown group gives `unknown-id`; a panel id gives `bad-value`; a spacers-only group gives `need-cells`; 27 cells give `too-many-cells`; an invalid choice gives `bad-value`. Each refusal leaves the deep-frozen input unchanged.
  - **Round trip.** `parseRecipe(JSON.parse(JSON.stringify(result)))` succeeds.

- [ ] **Step 2: Run the tests and watch them fail.** Expected: FAIL, because `arrangeGroup` is not exported.

- [ ] **Step 3: Implement** with `findNode`, `replaceAt`, `cellsOf`, `layoutFor` and `sameArrangement`. Validate the target and choice before building anything.

- [ ] **Step 4: Run the tests and watch them pass.** Expected: PASS.

- [ ] **Step 5: Commit.** Message: `feat(recipe): arrangeGroup rewrites one group's layout`.

### Task 9: Reset only the guides whose slot moved

**Files:**
- Modify `src/recipe/arrange.ts` and `src/editor/commands.ts`: `resetGuides` reuses `withoutGuides`.
- Test: `test/recipe/arrange.test.ts`.

**Interfaces:**
- Produces, internal:

  ```ts
  /** `node` without stored legend and colour-bar positions: a panel's `legend` and `colorbars`; a composition's `legend` and its whole subtree's. */
  export function withoutGuides(node: RecipeNode): RecipeNode
  ```

- `arrangeGroup` applies `withoutGuides` to each cell whose slot rectangle changed. Slot rectangles are compared in a reference container `FULL_RECT`, using `areaRect`, `resolveGap` with the recipe's `options.gap` (defaulting to `DEFAULT_GAP`, and explicit when the recipe sets it) and `trackSizes`, with a tolerance of 1e-9.
- A cell also counts as moved when it was unplaced before, or when its isolation changed.
- If either side throws `TrackSpaceError`, compare both sides structurally (positions/spans, track counts and relative weights on the relevant axes, isolation and occupancy). Zero-gap rectangles alone can hide a move across real gutters. Never let the guide-cleanup estimate block repair of an old invalid layout; editor projection independently decides whether the new layout fits.
- The target group's own `legend` is kept.

Steps:

- [ ] **Step 1: Write the failing tests.**
  - **Unmoved slots.** Left `AB\nCD` → Right `AB\n#C` clears only p3's `legend`, and p1's and p2's survive.
  - **Isolation change.** A hand-authored `AB\nCC` → Full (the same rectangles, with C now isolated) clears only p3's guides.
  - **Everything moves.** A row of three → grid 1 clears all three panels' guides.
  - **No-op.** A repeat pick keeps every guide, and the object is the same.
  - **Nested group.** When a moved nested group's slot changes, its panels' `colorbars` and its own collected `legend` are cleared. The target group's `legend` survives.
  - **Previously unplaced.** A previously dropped child with a stored legend loses it.
  - **Fallback.** `options.gap: { x: 0.3 }` with seven plots, Full in 4: no throw, and the comparison uses the structural fallback. Also exercise the reverse change from the oversubscribed old layout to a feasible one.

- [ ] **Step 2: Run the tests and watch them fail.** Expected: FAIL, with guides surviving moved slots.

- [ ] **Step 3: Implement** `withoutGuides` and the comparison. Point `resetGuides` in `commands.ts` at `withoutGuides`, keeping its behaviour.

- [ ] **Step 4: Run** `npx vitest run test/recipe/arrange.test.ts` and `npm test`. Expected: PASS, with the existing reset-guides tests unchanged.

- [ ] **Step 5: Commit.** Message: `feat(recipe): reset guides only where the slot moved`.

**Gate M3.** Reviewers check §1, §3 and gate 2's pure part.

---

## M4 — Editor commands

### Task 10: `editor.arrange` and `editor.layoutTarget`

**Files:**
- Modify:
  - `src/editor/types.ts` (`Editor`, `NoChangeCode`);
  - `src/types.ts` (`ComposeWarningCode` adds `'guides-reset'`);
  - `src/editor/commands.ts` (`commands.arrange`);
  - `src/editor/editor.ts` (wiring, about line 395).
- Test: `test-render/editor-layout.test.ts`.

**Interfaces:**
- Consumes `arrangeGroup`, `currentChoice`, `cellsOf`, `lowestGroup` and `layoutFor`.
- Produces:

  ```ts
  // Editor
  /** Applies `choice` to the lowest group holding the selection (the root with none), as one undo step (cause `arrange`). */
  arrange(choice: LayoutChoice): CommandResult
  /** The group `arrange` acts on now, its cells, its fillable blanks (spacers plus declared vacancies), and the choice that describes it. */
  layoutTarget(prefer?: LayoutChoice): { group: string; cells: number; blanks: number; current?: LayoutChoice }
  // NoChangeCode adds 'already-arranged'
  ```

- `commands.arrange` decides the outcome:
  - **Unchanged:** `already-arranged`, "The plots are already laid out that way."
  - **Applied:** "Layout changed.", plus " N empty slot(s) removed." when vacancies actually disappear. Compare old and proposed vacancy positions; equally many vacancies can move. Preview original count and proposed `slots − cells` separately. Preserve a no-op's existing spacer IDs.
  - **Guides reset:** a `guides-reset` warning, "The moved legends and colour bars of B and C returned to their automatic places.", with `panels` holding the owner ids. Owners are named once: panels by tag, groups by id.
  - **No room:** before committing, `ctx.project(next)`. Catch track-space exhaustion specifically (existing `TrackSpaceError`), with actionable `invalid-size` feedback. Preserve the reason of any other expected projection/validation failure. Project only a changed candidate, with the same source map, size, and effective options used by the current editor. Refusal emits no change and preserves Redo.
  - **Other refusals:** `RecipeError` codes pass through `caught`.

Steps:

- [ ] **Step 1: Write the failing browser tests.** Use `describe.each` on both bundles, with `apiCommand` and `withEditor`.
  - **Repeat pick.** On the default demo, `arrange({ kind: 'grid', columns: 3 })` returns `{ ok: true, changed: false, code: 'already-arranged' }`. There is no change event, and `canUndo` is unchanged.
  - **Applied.** Capture the starting recipe and selection; `arrange({ kind: 'grid', columns: 2, lastRow: 'center' })`:
    - returns `changed: true` with message `Layout changed.`;
    - sets `root.layout` to `{ design: 'AABB\n#CC#', free: [2] }`;
    - keeps the selection;
    - one Undo restores the original document (including its tag annotation, guide positions and stable IDs); Redo reapplies. Separately edit, save and reopen a panel title, a panel note and a page note through a shape change. Check positions in the visible drawing and export.
  - **Nested target.** In the nested demo with p6 selected, explicitly pick one column to change g5 only. Select across g2/g5 and verify the root is targeted and the subgroups remain intact.
  - **Refusals:**
    - `need-cells` after removing every plot;
    - `too-many-cells`, reason containing `28`, for 26 plots with Left in 4 columns;
    - `bad-value`, reason "A centred last row needs equal columns.", for Centre with 2:1.
  - **Pending render** (Review Focus 3). With `delay: true` and `__holdNextRender`, the pick returns `not-ready`. History and recipe are unchanged.
  - **Impossible gap.** A recipe with `options.gap: { x: 0.1 }` and seven plots, then Full in 4, returns `invalid-size`. Recipe, history and the drawn figure are unchanged.
  - **Guide reset.** In the bars demo, `setLegendPosition` on the legend panel, then grid 1. The warnings include `guides-reset` naming that panel, and Undo restores the position exactly.
  - **`layoutTarget()`:**
    - on the default demo: `{ group: <root id>, cells: 3, blanks: 0, current: { kind: 'grid', columns: 3, lastRow: 'left', proportion: 'equal' } }`;
    - after removing B with keepSlot: `cells: 2, blanks: 1, current: undefined`. Count only actual drop targets, not spacers beyond the declared capacity of a custom design. Handle a group of zero cells without calling `wrapDims(0)`.

- [ ] **Step 2: Run the tests and watch them fail.** Run: `npx tsup && npx vitest run --config vitest.render.config.ts test-render/editor-layout.test.ts`. Expected: FAIL, because `arrange` is not a function.

- [ ] **Step 3: Implement** the types, `commands.arrange`, and `api.arrange` (`run('arrange', …)`). Make `api.layoutTarget` a pure read over `history.current` and `selection`.

- [ ] **Step 4: Run the tests and watch them pass.** Expected: PASS on both bundles.

- [ ] **Step 5: Commit.** Message: `feat(editor): arrange and layoutTarget`.

### Task 11: Equal sizes and Make uniform check what is drawn first

**Files:**
- Modify `src/editor/commands.ts`: `equalSizes` at about line 239, `makeUniform` at about line 273.
- Test: `test-render/checks/commands.ts` (two new checks) and `test-render/editor-commands.test.ts`.

**Interfaces:**
- Consumes the existing `sizesEqual`, `projectedSizes`, `appearanceMatches` and `ctx.project`. Produces no new names.

Steps:

- [ ] **Step 1: Write the failing checks.**
  - **`editorEqualWidthsSpanning`.** Use plain plots on A/B and the legend on isolated C; select **A and B** to prove spanning equal-width holders are accepted. Separately select A and C in a no-guide fixture when testing all three equal. A and C in the legend fixture can legitimately differ.
    - Equal widths → `already-equal`, where today it returns `spans-tracks`.
    - Equal heights → `already-equal`.
    - Start a fresh four-plain-plot fixture, arrange Featured left at Equal, select A and B. Equal widths → `already-equal`; Equal heights → `spans-tracks`.
  - **`editorUniformAppearance`:**
    - In the `collect` demo, seed a different `tickfont` on one plot with `setAxisStyle`. Make uniform → `changed: true`, "Plots made uniform.", the styles now match, and the drawn sizes are unchanged.
    - On Featured left, A and B with different styles: Make uniform → `spans-tracks`. The recipe is unchanged, so the styles are untouched.
    - In the `nested` demo, p3 and p6, with p6 given a larger tickfont. Matching it changes axis-label room, and so the guide strips across the nesting. Prove the style-only candidate actually changes at least one selected plot's measured width/height; use right-axis labels beside a guide if the stock nested fixture has no effect. After Make uniform, the result's claim matches the committed drawing. "Plots made uniform." means the drawn widths and heights agree to 1e-9; `layout-limited` means they do not.
  - Register both checks (Coverage registry): `editor-equal-widths-spanning` and `editor-uniform-appearance`.

- [ ] **Step 2: Run the checks and watch them fail.** Expected: FAIL. Equal sizes returns `spans-tracks`.

- [ ] **Step 3: Implement.**
  - **Equal sizes:**
    1. Retain selection-count, known/placed panel, distinct-ID and dimension checks; missing or undrawn panels cannot prove equality.
    2. If `sizesEqual(ctx, dimensions)`, return `already-equal`.
    3. Otherwise call the pure `equalSizes`.
  - **Make uniform:**
    1. Compute `styled`.
    2. If `styled === ctx.recipe`, sizes are equal when `sizesEqual` holds; otherwise use `ctx.project(styled)`.
    3. If the sizes are equal: `done(styled, 'Plots made uniform.', already-uniform)`.
    4. Otherwise run `equalSizes(styled, both)`. A throw refuses with nothing committed.
  - Retain the existing final projected-size check, `sizes-not-equal`/`layout-limited` feedback and `missingSources` warnings. If appearance cannot be verified for a missing source and the recipe does not change, report that limitation rather than `already-uniform`. Compare candidate rects for every selected ID; do not treat an empty or incomplete measurement as equal.

- [ ] **Step 4: Run** the checks plus the existing `editor-equal-sizes`, `editor-make-uniform`, `editor-already-done*` and `editor-layout-limited`. Expected: PASS.

- [ ] **Step 5: Commit.** Message: `fix(editor): size commands check the drawn sizes first`.

**Gate M4.** Reviewers check §4, §5 and gate 4's command part.

---

## M5 — Demo Layout panel

### Task 12: The visible Layout control

**Files:**
- Create `examples/editor/layout-panel.js`.
- Modify `examples/editor/index.html` (a toolbar button and the `picker` demo), `examples/editor/sources.js` (`pickerSources`) and `test-render/serve.ts` (add `'picker'` to `DemoRecipe`).
- Test: `test-render/checks/layout.ts`.

**Interfaces:**
- Produces `mountLayoutPanel({ api, editor, toolbar, show, report })` in `layout-panel.js`, where `editor` is `() => Editor`. It creates:
  - a `Layout` button that opens and closes `<section id="layout-panel" aria-labelledby="layout-heading">`;
  - the heading "Layout of the whole figure" for the root, or "Layout of group g5";
  - one thumbnail `<button aria-pressed>` per `layoutChoices(cells)` family. Its labels are "1 column", "N columns" and "Featured left/right/top/bottom". It previews the exact valid choice its button will apply as a CSS grid, with letters below n shaded, letters at n or above outlined, and `#` plain;
  - "Last row" (Left/Centre/Right/Full) buttons, shown only when `cells % columns !== 0`;
  - ratio buttons (Equal/2:1/1:2), labelled "First column : other columns", "First row : other rows" or "Featured column : other column" / "Featured row : other row";
  - before a real pick, include its proposed fillable blank count in the thumbnail's accessible description and visible on focus, alongside the current blank count. `#` counts as none. Do not clear the current layout when there are zero or over-limit choices; display the reason;
  - "Custom layout" when `current` is undefined.
- `pickerSources`: `a` and `b` plain scatters; `c` a two-entry legend ("one"/"two"); `h` a heatmap with a colour bar. The `picker` demo is `createRecipe(['a', 'b', 'c'])`.
- A newly selected family starts Left/Equal where valid. If Left exceeds 26 slots, use Right/Equal as the initial valid variant and show that exact thumbnail (e.g. 26 in four columns). Selecting the already active family retains its current valid alignment and ratio. Switching between equivalent families updates transient intent even when there is no history/change/render event. Then the person sets alignment or ratio separately; each real edit is one undo step. Pressing Centre while 2:1 or 1:2 is active sends `{ lastRow: 'center', proportion: 'equal' }`. A variant `layoutFor` refuses is disabled, with its reason as visible text.
- The panel remembers the last family picked (`prefer`) while `layoutTarget(prefer).current` still equals it. Refresh on actual state changes and on a successful alias-only click, preserving keyboard focus by control identity. Bind subscriptions to the current editor on Reopen and discard the previous subscriptions and stale group preference. Repeated opens must not duplicate actions or listeners.
- A click re-reads `layoutTarget()`. If the group, cell count or rendered recipe has changed since the control was drawn, it re-renders and shows "The selection changed; pick again for group g5." instead of applying.
- Escape closes the panel and returns focus to Layout.

Steps:

- [ ] **Step 1: Write the failing checks** in `test-render/checks/layout.ts`. All of them use visible controls through `getByRole`, real clicks and keys, and `statusText`.
  - **`editorLayoutShapes`.** Open Layout, click "2 columns", then "Centre". The status shows "Layout changed.". `plotBox` of A and B agree within 1 px, and C's allocated slot is centred in the group's plotting frame within 1 CSS px on this symmetric fixture. Do not compare it to the outer page or assume its data rectangle is centred once its own legend is placed.
  - In the shape check, also cover the 26-in-four fallback, Custom → unchanged history on open, and pressing an already active non-default family without resetting it.
  - **`editorLayoutRatio`.** Start from grid Full at Equal, click its Featured bottom alias (no new undo entry), then "2:1". The bottom plot's height is about twice the top plots' (ratio 2 ± 0.1). The ratio group is labelled "Featured row : other row".
  - **`editorLayoutCentreEqual`.** Click "2 columns", "2:1", then "Centre". The recipe shows Centre with no `widths`. One Undo returns to `{ design: 'AB\nCD', widths: [2, 1] }`.
  - **`editorLayoutCustom`.** Set up `design: 'AAB\nCDD'` through `applyOp`, then open Layout. The panel shows "Custom layout", no thumbnail is pressed, and the recipe JSON and `canUndo` are unchanged.
  - **`editorLayoutKeyboard`.** Tab to Layout, press Enter, Tab to "1 column", press Enter. The status updates; use another picker control from the keyboard after the redraw to prove focus survived. Escape closes the panel, and `document.activeElement` is the Layout button.
  - **`editorLayoutTarget`.** In the nested demo, open the panel with nothing selected; it says "whole figure". Select p6; the heading becomes "group g5". A click on a thumbnail drawn for the root before the selection event is not applied to g5.
  - **`editorLayoutMarkAfterUndo`** (Review Focus 5). Pick "1 column", then Undo. The pressed thumbnail is "3 columns".
  - Register all seven checks (Coverage registry).

- [ ] **Step 2: Run them and watch them fail.** Run: `npx tsup && npx vitest run --config vitest.render.config.ts test-render/editor-layout.test.ts`. Expected: FAIL, because there is no Layout button.

- [ ] **Step 3: Implement** `layout-panel.js` and the wiring in `index.html`, keeping the existing toolbar order and adding Layout after Make uniform.

- [ ] **Step 4: Run them and watch them pass** on both bundles. Then run the whole render suite, since the toolbar grew.

- [ ] **Step 5: Commit.** Message: `feat(demo): Layout panel`.

### Task 13: Editor geometry and the walkthrough

**Files:**
- Test: `test-render/checks/layout.ts` (three checks) and `e2e/02-editor.e2e.ts`, through the registry.

**Interfaces:**
- Consumes Tasks 10–12. Produces no new names.

Steps:

- [ ] **Step 1: Write the checks** on the `picker` demo.
  - **`editorLayoutIsolatedSlot`:**
    - After Centre, A and B have equal drawn widths (±1 px), and C's legend lies inside C's card and right of its plot.
    - Record A's and C's occurrence IDs and bounding boxes before the drag. Body-drag C onto A. Verify both exchanged slots and their new DOM positions, with `free: [2]` still on the group.
    - Remove the plot in slot 2 with its ×. `free` stays `[2]`. Refill it via the real Add control. The demo chooses the first source not shown; after swapping C with A and removing A it normally chooses `a`, while `c` is still present above. Assert the actual source and new occurrence ID. Separately put a guide-bearing source back in slot 2 and vary its guide; the upper peers stay equal. Do not alter demo source-selection policy to satisfy this test.
    - Select the actual new bottom occupant by its ID: its card's box equals its cell's px box within 1 px.
    - Export SVG: A and B have equal widths in the SVG plot clip rects.
  - **`editorLayoutRefill`.** Pick "2 columns" (Left). D shows "Add a plot here". Removing B and adding into B's blank refills it. Undo goes back step by step.
  - **`editorLayoutWalkthrough`.** Using visible controls only, run shape, ratio, centre in one step, remove/refill, Undo, Redo, Save, Reopen and Export PNG/SVG. Check actual downloaded formats, dimensions and nonblank content, plus panel geometry in SVG against the reopened drawing. Reuse the existing download/export tests and PNG checks. A status message alone does not verify an export. Node API and browser examples both use the real public entry points.
  - Register all three checks. The editor count reaches 94: 2 from Task 11, 7 from Task 12 and these 3.

- [ ] **Step 2: Run them.** Expected: they pass if Tasks 4–12 are right. If they pass at once, show the oracle bites: with `free` deleted from the preset, `editorLayoutIsolatedSlot` must fail. Then restore it.

- [ ] **Step 3: Run** `npm run test:render`. Expected: PASS.

- [ ] **Step 4: Commit.** Message: `test(editor): isolated slots and the layout walkthrough`.

**Gate M5.** Reviewers check §6 and gate 4's UI part.

---

## M6 — R comparison, documentation and release check

### Task 14: Four predeclared R cases

**Files:**
- Create `bench/picker-cases.ts`.
- Modify:
  - `bench/plots.ts` (`p_l1`, `p_l2`);
  - `bench/cases.ts` and `bench/compare.ts` (allow the picker row group in both Case and ParityRow without adding to the original CASES list);
  - `bench/r/parity.R` (`guides.owners`, the unfreed control);
  - `e2e/03-parity.e2e.ts` (cases.json, verdicts, report section);
  - `bench/report.ts`, `e2e/06-report.e2e.ts` and `e2e/evidence.ts` (consume and gate fresh picker evidence for **both** bundles).
- Test: `test/bench/compare.test.ts` and `test/bench/picker-cases.test.ts`.

**Interfaces:**
- Produces `export const PICKER_CASES: ReadonlyArray<Case & { peers: number[] }>`. `peers` lists the reading-order panel numbers whose drawn widths must agree within 1 px on both sides.
- Produces the observation `guides.owners`: a comma-joined, sorted list with one entry per guide container.
  - The entry is the reading-order number of its panel, or `scope` for a verified collected guide. Group sub-guides before counting containers. Emit the observation once per container. Pin expected values independently: centred three = `3`, centred five = `4,5`; equality of two empty or ambiguous lists cannot pass.
  - **R:** the generic `ROOT::layout` prefix matches several panels. For these fixtures read the occurrence index on the anchored `free_panel-N.` ancestor, or the numbered `guide-box-right-N.` (or other side) in the unfreed control. Map the occurrence to the measured reading order. Compare whole viewport components; ambiguous or unmatched private guides fail. Never silently label them `scope`. A probe of the R 1.3.2 five-panel fixture found `free_panel-4` and `free_panel-5`; without `free()`, the guides were numbered siblings under `ROOT::layout`.
  - **JS:** reuse the container grouping and half-pixel cell hit rule in `guideContainers`, retain each group's owner, and map its panel ID into measured reading order. Keep the existing count API for current callers. Test with an unowned/ambiguous box and with reversed input order.

Steps:

- [ ] **Step 1: Write the failing tests.**
  - `CASES` still has 41 entries and a 21 / 0 / 20 tally.
  - `PICKER_CASES` has these four ids, declared before measuring:

    | id | R | JS layout | required | peers | expected |
    |---|---|---|---|---|---|
    | `picker-full-3in2` | `wrap_plots(p1, p2, free(p1), design = "AB\nCC")` | `{ design: 'AB\nCC', free: [2] }` | `[]` | `[1, 2]` | match |
    | `picker-centre-legend` | `wrap_plots(p1, p1, free(p_l2), design = "AABB\n#CC#")` | `{ design: 'AABB\n#CC#', free: [2] }` | `['guides.owners']` | `[1, 2]` | match |
    | `picker-featured-1to2` | `wrap_plots(p1, p2, p1, design = "AC\nBC", widths = c(1, 2))` | `layoutFor({ kind: 'featured', side: 'right', proportion: '2:1' }, 3)` | `[]` | `[]` | match |
    | `picker-centre-5` | `wrap_plots(p1, p1, p1, free(p_l1), free(p_l1), design = "AABBCC\n#DDEE#")` | `{ design: 'AABBCC\n#DDEE#', free: [3, 4] }` | `['guides.owners']` | `[1, 2, 3]` | match |

  - For `picker-featured-1to2`, the case name is **left:right column widths**. The right featured plot has twice a left peer's plotting width. Assert the ratio within each renderer and verify the tall plot spans both rows. Only the picker API expresses the ratio featured:other.
  - **The unfreed control** (the `short-label-control` pattern). For `picker-centre-legend`, `parity.R` also measures `wrap_plots(p1, p1, p_l2, design = "AABB\n#CC#")`. It stores `unfreedPeerGapPx` as B's width minus A's. The e2e asserts it is greater than 20 px in R, that the JS control's gap is also greater than 20 px, and that the freed peers agree within 1 px on both sides.

- [ ] **Step 2: Run the unit tests and watch them fail.** Run: `npx vitest run test/bench`. Expected: FAIL, because `PICKER_CASES` is missing.

- [ ] **Step 3: Implement.**
  - **Plots.** `p_l1` and `p_l2` are `cyl` vs `qsec` with two traces, `'0'` and `'1'`, each with `showlegend: true`. The legend titles are `as.factor(vs)` and `a very looooooong legend title`.
  - **Measurement.** Add the `guides.owners` measurement only where requested on both sides. Assert peer counts before comparisons and compare actual A/B/C viewport rectangles in all four cases, not both sides' compose metadata. Write `PICKER_CASES` into cases.json after `CASES`.
  - **Report and evidence.** Persist four keyed picker verdicts/observations in a separate artifact per bundle. `06-report` must reject missing, stale, duplicated or failing picker evidence on either bundle before publishing the candidate report. Use the existing clean-run evidence and report-success publication path. Add a test removing only Plotly 4's picker result: the existing `area === 'benchmark'` default requires only Plotly 2 for most IDs. Explicitly require both bundles for `benchmark-picker-parity`. The existing 41-case and upstream-guide tallies stay separate.
  - **Before relying on owners,** check each of the four R PNGs by eye against the owner numbers.

- [ ] **Step 4: Register** `benchmark-picker-parity`, its passing walkthrough on **both** bundles, the evidence requirement and the updated benchmark count (4) together before the full run. Run `npx vitest run test/bench`, then `npm run e2e` alone, with R. Expected:
  - the 41 cases keep their 21 / 0 / 20 tally;
  - the four picker cases are measured.
  - Font/pixel differences alone do not override the declared geometry/owner checks. A genuine semantic mismatch fails the predeclared expectation. Record its measured values and cause for review; leave the gate red until corrected or a scoped expectation change is explicitly accepted. Never relax tolerances or relabel evidence automatically.

- [ ] **Step 5: Verify** the original report section still has exactly 41 cases, and the separate picker section contains these four exact IDs, peer checks, and owners from this run.

- [ ] **Step 6: Commit.** Message: `bench: layout picker cases against R free()`.

### Task 15: Documentation, version and the final run

**Files:**
- Modify `README.md` ("Building a figure", "Recipes", "Editor", "Not supported yet") and the package version in both `package.json` and `package-lock.json` (0.5.0), without creating a tag or publishing.
- Reuse `test-render/editor-m3-fixes.test.ts` for built-entry checks and verify the package as a consumer from a packed tarball in a temporary directory.

Steps:

- [ ] **Step 1: Write the failing export assertions.**
  - The core entry exports `layoutChoices`, `layoutFor` and `arrangeGroup`.
  - The types `LayoutChoice`, `LastRow`, `Proportion`, `FeaturedSide`, `LayoutFamily` and `LayoutPreset` compile from `js-patchwork`.
  - An editor instance has `arrange` and `layoutTarget`.
  - In an isolated consumer compile a NodeNext ESM and CJS example through the package `exports`: pass `free: [2]` to the supported layout, use a `LayoutChoice` with `Editor.arrange`/`layoutTarget`, then import and require both installed entry points at runtime. Shared declaration chunks are valid; never grep emitted declaration text.

- [ ] **Step 2: Run the assertions and watch them fail where documentation or exports are missing.** Then fill them in.

- [ ] **Step 3: Update the README.**
  - **Building a figure:** `{ design: 'AABB\n#CC#', free: [2] }` with one sentence on what it does, and `layoutFor` used with `wrap` after separating preset metadata from layout. Explain that these are private guide strips, not all R `free()` semantics.
  - **Editor:** `arrange`, `layoutTarget`, `already-arranged`, the `guides-reset` warning, and the 26-slot limit.
  - **Recipes:** the downgrade. js-patchwork 0.4.0 refuses `layout.free` at its path; remove that key to keep the design and weights with the old guide spacing.
  - **Not supported yet:** general `free()` (label and space modes, sides), draggable dividers and physical units.
  - **Known limits:** the many-track Full (7 in 4 columns needs 12 tracks), and offset peers' data widths.

- [ ] **Step 4: Run the release check.** Run `npm run typecheck`, `npm test`, `npm run test:render`, then `npm run e2e` alone with R. Record the verified source revision or tree, feature counts `[24, 94, 1, 4]`, suite-specific skips and both R result sets. The existing headless `legends.test.ts` Plotly-4-only case intentionally skips its Plotly 2 instance; expect no new skips and no disabled picker checks. Run the final checks again if a gate fix changes the source.

- [ ] **Step 5: Commit.** Message: `docs: layout picker, free guide space and 0.5.0`.

**Gate M6.** Reviewers check §8, gates 5–6 and the whole branch. Then superpowers:finishing-a-development-branch. Merge, push and publish wait for the maintainer.
