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
- `layout.meta.compose.panels` lists each panel's `id`, cell `rect`, axis ids and shape offset (`shapeStart`, `shapeCount`), so an app can map edits back to the source figure.
- A dropped-panel warning includes the ids of the omitted panels.
- Problems that would misrepresent a chart throw a `ComposeError` with a `code` and the `panels` involved.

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
