# js-patchwork — Design Spec

**Repo:** `easyCris-software/js_patchwork` (private until the first npm release)
**npm name:** `js-patchwork`
**Date:** 2026-11-23
**Status:** Approved direction. v0.1 is planned in `docs/superpowers/plans/2026-11-23-js-patchwork-v0.1.md`.

## 1. Purpose

Compose existing Plotly figures into **one** Plotly figure, following the composition and layout semantics of the R package patchwork (Thomas Lin Pedersen, MIT).

- Input and output are plain Plotly figure JSON. Callers render or export the result themselves.
- easyCris is the first consumer, through its own adapter. The package contains no easyCris code.

**Promise:** the package keeps patchwork's layout *semantics*: grid rules, nesting, sizes, tags, annotations and legend collection. It does **not** promise pixel-identical ggplot rendering.

## 2. Contract

- **Pure.** No DOM, no React, no Tauri, and no runtime dependency on plotly.js (plotly.js is a dev dependency for tests only). Zero runtime dependencies.
- **Inputs are never mutated.** Output trace objects are shallow copies. Data arrays (`x`, `y`, `z`, `text`, `customdata`, …) are **shared by reference**, never copied. This guarantee covers `compose()`. Consumers that need isolation from later renderer or editor mutations own that boundary.
- **One output figure.** The result is a single `{ data, layout, warnings }`. A composition is a lightweight tree until `compose()` is called.
- **Axis references in the output are axis ids** (`x`, `x2`, `y3`), never layout keys (`xaxis2`). Plotly silently resolves an invalid anchor such as `'yaxis2'` to `'y'`.
- **Coordinates.** Plotly paper space runs `[0,1]`, with y measured bottom-up. patchwork grid rows are counted top-down. Areas are 1-based and inclusive (`t, l, b, r`).

## 3. Composition model

| patchwork | js-patchwork |
|---|---|
| a ggplot | `plot(figure, { id? })`; a bare `Figure` is accepted wherever a node is |
| `plot_spacer()` | `spacer()` |
| `wrap_plots(...)` + `plot_layout(...)` | `wrap(children, layout?)` |
| `p1 \| p2` | `row(...children)` = `wrap(children, { nrow: 1 })` |
| `p1 / p2` | `column(...children)` = `wrap(children, { ncol: 1 })` |
| `-`, `merge()` | not needed: function calls nest explicitly |
| `plot_annotation(...)` | `annotate(composition, annotation)` |
| `area()` | `area(t, l, b?, r?)` |

- **Nesting.** A composition is a valid child of another composition, so `row(column(a, b), c)` places two stacked panels beside one tall panel. Compositions are never flattened.
- **Panel ids.** A panel's id is its own `id`, or else `panel-N` in depth-first order. Explicit ids must be unique among placed occurrences. Duplicates raise `duplicate-panel-id`. Reserve them before assigning automatic ids, skipping reserved names. Reusing a bare figure creates separate occurrences. Ids appear in warnings, errors and `layout.meta.compose`.

## 4. Layout semantics

`LayoutSpec = { ncol?, nrow?, byrow? = true, widths?, heights?, design?, guides? = 'auto', tagLevel? = 'keep' }`

### Default grid (`ggplot2::wrap_dims`)

| plots | 1 | 2 | 3 | 4 | 5–6 | 7–9 | 10–12 | 13–16 | 17 | 20 | 25 | 30 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| rows × cols | 1×1 | 1×2 | 1×3 | 2×2 | 2×3 | 3×3 | 3×4 | 4×4 | 4×5 | 4×5 | 5×5 | 5×6 |

**Overrides:**
- Only `nrow` given: `ncol = ceil(n / nrow)`.
- Only `ncol` given: `nrow = ceil(n / ncol)`.
- Both given with `nrow × ncol < n`: error `grid-too-small`.

**Implied dimensions.**
- Without a design, `widths.length > 1` implies `ncol = widths.length` when `ncol` is unset.
- Likewise, `heights.length > 1` implies `nrow = heights.length` when `nrow` is unset.

**Fill order.**
- `byrow: true`: child *i* sits at row `ceil(i/ncol)`, column `((i−1) mod ncol) + 1`.
- `byrow: false`: child *i* fills column-major.

**Sizes.**
- `widths` and `heights` are relative numbers greater than 0, recycled to the column and row count. The default is all 1.
- Sizes apply to the plotting area (the axis domain), as in patchwork. Axis labels live in the gaps.
- Absolute units are v0.3.

