# plotly-compose v0.1 Implementation Plan

> **Execution choice:** Native, in one session. Begin implementation and the planned commits only after the maintainer authorizes starting.

**Goal:** Ship `plotly-compose` v0.1, a pure TypeScript library that composes Plotly figures into one figure using patchwork's layout semantics.

**Architecture:**
- A composition is an immutable tree (`panel`, `spacer` and `composition` nodes) built with `plot`, `wrap`, `row`, `column` and `annotate`.
- `compose()` walks the tree:
  1. resolves each composition's grid (wrap_dims, design strings, byrow) into cell rectangles in paper space;
  2. remaps every panel's axes and references into its cell;
  3. merges figure-level settings with conflict rules;
  4. adds tags and annotations, deduplicates collected legends;
  5. returns one `{ data, layout, warnings }`.
- Each concern lives in its own small module with a pure function.

**Tech Stack:**
- TypeScript (latest 5.x), tsup (ESM + CJS + `.d.ts`), Vitest 5.1.1, Node 22.12+ on the Node 22 LTS line for the development baseline.
- Dev-only: `playwright-core` and `plotly.js-dist-min` at 2.35.2 and 4.3.0, for render tests.

**Spec:** `docs/superpowers/specs/2026-11-23-plotly-compose-design.md`

## Global Constraints

- **Package and repo:** the package name is `plotly-compose`; the repo is `easyCris-software/js_patchwork`. The licence is MIT, and the LICENSE credits patchwork (Thomas Lin Pedersen, MIT) for the layout semantics. No patchwork source is copied.
- **Runtime:** zero runtime dependencies. Nothing in `src/` imports plotly.js, React or DOM APIs.
- **Branching:** before Task 1, commit the spec and this plan to `main` as the repo's first commit, then work on branch `feat/v0.1`.
- **Immutability:**
  - Inputs are never mutated. Output traces are shallow copies.
  - Data arrays are shared by reference. Tests assert this with `toBe`.
  - Builders return new objects.
- **Output references:**
  - An axis-id value in output matches `/^[xy]\d*$/` (where `x1` is normalised to `x`), rather than a layout key like `yaxis2`. Preserve valid non-axis sentinels and ` domain` suffixes by attribute.
- **Coordinate conventions:**
  - Paper space is `[0,1]`, with y bottom-up.
  - Grid areas are 1-based and inclusive (`t, l, b, r`), with rows counted top-down.
- **Defaults:**
  - `gap = { x: 0.08, y: 0.1 }`, as fractions of the whole figure, the same size at every nesting level. Only omitted gaps are capped, per composition, at `0.5 × container span / (tracks − 1)`. Explicit gaps are never capped (spec §4).
  - `margin = { t: 40, r: 20, b: 50, l: 60 }`; a title adds 30 to `t`, a subtitle 20 to `t`, a caption 30 to `b`
  - `onModeConflict = 'refuse'`
  - `byrow = true`, `guides = 'auto'`, `tagLevel = 'keep'`
- **Error codes** (`ComposeError.code`): `grid-too-small`, `design-ragged`, `design-not-rectangular`, `invalid-area`, `invalid-size`, `unsupported-subplot`, `mode-conflict`, `panel-grid`, `unsupported-feature`, `duplicate-panel-id`.
- **Warning codes:** `dropped-panels`, `figure-key-conflict`, `nested-annotation-ignored`.

## Review Focus

1. **easyCris-style panels:**
   - A paper-referenced title annotation must land inside its cell exactly once.
   - Bracket shapes on `x`/`y` must follow their panel's new axes without moving in data coordinates.
   - Tests: Task 7 `transforms paper references into the cell exactly once` and Task 11 `keeps a bracket shape attached to its panel`.
2. **A panel that already has a secondary y-axis** (`yaxis2.overlaying = 'y'`) must keep its overlay on the remapped primary axis. Test: Task 7 `remaps overlaying secondary axes`.
3. **Category axes linked with `matches`/`scaleanchor` inside one panel** must stay linked to the remapped ids, with `categoryarray` preserved. Test: Task 7 `remaps matches and scaleanchor inside a panel`.
4. **Nine panels of 100 000 points:**
   - Composing must not copy arrays and must stay fast.
   - Test: Task 11 `shares the data arrays of nine dense panels`.
5. **A stacked-bar panel next to a bar panel that never set `barmode`** must refuse, because the missing value means Plotly's `group`. Test: Task 8 `treats a missing barmode as Plotly's default`.

---

### Task 1: Scaffold, errors and the default grid rule

**Files:**
- Create: `package.json`, `tsconfig.json`, `vitest.config.ts`, `tsup.config.ts`, `.gitignore`, `LICENSE`
- Create: `src/errors.ts`, `src/grid.ts`
- Test: `test/grid.test.ts`

**Interfaces:**
- Produces:
  - `type ComposeErrorCode = 'grid-too-small' | 'design-ragged' | 'design-not-rectangular' | 'invalid-area' | 'invalid-size' | 'unsupported-subplot' | 'mode-conflict' | 'panel-grid' | 'unsupported-feature' | 'duplicate-panel-id'`
  - `class ComposeError extends Error { readonly code: ComposeErrorCode; readonly panels: string[]; constructor(code, message, panels = []) }` with `name = 'ComposeError'`
  - `wrapDims(n: number, nrow?: number, ncol?: number): { nrow: number; ncol: number }`

- [ ] **Step 1: Scaffold the package**

- **`package.json`:**
  - `"name": "plotly-compose"`, `"version": "0.0.0"`, `"type": "module"`, `"license": "MIT"`, `"sideEffects": false`, `"engines": { "node": ">=20" }`, `"files": ["dist"]`
  - `exports` with `import: ./dist/index.js`, `require: ./dist/index.cjs` and matching declaration conditions for both import and require (`.d.ts` and `.d.cts` for a `type: module` package). Verify the actual filenames in the packed consumer test
  - Scripts:
    - `"build": "tsup"`
    - `"test": "vitest run"`
    - `"test:render": "vitest run --config vitest.render.config.ts"`
    - `"typecheck": "tsc --noEmit"`
  - devDependencies: `typescript` (latest 5.x, since tsup's d.ts build targets 5.x), `vitest@5.1.1`, `tsup`. Commit the lockfile.
- **`tsconfig.json`:** `strict`, `noUncheckedIndexedAccess`, target `ES2022`, module `ESNext`, moduleResolution `Bundler`, include `src`, `test` and `test-render`. Import Vitest helpers explicitly in every test file.
- **`vitest.config.ts`:** includes `test/**/*.test.ts`.
- **`tsup.config.ts`:** entry `src/index.ts`, formats `esm` and `cjs`, `dts: true`, `clean: true`.
- **`.gitignore`:** `node_modules`, `dist`.
- **`LICENSE`:** MIT, `Copyright (c) 2026 easyCris-software`, followed by: "Layout semantics follow the R package patchwork by Thomas Lin Pedersen (MIT). No patchwork source code is included."

Run: `npm install`
Expected: installs with no errors.

- [ ] **Step 2: Write the failing test**

```ts
// test/grid.test.ts
import { describe, expect, it } from 'vitest'
import { wrapDims } from '../src/grid'
import { ComposeError } from '../src/errors'

