# js-patchwork

Compose existing [Plotly](https://plotly.com/javascript/) figures into **one** figure, with the layout rules of the R package [patchwork](https://patchwork.data-imaginist.com).

![Three plots composed into one figure: two stacked line plots beside a bar chart, tagged A, B and C, with a title and a caption](docs/images/example.png)

## Features

- **Layouts.** Grids (`ncol`, `nrow`, `byrow`), nesting with `row`, `column` and `wrap`, relative `widths` and `heights`, design strings such as `"AAB\nCCB"` or `area()`s, and spacers.
- **Annotation.** A figure title, subtitle and caption, and A/B/C tags (or a/b/c, 1/2/3, roman numerals, your own labels) across nested levels.
- **Legends and colour bars.** Each plot keeps its own, with room set aside beside it. `guides: 'collect'` pools a group's legends into one, merging identical entries, and shows identical colour bars and shared colour scales once.
- **Axes and axis titles.** `axes: 'collect'` draws an axis and its title once for a row or column of plots, wherever it can prove the plots share a scale.
- **Automatic side margins.** The left and right margins grow to fit long outer y tick labels and a shared y title beside them; the figure keeps its size ([Margins](#margins)).
- **Recipes.** A small JSON document describes a composition and its edits: titles, axis labels, zooms, notes, linked axes, legend clicks. It rebuilds the same figure in the browser or in Node.
- **Editor.** In the browser, drag panels, legends and colour bars, edit text in place, add notes, match appearance, even out sizes, copy and link ranges, collect axes, undo, save, reopen and export an image.
- **Plain Plotly in and out.** Input and output are Plotly figure JSON (`{ data, layout }`), drawn by your own Plotly; plotly.js 2.35 and 4.3 are tested. Zero runtime dependencies: the core runs in Node. Your figures are never mutated, and data arrays are shared, not copied, so composing large figures is cheap.
- **Checked against R.** Of 41 patchwork layout cases, 21 can be compared, and all 21 match on both supported Plotly versions. The other 20 use features outside this release ([report](docs/benchmarks/v0.2-r-vs-js-patchwork.md)).

## Install

```sh
npm i js-patchwork
```

## Example

```js
import { annotate, column, compose, row } from 'js-patchwork'

const line = (y, color) => ({ type: 'scatter', mode: 'lines+markers', x: [1, 2, 3, 4], y, marker: { color, size: 9 }, line: { color } })
const growth = { data: [line([2, 4, 3, 5], '#d95f02')], layout: { title: { text: 'Growth' } } }
const decline = { data: [line([5, 3, 4, 2], '#7570b3')], layout: { title: { text: 'Decline' } } }
const counts = { data: [{ type: 'bar', x: ['p', 'q', 'r'], y: [3, 5, 4], marker: { color: '#1b9e77' } }], layout: { title: { text: 'Counts' } } }

// Two stacked panels beside one tall panel, tagged A, B, C: the figure at the top of this page.
const { data, layout, warnings } = compose(
  annotate(row(column(growth, decline), counts), { tagLevels: 'A', title: 'Example', caption: 'Source: example data' }),
  { width: 960, height: 540 },
)
Plotly.newPlot('chart', data, layout)
```

By default a drag across a Plotly plot box-zooms it. For a figure that is only for reading, `Plotly.newPlot('chart', data, { ...layout, dragmode: false }, { scrollZoom: false })` turns drag and wheel zoom off, as the composition example does. To move panels, legends and colour bars, use the editor.

Try the [composition example](examples/browser/index.html) or the [interactive editor](examples/editor/index.html).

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
- `mergeLegends`: on the group that starts a collect scope, `false` lists identical legend entries apart (default `true`); ignored on other groups
- `tagLevel`: `'keep' | 'new'`
- `axes`, `axisTitles`: `'keep'` (default), `'collect'`, `'collect_x'` or `'collect_y'`; a missing `axisTitles` follows `axes` (see [Axes and axis titles](#axes-and-axis-titles))

**Annotation:**
- `title`, `subtitle`, `caption`
- `tagLevels`: `'A' | 'a' | '1' | 'I' | 'i'`, a list of levels, or `[['custom', 'labels']]`
- `tagPrefix`, `tagSuffix`, `tagSep`

**Options:**
- `gap`: fractions of the whole figure, default `{ x: 0.08, y: 0.1 }`
- `margin`: px per side (`t`, `r`, `b`, `l`). A side you set is used as given; a left or right side you leave out grows to fit long outer tick labels (see [Margins](#margins)).
- `width`, `height`
- `onModeConflict`: `'refuse'` (default) or `'first'`

**Results:**
- `layout.meta.compose.panels` lists each panel's `id`, its plotting area `rect`, its `cell` (the plotting area plus the strips its legend and colour bars stand in), axis ids, `axisMap` (source axis id to output axis id) and shape offset (`shapeStart`, `shapeCount`), so an app can map edits back to the source figure.
- `layout.meta.compose.traces` and `.annotations` say which panel (and which source item) owns each trace and annotation; `.slots` lists every cell, including empty ones; `.legends` names each drawn legend (`legend`, `legend2`, …) and its owner, a panel or a collect scope.
- `panelOrder` (an option) fixes the order panels' contents enter the figure, so moving a panel does not change automatic colours.
- `layout.meta.compose.collectedAxes` lists the collected axis and title runs, when any group sets `axes` or `axisTitles`.
- A dropped-panel warning includes the ids of the omitted panels.
- Problems that would misrepresent a chart throw a `ComposeError` with a `code` and the `panels` involved.

## Legends and colour bars

```js
compose(annotate(wrap([power, weight, lighter, heavier], { ncol: 2, guides: 'collect' }), { title: 'Collected legend and colour bar' }))
```

![Two scatter plots of mtcars coloured by cylinder count share one legend, and two heatmaps of car counts by cylinders and gears share one colour bar](docs/images/guides.png)

The two scatter plots list the same three entries, so the collected legend lists them once; the two heatmaps use the same colour scale with the same fixed range (`coloraxis` with `cmin` and `cmax`), so they share one bar.

- **Legends.** A plot shows a legend exactly when Plotly would show one for it drawn alone, so a single-trace plot shows none. Each legend is its own Plotly legend, beside its plot. `guides: 'collect'` pools a group's legends into one beside the group, merging identical entries: same name, type and explicit colour and style. Entries merge whether their traces are drawn or hidden in the legend (`'legendonly'`), so a legend click never splits a merged entry; a trace with `visible: false` never merges. When one merged entry stands for traces some of which are drawn and some hidden, compose warns (`legends-merged`), since a click then shows or hides them together. To list identical entries apart, set `mergeLegends: false` on the group that starts the collect scope (`setMergeLegends` in a recipe). With `groupclick: 'toggleitem'` each plot keeps its own entry. Each legend is capped at its strip's height (`legend.maxheight`): on plotly.js 3.1 and later a taller legend scrolls in the browser, and a static image export (`toImage`) clips it; plotly.js 2 ignores the cap. A pie's slice labels stay in its own legend; a slice click is figure-wide.
- **Which traces draw a colour bar.** js-patchwork reserves room for exactly the bars Plotly draws (`visibleColourBars`, checked against both Plotly versions):
  - heatmaps, contours and 2-D histograms draw one unless `showscale: false`, or a contour's `contours.coloring` is `'none'`;
  - a `marker` or `line` draws one when it sets `showscale: true` or has a `colorbar`. A scatter's marker bar needs drawn markers: a `mode` with markers, or no `mode` and fewer than 20 points. A funnel's marker draws none. A treemap's, sunburst's or icicle's needs `marker.colors`;
  - hidden, legend-only and empty traces draw none.
- **Room and alignment.** A plot's legend and colour bars stand in a strip beside its plotting area: to its right, or under it for horizontal ones. The strip is sized from an estimate of what Plotly draws, beyond the plot's own axis labels. Strips line up along a grid track, as patchwork aligns guides, so plots with and without guides keep equal plotting areas. They take at most 35% of a group's width or height; past that they are narrowed and a `guides-crowded` warning names the plots.
- **Collection.** A collected group shows identical colour bars once: same colour scale, range, ticks, title and every other bar setting. A bar stands on its own when its range cannot be known in advance (a `histogram2d` without `zmin` and `zmax`), or when a legend click could hide its trace while a trace sharing the bar stays drawn.
- **Shared colour scales.** A source's `coloraxis` (and `coloraxis2`, …) stays its plot's own: each plot's colour axes get fresh ids, so two plots never share a scale by accident, and an axis's bar stands in its plot's strip like a trace's. In a collected group, colour axes that draw the same guide merge into one, so their traces share one scale and one bar, which stays while any of them is drawn. An automatic scale merges only when every trace that can be drawn on either axis has the same range on its own, so collecting never changes the colour of a visible point; when that is uncertain, each keeps its own bar. Which traces use an axis, and when its bar is drawn, follow Plotly (a numeric colour array, a `colorscale`, `cmin` and `cmax`, or a `colorbar` on a trace that colours from it); a trace on an axis draws no bar of its own. `meta.compose.panels[].colorAxes` maps each source axis id to its output id, and `meta.compose.colorAxes` names each written axis's panel and source axis.
- **Legacy titles.** ggplotly's colour-bar `title` string, `titlefont` and `titleside` are converted to `title.text`, `title.font` and `title.side`, which plotly.js 4 draws.
- **Dragging.** In the editor, a legend or a colour bar can be dragged anywhere on the figure, and stays where it was dropped. The recipe stores its page position (`RecipePanel.legend`, `RecipeComposition.legend` for a collect scope's legend, `RecipePanel.colorbars` keyed by trace, or `coloraxis:<id>` for a shared colour axis's bar), and its strip is given back to the plot. `editor.resetGuides()` puts every guide back. On resize, the stored anchor keeps its fraction of the page. A colour bar drawn at a fixed pixel thickness can therefore move its coloured centre relative to that fraction. A guide dropped outside the plotting area makes Plotly widen the margins, which moves the plot.
- **Naming.** Data keys use Plotly's spelling (`colorbar`, `colorbars`); functions and prose use British spelling (`setColourBarPosition`, `visibleColourBars`).

## Axes and axis titles

When plots in a group share an axis, the group can draw it once, as `plot_layout(axes = "collect", axis_titles = "collect")` does in patchwork:

```js
compose(wrap([a, b, c, d], { ncol: 2, axes: 'collect' }))   // titles follow: axisTitles defaults to the axes setting
```

![Four mtcars scatter plots, tagged A to D, on the same fixed horsepower and miles-per-gallon ranges: tick labels only on the outer edges, one x title, one y title and one collected legend](docs/images/axes.png)

These four plots fix the same ranges (horsepower 30–350, miles per gallon 8–36), so collection can prove they share a scale even with a legend that can hide traces; with `guides: 'collect'` too, they draw one legend.

- **Options.** `axes` and `axisTitles` each take `'keep'` (the default), `'collect'`, `'collect_x'` or `'collect_y'`. A missing `axisTitles` follows `axes`, so `axisTitles` alone collects titles and nothing else. They apply to the group's own placed plots; a nested group has its own settings and breaks its parent's runs.
- **Runs.** As in patchwork, x axes run down a column and the bottom one (or the top one, for a top axis) is kept; y axes run along a row and the left one (or right one) is kept. Members need the same span and aligned edges. A track with no plot on that side does not break a run; a hole in a track that has plots does.
- **Only axes that draw the same collect.** A collected label must stay true for every plot it stands for, including after a zoom or a legend click, so js-patchwork collects only what it can prove:
  - **the same drawing:** tick mode, values, text and format, prefix and suffix, fonts, lines, grid, direction, type and category order; a different tick colour keeps both axes;
  - **the same range,** proven one of three ways: both fixed with equal endpoints, on an axis of known type or between identical traces (which Plotly reads as the same type), date ends written as `yyyy-mm-dd hh:mm:ss`, shortened from the right, with ' ' or 'T', in the Gregorian calendar (an axis that names no calendar reads the figure's, which a world calendar set on any composed plot can become), or as Gregorian milliseconds within the dates Plotly draws (years -9999 to 9999; numeric ends between identical traces of unknown type keep to the same window); both in one active recipe link (`linkAxes`); or both automatic over identical simple `scatter` or `scattergl` traces, with no shape, annotation or selection placed on the axis in data coordinates, no range breaks and no categories. The last proof is declined when a legend click could hide or show one plot's traces alone (including unlisted grouped traces that a legend double-click can isolate and traces it may reveal), in `compose()`, `composeRecipe()` and the editor alike, so a recipe rebuilt anywhere collects what the editor drew. Links, and fixed ranges on an axis of known type, still collect beside a legend.
  - A plot with a secondary or overlaying axis of either letter, an image trace (which fixes its aspect ratio), or tick labels drawn inside the plot keeps all its axes and titles: matching its axes would change another axis's range. An axis with a histogram, or with traces in an offset or alignment group, keeps its labels too: Plotly bins and lays those out across matched axes.
  - Axes the source ties with `matches` or `scaleanchor` (`matches` accepts `x1` and `x domain`; `scaleanchor` takes canonical ids such as `x` and `y2`), free or positioned axes, hidden or locked (`fixedrange`) axes, axes already without tick labels, and mirrored or minor ticks keep their labels.
  - Unsure means kept. When axes draw alike and only their range is unproven, compose warns `axes-kept` once per group, naming the plots: link their axes, or copy a range from a plot with a fixed one, to collect them.
- **They zoom together.** Collected axes are tied with Plotly's `matches`, so zooming one zooms all. In the editor a zoom is saved on every member as one undo step, including linked plots beyond the run; a double-click gives each member its own automatic range back. Turning collection off removes only these ties; explicit links and saved ranges stay.
- **The room is given back.** Each gap that loses its labels shrinks by the room they took, keeping what the surviving labels and titles need plus 8 px where there is space. A gap never grows and never goes below zero, and a gap with nothing removed stays as it is.
- **Shared titles.** A title run one grid column (x) or row (y) wide keeps one title, the kept plot's. A run across more columns or rows draws one title centred across its members' drawn axes, on the kept edge, past the tick labels and their `ticklabelstandoff` (an explicit title `standoff` sets how far): a paper annotation owned by `{ kind: 'axis-title', run }` in `meta.compose.annotations`. When there is no room for it, the title has several lines, or the labels' size cannot be estimated, each column (x) or row (y) of the run keeps one title of its own instead. Sizes that cannot be estimated: rotated or multi-line labels; multicategory data; on x, dates without a `tickformat`, and, at the automatic angle where Plotly may rotate them, strings, formatted numbers and aliased labels; on y, dates, aliased labels, labels with a prefix or suffix, numbers drawn as categories, and numbers with a format, separators or exponents other than the default. A title keeps its native placement when the space before the next plot is too small or precision and tick spacing make numeric labels too wide to estimate safely. Titles collect only when their text and title settings, including the inherited axis colour, match; an untitled plot breaks a run.
- **Editing.** `setAxisCollection(recipe, groupId, axes, axisTitles?)` sets a group's options in a recipe (`undefined` removes one). `editor.collectAxes(axes, axisTitles?)` sets them on the lowest group holding the selection: a single plot's own group, or the whole figure when nothing is selected. Editing a shared title, or a kept plot's own title, retitles every member in one undo step; a shared title cannot be dragged.
- **Metadata.** `meta.compose.collectedAxes` lists every run: its `id`, `kind` (`'axes'` or `'titles'`), `letter`, `side`, `group`, the `kept` member and all `members` (each a panel, its source axis and its output axis), and for a title run whether the title is `'native'` or an `'annotation'`. It is omitted when no group sets these options, so existing figures are unchanged.

## Margins

The left and right margins start at 60 and 20 px. A side you leave out of `margin` grows to fit the outer y tick labels and the title of the plots that face it, so long labels, and a shared title beside them, are not cut off. The figure keeps its `width` and `height`; the plots get narrower instead.

- **Automatic or set.** A side you set is used exactly as given, `0` included; a recipe's `options.margin` wins per side over the host's. Top and bottom margins are not sized.
- **What asks for room.** Only text the estimate measures: `ticktext`, category labels and `categoryarray` levels. `ticktext` counts when `tickmode` is `array` or unset and `tickvals` gives every tick a label that is non-empty text. `categoryarray` levels count when `categoryorder` is `array` or unset, and a level that is not text makes the axis ask for nothing. Without `ticktext`, an axis typed `linear` or `log`, labels with a prefix or suffix, multicategory data, and categories that mix text with numbers ask for nothing too. Plain numbers, numbers written as text that Plotly converts to numbers, dates, formatted numbers and aliased labels never widen a margin. Plotly can read currency and percentage strings as numbers. With `autotypenumbers: 'strict'` (an axis's own setting wins over the figure's), or on an axis typed `category`, those same strings can appear as category labels and need their full width. When mixed values make the axis type uncertain, the estimate allows space for a title without requesting a larger margin. A plot whose labels cannot be estimated asks for nothing, and does not stop a neighbour that can. A title asks for room only beside labels the estimate measured; over plain numbers or labels it cannot estimate, the title widens no margin. A level the array lists outside the drawn range is measured too, which can leave a little extra room. Widths come from a character-width table measured with Verdana and Arial, so other fonts and markup can draw a few px off.
- **Which plots ask.** A plot asks when nothing lies between its axis and the figure's edge: no other plot, spacer, collected guide strip, or strip holding its own legend or colour bars. An empty design cell or an inset domain can supply room. Inside tick labels, free or positioned axes, overlays, and multiple visible y axes on the same side do not request an outer margin. A shared title asks once, past the widest labels along its edge. Both sides are sized together, since widening one narrows the plots the other measures from.
- **Limits.** A side grows to at most a third of the figure width (or stays at its floor, if that is wider), and growth leaves the plots at least a third of the width, or what they had if that was less. When that is not enough, compose warns `margin-capped`, naming the side, the room the plots need and the plots. If growth would leave the tracks no room at all, compose keeps the layout that fits and warns the same way. A side you set never warns, even when its labels are cut off.
- **Composed and drawn margins.** These are the composed margins: at the same figure size, the same in Node, the editor and an export (compose assumes 700 × 450 px when a host gives no size). Plotly can still draw a wider margin for an axis that sets `automargin`, or for a guide dropped outside the plot.
- **Upgrading from v0.2.** Figures whose outer labels are long measured text get narrower plots. To keep v0.2's plotting dimensions, set `margin.l` and `margin.r` (60 and 20 were the defaults).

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
| `setLegendPosition`, `setColourBarPosition` | Where a dragged legend or colour bar stays, as a page position with its anchors; `undefined` puts it back |
| `setMergeLegends` | Whether a collecting group merges identical legend entries; `false` lists them apart, `undefined` restores merging |
| `setAxisCollection` | A group's `axes` and `axisTitles`; `undefined` removes one, so titles follow axes again |
| `setAxisStyle`, `matchAppearance`, `equalSizes` | Style broadcast, make panels look alike, even out sizes |

- **Ids.** Every node, note and link has an id such as `p2` or `n5`, drawn from one counter (`nextId`). Ids are never reused, even after a removal. `toRecipe` always allocates fresh ids and ignores `plot()` ids.
- **Operations are pure.** Each returns a new recipe and never changes its input. Bad input throws a `RecipeError` with a `code`; `parseRecipe` also gives the `path` of the offending field in a hand-edited file, such as `root.children[0].axes.y.range`.
- **Refreshing data.** A source can be a bare figure, or `{ figure, revision, axisFacts }`. Give a new `revision` whenever the data, its order or an axis's meaning changes.
  - A saved zoom is dropped, with a `stale-override` warning, only when it was recorded with the axis facts it was set against (`setAxisRange(…, facts)`, which the editor always does) and the source's current `axisFacts` (each axis's `type` and `categories`), or an explicit linear, log or date `type` in the figure, show the axis really changed.
  - A linked axis on a source with a new `revision` stays linked only if its `axisFacts` (or an explicit linear, log or date type in the figure) show it is still compatible; otherwise the link is suspended with `link-skipped` until it is.
- **Make edits survive a refresh.** Edits to a source annotation or shape are keyed by its `name` (`name:<name>`), and legend clicks on a trace by its `uid` (`uid:<uid>`), when that is unique. Without one they are keyed by revision and position (`index:["<revision>",<index>]`) and are skipped after a refresh.
- **Missing sources** render as empty panels with a `missing-source` warning.

## Editor

`js-patchwork/editor` turns a recipe into an editable figure in the browser: drag plot cards to rearrange them, click axis titles and figure text to edit them, add notes anywhere, run consistency commands, undo, save and export. It works with plotly.js 2.x to 4.x (tested on 2.35.2 and 4.3.0) and with any framework; you pass in your own Plotly.

![The editor demo: a toolbar of commands above three panels, with faint placeholders where an axis or plot title can be typed](docs/images/editor.png)

```js
import { createEditor } from 'js-patchwork/editor'

const editor = createEditor(document.getElementById('editor'), {
  plotly: { react: Plotly.react, purge: Plotly.purge, toImage: Plotly.toImage },
  recipe,                 // from createRecipe() or parseRecipe(saved)
  sources,                // the same source map composeRecipe() takes
  composeOptions: {},     // host defaults; the recipe's own options win and are what gets saved
  plotlyConfig: {},       // merged; the editor owns the edit flags it needs
  axisTitlePlaceholders: true,   // Plotly's faint "Click to enter … axis title"; never exported. false also turns off
                                 // axis-title editing: an untitled axis has nothing else to click
  historyLimit: 100,
  mode: 'arrange',        // the default; 'explore' zooms and pans (switch any time with editor.setMode)
})
editor.on('change', ({ recipe, cause }) => save(JSON.stringify(recipe)))
```

**What a person can do**
- **Arrange or explore.** The editor opens in arrange mode. A drag across a plot or the mouse wheel never zooms, pans or selects there, and Plotly's zoom, pan and select buttons are hidden, so moving a panel, legend, colour bar or note never changes a plot's view by accident. Only plots on x and y axes are locked; a sankey, parcoords or parcats plot keeps its own interactions. `editor.setMode('explore')` brings back Plotly's zoom, pan and box select. `editor.setMode('arrange')` locks the plots again and keeps the saved zooms. `editor.mode` says which mode is on; an unknown mode, in `setMode` or the `mode` option, throws a `TypeError`. A mode is not part of the recipe and is not an undo step. Only the drawn copy is locked; `editor.figure`, exports and the recipe are the same in both modes.
- **Rearrange.** Each panel is a card with a handle at its top right. Drag a handle onto another card to swap them, or use Enter to select and Alt+Arrow to swap from the keyboard. Esc cancels a drag.
- **Edit text.** Click an axis title (or its placeholder), a panel title, the figure title, subtitle or caption to edit it. A source figure's own annotations can be edited and dragged too; give them a `name` so the edit survives a refresh. `editor.startText()` makes the next click add a note, even on a card handle or an add button (pressing Enter on a control instead uses the control and ends the mode; `editor.cancelText()` or Esc also ends it): inside a plot the note belongs to that panel and moves with it; anywhere else it stays on the page. Notes are centred on their point unless they set an anchor. Clearing a note's text removes it. Tags follow panel order, so editing one is reverted with a `tags-follow-order` warning; panel titles and figure texts snap back if dragged.
- **Zoom and legend clicks are saved.** In explore mode a zoom becomes the panel's saved range; double-click autoscales. Legend clicks (including a collected entry or a pie label shared by several pies) become saved visibility.
- **Move legends and colour bars.** Drag one anywhere on the figure; it stays where it was dropped, and its plot takes back the room. `editor.resetGuides()` returns every one to its automatic place as one undo step (like the commands below, it answers `not-ready` while a render is pending).
- **Blank slots.** An empty design area, empty group or empty figure shows **Add a plot here**; it emits an `add` event with `{ into, at }`, and your app chooses the source: `editor.apply(r => addPanel(r, source, { into, at }).recipe)`.

**Commands** act on the selection (`editor.select(ids)`); the first selected panel is the reference. Each returns `{ ok: true, warnings }` or `{ ok: false, code, reason }` and changes nothing when it fails. While a render is pending a command returns `not-ready`: it reads axis facts from the plot, so it waits for the plot to show the latest change.

| Command | What it does | What it never changes |
|---|---|---|
| `matchAppearance(parts?)` | Copies axis styling (lines, ticks, grid, zero line) and text fonts from the reference | data, ranges, axis types, categories, tick formats and values (`tickformat`, `tickvals`, `dtick`, `tick0`, prefixes and suffixes), title text, trace styles |
| `equalSizes('width' \| 'height' \| 'both')` | Changes track weights where needed. Already-equal tracks keep their existing layout, so a flowing grid can still grow | data ranges |
| `makeUniform()` | Match appearance and equal sizes, as one undo step | as above |
| `copyRange('x' \| 'y')` | Copies the reference's visible range | refuses axes of another type or category order (`type-differs`, `categories-differ`) |
| `collectAxes(axes, axisTitles?)` | Collects axes and titles in the lowest group holding the selection (the whole figure when nothing is selected) | ranges, and which axes draw alike |
| `linkAxes(letter)` / `unlinkAxes(letter)` | Zooming one linked axis moves the others | the same refusals as copyRange; a link is suspended (`link-skipped`) while a refreshed source is incompatible |

**Events:** `change` (`{ recipe, cause }`, for saving), `selection`, `warning` (compose warnings such as `missing-source`, `stale-override` or `link-skipped`, once per document while the warning stands; one that clears and comes back is announced again), `render` and `add`. `on()` returns an unsubscribe function.

**History:** `undo()`, `redo()`, `canUndo`, `canRedo`. One gesture is one step; zooms on the same axes within a second merge. Undone ids are never handed out again.

**Save, reopen and export**
- Save `JSON.stringify(editor.recipe)`. Reopen with `createEditor(element, { recipe: parseRecipe(JSON.parse(saved)), sources, plotly })` in an element of the same size to get the same figure.
- `editor.figure` is exactly what `composeRecipe(recipe, sources, { ...composeOptions, width, height })` returns at the element's size, so a server can rebuild the same figure in Node. One exception: a dragged legend or colour bar is placed with the margins Plotly drew, which Plotly can draw wider than the composed ones for an axis that sets `automargin` or for a guide dropped outside the plot (see [Margins](#margins)). A server composing the same recipe uses the composed margins, so such a guide can sit off its dropped place by the margin Plotly added. A second exception: when Plotly draws a legend more than 1 px wider or taller than compose estimated (bold labels, a wide font family), the editor re-composes once with the size it drew, so that legend gets its room; a server composing the same recipe uses the estimate, so that legend's strip can be narrower there.
- `await editor.exportImage({ format: 'svg' | 'png' | 'jpeg' | 'webp', scale? })` waits for the current figure and size to render. It rejects with `EditorError` code `render-failed` if the current drawing failed or `empty-figure` if it has no panels. The image excludes editor chrome, placeholders and transient point selections.
- `setSources(sources)` refreshes data without an undo step; `setRecipe(recipe)` opens another document; `destroy()` removes everything and purges the plot.

**React.** Create the editor once in an effect, keep it in a ref, and destroy it on unmount; pass recipe changes back through `change`:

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
- **Axis collection proves what it hides.** patchwork collects axes whose drawn grobs are identical; a ggplot is static, so equal-looking axes stay equal. A Plotly figure can be zoomed and its traces hidden, so js-patchwork also proves the axes share a range, and keeps the labels whenever it cannot (see [Axes and axis titles](#axes-and-axis-titles)). Panels with secondary or overlaying axes keep all their axes. patchwork remeasures the tracks from what is left; js-patchwork shrinks each gap by an estimate of the labels' room, and sizes the left and right margins from the same estimate before it decides on shared titles (see [Margins](#margins)). In the R report's `long-axis-labels` case the long labels and one y title across both rows get room, as in R. When the margin is too narrow for them, because you set it (no warning) or because the automatic one reached its cap (`margin-capped`), each row (or column) keeps one title of its own instead.
- **Plotly domains instead of ggplot alignment.** Panels are placed by axis domains. Gaps are fixed fractions of the figure rather than measured from label text, so very long labels between plots can need a larger `gap`; long outer labels get their room from the automatic margins.
- **Guide sizes are estimated.** patchwork measures each guide; js-patchwork estimates a legend's box from its labels, using per-character widths measured in Chromium (the wider of Verdana and Arial, Plotly's fallback fonts). Markup is measured as Plotly draws it (tags and entities as their text, the widest line of a `<br>`); wide East Asian characters take 1 em, combining marks none, and any other character 0.7 em. A legend drawn bold or in another font can still be wider than its strip; the editor measures such a legend and corrects its room once (see [Legends and colour bars](#legends-and-colour-bars)).
- A horizontal legend wider than its plot's cell can overlap its neighbour; compose warns `guides-crowded` naming the plot (a plot alone in the figure never warns). For a publication export, check the figure at its final dimensions. A wider canvas, shorter legend labels, or moving a guide can free space. Dragging a colour bar out of a shared strip can also lengthen it as its plot reclaims the strip.
- The [guide-layout research and decisions](docs/benchmarks/v0.2-guide-decisions.md) record which guide cases were checked against both supported Plotly versions, and the export and sizing limits that remain.
- **A plot the design has no area for takes no guide room.** patchwork collects guides before it drops such plots, so their guides can still be drawn; js-patchwork collects only from the plots it places, and warns `dropped-panels`.
- **Conflicting chart modes are refused.** A stacked-bar panel next to a grouped-bar panel throws `mode-conflict` instead of silently changing one of them. Pass `onModeConflict: 'first'` to keep the first and get a warning.
- Histogram bin groups and pie, funnel-area and violin scaling groups are kept within each source panel. Trace and shape legend groups preserve their relationships within that panel.
- **Automatic colours continue across panels.**
  - Plotly hands out its `colorway` colours by trace position in the whole figure. A panel that relies on automatic colours can therefore change colour once composed: three single-trace panels that are all blue on their own become blue, orange and green.
  - patchwork keeps each plot's colours. Set explicit trace colours when they must match the source plots.
- **Current limits:**
  - polar, ternary, geo, map, 3D, carpet and splom panels
  - nonempty templates
  - visible range sliders, including the default on candlestick and OHLC (set `xaxis.rangeslider: { visible: false }`)
  - a source's own secondary legends (`legend2`…), animation frames, transforms, update menus and sliders
  - container-referenced decorations
  - SVG-path shapes and pixel-sized shapes in paper coordinates

## Tests and benchmarks

- `npm test` runs the unit tests in Node; `npm run typecheck` checks the types.
- `npm run test:render` builds the package and runs the browser tests headless in Chromium, on plotly.js 2 and 4.
- `npm run mutate` runs StrykerJS mutation testing on the Node suite (about an hour on 12 workers; [v0.3 report](docs/benchmarks/v0.3-mutation-report.md)).
- `npm run e2e` builds and runs the end-to-end suite in a visible Chromium window (100 ms slow motion), recording a video and a final screenshot of every feature walkthrough under `e2e/artifacts/`. Set `E2E_HEADLESS=1` to run the same suite headless.
- The suite ends with a head-to-head against R patchwork: 41 layout cases from patchwork's own tests and a timing comparison. It needs R with ggplot2, patchwork, ragg, svglite and jsonlite. It runs `Rscript` from your `PATH`; set `RSCRIPT` to its full path otherwise. Both pinned Plotly versions compare against the same R renderings. The report is written to [`docs/benchmarks/v0.2-r-vs-js-patchwork.md`](docs/benchmarks/v0.2-r-vs-js-patchwork.md). It scores the layout fixtures and, separately, the same cases with upstream's original colour bar, the closer comparison for a figure you intend to publish.
- `node --experimental-strip-types scripts/readme-images.ts`, after `npm run build`, redraws this README's images in `docs/images/`.

## Roadmap

- **v0.3 (this release):** colour bars and legends per panel or collected, dragged guides, shared colour scales, and axis and axis-title collection.
- **v0.2:** recipes, the editor, and a headed end-to-end suite with an R patchwork head-to-head (`docs/benchmarks/`).
- **Next:**
  - named design areas, insert-style reordering and notes anchored to data points
  - drag-to-resize cards
  - `guideArea()`
  - insets
  - polar, ternary, geo, map and 3D panels
  - absolute-size tracks, text-measured gaps, `free()` and fixed-aspect panels
- **Known issues:** everything found and not yet fixed, and the decisions left as they are, is in [v0.3 open issues](docs/benchmarks/v0.3-open-issues.md).

## Credit

Layout semantics follow patchwork by Thomas Lin Pedersen (MIT). No patchwork source code is included.

## License

MIT