### Design strings

Following patchwork's `as_areas`:
- Split on newlines and trim each line. Drop the first and last line when they are empty.
- Every remaining row must have the same length, else error `design-ragged`.
- `#` is empty.
- Each other character's bounding box must contain only that character, else error `design-not-rectangular`.
- Areas are assigned to children in label sort order, using `localeCompare(…, 'en')` for reproducible English ordering (R follows its collation locale): `1 2 a A b B`.
- An `Area[]` design (from `area()`) is used as given, and overlaps are allowed. The grid size is `max(b) × max(r)`.

**Too few areas.** Extra children are dropped. The `dropped-panels` warning identifies their panel ids, including panels inside a dropped composition. Too many areas: the extras stay empty.

### Geometry

- **Gaps** are fractions of the *whole figure*. Defaults: `{ x: 0.08, y: 0.1 }`. They stay the same size at every nesting level.
  - **Why:** Plotly draws tick labels and axis titles at a fixed pixel size, whatever the panel size. A gap measured against a nested container would shrink at every level, and neighbouring axes' labels would overlap. For example, in `row(row(a, b), c)` the inner gap would be about 30 px on an 800 px figure, against the 50–60 px a y-axis needs.
  - **Cap on omitted gaps:** per composition and axis, an omitted (default) gap is capped at `0.5 × container span / (tracks − 1)` when there are at least two tracks. Gaps therefore never take more than half of a nested container or of a dense grid. A 20-column row gets `0.5 / 19`.
  - **Explicit gaps** are never capped. One that leaves no room raises `invalid-size`.
  - **Validation:** track counts must be positive safe integers, weights positive finite numbers, and gaps finite and nonnegative.
- **Cell size.** A cell's rect is its share of `(containerSize − gap × (tracks − 1))`. Spanning areas include the gaps they cross.
- **Nesting.** A nested composition subdivides its cell rect.
- **Margins.** The default figure margin is `{ t: 40, r: 20, b: 50, l: 60 }`. A title adds 30 to `t`, a subtitle 20 more to `t`, and a caption 30 to `b`.

## 5. Panel remapping

Each panel's cartesian axes get fresh, globally numbered ids, allocated in depth-first panel order. The first allocation is `x`/`y`, then `x2`/`y2`, and so on. Axes are allocated in ascending id order within a panel.

- **Traces.** `xaxis`/`yaxis` are rewritten. A missing value means `x`/`y`.
- **Domains.** Axis `domain` (default `[0,1]`) is mapped into the cell rect. A supplied numeric `position` implies a free axis when `anchor` is omitted. Map a free axis’s position along the orthogonal dimension, using the source default when omitted. Preserve the `false` sentinel on axis links.
- **Axis references.** `anchor`, `overlaying`, `matches` and `scaleanchor` references are remapped. Overlaying axes get no domain.
- **Annotations, shapes and images.**
  - Resolve omitted refs in the source panel before allocating output axes. Annotation heads and shapes default to the first source axis on that dimension, or paper when none exists. Images default to paper. Arrow tails default to pixel offsets. Preserve pixel offsets and data/domain coordinates; remap their axis ids. Discover axes referenced by decorations and axis links even if no trace names them.
  - **Paper references are transformed into the cell exactly once**: `x' = x0 + x·w`, `y' = y0 + y·h`. This applies to positions, including scaled shape endpoints. Paper image sizes are lengths: multiply by `w` or `h` without adding the origin. Resolve omitted paper image positions to Plotly's defaults before mapping.
  - Refuse invalid `container` refs on annotations, shapes or images. For v0.1 refuse paper-referenced SVG shape paths and pixel-sized shapes that need a paper-anchor transform (`unsupported-feature`). Data-axis bracket paths keep their path strings. These rules apply per dimension.
- **Domain traces** (`pie`, `sunburst`, `treemap`, `icicle`, `funnelarea`, `sankey`, `parcoords`, `parcats`, `table`, `indicator`): `trace.domain` (default `[0,1]` on both axes) is mapped into the cell.
- **Unsupported in v0.1, error `unsupported-subplot`:**
  - polar (`scatterpolar`, `scatterpolargl`, `barpolar`)
  - ternary (`scatterternary`)
  - geo (`scattergeo`, `choropleth`)
  - map (`scattermapbox`, `choroplethmapbox`, `densitymapbox`, `scattermap`, `choroplethmap`, `densitymap`)
  - 3D (`scatter3d`, `surface`, `mesh3d`, `cone`, `streamtube`, `volume`, `isosurface`)
  - carpet (`carpet`, `scattercarpet`, `contourcarpet`)
  - `splom`