describe('wrapDims', () => {
  it.each([
    [1, 1, 1], [2, 1, 2], [3, 1, 3], [4, 2, 2], [5, 2, 3], [6, 2, 3], [7, 3, 3], [9, 3, 3],
    [10, 3, 4], [12, 3, 4], [13, 4, 4], [16, 4, 4], [17, 4, 5], [20, 4, 5], [25, 5, 5], [30, 5, 6],
  ])('matches ggplot2::wrap_dims for %i plots', (n, nrow, ncol) => {
    expect(wrapDims(n)).toEqual({ nrow, ncol })
  })
  it('derives the missing dimension', () => {
    expect(wrapDims(5, 5)).toEqual({ nrow: 5, ncol: 1 })
    expect(wrapDims(5, undefined, 2)).toEqual({ nrow: 3, ncol: 2 })
    expect(wrapDims(5, 2)).toEqual({ nrow: 2, ncol: 3 })
  })
  it('refuses a grid too small for the plots, or nothing to place', () => {
    expect(() => wrapDims(5, 2, 2)).toThrow(expect.objectContaining({ code: 'grid-too-small' }))
    expect(() => wrapDims(0)).toThrow(ComposeError)
  })
})
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npx vitest run test/grid.test.ts`
Expected: FAIL, because `../src/grid` does not exist.

- [ ] **Step 4: Implement `src/errors.ts` and `wrapDims` in `src/grid.ts`**

The default comes from `grDevices::n2mfrow`, transposed as `ggplot2::wrap_dims` does:

```ts
const [a, b] = n <= 3 ? [n, 1] : n <= 6 ? [Math.floor((n + 1) / 2), 2]
  : n <= 12 ? [Math.floor((n + 2) / 3), 3]
  : [Math.ceil(Math.sqrt(n)), Math.ceil(n / Math.ceil(Math.sqrt(n)))]
return { nrow: b, ncol: a }
```

- Validate positive safe-integer dimensions, finite positive weights, and finite nonnegative gaps; cover NaN, Infinity and a 20-column row with omitted gap. Resolve the default gap cap per composition, counting its actual tracks.
- With only one dimension given, the other is `ceil(n / given)`.
- `n < 1`, or `nrow * ncol < n`, throws `ComposeError('grid-too-small', …)`.

- [ ] **Step 5: Run test to verify it passes**

Run: `npx vitest run test/grid.test.ts`
Expected: PASS (18 tests).

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json tsconfig.json vitest.config.ts tsup.config.ts .gitignore LICENSE src test
git commit -m "feat: scaffold plotly-compose with the wrap_dims grid rule"
```

---

### Task 2: Types and tree builders

**Files:**
- Create: `src/types.ts`, `src/tree.ts`, `test/helpers.ts`
- Test: `test/tree.test.ts`

**Interfaces:**
- Produces in `src/types.ts`:

```ts
export type Trace = { type?: string; xaxis?: string; yaxis?: string; [key: string]: unknown }
export type Layout = { [key: string]: unknown }
export interface Figure { data: Trace[]; layout?: Layout }
export interface Rect { x0: number; x1: number; y0: number; y1: number }
export interface Area { t: number; l: number; b: number; r: number }
export type TagCode = 'A' | 'a' | '1' | 'I' | 'i'
export type TagLevel = TagCode | readonly string[]
export type GuidesMode = 'auto' | 'collect' | 'keep'
export interface LayoutSpec { ncol?: number; nrow?: number; byrow?: boolean; widths?: number[]; heights?: number[]; design?: string | Area[]; guides?: GuidesMode; tagLevel?: 'keep' | 'new' }
export interface AnnotationSpec { title?: string; subtitle?: string; caption?: string; tagLevels?: TagCode | readonly TagLevel[]; tagPrefix?: string; tagSuffix?: string; tagSep?: string }
export interface PanelNode { kind: 'panel'; figure: Figure; id?: string }
export interface SpacerNode { kind: 'spacer' }
export interface CompositionNode { kind: 'composition'; children: Node[]; layout: LayoutSpec; annotation?: AnnotationSpec }
export type Node = PanelNode | SpacerNode | CompositionNode
export type ComposeWarningCode = 'dropped-panels' | 'figure-key-conflict' | 'nested-annotation-ignored'
export interface ComposeWarning { code: ComposeWarningCode; message: string; panels?: string[] }
export interface ComposeOptions { gap?: { x?: number; y?: number }; margin?: { t?: number; r?: number; b?: number; l?: number }; width?: number; height?: number; onModeConflict?: 'refuse' | 'first' }
export interface ComposeResult { data: Trace[]; layout: Layout; warnings: ComposeWarning[] }
```

- Produces in `src/tree.ts`:
  - `isFigure(value: unknown): value is Figure`: an object with an array `data` and no `kind`
  - `toNode(child: Node | Figure): Node`
  - `plot(figure: Figure, opts?: { id?: string }): PanelNode`
  - `spacer(): SpacerNode`
  - `wrap(children: Array<Node | Figure>, layout?: LayoutSpec): CompositionNode`
  - `row(...children: Array<Node | Figure>): CompositionNode`, which is `wrap(children, { nrow: 1 })`
  - `column(...children: Array<Node | Figure>): CompositionNode`, which is `wrap(children, { ncol: 1 })`
  - `annotate(node: CompositionNode, annotation: AnnotationSpec): CompositionNode`, which returns a new node
  - `panelOccurrences(root: CompositionNode): PanelNode[]`: a depth-first list of panels, skipping spacers
  - `countPanels(node: Node): number`
- Produces in `test/helpers.ts`:
  - `fig(trace?: Partial<Trace>, layout?: Layout): Figure`: one scatter trace with `x: [1, 2]` and `y: [3, 4]`, merged with `trace`
  - `deepFreeze<T>(value: T): T`

- [ ] **Step 1: Write the failing test**

```ts
// test/tree.test.ts
import { annotate, column, countPanels, isFigure, panelOccurrences, plot, row, spacer, wrap } from '../src/tree'
import { fig } from './helpers'

it('wraps bare figures into panels without copying them', () => {
  const a = fig(); const node = wrap([a, fig()])
  expect(node).toMatchObject({ kind: 'composition', layout: {} })
  expect(node.children[0]).toEqual({ kind: 'panel', figure: a })
  expect((node.children[0] as { figure: unknown }).figure).toBe(a)
})
it('row and column fix one dimension', () => {
  expect(row(fig(), fig()).layout).toEqual({ nrow: 1 })
  expect(column(fig(), fig()).layout).toEqual({ ncol: 1 })
})
it('keeps nested compositions nested', () => {
  const nested = row(column(fig(), fig()), fig())
  expect(nested.children.map(c => c.kind)).toEqual(['composition', 'panel'])
  expect(wrap([row(fig(), fig()), fig()]).children).toHaveLength(2)
})
it('keeps panel ids and annotates immutably', () => {
  expect(plot(fig(), { id: 'left' }).id).toBe('left')
  const base = row(fig(), fig()); const titled = annotate(base, { title: 'T' })
  expect(titled.annotation).toEqual({ title: 'T' }); expect(base.annotation).toBeUndefined()
})
it('lists panels depth-first, skipping spacers', () => {
  const [a, b, c] = [fig(), fig(), fig()]
  const tree = row(column(a, spacer(), b), c)
  expect(panelOccurrences(tree).map(p => p.figure)).toEqual([a, b, c])
  expect(countPanels(column(a, row(b, c)))).toBe(3)
})
it('recognises figures', () => {
  expect(isFigure({ data: [] })).toBe(true)
  expect(isFigure({ kind: 'panel', figure: fig() })).toBe(false)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/tree.test.ts`
Expected: FAIL, because `../src/tree` does not exist.

- [ ] **Step 3: Implement `src/types.ts`, `src/tree.ts` and `test/helpers.ts` per the Interfaces block**

