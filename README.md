# js-patchwork

Combine separate [Plotly](https://plotly.com/javascript/) plots into one publication-ready figure: panels aligned on a grid, tagged A, B, C, with shared legends and axes, a title and a caption. The layout rules follow the R package [patchwork](https://patchwork.data-imaginist.com).

![Three plots combined into one figure: two stacked line plots beside a bar chart, tagged A, B and C, with a title and a caption](docs/images/example.png)

You make each plot as usual, as Plotly figure JSON (`{ data, layout }`). js-patchwork combines them into a single figure that your own Plotly draws and exports.

## What it does

- **Arranges plots.** Rows, columns and grids, nested layouts, relative widths and heights, design strings such as `"AAB\nCCB"`, and empty spacers.
- **Labels the figure.** A title, subtitle and caption, and panel tags A/B/C (or a/b/c, 1/2/3, roman numerals, or your own labels).
- **Shares legends and colour bars.** Each plot keeps its own, or a group shows identical ones once.
- **Shares axes.** A row or column of plots on the same scale can draw its axis and axis title once.
- **Fits long labels.** The left and right margins grow so long tick labels are not cut off; the figure keeps its size.
- **Saves and edits.** A recipe, a small JSON document, records the layout and your edits, so the same figure can be rebuilt in the browser or in Node. An optional browser editor lets you drag plots, legends, colour bars and titles, remove and refill panels, edit text, and export an image.
- **Stays plain Plotly.** No runtime dependencies, tested with plotly.js 2.35 and 4.3. Your plots are never changed.

## Install

```sh
npm i js-patchwork
```

## Quick start

```js
import { annotate, column, compose, row } from 'js-patchwork'

const line = (y, color) => ({ type: 'scatter', mode: 'lines+markers', x: [1, 2, 3, 4], y, marker: { color, size: 9 }, line: { color } })
const growth = { data: [line([2, 4, 3, 5], '#d95f02')], layout: { title: { text: 'Growth' } } }
const decline = { data: [line([5, 3, 4, 2], '#7570b3')], layout: { title: { text: 'Decline' } } }
const counts = { data: [{ type: 'bar', x: ['p', 'q', 'r'], y: [3, 5, 4], marker: { color: '#1b9e77' } }], layout: { title: { text: 'Counts' } } }

// Two stacked plots beside one tall plot, tagged A, B, C: the figure at the top of this page.
const { data, layout, warnings } = compose(
  annotate(row(column(growth, decline), counts), { tagLevels: 'A', title: 'Example', caption: 'Source: example data' }),
  { width: 960, height: 540 },
)
Plotly.newPlot('chart', data, layout)
```

`compose()` builds the combined figure at the size you give it; export it with Plotly as usual. `warnings` lists anything worth a look, such as a legend that had to be narrowed. For a figure that is only for reading, `Plotly.newPlot('chart', data, { ...layout, dragmode: false }, { scrollZoom: false })` stops a drag from zooming it.

Try the [example page](examples/browser/index.html); its **Edit this figure** link opens the same figure in the [interactive editor](examples/editor/index.html).

## Building a figure

| Function | What it does | patchwork |
|---|---|---|
| `compose(root, options?)` | Builds one figure: `{ data, layout, warnings }` | printing a patchwork |
| `plot(figure, { id? })` | A panel. A bare figure works anywhere a panel does | a ggplot |
| `wrap(children, layout?)` | A grid of children | `wrap_plots()` + `plot_layout()` |
| `row(...children)` | Side by side: `wrap(children, { nrow: 1 })` | `p1 \| p2` |
| `column(...children)` | Stacked: `wrap(children, { ncol: 1 })` | `p1 / p2` |
| `spacer()` | An empty cell | `plot_spacer()` |
| `annotate(node, annotation)` | Title, subtitle, caption and tags (outermost group only) | `plot_annotation()` |
| `area(t, l, b?, r?)` | A design area, 1-based and inclusive | `area()` |

**Layout** (`wrap`'s second argument):
- `ncol`, `nrow`, `byrow`
- `widths`, `heights`: relative sizes, recycled
- `design`: a string such as `"AAB\nCCB"`, or `area()`s
- `free`: design slots (zero-based, in child order) whose legends and colour bars stay inside their own cell: `{ design: 'AABB\n#CC#', free: [2] }` keeps a centred last plot's legend from widening the two plots above it. It sets aside guide space only, not every alignment R's `free()` changes
- `guides`: `'auto' | 'collect' | 'keep'`, and `mergeLegends: false` to list identical legend entries apart
- `axes`, `axisTitles`: `'keep'` (default), `'collect'`, `'collect_x'` or `'collect_y'`
- `tagLevel`: `'keep' | 'new'`

**Layout presets.** `layoutChoices(n)` lists the shapes the editor's Layout picker offers for `n` plots: grids by number of columns and, for 3 to 6 plots, one big plot on a side. `layoutFor(choice, n)` returns a choice's layout, plus `slots` and `choice` to remove before using it:

```js
const { slots, choice, ...layout } = layoutFor({ kind: 'grid', columns: 2, lastRow: 'center' }, 3)
compose(wrap([a, b, c], layout)) // { design: 'AABB\n#CC#', free: [2] }
```

A choice is `{ kind: 'grid', columns, lastRow?, proportion? }` (`lastRow`: `'left'`, `'center'`, `'right'` or `'full'`) or `{ kind: 'featured', side, proportion? }`; `proportion` is `'equal'`, `'2:1'` or `'1:2'`. A layout holds at most 26 slots, so 26 plots in four columns fit on the right but not on the left.

**Annotation:**
- `title`, `subtitle`, `caption`
- `tagLevels`: `'A' | 'a' | '1' | 'I' | 'i'`, a list of levels, or `[['custom', 'labels']]`
- `tagPrefix`, `tagSuffix`, `tagSep`

**Options:**
- `width`, `height`: the figure's size in px (700 × 450 if you give none)
- `gap`: space between plots, as fractions of the figure, default `{ x: 0.08, y: 0.1 }`
- `margin`: px per side (`t`, `r`, `b`, `l`). A side you set is used as given (see [Margins](#margins)).
- `onModeConflict`: `'refuse'` (default) or `'first'`

`layout.meta.compose` records where each panel, trace, annotation and legend landed, for apps that map edits back to the source plots. A problem that would misrepresent a chart throws a `ComposeError` with a `code` and the panels involved.

## Legends and colour bars

```js
compose(annotate(wrap([power, weight, lighter, heavier], { ncol: 2, guides: 'collect' }), { title: 'Collected legend and colour bar' }))
```

![Two scatter plots of mtcars coloured by cylinder count share one legend, and two heatmaps of car counts by cylinders and gears share one colour bar](docs/images/guides.png)

- Each plot shows the legend Plotly would show for it alone, beside it. Legends and colour bars line up along the grid, so plots with and without them keep equal plotting areas.
- `guides: 'collect'` pools a group's legends into one, listing identical entries once (same name, type, colour and style). Set `mergeLegends: false` to list them apart.
- In a collected group, identical colour bars, and plots that share a colour scale (`coloraxis`) with the same range, show one bar.
- Legends and colour bars take at most 35% of a group's width or height. Past that they are narrowed, with a `guides-crowded` warning.

## Shared axes

```js
compose(wrap([a, b, c, d], { ncol: 2, axes: 'collect' }))   // axis titles follow the axes setting
```

![Four mtcars scatter plots, tagged A to D, on the same fixed horsepower and miles-per-gallon ranges: tick labels only on the outer edges, one x title, one y title and one collected legend](docs/images/axes.png)

- As in patchwork, x axes are shared down a column and y axes along a row. `'collect_x'` and `'collect_y'` share one letter only; `axisTitles` on its own shares only the titles.
- A shared axis must stay true after a zoom or a legend click, so axes are shared only when they look alike and their range is provably the same: the same fixed range, a link (`linkAxes`), or automatic ranges over identical simple scatter data. Otherwise each plot keeps its labels, with an `axes-kept` warning.
- Shared axes zoom together, and the space their labels took is given back to the plots.
- A title shared by several rows or columns is drawn once, centred across them.

## Margins

The left and right margins start at 60 and 20 px. A side you leave out of `margin` grows to fit long outer y tick labels written as text (category names or `ticktext`) and a shared y title beside them; numbers and dates never widen it. The figure keeps its `width` and `height`, so the plots get narrower. A side grows to at most a third of the figure's width, with a `margin-capped` warning when that is not enough. Set `margin.l` or `margin.r` to fix a side.

## Recipes

A recipe is a small JSON document that describes a figure and the edits made to it: which plot goes in which panel, titles, axis labels, zoom ranges, notes and linked axes. Your plots stay as they are; the recipe refers to them by key.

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
| `createRecipe(keys, layout?)`, `toRecipe(tree, sources)` | Start a recipe from plot keys, or from a `compose()` tree |
| `arrangeGroup(r, groupId, choice)` | Lays out one group as a `layoutFor` choice: its plots keep their ids, order and edits, old blanks are compacted, and dragged legends whose slot moved return to their places. A choice that changes nothing returns `r` itself |
| `swapNodes`, `addPanel`, `removePanel`, `movePanel`, `replaceSource`, `setTrackSizes` | Rearrange panels and resize rows and columns. `removePanel(r, id)` closes the gap in a row, column or grid; in a `design` layout, or with `{ keepSlot: true }`, it leaves an empty slot that `movePanel(r, id, { into, at })` can fill. A removed panel's notes and links go with it |
| `setPanelTitle`, `setPanelTitlePosition`, `setAxisTitle`, `setFigureText`, `setSourceAnnotation` | Titles and where a dragged panel title stays, axis labels, figure text, a plot's own annotations |
| `addNote`, `updateNote`, `removeNote` | Text boxes on a panel or on the page |
| `setAxisRange`, `copyRange`, `linkAxes`, `unlinkAxes` | Zoom, copy a zoom, zoom axes together |
| `setTraceVisibility`, `setShapeVisibility`, `setSliceVisibility`, `setFigureSize` | Legend clicks and export size |
| `setLegendPosition`, `setColourBarPosition` | Where a dragged legend or colour bar stays; `undefined` puts it back |
| `setMergeLegends`, `setAxisCollection` | Legend merging and shared axes for a group |
| `setAxisStyle`, `matchAppearance`, `equalSizes` | Copy styling, make panels look alike, even out sizes |

- **Operations are pure.** Each returns a new recipe and never changes its input. Bad input throws a `RecipeError`; `parseRecipe` checks a hand-edited file and names the field at fault.
- **Refreshing data.** Pass a plot as `{ figure, revision, axisFacts }` and give it a new `revision` when its data changes. A saved zoom or link that no longer fits the new data is dropped or paused, with a warning.
- **Edits that survive a refresh.** Give annotations and shapes a `name`, and traces a `uid`, so edits to them stay attached.
- **Missing plots** show as empty panels with a `missing-source` warning.
- **Isolated slots.** A group's `layout.free` lists design slots (zero-based, in child order) whose legends and colour bars stay inside their own cell, so a short last row never widens the plots above it: `{ design: 'AABB\n#CC#', free: [2] }`.
- **Older readers, `layout.free`.** A recipe whose group isolates slots stores `layout.free`, which 0.5.0 added; 0.4.0 refuses it at its path (`root.layout.free`). To open the recipe there, remove that key: the design and weights stay, with the old shared guide spacing.
- **Older readers.** A recipe with a dragged panel title stores a `titlePosition`, which 0.4.0 added. The `parseRecipe` of every earlier version refuses that field, so such a recipe opens only in 0.4.0 or later. To save one for an older reader, first clear the position with `setPanelTitlePosition(recipe, id, undefined)`.

## Editor

`js-patchwork/editor` turns a recipe into an editable figure in the browser. It works with any framework; you pass in your own Plotly.

![The editor demo: a toolbar and a status line above three plots, each with a handle and a × at its top-right corner, and faint placeholders where an axis or plot title can be typed](docs/images/editor.png)

```js
import { createEditor } from 'js-patchwork/editor'

const editor = createEditor(document.getElementById('editor'), {
  plotly: { react: Plotly.react, purge: Plotly.purge, toImage: Plotly.toImage },
  recipe,                 // from createRecipe() or parseRecipe(saved)
  sources,                // the same plots composeRecipe() takes
  composeOptions: {},     // defaults; the recipe's own options win and are what gets saved
  plotlyConfig: {},
  axisTitlePlaceholders: true,   // Plotly's faint "Click to enter … axis title"; never exported
  historyLimit: 100,
  mode: 'arrange',        // the default; 'explore' zooms and pans
})
editor.on('change', ({ recipe, cause }) => save(JSON.stringify(recipe)))
```

**Arrange and explore.** The editor opens arranging (`mode: 'arrange'`): a drag across a plot moves the plot and never zooms, pans or selects, and a legend click never hides a series. `editor.setMode('explore')` brings back Plotly's zoom and pan, saving each zoom in the recipe, and legend clicks that show and hide series, saved too. A sankey, parallel-coordinates or parallel-categories plot keeps its own drags in both modes; move it by its handle.

**What a person can do**
- **Select.** Click a plot while arranging, or its handle in either mode, to select it; Shift, Ctrl or Cmd adds it to the selection or takes it out. A click leaves keyboard focus on that plot's handle, where Enter selects or deselects the plot. Escape anywhere on the page clears the selection (a `selection` event with no ids), except an Escape that ends a drag, one another handler has already marked as handled (`preventDefault`), or one typed in a text field.
- **Rearrange.** While arranging, drag a plot by its body onto another plot to swap them. Its handle works in either mode. Look in the top-right corner first. If a legend or colour bar covers that corner, the handle and remove button move to another clear corner when one is available. A plot lands only on what you can see at the pointer. In a scrolling container, hold the drag near an edge to scroll to the other plots. From the keyboard, Alt+Arrow on a handle moves its plot even when the destination is outside the visible area.
- **Remove a plot.** Its × beside the handle, or Delete or Backspace on its focused handle, removes it and leaves its place in the layout (its slot) empty, with focus on the empty slot; `editor.removeSelected()` removes the selected plots as one undo step. Drag another plot into the empty slot, or fill it with its **Add a plot here**.
- **Fill empty slots.** **Add a plot here** emits an `add` event with `{ into, at }` and changes nothing itself; your app picks the plot: `editor.apply(r => addPanel(r, source, { into, at }).recipe)`. A press while the plot is redrawing emits nothing.
- **Edit text.** Click a title, axis title, subtitle or caption to edit it. `editor.startText()` makes the next click add a note.
- **Move legends, colour bars and panel titles.** Drag one anywhere; a moved legend or colour bar gives its plot back the room. `editor.resetGuides()` puts legends and colour bars back. A panel title stays where it is dropped, relative to its plot: its left-bottom corner is kept inside the plot's own area (the plot and the strip beside it for its legend or colour bar), and a drop past the edge stops there and says so. Long text may run past the edge. The subtitle, caption and shared axis titles stay in place and say so when dragged. A dragged tag snaps back; editing its text warns that tags follow the panel order.

**Commands** act on the selected panels (`editor.select(ids)`); the first one is the reference. Each returns a result with a sentence your app can show:
- `{ ok: true, changed: true, message, warnings }`: done, as one undo step.
- `{ ok: true, changed: false, code, message, warnings }`: nothing needed doing (`code` such as `already-matched` or `already-uniform`), with no undo step.
- `{ ok: false, code, reason }`: refused, changing nothing. A command called while the plot is still drawing the latest change is refused with `code: 'not-ready'`; call it again after the next `render` event.

An unchanged result emits no `change` event. Its `code` is one of `already-matched`, `already-equal`, `already-uniform`, `already-ranged`, `already-linked`, `not-linked`, `already-collected`, `nothing-to-reset`, `layout-limited`, `already-arranged` or `appearance-unchecked` (Make uniform: the sizes match, but a missing plot's appearance could not be checked).

| Command | What it does |
|---|---|
| `matchAppearance(parts?)` | Copies axis styling and fonts from the reference, never data, ranges or tick values |
| `equalSizes('width' \| 'height' \| 'both')` | Evens out panel sizes |
| `makeUniform()` | Both of the above, as one undo step |
| `copyRange('x' \| 'y')` | Copies the reference's zoom |
| `collectAxes(axes, axisTitles?)` | Shares axes and titles in the group holding the selection |
| `linkAxes(letter)` / `unlinkAxes(letter)` | Zooming one linked axis moves the others |
| `removeSelected()` | Removes the selected plots, keeping their slots empty |
| `resetGuides()` | Returns dragged legends and colour bars to their places |
| `arrange(choice)` | Lays out the group holding the selection (the whole figure with none) as a `layoutFor` choice, drawn at the current size before it is kept; `already-arranged` when nothing changes. Refuses `need-cells`, `too-many-cells` (past 26 slots), `bad-value` and `invalid-size` (gaps that leave no room). Dragged legends whose slot moved return to their places, named in a `guides-reset` warning |

`editor.layoutTarget(prefer?)` says which group `arrange` acts on, how many plots and blanks it holds, and the choice that describes it now (`current`, absent for a custom layout). Pass the choice you showed last as `prefer`, so two equivalent shapes (Full and Featured bottom) do not swap places in your picker.

**Events:** `change` (for saving), `selection`, `warning`, `render`, `add`, and `command` for the commands the editor runs from its own controls: today a plot's × or Delete, with cause `remove`. `on()` returns an unsubscribe function. **History:** `undo()`, `redo()`, `canUndo`, `canRedo`.

**What is the editor's and what is yours.** The editor draws the figure and, over it, each plot's handle and ×, the empty slots' **Add a plot here** and its selection outlines. Everything else is your app's: the toolbar, a status line for the results and warnings, saving, and what an export does. Plotly's own toolbar is hidden while arranging. When exploring it shows with your `plotlyConfig`, minus Plotly's camera and its cloud controls (Share, Edit chart). The editor removes those whatever the config asks, because its one export is `exportImage`. It also sets the `edits` flags it needs (moving and editing text, legends and colour bars), `doubleClick` and `showTips`, and while arranging `scrollZoom` and `displayModeBar`; your values for those are not used.

**Save, reopen and export**
- Save `JSON.stringify(editor.recipe)`, and reopen with `createEditor(element, { recipe: parseRecipe(JSON.parse(saved)), sources, plotly })` in an element of the same size.
- `editor.figure` is what `composeRecipe(recipe, sources, { ...composeOptions, width, height })` returns at the editor's size, so a server can rebuild the same figure in Node. A dragged legend or an unusually wide one can land a few pixels apart there.
- `await editor.exportImage({ format: 'svg' | 'png' | 'jpeg' | 'webp', scale? })` returns a data URL of the figure at its size, times `scale`. It has no handles or placeholders, and a point selection made while exploring is left out. It rejects with an `EditorError` whose `code` is `empty-figure` (no plots, also after every plot was removed), `render-failed` (the latest drawing failed) or `destroyed`; an error from your own `toImage` passes through. Hand the URL to a download link or to your own save dialog.
- `setSources(sources)` refreshes the data, `setRecipe(recipe)` opens another figure, and `destroy()` removes the editor.

**The demo.** The [editor demo](examples/editor/index.html) wires a toolbar and a status line to most of this: undo and redo, the two modes, the commands, Remove, save and reopen, and PNG and SVG export. The [example page](examples/browser/index.html)'s **Edit this figure** link opens its own figure there, built for both pages by `examples/shared/example-figure.js`.

**React.** Create the editor once in an effect, keep it in a ref, and destroy it on unmount:

```jsx
function FigureEditor({ recipe, sources, onSave }) {
  const element = useRef(null), editor = useRef(null)
  useEffect(() => {
    editor.current = createEditor(element.current, { plotly: Plotly, recipe, sources })
    const off = editor.current.on('change', e => onSave(e.recipe))
    return () => { off(); editor.current.destroy() }
  }, [])
  useEffect(() => { editor.current?.setSources(sources) }, [sources])
  return <div ref={element} style={{ width: 960, height: 640 }} />
}
```

## Differences from patchwork

- **Functions instead of operators.** JavaScript has no operator overloading, so `p1 | (p2 / p3)` is `row(p1, column(p2, p3))`.
- **Shared axes must be provable.** A Plotly plot can be zoomed, so an axis is shared only when the plots provably keep the same range.
- **Gaps are fixed fractions** of the figure, so very long labels between plots can need a larger `gap`.
- **Legend sizes are estimated** from their labels. A bold or unusual font can draw a legend wider than its space; the editor measures it and corrects the room.
- **Automatic colours continue across panels.** Plotly colours traces by their position in the whole figure, so three plots that are each blue on their own become blue, orange and green. Set explicit colours to keep each plot's own.
- **Isolated slots set aside guide space only.** `layout.free` keeps a slot's legends and colour bars in its own cell; R's `free()` also frees the panel's alignment, so a freed plot there can draw shorter or shift its neighbours. Two offset last-row plots beside different strips can still draw unequal data areas. An isolated slot's guides first use any strip its tracks already reserve; beyond that, a right-side guide takes at most 35% of the slot's cell, and a bottom guide at most 35% of the group's height while the plot keeps 64 px. Only a guide given less room than it needs warns.
- **Centre keeps the top pair's axes apart.** With `axes: 'collect'`, a centred last row (`AABB / #CC#`) interrupts the shared row of the two plots above it, so each keeps its own axes; the Left and Full layouts collect them. Collection also sizes each gap from the tick labels at that boundary, so there the two plots above can differ by label room (a few pixels to a few dozen), whatever guides the centred plot draws.
- **Many-track designs share the default gap.** The default gap is capped by the number of tracks, so a Full last row that needs many tracks (seven plots in four columns need 12) draws narrower gutters than a plain grid; set `gap` to keep wider ones.
- **Conflicting bar modes are refused.** A stacked-bar plot beside a grouped-bar plot throws `mode-conflict`; `onModeConflict: 'first'` keeps the first and warns.

## Not supported yet

- polar, ternary, geo, map, 3D, carpet and splom plots
- insets, `guideArea()`, fixed-size or fixed-aspect panels, physical units (cm, px), and resizing panels by dragging
- R's `free()` beyond guide space: its `label` and `space` types and its sides
- plots with a non-empty template, visible range sliders (candlestick and OHLC draw one by default: set `xaxis.rangeslider: { visible: false }`), their own extra legends (`legend2`, …), animation frames, transforms, update menus or sliders
- SVG-path shapes, pixel-sized shapes in paper coordinates, and shapes or annotations placed in container coordinates

## Development

- `npm test` runs the unit tests in Node, and `npm run typecheck` checks the types.
- `npm run test:render` runs the browser tests in Chromium on plotly.js 2 and 4.
- `npm run e2e` walks through every feature in a visible browser and compares 41 layout cases with R patchwork, plus four Layout picker cases against `free()`; all 21 of the 41 that can be compared match ([report](docs/benchmarks/v0.2-r-vs-js-patchwork.md)). It needs R with ggplot2, patchwork, ragg, svglite and jsonlite.
- `node --experimental-strip-types scripts/readme-images.ts`, after `npm run build`, redraws the images in this README.

## Credit

Layout rules follow patchwork by Thomas Lin Pedersen (MIT). No patchwork source code is included.

## License

MIT
