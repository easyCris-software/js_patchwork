# js-patchwork

Compose existing [Plotly](https://plotly.com/javascript/) figures into **one** figure, with the layout rules of the R package [patchwork](https://patchwork.data-imaginist.com): grids, nesting, relative sizes, design strings, A/B/C tags and collected legends.

- **Input and output are plain Plotly figure JSON** (`{ data, layout }`). You render or export the result with your own Plotly.
- **Zero runtime dependencies**: no DOM, React or bundled Plotly.
- **Your figures are never mutated**: data arrays are shared, not copied, so composing large figures is cheap.

## Install

```sh
npm i js-patchwork
```

## Example

```js
import { annotate, column, compose, row } from 'js-patchwork'

const growth = { data: [{ type: 'scatter', mode: 'markers', x: [1, 2, 3], y: [2, 4, 3] }], layout: { title: { text: 'Growth' } } }
const decline = { data: [{ type: 'scatter', mode: 'markers', x: [1, 2, 3], y: [5, 3, 2] }], layout: { title: { text: 'Decline' } } }
const counts = { data: [{ type: 'bar', x: ['p', 'q', 'r'], y: [3, 5, 4] }], layout: { title: { text: 'Counts' } } }

// Two stacked panels beside one tall panel, tagged A, B, C.
const { data, layout, warnings } = compose(
  annotate(row(column(growth, decline), counts), { tagLevels: 'A', title: 'Example' }),
)
Plotly.newPlot('chart', data, layout)
```

A runnable page is in [`examples/browser`](examples/browser/index.html).

## API

| Function | What it does | patchwork |
|---|---|---|
| `compose(root, options?)` | Builds one figure: `{ data, layout, warnings }` | printing a patchwork |
| `plot(figure, { id? })` | A panel. A bare figure works anywhere a panel does | a ggplot |
| `wrap(children, layout?)` | A grid of children | `wrap_plots()` + `plot_layout()` |
| `row(...children)` | Side by side: `wrap(children, { nrow: 1 })` | `p1 \| p2` |
| `column(...children)` | Stacked: `wrap(children, { ncol: 1 })` | `p1 / p2` |
| `spacer()` | An empty cell | `plot_spacer()` |
| `annotate(node, annotation)` | Title, subtitle, caption and tags (root only) | `plot_annotation()` |
| `area(t, l, b?, r?)` | A design area, 1-based and inclusive | `area()` |

**Layout** (`wrap`'s second argument):
- `ncol`, `nrow`, `byrow`
- `widths`, `heights`: relative sizes, recycled
- `design`: a string such as `"AAB\nCCB"`, or `area()`s
- `guides`: `'auto' | 'collect' | 'keep'`
- `tagLevel`: `'keep' | 'new'`

**Annotation:**
- `title`, `subtitle`, `caption`
- `tagLevels`: `'A' | 'a' | '1' | 'I' | 'i'`, a list of levels, or `[['custom', 'labels']]`
- `tagPrefix`, `tagSuffix`, `tagSep`

**Options:**
- `gap`: fractions of the whole figure, default `{ x: 0.08, y: 0.1 }`
- `margin`, `width`, `height`
- `onModeConflict`: `'refuse'` (default) or `'first'`

**Results:**
- `layout.meta.compose.panels` lists each panel's `id`, cell `rect`, axis ids, `axisMap` (source axis id to output axis id) and shape offset (`shapeStart`, `shapeCount`), so an app can map edits back to the source figure.
- `layout.meta.compose.traces` and `.annotations` say which panel (and which source item) owns each trace and annotation; `.slots` lists every cell, including empty ones.
- `panelOrder` (an option) fixes the order panels' contents enter the figure, so moving a panel does not change automatic colours.
- A dropped-panel warning includes the ids of the omitted panels.
- Problems that would misrepresent a chart throw a `ComposeError` with a `code` and the `panels` involved.

## Recipes

A recipe is a small JSON document that describes a composition and the edits made to it: which source figure goes in which panel, titles, axis labels, zoom ranges, notes and linked axes. Your figures stay as they are; the recipe refers to them by key.

```js
import { addNote, composeRecipe, createRecipe, parseRecipe, setAxisTitle, swapNodes } from 'js-patchwork'

const sources = { growth, decline, counts }
let recipe = createRecipe(['growth', 'decline', 'counts'])   // panels p2, p3 and p4
recipe = setAxisTitle(recipe, 'p2', 'y', 'Height (cm)')
recipe = addNote(recipe, 'p4', { text: 'n = 12', x: 0.9, y: 0.95 }).recipe
recipe = swapNodes(recipe, 'p2', 'p3')

const { data, layout, warnings } = composeRecipe(recipe, sources)
Plotly.newPlot('chart', data, layout)

const saved = JSON.stringify(recipe)
const reopened = parseRecipe(JSON.parse(saved))
```

| Operation | What it does |
|---|---|
| `createRecipe(keys, layout?)`, `toRecipe(tree, sources)` | Start a recipe from source keys, or from a `compose()` tree |
| `swapNodes`, `addPanel`, `removePanel`, `replaceSource`, `setTrackSizes` | Rearrange panels and resize tracks |
| `setPanelTitle`, `setAxisTitle`, `setFigureText`, `setSourceAnnotation` | Titles, axis labels, figure text, source annotations |
| `addNote`, `updateNote`, `removeNote` | Text boxes on a panel or on the page |
| `setAxisRange`, `copyRange`, `linkAxes`, `unlinkAxes` | Zoom, copy a zoom, zoom axes together |
| `setTraceVisibility`, `setShapeVisibility`, `setSliceVisibility`, `setFigureSize` | Legend clicks and export size |
| `setAxisStyle`, `matchAppearance`, `equalSizes` | Style broadcast, make panels look alike, even out sizes |

- **Ids.** Every node, note and link has an id such as `p2` or `n5`, drawn from one counter (`nextId`). Ids are never reused, even after a removal. `toRecipe` always allocates fresh ids and ignores `plot()` ids.
- **Operations are pure.** Each returns a new recipe and never changes its input. Bad input throws a `RecipeError` with a `code` and the `path` of the offending field; `parseRecipe` does the same for a hand-edited file.
- **Refreshing data.** A source can be a bare figure, or `{ figure, revision, axisFacts }`. Give a new `revision` whenever the data, its order or an axis's meaning changes. `axisFacts` (each axis's `type` and `categories`) let a saved zoom be dropped, with a `stale-override` warning, only when the axis really changed.
- **Make edits survive a refresh.** Edits to a source annotation or shape are keyed by its `name`, and legend clicks on a trace by its `uid`, when that is unique. Without one they are tied to the revision and position, and are skipped after a refresh.
- **Missing sources** render as empty panels with a `missing-source` warning.

## Differences from patchwork

- **Functions instead of operators.** JavaScript has no operator overloading, so `p1 | (p2 / p3)` is `row(p1, column(p2, p3))`.
- **Plotly domains instead of ggplot alignment.** Panels are placed by axis domains. Gaps are fixed fractions of the figure rather than measured from label text, so very long axis labels can need a larger `gap`.
- **One legend in v0.1.** `guides: 'collect'` merges identical entries: same name, type and explicit colour and style. Per-panel legends come in v0.2.
- **Conflicting chart modes are refused.** A stacked-bar panel next to a grouped-bar panel throws `mode-conflict` instead of silently changing one of them. Pass `onModeConflict: 'first'` to keep the first and get a warning.
- Histogram bin groups and pie, funnel-area and violin scaling groups are kept within each source panel. Trace and shape legend groups preserve their relationships within that panel.
- **Automatic colours continue across panels.**
  - Plotly hands out its `colorway` colours by trace position in the whole figure. A panel that relies on automatic colours can therefore change colour once composed: three single-trace panels that are all blue on their own become blue, orange and green.
  - patchwork keeps each plot's colours. Set explicit trace colours when they must match the source plots.
- **Not yet supported in v0.1:**
  - polar, ternary, geo, map, 3D, carpet and splom panels
  - nonempty templates and shared colour axes
  - visible colour bars (set `showscale: false`)
  - visible range sliders, including the default on candlestick and OHLC (set `xaxis.rangeslider: { visible: false }`)
  - secondary legends, animation frames, transforms, update menus and sliders
  - container-referenced decorations
  - SVG-path shapes and pixel-sized shapes in paper coordinates

## Roadmap

- **v0.2:**
  - per-panel legends and `guideArea()`
  - axis and axis-title collection
  - insets
  - named design areas
  - style broadcast to all panels (patchwork's `&` and `*`)
- **v0.3:**
  - polar, ternary, geo, map and 3D panels
  - absolute-size tracks
  - text-measured gaps and `free()`
  - fixed-aspect panels

## Credit

Layout semantics follow patchwork by Thomas Lin Pedersen (MIT). No patchwork source code is included.

## License

MIT