`wrap` maps children through `toNode`. Spacers and compositions pass through unchanged.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/tree.test.ts && npx tsc --noEmit`
Expected: PASS, and the typecheck is clean.

- [ ] **Step 5: Commit**

```bash
git add src/types.ts src/tree.ts test/tree.test.ts test/helpers.ts
git commit -m "feat: composition tree types and builders"
```

---

### Task 3: Design strings and areas

**Files:**
- Create: `src/design.ts`
- Test: `test/design.test.ts`

**Interfaces:**
- Consumes: `Area` (Task 2), `ComposeError` (Task 1).
- Produces:
  - `area(t: number, l: number, b = t, r = l): Area`: throws `invalid-area` if any value < 1, `t > b`, or `l > r`
  - `parseDesign(design: string): Area[]`: areas in label sort order, per spec §4

- [ ] **Step 1: Write the failing test**

```ts
// test/design.test.ts
it('parses the layout vignette design', () => {
  expect(parseDesign('\n##BBBB\nAACCDD\n##CCDD\n')).toEqual([
    { t: 2, l: 1, b: 2, r: 2 }, { t: 1, l: 3, b: 1, r: 6 },
    { t: 2, l: 3, b: 3, r: 4 }, { t: 2, l: 5, b: 3, r: 6 },
  ])
})
it('trims indented lines and treats # as empty', () => {
  expect(parseDesign(`
    A#B
    #C#
    D#E
  `)).toEqual([
    { t: 1, l: 1, b: 1, r: 1 }, { t: 1, l: 3, b: 1, r: 3 }, { t: 2, l: 2, b: 2, r: 2 },
    { t: 3, l: 1, b: 3, r: 1 }, { t: 3, l: 3, b: 3, r: 3 },
  ])
})
it('orders labels like R (1 2 a A b B)', () => {
  expect(parseDesign('bB\naA')).toEqual([
    { t: 2, l: 1, b: 2, r: 1 }, { t: 2, l: 2, b: 2, r: 2 },
    { t: 1, l: 1, b: 1, r: 1 }, { t: 1, l: 2, b: 1, r: 2 },
  ])
})
it('rejects ragged and non-rectangular designs', () => {
  expect(() => parseDesign('AB\nA')).toThrow(expect.objectContaining({ code: 'design-ragged' }))
  expect(() => parseDesign('AB\nBA')).toThrow(expect.objectContaining({ code: 'design-not-rectangular' }))
})
it('builds and validates areas', () => {
  expect(area(2, 1)).toEqual({ t: 2, l: 1, b: 2, r: 1 })
  expect(() => area(3, 1, 2, 1)).toThrow(expect.objectContaining({ code: 'invalid-area' }))
  expect(() => area(0, 1)).toThrow(expect.objectContaining({ code: 'invalid-area' }))
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/design.test.ts`
Expected: FAIL, because `../src/design` does not exist.

- [ ] **Step 3: Implement `area` and `parseDesign` in `src/design.ts`**

Sort the labels with `(a, b) => a.localeCompare(b, 'en')`. The bounding box of each label must contain only that label.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/design.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/design.ts test/design.test.ts
git commit -m "feat: design strings and areas"
```

---

### Task 4: Placing children in the grid

**Files:**
- Create: `src/placement.ts`
- Test: `test/placement.test.ts`

**Interfaces:**
- Consumes: `wrapDims` (Task 1), `parseDesign` (Task 3), `LayoutSpec` and `Area` (Task 2).
- Produces:
  - `interface Placement { nrow: number; ncol: number; areas: Area[]; dropped: number }`, where `areas.length = min(count, design areas)`
  - `placeChildren(layout: LayoutSpec, count: number): Placement`
  - `trackSizes(sizes: readonly number[] | undefined, count: number): number[]`: recycles the sizes, defaults to all 1, and throws `invalid-size` for any value ≤ 0 or non-finite

- [ ] **Step 1: Write the failing test**

```ts
// test/placement.test.ts
const cells = (p: Placement) => p.areas.map(a => [a.t, a.l])
it('fills a square-ish grid by row', () => {
  const p = placeChildren({}, 4)
  expect([p.nrow, p.ncol]).toEqual([2, 2]); expect(cells(p)).toEqual([[1, 1], [1, 2], [2, 1], [2, 2]])
})
it('puts three plots in one row', () => expect(cells(placeChildren({}, 3))).toEqual([[1, 1], [1, 2], [1, 3]]))
it('fills by column when byrow is false', () => {
  const p = placeChildren({ nrow: 3, byrow: false }, 4)
  expect([p.nrow, p.ncol]).toEqual([3, 2]); expect(cells(p)).toEqual([[1, 1], [2, 1], [3, 1], [1, 2]])
})
it('lets widths and heights imply the grid', () => {
  expect(placeChildren({ widths: [2, 1] }, 4).ncol).toBe(2)
  expect(placeChildren({ heights: [1, 1, 1] }, 3).nrow).toBe(3)
})
it('uses a design and reports dropped children', () => {
  const p = placeChildren({ design: 'AB' }, 3)
  expect(p.dropped).toBe(1); expect(p.areas).toHaveLength(2); expect([p.nrow, p.ncol]).toEqual([1, 2])
})
it('uses an Area[] design as given, sizing the grid from it', () => {
  const p = placeChildren({ design: [area(1, 1, 2, 1), area(1, 2)] }, 2)
  expect([p.nrow, p.ncol]).toEqual([2, 2]); expect(p.areas[0]).toEqual({ t: 1, l: 1, b: 2, r: 1 })
})
it('recycles track sizes and rejects non-positive ones', () => {
  expect(trackSizes([2, 1], 3)).toEqual([2, 1, 2]); expect(trackSizes(undefined, 2)).toEqual([1, 1])
  expect(() => trackSizes([0], 1)).toThrow(expect.objectContaining({ code: 'invalid-size' }))
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/placement.test.ts`
Expected: FAIL, because `../src/placement` does not exist.

- [ ] **Step 3: Implement `placeChildren` and `trackSizes` in `src/placement.ts`**

- With a design: `nrow = max(b)` and `ncol = max(r)`.
- Without one: child *i* is placed by byrow or column-major order (spec §4).

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/placement.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/placement.ts test/placement.test.ts
git commit -m "feat: grid placement with byrow, implied dims and designs"
```

---

### Task 5: Cell geometry in paper space

**Files:**
- Create: `src/geometry.ts`
- Test: `test/geometry.test.ts`

**Interfaces:**
- Consumes: `Area` and `Rect` (Task 2), `ComposeError` (Task 1).
- Produces:
  - `FULL_RECT: Rect = { x0: 0, x1: 1, y0: 0, y1: 1 }`
  - `resolveGap(requested: { x: number; y: number }, explicit: { x: boolean; y: boolean }, container: Rect, cols: number, rows: number): { x: number; y: number }`: returns figure-wide gaps, capping omitted ones (spec §4)
  - `areaRect(area: Area, tracks: { widths: number[]; heights: number[] }, container: Rect, gap: { x: number; y: number }): Rect`, where `gap` is already resolved, in paper units

- [ ] **Step 1: Write the failing test**

```ts
// test/geometry.test.ts
const near = (r: Rect, e: Rect) => (['x0', 'x1', 'y0', 'y1'] as const).forEach(k => expect(r[k]).toBeCloseTo(e[k], 10))
const even2 = { widths: [1, 1], heights: [1, 1] }
it('splits a 2x2 grid around the gaps, rows top-down', () => {
  near(areaRect({ t: 1, l: 1, b: 1, r: 1 }, even2, FULL_RECT, { x: 0.1, y: 0.1 }), { x0: 0, x1: 0.45, y0: 0.55, y1: 1 })
  near(areaRect({ t: 2, l: 2, b: 2, r: 2 }, even2, FULL_RECT, { x: 0.1, y: 0.1 }), { x0: 0.55, x1: 1, y0: 0, y1: 0.45 })
})
it('applies relative widths', () => {
  const tracks = { widths: [2, 1], heights: [1] }
  near(areaRect({ t: 1, l: 1, b: 1, r: 1 }, tracks, FULL_RECT, { x: 0, y: 0 }), { x0: 0, x1: 2 / 3, y0: 0, y1: 1 })
})
it('lets a spanning area include the gap it crosses', () => {
  near(areaRect({ t: 1, l: 1, b: 1, r: 2 }, even2, FULL_RECT, { x: 0.1, y: 0.1 }), { x0: 0, x1: 1, y0: 0.55, y1: 1 })
})
it('keeps nested gaps at the figure-wide size', () => {
  const inner = { x0: 0.2, x1: 0.6, y0: 0, y1: 1 }
  near(areaRect({ t: 1, l: 2, b: 1, r: 2 }, { widths: [1, 1], heights: [1] }, inner, { x: 0.1, y: 0 }), { x0: 0.45, x1: 0.6, y0: 0, y1: 1 })
})
it('caps only omitted gaps, per container', () => {
  const none = { x: false, y: false }
  expect(resolveGap({ x: 0.08, y: 0.1 }, none, FULL_RECT, 2, 2)).toEqual({ x: 0.08, y: 0.1 })
  const narrow = { x0: 0.2, x1: 0.3, y0: 0, y1: 1 }
  expect(resolveGap({ x: 0.08, y: 0.1 }, none, narrow, 2, 1).x).toBeCloseTo(0.05)
  expect(resolveGap({ x: 0.08, y: 0.1 }, none, FULL_RECT, 20, 1).x).toBeCloseTo(0.5 / 19)
  expect(resolveGap({ x: 0.08, y: 0.1 }, { x: true, y: false }, narrow, 2, 1).x).toBe(0.08)
  expect(resolveGap({ x: 0.08, y: 0.1 }, none, FULL_RECT, 1, 1)).toEqual({ x: 0.08, y: 0.1 })
})
it('refuses gaps that leave no room', () => {
  expect(() => areaRect({ t: 1, l: 1, b: 1, r: 1 }, { widths: [1, 1, 1], heights: [1] }, FULL_RECT, { x: 0.6, y: 0 }))
    .toThrow(expect.objectContaining({ code: 'invalid-size' }))
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/geometry.test.ts`
Expected: FAIL, because `../src/geometry` does not exist.

- [ ] **Step 3: Implement `resolveGap` and `areaRect` in `src/geometry.ts`**

- **`resolveGap`:** an explicit gap is returned unchanged. An omitted one is `min(requested, 0.5 × span / (tracks − 1))` when tracks ≥ 2, where span is the container's width (for x) or height (for y).
- **`areaRect`:** gaps are in paper units. Usable width = container width − `gap.x × (cols − 1)`, split in proportion to `widths`.
- `x0` = container `x0` + the widths of earlier columns + one `gap.x` per earlier column.
- Height works the same way from `y1` downwards, with rows counted top-down.
- Throw `invalid-size` when usable width or height ≤ 0.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/geometry.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/geometry.ts test/geometry.test.ts
git commit -m "feat: paper-space cell geometry with figure-wide, capped gaps"
```

---

### Task 6: Axis id helpers

**Files:**
- Create: `src/axes.ts`
- Test: `test/axes.test.ts`

**Interfaces:**
- Produces:
  - `axisIdFromKey(key: string): string | null`: `'xaxis'` → `'x'`, `'yaxis12'` → `'y12'`, `'xaxis1'` → `'x'`; anything else → `null`
  - `keyFromAxisId(id: string): string`: `'x'` → `'xaxis'`, `'y2'` → `'yaxis2'`, `'x1'` → `'xaxis'`
  - `parseAxisRef(ref: unknown): { axis: string; domain: boolean } | null`: only for axis references; `null` for `paper`, `container`, `free`, `pixel` and non-strings
  - `class AxisAllocator { next(letter: 'x' | 'y'): string }`: each letter yields `x`, then `x2`, `x3`, …

- [ ] **Step 1: Write the failing test**

```ts
// test/axes.test.ts
it('converts layout keys and axis ids both ways', () => {
  expect(['xaxis', 'yaxis12', 'xaxis1', 'legend', 'xaxisfoo'].map(axisIdFromKey)).toEqual(['x', 'y12', 'x', null, null])
  expect(['x', 'y2', 'x1'].map(keyFromAxisId)).toEqual(['xaxis', 'yaxis2', 'xaxis'])
})
it('parses axis references and ignores everything else', () => {
  expect(parseAxisRef('x2 domain')).toEqual({ axis: 'x2', domain: true })
  expect(parseAxisRef('y')).toEqual({ axis: 'y', domain: false })
  expect(parseAxisRef('x1')).toEqual({ axis: 'x', domain: false })
  expect(['paper', 'container', 'free', 'pixel', undefined, 3].map(parseAxisRef)).toEqual([null, null, null, null, null, null])
})
it('allocates axis ids per letter', () => {
  const alloc = new AxisAllocator()
  expect([alloc.next('x'), alloc.next('x'), alloc.next('y')]).toEqual(['x', 'x2', 'y'])
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/axes.test.ts`
Expected: FAIL, because `../src/axes` does not exist.

- [ ] **Step 3: Implement `src/axes.ts` per the Interfaces block**

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/axes.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/axes.ts test/axes.test.ts
git commit -m "feat: axis id and reference helpers"
```

---

### Task 7: Remapping one panel into its cell

**Files:**
- Create: `src/remap.ts`
- Test: `test/remap.test.ts`

**Interfaces:**
- Consumes: Task 6 (all exports), `Figure`, `Trace`, `Layout`, `Rect`, `ComposeWarning` (Task 2), `ComposeError` (Task 1).
- Produces:
  - `DOMAIN_TRACE_TYPES` and `CARTESIAN_TRACE_TYPES` as explicit allowlists, per spec §5
  - `interface RemappedPanel { id: string; traces: Trace[]; axisLayout: Layout; annotations: Layout[]; shapes: Layout[]; images: Layout[]; axes: { x: string[]; y: string[] }; title?: string; meta?: unknown; warnings: ComposeWarning[] }`
  - `remapPanel(figure: Figure, rect: Rect, alloc: AxisAllocator, panelId: string): RemappedPanel`

- [ ] **Step 1: Write the failing test**

```ts
// test/remap.test.ts
const cell = { x0: 0.5, x1: 1, y0: 0, y1: 0.5 }
const used = () => { const a = new AxisAllocator(); a.next('x'); a.next('y'); return a }

it('moves a first panel into its cell using axis ids', () => {
  const r = remapPanel(fig(), { x0: 0, x1: 0.5, y0: 0.5, y1: 1 }, new AxisAllocator(), 'p1')
  expect(r.traces[0]).toMatchObject({ xaxis: 'x', yaxis: 'y' })
  expect(r.axisLayout).toMatchObject({ xaxis: { domain: [0, 0.5], anchor: 'y' }, yaxis: { domain: [0.5, 1], anchor: 'x' } })
  expect(r.axes).toEqual({ x: ['x'], y: ['y'] })
})
it('numbers later panels and anchors with ids, never layout keys', () => {
  const r = remapPanel(fig(), cell, used(), 'p2')
  expect(r.traces[0]).toMatchObject({ xaxis: 'x2', yaxis: 'y2' })
  expect(r.axisLayout.xaxis2).toMatchObject({ anchor: 'y2', domain: [0.5, 1] })
})
it('remaps overlaying secondary axes', () => {
  const f: Figure = { data: [{ type: 'scatter', y: [1] }, { type: 'scatter', y: [2], yaxis: 'y2' }],
    layout: { yaxis2: { overlaying: 'y', side: 'right' } } }
  const r = remapPanel(f, cell, used(), 'p2')
  expect(r.traces.map(t => t.yaxis)).toEqual(['y2', 'y3'])
  expect(r.axisLayout.yaxis3).toEqual({ overlaying: 'y2', side: 'right', anchor: 'x2' })
})
it('remaps matches and scaleanchor inside a panel', () => {
  const f: Figure = { data: [{ type: 'bar', x: ['a'] }, { type: 'bar', x: ['a'], xaxis: 'x2' }],
    layout: { xaxis: { categoryarray: ['a', 'b'] }, xaxis2: { matches: 'x' }, yaxis: { scaleanchor: 'x' } } }
  const r = remapPanel(f, cell, used(), 'p2')
  expect(r.axisLayout.xaxis3).toMatchObject({ matches: 'x2' })
  expect(r.axisLayout.xaxis2).toMatchObject({ categoryarray: ['a', 'b'] })
  expect(r.axisLayout.yaxis2).toMatchObject({ scaleanchor: 'x2' })
})
it('transforms paper references into the cell exactly once', () => {
  const f = fig({}, { annotations: [{ xref: 'paper', yref: 'paper', x: 0.5, y: 1, text: 'T' }, { xref: 'x', yref: 'y domain', axref: 'x', x: 2, y: 0.9 }],
    shapes: [{ type: 'line', xref: 'paper', yref: 'y', x0: 0, x1: 1, y0: 5, y1: 5 }],
    images: [{ xref: 'paper', yref: 'paper', x: 0, y: 1, sizex: 0.5, sizey: 0.5 }] })
  const r = remapPanel(f, cell, used(), 'p2')
  expect(r.annotations[0]).toMatchObject({ x: 0.75, y: 0.5, xref: 'paper', yref: 'paper' })
  expect(r.annotations[1]).toMatchObject({ x: 2, y: 0.9, xref: 'x2', yref: 'y2 domain', axref: 'x2' })
  expect(r.shapes[0]).toMatchObject({ x0: 0.5, x1: 1, y0: 5, y1: 5, xref: 'paper', yref: 'y2' })
  expect(r.images[0]).toMatchObject({ x: 0.5, y: 0.5, sizex: 0.25, sizey: 0.25 })
})
it('maps domain traces into the cell without adding axes', () => {
  const r = remapPanel({ data: [{ type: 'pie', values: [1] }, { type: 'pie', values: [2], domain: { x: [0, 0.5] } }] }, cell, used(), 'p2')
  expect(r.traces[0]!.domain).toEqual({ x: [0.5, 1], y: [0, 0.5] })
  expect(r.traces[1]!.domain).toEqual({ x: [0.5, 0.75], y: [0, 0.5] })
  expect(r.axes).toEqual({ x: [], y: [] }); expect(r.axisLayout).toEqual({})
})
it('moves free axis positions and keeps the panel title', () => {
  const r = remapPanel(fig({}, { title: { text: 'Plot 1' }, yaxis: { anchor: 'free', position: 0.2 } }), cell, used(), 'p2')
  expect(r.axisLayout.yaxis2).toMatchObject({ anchor: 'free', position: 0.6 })
  expect(r.title).toBe('Plot 1')
})
it('refuses unsupported subplots and panel grids', () => {
  expect(() => remapPanel({ data: [{ type: 'scatterpolar' }] }, cell, used(), 'p2'))
    .toThrow(expect.objectContaining({ code: 'unsupported-subplot', panels: ['p2'] }))
  expect(() => remapPanel(fig({}, { grid: { rows: 2 } }), cell, used(), 'p2')).toThrow(expect.objectContaining({ code: 'panel-grid' }))
})
it('rejects container refs on decorations; empty panels still allocate axes', () => {
  expect(() => remapPanel(fig({}, { annotations: [{ xref: 'container', x: 0, y: 0 }] }), cell, used(), 'p2'))
    .toThrow(expect.objectContaining({ code: 'unsupported-feature', panels: ['p2'] }))
  expect(remapPanel({ data: [] }, cell, used(), 'p2').axes).toEqual({ x: ['x2'], y: ['y2'] })
})
it('never mutates its input and shares data arrays', () => {
  const f = deepFreeze(fig({}, { annotations: [{ xref: 'paper', x: 0.5, y: 0.5 }] })); const before = structuredClone(f)
  const r = remapPanel(f, cell, used(), 'p2')
  expect(f).toEqual(before); expect(r.traces[0]!.x).toBe(f.data[0]!.x)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/remap.test.ts`
Expected: FAIL, because `../src/remap` does not exist.

- [ ] **Step 3: Implement `remapPanel` in `src/remap.ts`**

- Validate before allocation. Use a positive list of supported Cartesian and domain types, reject unknown types (including `scattersmith`) and grids. Add panel/path errors and tests for every unsupported feature in spec §§5–6, including trace or nested `marker.coloraxis`, a nonempty template, secondary legends, frames, transforms, visible colour bars and targeted controls. Cover a default colour bar on a heatmap, then allow the same input with `showscale: false`.
- **Allocation:**
  - Collect the panel's axis ids from known Cartesian traces, layout axis definitions, explicit decoration references and axis links. Test a shape referencing a secondary axis without a trace on that axis.
  - Allocate them in ascending numeric order: all x ids, then all y ids.
  - Allocate one `x`/`y` pair only when the panel has **no traces at all**. A domain-trace-only panel (such as a pie) gets no axes.
- **Axis objects:**
  - Each output axis object is a shallow copy.
  - **`anchor`:**
    - An existing axis reference is remapped, and `'free'` is kept.
    - When `anchor` is missing and `position` is numeric, use `free`. Otherwise an x axis anchors to the panel's first remapped y id, and a y axis to the panel's first remapped x id.
  - Map `domain` (default `[0,1]`) into the rect, except on overlaying axes.
  - For a free x axis map `position` through cell height; for free y use width. Resolve the source default first. Test numeric position without explicit anchor and retain boolean `false` link values.
  - Remap `overlaying`, `matches` and `scaleanchor`.
- **Annotations, shapes and images:**
  - Paper-referenced coordinates are mapped into the rect.
  - Axis references are rewritten with `parseAxisRef`, keeping the ` domain` suffix.
  - `axref`/`ayref` axis references are remapped too.
  - Resolve omitted refs in the source before reassigning axes. In panel 2 assert axis refs on an annotation and a scaled line with omitted refs, paper on a default-ref image, pixel tails unchanged, and image lengths scaled without translation. Cover explicit paper on a mixed-axis shape, a data-only bracket path, and errors for paper paths and pixel shapes needing a paper-anchor transform.
- **Panel title:** take it from `layout.title` (a string or `.text`). Pass through `layout.meta`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/remap.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/remap.ts test/remap.test.ts
git commit -m "feat: remap a panel's axes, references and domains into its cell"
```

---

### Task 8: Figure-level settings and mode conflicts

**Files:**
- Create: `src/merge.ts`
- Test: `test/merge.test.ts`

**Interfaces:**
- Consumes: `Layout`, `ComposeWarning` (Task 2), `ComposeError` (Task 1).
- Produces:
  - `MODE_KEYS: Record<string, { governs: readonly string[]; plotlyDefault: unknown }>`, with exactly the table in spec §6
  - `mergeFigureSettings(panels: ReadonlyArray<{ id: string; layout: Layout; traceTypes: string[] }>, onModeConflict: 'refuse' | 'first'): { settings: Layout; warnings: ComposeWarning[] }`

- [ ] **Step 1: Write the failing test**

```ts
// test/merge.test.ts
const p = (id: string, layout: Layout, traceTypes = ['bar']) => ({ id, layout, traceTypes })
it("treats a missing barmode as Plotly's default", () => {
  expect(() => mergeFigureSettings([p('a', { barmode: 'stack' }), p('b', {})], 'refuse'))
    .toThrow(expect.objectContaining({ code: 'mode-conflict', panels: ['a', 'b'] }))
})
it('ignores mode keys on panels without the governed traces', () => {
  const r = mergeFigureSettings([p('a', { barmode: 'stack' }), p('b', {}, ['scatter'])], 'refuse')
  expect(r.settings.barmode).toBe('stack'); expect(r.warnings).toEqual([])
})
it("keeps the first mode with a warning under 'first'", () => {
  const r = mergeFigureSettings([p('a', { barmode: 'stack' }), p('b', { barmode: 'group' })], 'first')
  expect(r.settings.barmode).toBe('stack'); expect(r.warnings[0]).toMatchObject({ code: 'figure-key-conflict', panels: ['a', 'b'] })
})
it('lets the first defined value win for other keys, warning on differences', () => {
  const r = mergeFigureSettings([p('a', { font: { size: 12 } }), p('b', { font: { size: 14 } }), p('c', { hovermode: 'x' })], 'refuse')
  expect(r.settings).toMatchObject({ font: { size: 12 }, hovermode: 'x' })
  expect(r.warnings.map(w => w.code)).toEqual(['figure-key-conflict'])
})
it('never carries panel-owned keys', () => {
  const owned = { xaxis: {}, yaxis2: {}, annotations: [], shapes: [], images: [], title: 'T', legend: {}, margin: {}, width: 1, height: 1, grid: {}, meta: {}, autosize: true }
  expect(mergeFigureSettings([p('a', owned)], 'refuse').settings).toEqual({})
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/merge.test.ts`
Expected: FAIL, because `../src/merge` does not exist.

- [ ] **Step 3: Implement `mergeFigureSettings` in `src/merge.ts`**

- Consume `showlegend` per panel; an explicitly hidden panel suppresses its trace and shape entries without hiding its neighbour. Test that pair. Validate unsupported features before the generic merge.
- Compare values structurally with a small deep-equal helper in the same file.
- A mode key's value per panel is `layout[key] ?? plotlyDefault`, considered only when the panel's `traceTypes` include a governed type.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/merge.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/merge.ts test/merge.test.ts
git commit -m "feat: merge figure-level settings and refuse mode conflicts"
```

---

### Task 9: Tags

**Files:**
- Create: `src/tags.ts`
- Test: `test/tags.test.ts`

**Interfaces:**
- Consumes: `CompositionNode`, `AnnotationSpec`, `TagLevel` (Task 2); `panelOccurrences` (Task 2) for ordering.
- Produces:
  - `toRoman(n: number): string`
  - `tagSequence(level: TagLevel, n: number): string[]`
  - `assignTags(root: CompositionNode, annotation: AnnotationSpec | undefined): string[]`: one tag per entry of `panelOccurrences(root)`, in the same order; all `''` when `tagLevels` is unset

- [ ] **Step 1: Write the failing test**

```ts
// test/tags.test.ts
it('builds tag sequences', () => {
  expect(tagSequence('A', 3)).toEqual(['A', 'B', 'C']); expect(tagSequence('a', 2)).toEqual(['a', 'b'])
  expect(tagSequence('1', 3)).toEqual(['1', '2', '3']); expect(tagSequence('I', 4)).toEqual(['I', 'II', 'III', 'IV'])
  expect(tagSequence('i', 2)).toEqual(['i', 'ii']); expect(tagSequence(['#', '&'], 3)).toEqual(['#', '&', ''])
  expect(tagSequence('A', 27)[26]).toBe('')
  expect([4, 9, 14, 40, 90, 400, 1994].map(toRoman)).toEqual(['IV', 'IX', 'XIV', 'XL', 'XC', 'CD', 'MCMXCIV'])
})
it('tags nested panels in one sequence by default', () => {
  expect(assignTags(column(row(fig(), fig()), fig()), { tagLevels: 'A' })).toEqual(['A', 'B', 'C'])
})
it("starts a new level for tagLevel 'new' with prefix, separator and suffix", () => {
  const inner = wrap([fig(), fig()], { nrow: 1, tagLevel: 'new' })
  expect(assignTags(column(inner, fig()), { tagLevels: ['A', '1'] })).toEqual(['A1', 'A2', 'B'])
  expect(assignTags(column(inner, fig()), { tagLevels: ['A', '1'], tagPrefix: 'Fig. ', tagSep: '.', tagSuffix: ':' }))
    .toEqual(['Fig. A.1:', 'Fig. A.2:', 'Fig. B:'])
})
it("treats 'new' as 'keep' when no further level exists, skips spacers, and is empty without levels", () => {
  const inner = wrap([fig(), fig()], { tagLevel: 'new' })
  expect(assignTags(column(inner, fig()), { tagLevels: 'A' })).toEqual(['A', 'B', 'C'])
  expect(assignTags(row(fig(), spacer(), fig()), { tagLevels: 'a' })).toEqual(['a', 'b'])
  expect(assignTags(row(fig(), fig()), { tagLevels: [['X','Y']] })).toEqual(['X','Y'])
  expect(assignTags(row(fig(), fig()), undefined)).toEqual(['', ''])
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/tags.test.ts`
Expected: FAIL, because `../src/tags` does not exist.

- [ ] **Step 3: Implement `src/tags.ts`**

The walk follows patchwork's `recurse_tags`:

```ts
function walk(node: CompositionNode, levels: TagLevel[], prefix: string, start: number, out: string[]): number {
  let i = start
  for (const child of node.children) {
    if (child.kind === 'spacer') continue
    if (child.kind === 'panel') { out.push(prefix + label(levels[0], i)); i++; continue }
    if (child.layout.tagLevel === 'new' && levels.length > 1) {
      walk(child, levels.slice(1), prefix + label(levels[0], i) + sep, 0, out); i++
    } else i = walk(child, levels, prefix, i, out)
  }
  return i
}
```

- Start with `prefix = tagPrefix` and `sep = tagSep`.
- `label(level, i)` is `tagSequence(level, i + 1)[i]`.
- A panel whose own label is empty (past the end of a sequence) gets `''`. Every other tag gets `tagSuffix` appended.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/tags.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/tags.ts test/tags.test.ts
git commit -m "feat: patchwork-style tag levels and nested tagging"
```

---

### Task 10: Legend collection

**Files:**
- Create: `src/legend.ts`
- Test: `test/legend.test.ts`

**Interfaces:**
- Consumes: `Trace` and `GuidesMode` (Task 2).
- Produces:
  - `effectiveGuides(parent: GuidesMode, own: GuidesMode | undefined): GuidesMode`
  - `collectLegends(panels: ReadonlyArray<{ traces: Trace[]; mode: GuidesMode; scope?: number }>): Trace[][]`: the same shape as the input, with duplicates replaced by shallow copies

- [ ] **Step 1: Write the failing test**

```ts
// test/legend.test.ts
const bar = (name: string, color: unknown) => ({ type: 'bar', name, marker: { color } })
it('lets a collecting parent collect from auto children but not keep children', () => {
  expect(effectiveGuides('collect', undefined)).toBe('collect'); expect(effectiveGuides('collect', 'keep')).toBe('keep')
  expect(effectiveGuides('auto', 'collect')).toBe('collect'); expect(effectiveGuides('auto', undefined)).toBe('auto')
})
it('hides duplicate legend entries among collecting panels and links them', () => {
  const [a, b] = [bar('Treated', 'red'), bar('Treated', 'red')]
  const out = collectLegends([{ traces: [a], mode: 'collect' }, { traces: [b], mode: 'collect' }])
  const group = out[0]![0]!.legendgroup; expect(typeof group).toBe('string'); expect(group).not.toBe('Treated')
  expect(out[1]![0]).toMatchObject({ showlegend: false, legendgroup: group })
  expect(a).not.toHaveProperty('legendgroup'); expect(b).not.toHaveProperty('showlegend')
})
it('collects outlined bars when the outline matches, and keeps different outlines apart', () => {
  const outlined = (width: unknown) => ({ type: 'bar', name: 'Treated', marker: { color: 'red', line: { color: '#000000', width } } })
  const same = collectLegends([{ traces: [outlined(1)], mode: 'collect' }, { traces: [outlined(1)], mode: 'collect' }])
  expect(same[1]![0]).toMatchObject({ showlegend: false })
  const differ = collectLegends([{ traces: [outlined(1)], mode: 'collect' }, { traces: [outlined(2)], mode: 'collect' }])
  expect(differ.flat().filter(t => t.showlegend === false)).toEqual([])
  const partial = { type: 'bar', name: 'Treated', marker: { color: 'red', line: { width: 1 } } }
  const half = collectLegends([{ traces: [partial], mode: 'collect' }, { traces: [{ ...partial }], mode: 'collect' }])
  expect(half.flat().filter(t => t.showlegend === false)).toEqual([])
})
it('keeps entries that differ, arrays of colours, and non-collecting panels', () => {
  const out = collectLegends([
    { traces: [bar('T', 'red'), bar('T', 'blue'), bar('A', ['red'])], mode: 'collect' },
    { traces: [bar('A', ['red'])], mode: 'collect' },
    { traces: [bar('T', 'red')], mode: 'keep' },
  ])
  expect(out.flat().filter(t => t.showlegend === false)).toEqual([])
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/legend.test.ts`
Expected: FAIL, because `../src/legend` does not exist.

- [ ] **Step 3: Implement `src/legend.ts`**

- Implement spec §8. Pass a distinct scope id for each collecting subtree. Reserve panel-local names for existing groups and separate generated names for collected duplicates. A duplicate always has the same nonempty label, supported trace type/mode and explicit scalar colour. For bars, an explicit scalar `marker.line.color` plus `marker.line.width` is part of the match: equal outlines collect, while different, partial or array-valued outlines stay separate. Keep any other ambiguous style separate. When collection leaves one intended visible entry, explicitly enable the resulting legend. Keep data arrays by reference.
- Red cases: two red bars and two blue bars all named T yield two independently toggleable entries. Also test two sibling collect scopes, an existing group containing two labels, automatic colours, slice-based legends, hidden traces, and a line-only scatter versus a marker-only scatter. The browser test clicks the red entry.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/legend.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/legend.ts test/legend.test.ts
git commit -m "feat: collect and deduplicate legend entries"
```

---

### Task 11: `compose()` and the public API

**Files:**
- Create: `src/compose.ts`, `src/index.ts`
- Test: `test/compose.test.ts`

**Interfaces:**
- Consumes: every earlier task's exports.
- Produces:
  - `DEFAULT_GAP = { x: 0.08, y: 0.1 }`
  - `DEFAULT_MARGIN = { t: 40, r: 20, b: 50, l: 60 }`
  - `compose(root: Node | Figure | Array<Node | Figure>, options?: ComposeOptions): ComposeResult`
  - `src/index.ts` exports `compose`, `plot`, `spacer`, `wrap`, `row`, `column`, `annotate`, `area`, `ComposeError` and every type from `src/types.ts`

- [ ] **Step 1: Write the failing test**

```ts
// test/compose.test.ts
const dom = (layout: Layout, key: string) => (layout[key] as { domain: number[] }).domain
it('composes an array of figures side by side', () => {
  const { data, layout } = compose([fig(), fig()])
  expect(data.map(t => [t.xaxis, t.yaxis])).toEqual([['x', 'y'], ['x2', 'y2']])
  expect(dom(layout, 'xaxis')[0]).toBe(0); expect(dom(layout, 'xaxis')[1]).toBeCloseTo(0.46)
  expect(dom(layout, 'xaxis2')[0]).toBeCloseTo(0.54)
})
it('nests two stacked panels beside one tall panel', () => {
  const { layout } = compose(row(column(fig(), fig()), fig()))
  expect(dom(layout, 'yaxis')[0]).toBeCloseTo(0.55); expect(dom(layout, 'yaxis2')[1]).toBeCloseTo(0.45)
  expect(dom(layout, 'yaxis3')[0]).toBeCloseTo(0); expect(dom(layout, 'yaxis3')[1]).toBeCloseTo(1)
  expect(dom(layout, 'xaxis3')[0]).toBeCloseTo(0.54)
})
it('keeps label room constant inside nested rows', () => {
  const { layout } = compose(row(row(fig(), fig()), fig()))
  expect(dom(layout, 'xaxis2')[0] - dom(layout, 'xaxis')[1]).toBeCloseTo(0.08)
  expect(dom(layout, 'xaxis3')[0] - dom(layout, 'xaxis2')[1]).toBeCloseTo(0.08)
})
it('lets a design span the full bottom row and reports dropped panels', () => {
  const { layout } = compose(wrap([fig(), fig(), fig()], { design: 'AB\nCC' }))
  expect(dom(layout, 'xaxis3')[0]).toBeCloseTo(0); expect(dom(layout, 'xaxis3')[1]).toBeCloseTo(1)
  expect(compose(wrap([fig(), fig()], { design: 'A' })).warnings.map(w => w.code)).toEqual(['dropped-panels'])
})
it('collects duplicate legend entries when the root collects guides', () => {
  const treated = () => fig({ type: 'bar', name: 'Treated', marker: { color: 'red' } })
  const { data } = compose(wrap([treated(), treated()], { guides: 'collect' }))
  expect(data.map(t => t.showlegend)).toEqual([undefined, false])
})
it('only writes axis ids, and every trace axis exists', () => {
  const { data, layout } = compose(wrap(Array.from({ length: 5 }, () => fig())))
  for (const t of data) for (const id of [t.xaxis!, t.yaxis!]) expect(layout).toHaveProperty(keyFromAxisId(id))
  for (const [k, v] of Object.entries(layout)) if (axisIdFromKey(k)) expect((v as { anchor: string }).anchor).toMatch(/^([xy]\d*|free)$/)
})
it('keeps a bracket shape attached to its panel', () => {
  const bracket = { type: 'path', xref: 'x', yref: 'y', path: 'M 0 5 L 1 5' }
  const titled = fig({}, { shapes: [bracket], annotations: [{ xref: 'paper', yref: 'paper', x: 0, y: 1, text: '_title_' }] })
  const { layout } = compose([fig(), titled])
  expect((layout.shapes as Layout[])[0]).toMatchObject({ xref: 'x2', yref: 'y2', path: 'M 0 5 L 1 5' })
  expect((layout.annotations as Layout[]).find(a => a.text === '_title_')!.x).toBeCloseTo(0.54)
})
it('adds the title, subtitle, caption, tags and panel titles', () => {
  const { layout } = compose(annotate(row(fig({}, { title: 'Plot 1' }), fig()), { title: 'T', subtitle: 'S', caption: 'C', tagLevels: 'A' }))
  expect(layout.title).toMatchObject({ text: 'T', x: 0, xanchor: 'left' })
  const notes = layout.annotations as Layout[]
  expect(notes.map(a => a.text)).toEqual(expect.arrayContaining(['A', 'B', 'S', 'C', 'Plot 1']))
  expect(notes.find(a => a.text === 'Plot 1')).toMatchObject({ x: 0, xanchor: 'left', yanchor: 'bottom' })
  expect(notes.find(a => a.text === 'A')).toMatchObject({ x: 0, xanchor: 'right', yanchor: 'bottom' })
  expect(layout.margin).toEqual({ t: 90, r: 20, b: 80, l: 60 })
})
it('ignores nested annotations with a warning, and refuses or warns on modes', () => {
  const nested = annotate(row(fig(), fig()), { title: 'inner' })
  expect(compose(column(nested, fig())).warnings.map(w => w.code)).toContain('nested-annotation-ignored')
  const stacked = fig({ type: 'bar' }, { barmode: 'stack' })
  expect(() => compose([stacked, fig({ type: 'bar' })])).toThrow(expect.objectContaining({ code: 'mode-conflict' }))
  expect(compose([stacked, fig({ type: 'bar' })], { onModeConflict: 'first' }).layout.barmode).toBe('stack')
})
it('records panel ids, rects and axes in meta', () => {
  const { layout } = compose([plot(fig(), { id: 'left' }), fig()])
  expect((layout.meta as { compose: unknown }).compose).toMatchObject({ version: '0.1',
    panels: [{ id: 'left', axes: { x: ['x'], y: ['y'] } }, { id: 'panel-2', axes: { x: ['x2'], y: ['y2'] } }] })
})
it('shares the data arrays of nine dense panels', () => {
  const big = Array.from({ length: 9 }, () => deepFreeze(fig({ type: 'scattergl', x: new Array(100_000).fill(1), y: new Array(100_000).fill(2) })))
  const { data } = compose(big)
  data.forEach((t, i) => { expect(t.x).toBe(big[i]!.data[0]!.x); expect(t.y).toBe(big[i]!.data[0]!.y) })
  // Report warm median timings separately; unit correctness rests on array identity.
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/compose.test.ts`
Expected: FAIL, because `../src/compose` does not exist.

- [ ] **Step 3: Implement `compose` in `src/compose.ts`, and `src/index.ts`**

**Setup:**
- Normalise `root`: wrap a bare figure, panel or spacer as a single child; wrap an array of children. Test `compose(plot(fig()))` and `compose(spacer())`.
- Compute `panelOccurrences(root)`. Reserve explicit ids for placed panel occurrences; duplicate explicit ids raise `duplicate-panel-id`. Assign automatic ids by occurrence, skipping reserved ids. Test the same bare figure twice and an explicit `panel-2` collision.
- Compute `tags = assignTags(root, root.annotation)`.

**Walk** each composition with `(container: Rect, parentGuides)`:
1. Call `placeChildren` and `trackSizes`.
2. Place each placed child with `areaRect`, using `resolveGap(options.gap merged over DEFAULT_GAP, { x: options.gap?.x !== undefined, y: options.gap?.y !== undefined }, container, ncol, nrow)`.
3. Panels go through `remapPanel` with one shared `AxisAllocator`.
4. Spacers render nothing.
5. Nested compositions recurse with `effectiveGuides`. If a nested one has an annotation, warn `nested-annotation-ignored`.
6. Children dropped by the placement still advance the occurrence counter by `countPanels(child)`, so ids and tags stay aligned. Warn `dropped-panels` once per composition.

**Assemble the output:**
- Run `mergeFigureSettings` over placed panels only, with `traceTypes` taken from each panel's input traces (default `'scatter'`).
- Run `collectLegends` with the group collection scope carried through the walk. Record `shapeStart` and `shapeCount` for each placed panel; verify that dragging the second of two identically named bracket shapes resolves to its original local index.
- `layout`:
  - merged settings, plus every `axisLayout`
  - `annotations`: panel annotations, panel titles, tags, subtitle and caption, using the placements in spec §7
  - concatenated `shapes` and `images`
  - `margin`: `DEFAULT_MARGIN`, overridden by `options.margin`, plus the title/subtitle/caption bands
  - `title`, when there is one
  - `width`/`height`, only when given
  - `meta: { compose: { version: '0.1', panels } }`
- `data`: the flattened traces, in panel order.

- [ ] **Step 4: Run all unit tests and the typecheck**

Run: `npx vitest run && npx tsc --noEmit`
Expected: all test files PASS, and the typecheck is clean.

- [ ] **Step 5: Commit**

```bash
git add src/compose.ts src/index.ts test/compose.test.ts
git commit -m "feat: compose() assembles one Plotly figure from a composition tree"
```

---

### Task 12: Build, plain-browser example and render tests

**Files:**
- Create: `vitest.render.config.ts`, `test-render/render.test.ts`, `examples/browser/index.html`, `README.md`
- Modify: `package.json` (devDependencies)

**Interfaces:**
- Consumes: the built `dist/index.js` (from `npm run build`) and the public API from Task 11.
- Produces: `examples/browser/index.html` sets a ready flag after `Plotly.newPlot('chart', …)` resolves.

- [ ] **Step 1: Add the dev dependencies**

Run: `npm install -D playwright-core plotly2@npm:plotly.js-dist-min@2.35.2 plotly4@npm:plotly.js-dist-min@4.3.0 && npx playwright-core install chromium --only-shell && npm run build`

Expected:
- `dist/index.js`, `dist/index.cjs` and `dist/index.d.ts` exist.
- Plotly bundles exist at `node_modules/plotly2/plotly.min.js` and `node_modules/plotly4/plotly.min.js`.

- [ ] **Step 2: Write the example page and the failing render test**

**Example page** (`examples/browser/index.html`):
- A small classic inline script reads `?plotly=` (default `plotly2`) and appends `<script src="../../node_modules/<bundle>/plotly.min.js">`.
- A `<script type="module">` waits for `window.Plotly`, then imports `compose, row, column, annotate` from `../../dist/index.js`.
- It builds three ordinary figures (two scatters and a bar), composes them, and runs `await Plotly.newPlot('chart', result.data, result.layout)`.
- After rendering set `window.__composeReady = true`. Surface load/render errors immediately. Whitelist the two fixture bundle names.

**Render test** (`test-render/render.test.ts`):

Run the same fixture against each pinned bundle. Serve the example, built ESM and the two local Plotly scripts on a temporary loopback HTTP server bound to `127.0.0.1:0`. Use the matching JS MIME type. Close pages, browser and server in teardown, including test failures. Listen for browser exceptions, unhandled rejections and failed fixture requests.

- For `row(column(a,b),c)`, independently expect x domains [0,.46], [0,.46], [.54,1] and y domains [.55,1], [0,.45], [0,1]. Check all three pairs of trace axis ids and resolved anchors on the rendered graph. Never use the returned layout as the oracle.
- Give the lower-left panel a data-coordinate bracket and a tag. At a fixed viewport verify the bracket lies in that panel; check tag, panel title and figure title bounds for clipping/overlap. Decode the exported PNG, assert its requested dimensions and visible fixture marks in each panel. Use distinct test colours and tolerate antialiasing.
- Render the red/blue legend fixture from Task 10. Click the red group’s legend entry and wait for the actual visibility change on both red traces; both blue traces stay visible.
- Serve the example from the same origin with a normal ES module script. No `file://` or browser security flags.

- `vitest.render.config.ts` includes `test-render/**/*.test.ts`, with `testTimeout: 60000`.

- [ ] **Step 3: Run the render test**

Run: `npm run build && npm run test:render`

Expected: PASS for both bundles. If the page fails to load, check that the import path is `../../dist/index.js` and that the Plotly bundle path matches Step 1.

- [ ] **Step 4: Write `README.md`**

The README covers:
- install (`npm i plotly-compose`)
- the three-figure example from `examples/browser`
- an API table (spec §9)
- a "Differences from patchwork" section: functions instead of operators; one legend in v0.1; ids instead of ggplot alignment; unsupported subplots
- the roadmap (spec §10)
- the credit line: "Layout semantics follow patchwork by Thomas Lin Pedersen (MIT)."

Run: `npx vitest run && npm run test:render && npm run typecheck`. Then `npm pack`, install that tarball in a temporary consumer and run import, require and TypeScript NodeNext checks for both module formats. Inspect tarball contents for dist, README and licence. No publish in this task.
Expected: everything PASSES.

- [ ] **Step 5: Commit**

```bash
git add package.json package-lock.json vitest.render.config.ts test-render examples README.md
git commit -m "test: render the plain-browser example against plotly.js 2.35.2 and 4.3.0"
```