- Cartesian v0.1 types: `scatter` (also the default), `scattergl`, `bar`, `histogram`, `histogram2d`, `histogram2dcontour`, `heatmap`, `contour`, `box`, `violin`, `funnel`, `waterfall`, `candlestick`, `ohlc` and `image`. Accept these and the domain types above. Unknown trace types and Smith subplots also raise `unsupported-subplot`. A domain-only figure acquires no Cartesian axes unless it actually references them.
- **`layout.grid`.** A panel whose layout has `grid` gets error `panel-grid`.
- **Panel titles.** A nonempty panel title (a string or `{ text, font? }`) becomes a paper annotation with its explicit font at the cell's top-left (`xanchor: 'left'`, `yanchor: 'bottom'`).
- **Empty panels.** An empty panel (no traces) still gets one `x`/`y` pair, so its cell shows axes.

## 6. Figure-level settings

These keys are owned by panels and never merged: `xaxis*`, `yaxis*`, `annotations`, `shapes`, `images`, `title`, `legend*`, `margin`, `width`, `height`, `grid`, `meta`, `autosize`.

**Mode keys change what a chart claims.** Only panels containing the governed trace types are compared, and a missing value counts as Plotly's default:

| key | governs | Plotly default |
|---|---|---|
| `barmode` | `bar`, `histogram` | `group` |
| `barnorm` | `bar`, `histogram` | `''` |
| `boxmode` | `box` | `overlay` |
| `violinmode` | `violin` | `overlay` |
| `funnelmode` | `funnel` | `stack` |
| `waterfallmode` | `waterfall` | `group` |

- When mode values differ: the default `onModeConflict: 'refuse'` throws `mode-conflict` naming the key and panels. `'first'` keeps the first value and warns `figure-key-conflict`.
- **Unsupported panel features** raise `unsupported-feature` with the panel id and property path before merging: nonempty templates, shared color-axis definitions or references, secondary legends, animation frames, sliders and update menus. Their defaults, trace indices or shared scales would otherwise leak between panels. An explicit local colourscale can retain its mapping. Figure-relative colour bars also need placement: v0.1 refuses panels with a visible colour bar until its position/length can be preserved. For heatmaps and contours include the trace default when checking `showscale`; `showscale: false` remains supported. `showlegend: false` hides only that panel’s entries, including shape entries. Unspecified visibility follows the combined figure’s normal legend defaults. Source legacy `transforms` are outside v0.1.
- **Remaining figure-level keys:** the first defined value wins, and differing values warn `figure-key-conflict`.

## 7. Tags and annotation

**`AnnotationSpec`:** `{ title?, subtitle?, caption?, tagLevels?, tagPrefix? = '', tagSuffix? = '', tagSep? = '' }`. It is honoured only on the root composition. Nested annotations are ignored, with warning `nested-annotation-ignored`.

**Tag levels:**

| level | sequence |
|---|---|
| `'A'` | A–Z, then empty |
| `'a'` | a–z, then empty |
| `'1'` | 1, 2, 3, … |
| `'I'` | upper-case Roman numerals |
| `'i'` | lower-case Roman numerals |
| `string[]` | the given items, then empty |

`tagLevels: ['A','1']` selects two built-in levels. A custom alphabet always occupies one nested array, e.g. `tagLevels: [['X','Y']]`. A single built-in accepts the shorthand `'A'`.

**Assignment** (patchwork's `recurse_tags`):
- Walk children in order, skipping spacers. Panels take the next label.
- A nested composition with `tagLevel: 'new'` consumes one label and recurses with the next level, with prefix `prefix + label + tagSep`. When no next level exists, `'new'` behaves as `'keep'`.
- Otherwise a nested composition shares the counter.
- Final tag = `tagPrefix + composite + tagSuffix`, or `''` when the panel's own label is empty (past the end of a sequence).

**Example:** `column(row(a, b) with tagLevel 'new', c)` with levels `['A','1']`, prefix `'Fig. '`, sep `'.'` and suffix `':'` gives `Fig. A.1:`, `Fig. A.2:`, `Fig. B:`.

**Placement:**
- **Tag:** a paper annotation at the cell's top-left corner (`xanchor: 'right'`, `yanchor: 'bottom'`, `xshift: -4`, font size 14).
- **Title:** align the left edge with the plotting area and the top with the figure container. Reserve 8 pixels above the text so that a subtitle has its own line.
- **Subtitle:** an annotation at paper (0, 1), `yanchor: 'bottom'`, `yshift: 24`.
- **Caption:** an annotation at paper (1, 0), `xanchor: 'right'`, `yanchor: 'top'`, `yshift: -36`.

## 8. Legends (guides)

**Modes.** A panel's effective mode is `'collect'` when its parent's effective mode is `'collect'` and its own is not `'keep'`. Otherwise it is its own value (default `'auto'`).

**v0.1 keeps one figure legend.** Each collecting subtree has its own collection scope. A child `keep` breaks inheritance. Namespace existing legend groups on traces and shapes by panel occurrence, preserving group clicks inside each panel. Honor an explicit panel request to display a single-entry legend. Panel-owned legend visibility applies before collection.

Use a conservative first release: collect simple, visible, ungrouped bars, marker-only scatters or line-only scatters when their trace type, mode, nonempty display name and explicit scalar colour agree. Only collect when all other legend appearance settings are at their known identical defaults.

- **Bar outlines** take part in the comparison instead of blocking it:
  - An explicit, scalar `marker.line.color` plus `marker.line.width` (such as easyCris's `{ color: '#000000', width: 1 }` on every bar) must match exactly for two bars to collect.
  - A differing outline keeps the entries separate.
  - So does a partly specified outline (only one of the two set) or an array-valued one.
- **Excluded:** automatic colours, patterns, custom opacity, hidden or legend-only traces, existing groups, and slice-based legends. Initially keep entries for other trace types. This is a documented subset of patchwork’s visual guide comparison. Assign a fresh deterministic group per duplicate set, retain one visible entry even when it is the last legend item, and check a real click toggles only those traces. `auto` and `keep` perform no deduplication. Per-panel legends are v0.2.

## 9. API surface (v0.1)

```ts
compose(root: Node | Figure | Array<Node | Figure>, options?: ComposeOptions): ComposeResult
plot(figure: Figure, opts?: { id?: string }): PanelNode
spacer(): SpacerNode
wrap(children: Array<Node | Figure>, layout?: LayoutSpec): CompositionNode
row(...children: Array<Node | Figure>): CompositionNode
column(...children: Array<Node | Figure>): CompositionNode
annotate(node: CompositionNode, annotation: AnnotationSpec): CompositionNode
area(t: number, l: number, b?: number, r?: number): Area
class ComposeError extends Error { code; panels }
```

**`ComposeOptions`:** `{ gap?: { x?, y? }, margin?: { t?, r?, b?, l? }, width?, height?, onModeConflict?: 'refuse' | 'first' }`.

**`layout.meta.compose`:** `{ version: '0.1', panels: [{ id, rect, axes: { x: string[], y: string[] }, shapeStart, shapeCount, meta }] }`. The zero-based shape offset/count identifies the source panel and local index for Plotly `relayout` edits, even if two figures use the same shape name. Each panel’s input shapes remain contiguous and in order.

## 10. Roadmap

- **v0.1 (this plan):** everything above.
- **v0.2:**
  - per-panel legends (`legend2`+) and `guideArea()`
  - `axes` and `axisTitles` collection
  - insets (`insetElement`)
  - matching design-string areas to named children
  - style broadcast (`applyToAll`, `applyToLevel`, patchwork's `&` and `*`)
- **v0.3:**
  - polar, ternary, geo, map and 3D panels
  - absolute-size tracks
  - text-measured gaps and `free()`
  - fixed-aspect negotiation
- **Not planned:** `wrap_table`, base graphics and grob wrapping, multipage alignment.

## 11. Release gate (before the first npm publish)

1. The unit and render tests pass. Rendering is tested against plotly.js 2.35.2 and 4.3.0.
2. Install the packed tarball into a temporary consumer and verify ESM, CommonJS and TypeScript imports. Render over localhost against independently specified coordinates, exercise a legend click and inspect the exported pixels for the tags, panel titles and bracket.
3. The plain-browser example composes three figures with one import and ordinary Plotly.
4. easyCris (through its adapter, in its own repo) passes:
   - the live multifactorial faceted figure with draggable brackets plus a scatter; preserve the flattened category axis and bracket positions, and round-trip a drag to its source panel
   - hover, then save and reopen
   - PNG/PDF export
   - nine dense panels, with a memory check after closing

## 12. Licence and credit

MIT. The README and LICENSE credit patchwork, whose layout semantics this package follows. No patchwork source is copied.
