# js-patchwork v0.2 — Editable compositions: design

**Builds on:** v0.1 (`docs/superpowers/specs/2026-11-23-js-patchwork-design.md`, local `main` at `2ea4b5b`).
**Date:** 2026-11-23
**Status:** Revised after design review; ready for implementation planning. The acceptance cases below describe work to build and verify.

## 1. Intent

v0.1 turns several Plotly figures into one, using patchwork's layout rules, but only from code. v0.2 lets a person arrange that figure directly. They should be able to:
- take finished plots and drag them into order, where each plot behaves like a card in a grid;
- label each plot's axes;
- add text anywhere, drag it, and edit it;
- make plots consistent with one another.

Then they export exactly what they arranged.

**Why this beats patchwork:** patchwork is code-only. js-patchwork gives direct editing *and* a reproducible result. Every edit is saved as a small JSON **recipe**. With the same source revisions and composition options, a saved recipe rebuilds the same canonical figure in Node or the browser. Responsive export dimensions additionally depend on the measured viewport.

**Who it is for:** any app that draws charts with plotly.js. easyCris is the first host app, but it gets no special treatment. Patterns that easyCris already uses (Plotly's built-in text editing, tracking edits by annotation) are re-implemented generically here. No easyCris code is copied.

## 2. Goals, non-goals, anti-goals

**Goals**
1. A versioned, JSON-safe recipe that describes a composition, plus every edit made to it.
2. Pure editing operations on recipes (no DOM): reorder, add, remove or replace panels, per-panel axis titles, panel titles, axis ranges, legend visibility, notes, appearance, sizes and axis links.
3. `composeRecipe(recipe, sources)` builds the figure. It works in Node and in browsers.
4. An editor at `js-patchwork/editor`: a framework-neutral controller that attaches to a page element. It renders with the host's own Plotly and adds:
   - card handles for selecting and reordering;
   - click-to-add text;
   - edit tracking;
   - commands;
   - undo and redo.
5. Four commands from the user's mental model, named precisely:
   - **Match appearance**
   - **Equal sizes**
   - **Copy axis range**
   - **Link axes**

   **Make uniform** runs Match appearance and Equal sizes together. It never touches ranges.
6. The plain-browser example becomes the editor demo. Browser tests run the acceptance flow (§11) against plotly.js 2.35.2 and 4.3.0.

**Non-goals for v0.2**
- React or Vue components. Hosts write a thin wrapper.
- easyCris integration. That is its own work in its own repo.
- Free positioning of panels. Cards stay on the grid.
- Notes attached to data points.
- Copying trace styles between panels. Series colours are always preserved.
- Rich-text editing. Note text uses Plotly's annotation text, including its basic tags.
- Editing source shapes. Shape dragging stays off.
- Writing edits back into the host's source plots.
- The old v0.2 roadmap items: per-panel legends and `guideArea()`, axis and axis-title collection, insets, and named design areas. They move to v0.3 (§13).
  - **Amended 2026-11-24:** per-panel continuous colour bars (§6, "Colour bars"), and dragging the legend and colour bars (§9), are now in v0.2 (plan `2026-11-24-js-patchwork-guides.md`).
  - **Amended 2026-11-24, after the guides plan's M1:** per-panel discrete legends are in v0.2 too (§6, "Legends").
  - `guideArea()` stays in v0.3. Shared colour scales (`coloraxis`) moved into v0.2 with the guides plan's M4.
  - Style broadcast is kept as `setAxisStyle` / Match appearance.
  - Axis sharing is kept as Link axes.

**Anti-goals** (a failure even if everything else works)
- An edit that silently changes what a chart claims. Examples:
  - linking axes of different types;
  - copying a range between categorical axes whose categories differ;
  - a "make uniform" that touches data ranges.
- Changing the source plots. A composition edit never mutates a source figure or changes its title.
- Stealing the plot's own interactions. Zoom, pan, selection and hover inside a plot must work as before.
- Editor chrome (handles, outlines, placeholders) in an export.
- Bundling Plotly, or depending on a UI framework.

## 3. Constraints

- **Core stays pure.** The `js-patchwork` entry has no DOM and zero runtime dependencies.
  - The new recipe, operations and `composeRecipe` live in the core entry.
  - Inputs are never mutated: sources, recipes and their nested objects.
  - Operations return new recipes. Sharing unchanged parts is fine.
- **The editor entry** (`js-patchwork/editor`) may use the DOM. It has zero runtime dependencies.
  - Plotly is passed in by the host, typed as a minimal `PlotlyLike` (`react`, `purge`, `toImage`).
  - The editor listens to events on the plot element.
- **Works with plotly.js 2.x to 4.x.** Both 2.35.2 and 4.3.0 are tested.
  - Use public Plotly APIs only, with one exception: a single geometry-and-facts module may read `_fullLayout`. Render tests on both versions guard that module.
  - The module reads:
    - `_fullLayout._size`: the plot area in pixels;
    - `_fullLayout[axisKey].type`;
    - `_fullLayout[axisKey]._categories`.
- **Plotly writes into the figure it is given.** Probed on both versions:
  - `newPlot`/`react` writes the axis `type` it detected and the `range` it computed into the layout objects passed in.
  - Relayout edits also write there.
  - Give `react` and `toImage` independent copies of every layout array and mutable trace option. They can share point coordinates, heatmap `z`, and scatter/scattergl `text` and `customdata`. Indexed style edits require an owned `marker.color` array.
  - The browser test relayouts an axis from `[0,10]` to `[2,7]` by index. The source and previous canonical range must still read `[0,10]`. Deep-freeze ordinary options and snapshot typed-buffer values.
- **Margins can grow past the composed ones.** In the probe, a legend pushed the right margin from 20 px to 110 px. Card positions must therefore come from `_fullLayout._size`, never from `layout.margin`.
- **v0.1 stays compatible.** `compose()` keeps its API and its existing meta fields. The meta version becomes `'0.2'`, with additive fields only (§6).
- **Naming and licence.**
  - The package is `js-patchwork`. Docs say "compatible with plotly.js" and use no Plotly branding in names.
  - MIT licence. No patchwork or easyCris source is copied.

## 4. Approaches considered

| | Approach | Trade-off | Verdict |
|---|---|---|---|
| A | **Recipe + pure operations in core; framework-neutral editor controller as a subpath entry; plain-page demo proves it is generic** | The editor has to do its own DOM overlay work. In return, any plotly.js app (React, Vue, plain pages) can use it, and the core stays testable in Node. | **Picked** |
| B | Build the editor inside easyCris first, then extract it | Fastest path to easyCris users, but it ties the design to one app's canvas and state. The user ruled this out: js-patchwork is for other apps too. | Rejected |
| C | A React component in js-patchwork | Comfortable for React hosts, but it locks out every non-React plotly.js app and adds a framework dependency. | Rejected |

## 5. The recipe

A recipe is plain JSON. Hosts provide a `SourceMap = Record<string, Figure | { figure: Figure; revision: string; axisFacts?: Record<string, AxisFacts> }>`. A bare figure means its source key identifies an immutable revision. Hosts that refresh data under the same key supply a new revision whenever data, order or axis meaning changes. This avoids hashing scientific data on every edit. Save or resolve the original source revisions when exact reproduction matters.

```ts
interface Recipe {
  format: 'js-patchwork.recipe'
  version: 1                      // the recipe format version, not the package version
  nextId: number                  // id counter; ids are never reused, even after a removal
  root: RecipeComposition
  annotation?: AnnotationSpec     // v0.1: title, subtitle, caption, tags
  pageNotes?: Note[]
  sliceVisibility?: Record<string, boolean> // label → visible; Plotly pie legend clicks affect this label figure-wide
  links?: AxisLink[]
  options?: { gap?: { x?: number; y?: number }; margin?: { t?: number; r?: number; b?: number; l?: number }; width?: number; height?: number }
}
// Amended 2026-11-24 (guides plan, M2): there is no figure-wide legend. A dragged legend's position is stored on its
// owner: `RecipePanel.legend` for a plot's own legend, `RecipeComposition.legend` for a collect scope's legend.
interface GuidePosition { x: number; y: number; xanchor: 'left' | 'center' | 'right'; yanchor: 'top' | 'middle' | 'bottom' } // page fractions of the whole figure, y up
type RecipeNode = RecipePanel | RecipeSpacer | RecipeComposition
interface RecipeComposition { kind: 'composition'; id: string; layout: LayoutSpec; children: RecipeNode[]; legend?: GuidePosition }  // legend: the collect scope it starts
interface RecipeSpacer { kind: 'spacer'; id: string }
interface RecipePanel {
  kind: 'panel'
  id: string                      // permanent; never reused in this recipe
  source: string                  // the host's key for the source figure
  title?: string | null           // null hides the title; absent uses the source's own
  titleFont?: Font | null
  axisStyle?: { x?: AxisStyle; y?: AxisStyle }   // applies to every axis of that letter in this panel
  axes?: Record<string, AxisOverride>             // keyed by SOURCE axis id: 'x', 'y2', …
  annotations?: Record<string, AnnotationPatch>   // name:<name> or revision-bound index
  traces?: Record<string, { visible: true | 'legendonly' }>   // uid:<uid> or revision-bound index
  shapes?: Record<string, { visible: true | 'legendonly' }>   // name:<name> or revision-bound index
  notes?: Note[]
  legend?: GuidePosition                    // its own dragged legend (amended 2026-11-24)
  colorbars?: Record<string, GuidePosition>  // dragged colour bars by trace owner key (amended 2026-11-24)
}
interface AxisOverride { title?: string | null; range?: [number | string, number | string] | 'auto'; rangeFacts?: AxisFacts; style?: AxisStyle }   // rangeFacts: the axis type and categories when the range was set
interface Note { id: string; text: string; x: number; y: number; xanchor?: string; yanchor?: string; font?: Font; bgcolor?: string; bordercolor?: string; borderwidth?: number }
interface AnnotationPatch { text?: string; x?: unknown; y?: unknown; ax?: number; ay?: number }
interface AxisMember { panel: string; axis: string }
interface AxisLink { id: string; members: Array<AxisMember & { revision: string; facts: AxisFacts }> }
```

**Ids and coordinates**
- **Every node has an id**: panels, spacers and compositions. Notes and links have ids too. Ids are unique across the recipe.
  - New ids are deterministic: the kind's prefix plus `nextId`, which then increases (`p1`, `s2`, `g3`, `n4`, `l5`).
  - Within a document history, `nextId` is a high-water mark. Undo and redo restore content and take the greater of the live and restored counters. Saving an undone state serializes that greater counter. A divergent edit therefore cannot recycle an id still referenced by the host. `parseRecipe` rejects counters at or below an allocated suffix. Independent copies of a saved document have independent histories.
  - Creation order is the order of the ids' numbers. §6 uses it to keep colours and figure-wide settings steady when panels move.
- **Panel notes** use coordinates local to the panel's plotting area. `(0, 0)` is the bottom-left and `(1, 1)` the top-right; values outside that range are allowed. **Page notes** use figure paper coordinates.
- **Source-annotation overrides** are stored in the source figure's own coordinates.
  - Prefer a unique nonempty source annotation or shape `name`, or trace `uid`. These identifiers must retain their meaning across revisions of a source. For missing or duplicate identifiers, use a key encoding (revision, index) as an unambiguous tuple. Use the same rule for all three owner maps; never resolve an ambiguous name by taking its first match.
  - On refresh, skip missing or ambiguous named owners and obsolete index keys with a panel-scoped `stale-override` warning. Render from current sources without mutating the recipe. Explicitly replacing the source key clears source-specific edits as specified in §7.
  - **A saved zoom survives a data refresh.**
    - A fixed range is skipped, with `stale-override`, only when the axis is *known* to have changed type or category order since the range was set. Known means its `rangeFacts` disagree with current source-supplied or provable facts (§8).
    - With unknown facts, retain the saved range as the user's framing choice. For an implicit category axis this can hide newly relevant categories after refresh. Supplying the new type and category order lets the core detect a stale range. Double-clicking autoscale clears the saved framing.
    - Core and editor apply this rule to the same inputs, so they always agree.

**AxisStyle and the override rules**
- `AxisStyle` is a partial record over a fixed whitelist of style keys (§7, Match appearance). A `null` value means "remove this key so Plotly's default applies".
- **Precedence:** a source axis value is overridden by the panel's `axisStyle` for that letter, which is overridden by `axes[id].style`.
- **Range overrides:**
  - `'auto'` forces autorange, even over a fixed source range.
  - A pair fixes the range.
  - With no override, the source's own range applies.

**Creating and reading recipes**
- `createRecipe(keys: string[], layout?: LayoutSpec)` puts the given sources in a wrap. This is the common case: "pick N plots".
- `toRecipe(node: Node, sources: SourceMap)` converts a v0.1 builder tree. Figures are matched to keys by identity. A figure used twice becomes two panels with one source key.
- `parseRecipe(json: unknown): Recipe` validates the recipe and returns it typed.
  - It throws `RecipeError(code, message, path)`. The codes are `bad-format`, `unknown-version`, `duplicate-id`, `bad-node` and `bad-value`.
  - Future format versions are migrated here.

## 6. `composeRecipe` and the core changes

`composeRecipe(recipe, sources: SourceMap, options?: ComposeOptions): ComposeResult` runs these steps:
1. **Validate** with `parseRecipe`.
2. **Build the v0.1 tree.**
   - Each panel becomes `plot(applyOverrides(source, panel), { id: panel.id })`.
   - `applyOverrides` works on shallow copies. It sets:
     - the panel title text, keeping the source font unless `titleFont` is set;
     - axis titles, keeping the title font;
     - ranges (`autorange: false`, or `true` with the range removed);
     - the layered style;
     - source-annotation patches whose owner still resolves. Leave source legend visibility intact for the collection pass.
   - A missing source becomes an empty panel, with warning `missing-source` naming the panel.
   - An empty nested group retains its allocated rectangle and its own id. In a flowing group the insertion address is `{into: groupId, at: 0}`. An empty fixed group (including the root) exposes its declared slots. An empty flowing root offers its first Add action and composes with zero traces, normal page text and margins. Public `compose(wrap([]))` keeps its v0.1 behaviour.
3. **Run `compose()`** using host option defaults with explicit recipe options taking precedence (merge `margin` and `gap` per member). Set `panelOrder` from the placed panels in creation order.
   - Once source-defined legend groups and their representative entries are resolved, apply recipe visibility by owner. Preserve generated group ids, `showlegend` and swatch count when hiding or revealing members. Apply shape visibility and the figure-wide label visibility overrides to the composed shape list and `layout.hiddenlabels`. A user action affecting several owners is one atomic history entry.
4. **Add notes.**
   - A panel note is placed at `x0 + x·w`, `y0 + y·h` of the panel's plotting area. It uses paper refs, and `showarrow: false`.
   - Page notes render directly in paper coordinates. Both kinds explicitly set `xref: 'paper'`, `yref: 'paper'` and `showarrow: false`. The note id belongs in the ownership metadata.
5. **Apply links.** Every member after the first gets `matches: <first member's output axis id>`.
   - Validate all members, including the first, before emitting any `matches`. Check axis presence, current facts (§8), letter, and existing `matches`/`scaleanchor` constraints including incoming links. If a member fails, skip the whole recipe link with `link-skipped`; preserve source constraints. Record applied recipe link ids in `meta.compose.activeLinkIds` for this composition; the editor uses these ids when translating zoom events.

**Core `compose()` additions** (additive; the meta version becomes `'0.2'`):
- **`ComposeOptions.panelOrder?: string[]`** separates *where* a panel sits from *the order its contents enter the figure*.
  - When set, every placed panel id must appear exactly once. Derive the recipe order from placed panels. Dropped nodes and spacer slots do not allocate trace or axis ids.
  - Trace order, axis-id allocation, legend-group numbering and figure-setting merging all follow `panelOrder`. Cells, tags and design areas still follow the tree.
  - **Why:** Plotly hands out automatic colours by a trace's position in the whole figure, and `mergeFigureSettings` keeps the first defined value. Ordered by position, a swap would recolour auto-coloured series and could switch figure-wide settings (`font`, `colorway`, or `barmode` under `onModeConflict: 'first'`).
  - A swap of two placed panels preserves trace order, automatic colours and axis ids. Tags and cells follow position. A panel moved between `collect` and `keep` inherits the destination policy; visible legend entries and group-click membership may change.
  - **Cost:** the legend lists entries in creation order, not visual order.
  - Without `panelOrder`, v0.1 behaviour is unchanged.
- `meta.compose.panels[i].axisMap: Record<sourceAxisId, outputAxisId>`. `axes` keeps its v0.1 shape.
- `meta.compose.traces: Array<{ panel: string; index: number }>`, index-aligned with `data`. It maps a legend click back to the source trace.
- `meta.compose.slots` describes placed nodes and the rectangles of unused declared areas or fixed-grid slots. A real spacer can be swapped or filled. An unused slot or empty group is add-only. Its `addTarget` addresses the destination group and child index. Emit no add target for a `#` hole. A flowing root without children offers `{into: rootId, at: 0}`. Shape indices still resolve through `shapeStart`/`shapeCount`.
- `meta.compose.annotations: AnnotationOwner[]`, index-aligned with `layout.annotations`:

```ts
type AnnotationOwner =
  | { kind: 'source'; panel: string; index: number }      // index in the source figure's annotations
  | { kind: 'internal' }  // generated empty-axis annotation; read-only, keeps indices aligned
  | { kind: 'panel-title'; panel: string }
  | { kind: 'tag'; panel: string }
  | { kind: 'subtitle' } | { kind: 'caption' }
  | { kind: 'panel-note'; panel: string; note: string }    // added by composeRecipe
  | { kind: 'page-note'; note: string }                    // added by composeRecipe
```

**Tags after a reorder:** tags are assigned by position, as in v0.1. After a reorder, the top-left panel is still "A". The title, notes and overrides travel with the panel.

### Colour bars (amended 2026-11-24)

The full design, its truth table and its measurements are in `docs/superpowers/plans/2026-11-24-js-patchwork-guides.md`, "Design". In short:

**Detection.** A trace draws a colour bar exactly when Plotly draws one: the rendered count is the oracle, not the resolved `showscale`. The rule depends on:
- the trace type;
- the final visibility, after the recipe's legend clicks;
- `mode`, including Plotly's default by point count;
- `contours.coloring`;
- `marker.color` or `marker.colors`.

`container` references stay refused; `coloraxis` is composed (guides plan, M4).

**Legacy titles.** Legacy colour-bar titles (a string `title`, `titlefont`, `titleside`), as R's ggplotly writes them, are normalized on a copy. Plotly 4 drops the string form.

**Placement.** Each drawn bar is placed beside its own panel, in a strip that is added to the panel's grid track **before** the weights are shared out, as patchwork does. So weights keep sizing the plotting areas, and Equal sizes keeps meaning equal plotting areas. Further rules:
- Strips are measured against the plot area.
- A nested group's trailing strips (on its last column and last row) join its parent's tracks. Guide space therefore lines up across nesting levels, as patchwork aligns it. In `((p1 / p2) | p3_bar) / p4`, p4's panels end where p3's panel ends, and the guide column stays empty below (amended in the guides plan's Task 7, from R's measurement).
- Strips are capped at 35% of a composition, with warning `guides-crowded`.
- A panel's slot (its card) covers its plot and its strip.

**Collection.** In a `collect` scope, bars that draw the same guide are shown once, beside the scope. "The same guide" means the same orientation, colour scale and direction, range, ticks, title, size and every other bar setting except its place, compared conservatively in the spirit of patchwork's `all.equal`. A range computed from bins (a `histogram2d` without `zmin` and `zmax`) is never known in advance, so its bar is never shared. The shown bar is the first whose trace is still visible.
- *Amended 2026-11-24 (M2 review).* A bar is shared only where it survives every legend click that leaves the other traces drawn: no click can hide the shown bar's trace on its own, or the click that hides it hides the others too (one legend group, toggled as a group). Otherwise each bar stands, so a figure drawn with Plotly alone never shows a trace without its bar. ggplotly's colour traces are unlisted and still share one bar.

**Shared colour scales (amended 2026-11-24, guides plan M4).** A source's `coloraxis*` is renamed per panel, as x and y axes are, and `PanelMeta.colorAxes` maps source id to output id. An axis's bar is placed like a trace bar, beside its panel. In a `collect` scope, axes that draw the same guide merge into the first in creation order: the later axes' traces point at it. An automatic range counts as the same only when every trace that can be drawn on either axis has that range on its own (legend-only traces included, dropped ones not), so no legend click can make a merged axis draw a visible point in another colour than its own axis would (review P1, 2026-11-25). `meta.compose.colorAxes` records each written axis's panel and source axis, where a drag of its bar is stored. Plotly draws an axis's bar whatever its traces' visibility, so the merged bar stays while any of its traces is drawn. A dragged axis bar is stored in `RecipePanel.colorbars` under `coloraxis:<source id>`.

**Dragged bars.** A dragged bar floats at its stored page position and gives up its strip. Compose writes the position in paper coordinates, converted with its final margins and size. Container coordinates would keep it put, but Plotly's auto-margin pushes the plotting area clear of a container-referenced guide (guides plan, M3 Task 13).

### Legends (amended 2026-11-24, guides plan M2)

The rules, the Plotly measurements and R's measurements are in the guides plan, M2. In short:
- **Each plot keeps its own legend beside it,** as R patchwork does by default, and a `collect` scope pools its plots' legends into one. Each is one Plotly legend (`legend`, `legend2`, …, in creation order), and `meta.compose.legends` records each legend's owner.
- **Whether a plot shows a legend** is Plotly's own decision for that source drawn alone, with Plotly's counting ported exactly. A single-trace plot shows none, as it would alone. A trace Plotly drops for lack of data counts toward nothing. A collect scope shows its legend when any of the plots its design places lists an entry.
- **Pooling** merges identical entries of a scope, except under `groupclick: 'toggleitem'`. There a pooled entry would hide only its first plot's trace, so each plot keeps its own entry (M2 review).
  - *Amended 2026-11-25 (v0.3 K4, the maintainer's decision):* entries pool by final visibility whether drawn or `legendonly`; only `visible: false` and dropped traces stay out. The entry shows on the first drawn member, otherwise the first. A legend click therefore never splits a pooled entry.
  - A pooled entry whose members differ in final visibility raises the warning `legends-merged`.
  - `mergeLegends: false` on the group that starts a scope keeps its identical entries apart (recipe edit `setMergeLegends`).
- **Pies keep their own legends.** Each legend's pie-like traces get a legend group of their own. A slice click stays figure-wide (`sliceVisibility`).
- **Placement and room follow the colour bars.** A legend stands in its plot's guide strip, centred on the plot, or above the plot's colour bars when it has some. A horizontal legend goes under its plot. A scope's legend stands in the scope's strip. The strip is sized from an estimate fitted to Plotly's drawn legend boxes, and counts toward the 35% cap.
- A source's own secondary legends (`legend2`…) stay refused. Compose assigns the ids.

## 7. Operations

Operations are pure. By default `(recipe, …) → Recipe`. `equalSizes` returns `{ recipe, warnings }` so script callers can inspect a partially achieved geometric result. The ones that create something return `{ recipe, id }`. They throw `RecipeError('unknown-id' | 'bad-value' | …)` for bad input.

| Operation | Effect |
|---|---|
| `swapNodes(r, a, b)` | Exchanges the positions of two panels or spacers, even in different compositions. Cell sizes stay with the cells. |
| `addPanel(r, source, { into?, at? })` → `{ recipe, id }` | For a design or fixed-capacity grid, fill the requested vacant slot, otherwise the first spacer or unused declared slot. Refuse an occupied requested slot (`slot-occupied`) or a full grid (`grid-full`) atomically. For an ordinary flowing grid, insert at the requested index or append. An empty root accepts its first panel. |
| `removePanel(r, panel)` | Removes a panel and its notes and link memberships. In a composition with a `design`, the panel is replaced by a spacer, so the other panels keep their areas. Elsewhere the grid reflows. Removing the last panel leaves an editable empty root or an empty nested container. Discard links with fewer than two members. |
| `replaceSource(r, panel, source)` | Points a panel at a different source. Keep the panel id, title, panel-level appearance, position and notes. Clear its per-source axis, annotation, trace and shape patches and remove its link memberships when the key changes, even if the new source uses identical names. Undo restores the previous bindings. Refreshing the same logical source uses `setSources` and the revision rules in §5. |
| `setTraceVisibility(r, panel, key, visible \| undefined)` | Records a legend click. `undefined` goes back to the source. |
| `setShapeVisibility(r, panel, key, visible \| undefined)` / `setSliceVisibility(r, label, visible \| undefined)` | Apply or clear a shape override or a figure-wide pie label override. A label toggle applies to every participating pie with that label. |
| `setFigureSize(r, { width?, height? })` | Fixes the exported pixel size. `null` clears it. |
| `setPanelTitle(r, panel, text \| null \| undefined)` | Sets, hides, or (with `undefined`) goes back to the source title. |
| `setAxisTitle(r, panel, axis, text \| null \| undefined)` | The same, for one source axis. This is "axis label per plot". |
| `setAxisRange(r, panel, axis, range \| 'auto' \| undefined, facts?)` | Fixes, autoranges, or goes back to the source range. A fixed pair may carry the axis facts it was set against (stored as `rangeFacts`); the editor always supplies them. |
| `setAxisStyle(r, panels, letter: 'x' \| 'y' \| 'both', style)` | Merges style into each panel's `axisStyle`. This is patchwork's `&`, in Plotly terms. |
| `matchAppearance(r, sources, { from, to, parts? })` | See below. |
| `equalSizes(r, { panels, dimension })` | See below. |
| `setTrackSizes(r, composition, { widths?, heights? })` | Sets one composition's weights, for a host's own size controls. |
| `addNote(r, owner: panelId \| 'page', note)` → `{ recipe, id }` / `updateNote(r, id, patch)` / `removeNote(r, id)` | Add, change or remove a note. |
| `setSourceAnnotation(r, panel, key, patch \| undefined)` | Edits a source annotation's text or position. `undefined` reverts it. |
| `setFigureText(r, { title?, subtitle?, caption? })` | Edits the recipe's `annotation`. `null` removes a part. |
| `linkAxes(r, membersWithFactsAndRevisions)` → `{ recipe, id }` / `unlinkAxes(r, members)` | Link or unlink axes. Loading a recipe checks panel existence, canonical axis ids (`x`, `x2`, …), same-letter and unique membership within and across groups. Reject aliases such as `x1` at their field path. A member is in at most one link; linking a member already linked merges the links. Unlinking leaves the remaining members linked when two or more are left. |
| `copyRange(r, { to: membersWithFacts, range })` | Calls `setAxisRange` for each member. The editor supplies the reference's live range and each target's facts. |

**Match appearance** copies styling, never content. `parts` defaults to `['text', 'axes']`.
- **`text`:**
  - axis title font (stored as the style key `titleFont`);
  - `tickfont`;
  - the panel title font.
- **`axes`:** `showline`, `linecolor`, `linewidth`, `mirror`, `ticks`, `ticklen`, `tickwidth`, `tickcolor`, `tickangle`, `showticklabels`, `showgrid`, `gridcolor`, `gridwidth`, `griddash`, `zeroline`, `zerolinecolor`, `zerolinewidth`.
- **Never copied:**
  - `type`, `range`, `autorange`;
  - categories and their order;
  - tick values and `dtick`/`tick0`;
  - `tickformat`, number formats and prefixes/suffixes;
  - titles' text;
  - trace styles.

**How the copy works:**
- The reference is `from`'s first axis of each letter. Its effective style comes from its source plus its overrides.
- The style is written to each target's `axisStyle` for that letter. Keys the reference leaves unset are written as `null`, so the target looks the same rather than "the same plus its old extras".
- In the same edit, clear the copied keys from higher-priority per-axis style overrides in each target. Preserve all other per-axis overrides, including text and range. Copy the panel title font when the `text` part is selected. Make uniform validates both subcommands before applying either and records one history entry.

**Equal sizes** makes panels the same width, height or both. It changes track weights only, so data ranges are untouched.
1. Find the lowest composition that contains all the given panels.
2. Each panel's **holder** is the child of that composition that contains it.
3. Set the weights of the holders' tracks along that dimension to the first panel's holder's weight. Expand weights in memory. Write the expanded vector only along a dimension where a selected track weight changes. Existing equal weights keep their original representation, so an already uniform flowing grid can accept more panels. Explicit dimensions, designs and user-supplied weights retain their capacity rules.
4. Problems:
   - A holder spanning more than one track along that dimension throws `spans-tracks`.
   - If panels still differ after the change because of nesting, they get warning `sizes-not-equal`. Example: two panels whose holders share a row, but one is inside a column of two.

**Guide positions** (amended 2026-11-24)
- `setLegendPosition(r, owner, position | undefined)` stores or clears a dragged legend's position. `owner` is the id of the panel that owns the legend, or of the composition that starts its collect scope.
- `setColourBarPosition(r, panel, traceKey, position | undefined)` stores or clears one dragged colour bar, keyed by the trace's owner key.
- Both take a `GuidePosition`: page fractions of the whole figure plus the anchors the guide had when it was dropped, because Plotly reports a drag against them. `composeRecipe` clamps a stored position to the figure and writes it in paper coordinates with its final margins and size.

## 8. Safety checks for ranges and links

`checkAxisCompatibility(reference: AxisFacts, target: AxisFacts): Problem[]` is pure and lives in core.

`AxisFacts = { type: 'linear' | 'log' | 'date' | 'category' | 'multicategory'; categories?: Array<string | number | Array<string | number>>; title?: string }`

| Problem | Effect |
|---|---|
| `type-differs` | Blocks the command |
| `categories-differ` (same values in the same order are required) | Blocks the command |
| `titles-differ` | Warns, with text such as "Panel B's y axis is titled 'ms' and the reference's 's'. Check the units." |

- Plotly has no units, so differing titles are the only hint available.
- The editor builds the facts from the live chart through its geometry-and-facts module.
- A link stores the checked facts and immutable source revision for each member at creation. On every compose, resolve all members against current sources. Reuse saved facts only for the same revision. After a refresh, use current source-supplied facts or directly provable explicit axis definitions; if type or category ordering is unknown, suspend the entire link with `link-skipped`. Node and browser composition follow this same rule. The browser can explicitly relink from current facts measured with the suspended link absent, persisting the new facts and revisions in that edit. With identical recipe and source inputs, core and editor must reach the same decision. Validate the union when merging existing links.
- Copy axis range and Link axes in the editor run this check against the reference, including every category level and its order. If any target is blocked, nothing changes: **no partial links**.

## 9. The editor

```ts
import { createEditor } from 'js-patchwork/editor'
const editor = createEditor(element, {
  plotly,                     // the host's Plotly
  recipe, sources,
  composeOptions, plotlyConfig,   // merged; the editor owns the `edits` flags it needs
  axisTitlePlaceholders: true,     // Plotly's faint "Click to enter … axis title"; never exported
  historyLimit: 100,
})
```

**Public surface**
- `editor.recipe`, `editor.selection` (ordered panel ids), `editor.canUndo`, `editor.canRedo`.
- **`editor.figure`** is the canonical figure:
  - exactly what `composeRecipe` returns for the current recipe, sources and options;
  - plus the resolved `width` and `height` when the recipe sets none.

  It never carries render-only additions, so a Node rebuild with the same inputs and size deep-equals it. One exception (amended 2026-11-25, review P2): a dragged legend or colour bar is placed with the margins Plotly drew, which axis automargin can make wider than the composed ones; a Node rebuild places it with the composed margins.
- `editor.apply(fn: (r: Recipe) => Recipe, cause?: string)` applies any operation as one history entry.
- `editor.setRecipe(r)` opens a document and resets history and transient state. `editor.setSources(s: SourceMap)` refreshes the current document without a history entry, `editor.select(ids, { add? })`, `editor.undo()`, `editor.redo()`.
- `editor.startText()`, `editor.cancelText()`, `editor.exportImage({ format, scale? }): Promise<string>`.
- **Commands:** `matchAppearance(parts?)`, `equalSizes(dimension)`, `makeUniform()`, `copyRange(letter)`, `linkAxes(letter)`, `unlinkAxes(letter)`.
  - Each returns `{ ok: true, warnings }` or `{ ok: false, code, reason }`.
  - The **reference** is the first selected panel. Commands act on each panel's first axis of the given letter. The pure operations take any axis.
- `editor.on('change' | 'selection' | 'warning' | 'render' | 'add', fn)` returns an unsubscribe function. `change` carries `{ recipe, cause }`, so the host can save. An `add` event supplies `{into, at}`. The host chooses the source and fills that address.
- `editor.destroy()` removes the overlays and listeners, then calls `plotly.purge`.

**Render loop**
- Serialize `plotly.react` calls. Coalesce pending renders to the latest recipe and sources. Each completed render installs one matching set of owner maps and listeners. Ignore events from superseded renders, programmatic updates and disposed editors; never apply an old annotation index to a newly arranged figure. Disable edit capture during the transition. Roll back the projection or report a render error if rendering fails; retain the last confirmed owner map only for its own view.
- Give each rendered trace a deterministic `uid` encoding (panel occurrence id, source key, resolved trace key). A duplicate use of the same source gets a distinct uid. Give each rendered axis a revision scoped to its panel, source axis and source revision. A new document, source replacement or reassigned axis resets stale UI state. Advance `selectionrevision` on removal/replacement or a data revision that can invalidate point indices. A pure swap of the same traces preserves selection on its owner. The UI revision for drag/hover mode can stay stable during edits within a document.
- **Render-only additions stay out of the canonical figure.** These are:
  - qualified editor trace `uid`s (the canonical figure keeps any source `uid`);
  - axis and selection revisions;
  - `uirevision`.

  They are added only to the copy handed to `plotly.react`, never to `editor.figure`, the recipe or an export.
- Keep transient selections and modes on the live view. Saved ranges and legend visibility always come from the recipe, including after undo or an explicit command. These updates take precedence over retained Plotly UI state.
- **Size.**
  - If the recipe has `options.width`/`height` (set through `setFigureSize`), they win.
  - Otherwise `editor.figure` carries the element's current pixel size. The export then matches the screen, because tick labels, text and margins are fixed in pixels.
  - Element resizes never change the recipe or the history.
  - Host `composeOptions` are not saved. Anything that must survive save and reopen belongs in `recipe.options`.

**Cards**

```
 A  Treatment response          [⠿]   B  Dose response            [⠿]
 ┌─────────────────────────────┐      ┌─────────────────────────────┐
 │                             │      │                             │
 │           (plot)            │      │           (plot)            │
 │                             │      │                             │
 └─────────────────────────────┘      └─────────────────────────────┘
   selected: 2 px outline, first selected labelled "Reference"
```

- **Overlay layer.** A transparent layer sits over the plot element with `pointer-events: none`.
  - Each placed panel or spacer gets its card box from `meta.compose.slots` and `_fullLayout._size`. A blank insertion target is accessible by keyboard as well as pointer.
  - A **handle** button sits at the card's top-right, just above the plotting area. It is visible on hover, while selected, or when it has keyboard focus.
  - Only handles take pointer events, so plot interactions are untouched.
  - Positions refresh on `plotly_afterplot` and on element resize.
- **Pointer.**
  - A click on a handle (moving less than 4 px) selects the card. Shift, Ctrl or Cmd adds or removes it from the selection.
  - A drag shows a translucent preview of the card and highlights the card under the pointer.
  - Dropping swaps the two cards (`swapNodes`), then recomposes **once**. Nothing composes or calls Plotly during the drag.
  - Esc cancels.
- **Keyboard.**
  - Handles are buttons named like "Panel B, Dose response: select or move".
  - Enter or Space toggles selection.
  - Alt+Arrow swaps with the nearest card in that direction, judged by card centres.

**Text**

| Text | Owner | Click to edit text | Drag |
|---|---|---|---|
| Note added in a plotting area | that panel; moves with it | yes; clearing the text removes the note | yes; stored in panel-local coordinates |
| Note added anywhere else | the page; stays put | yes; clearing removes it | yes; stored in paper coordinates |
| Source annotation (e.g. a p-value label) | its panel | yes; stored as a patch | yes; stored as a patch in source coordinates |
| Axis title | its panel's source axis | yes, through Plotly's axis-title editing | no (Plotly) |
| Panel title | its panel | yes | snaps back: placed by layout |
| Subtitle, caption, figure title | the page | yes | snaps back |
| Tag | position | no: text snaps back, with warning `tags-follow-order` | snaps back |
| Legend (amended 2026-11-24) | its plot, or its collect scope; stays where dropped | no | yes, through Plotly's own legend drag. A drag of `legend<N>` maps through `meta.legends` to its owner, and is stored as that owner's `legend` as a page position, with its anchors, clamped to the figure. The dragged legend floats and its owner takes back its strip. |
| Colour bar (amended 2026-11-24) | its trace's panel; stays where dropped | no | yes, through Plotly's own colour-bar drag; stored in the panel's `colorbars` by trace owner key, as a page position with its anchors. The dragged bar floats and its panel takes back its strip. |

`resetGuides()` returns every legend and colour bar to its automatic position in one undo step.

**Adding and editing text**
- `startText()` puts the editor in add-text mode. The next click inside a panel's plotting area creates a panel note there, reading "Text". A click anywhere else creates a page note. Then the mode ends.
- The person clicks the note to edit it, like any other text in the figure.
- A note's owner never changes after it is created.

**Mapping Plotly edits to operations**
Map events using the owner table and `axisMap` from the emitting render. For panel-local paper coordinates, invert the same panel transform used at compose time. Preserve data coordinates and pixel arrow offsets in their source units. Ignore generated `internal` annotations. Track a single legend gesture through its resulting events and commit only actual changes, once:

| Plotly event or attribute | Recipe operation |
|---|---|
| `annotations[i].text` / `.x` / `.y` / `.ax` / `.ay` | `updateNote`, `setSourceAnnotation`, `setPanelTitle` or `setFigureText` (position edits on layout-placed text are reverted) |
| `<axisKey>.title.text` | `setAxisTitle` |
| `<axisKey>.range…` / `.autorange` | `setAxisRange` on the edited axis and members of any **active recipe link** in the emitting render. Suspended links and source-only constraints never propagate a recipe edit. |
| `title.text` | `setFigureText` |
| Trace visibility on restyle/update | Map every affected trace to its stable owner and apply `setTraceVisibility`, including all members toggled by a collected entry. |
| `layout.hiddenlabels` on relayout/update | Diff previous and resulting label visibility and apply `setSliceVisibility` using Plotly’s figure-wide label semantics. |
| Shape visibility on relayout/update | Diff the affected shapes, including full shape-array replacements, using their source owner. Apply `setShapeVisibility` together with any trace changes from the same click. Source geometry stays read-only. |

**History**
- Each entry is a recipe plus its cause. Restore snapshots with the live allocation high-water mark (§5). A new edit after undo clears redo. One legend gesture or Make uniform command creates one entry even when several owners change.
- Zoom and pan are recorded in the recipe, because what is on screen is what gets exported. Range edits on the same axes within 1 s merge into one entry.
- `setSources` is not recorded.

**Export and save**
- **Export:** `await editor.exportImage({ format, scale? })` waits for the current revision and resolved dimensions, takes a fresh disposable copy of `editor.figure`, and passes that copy to the supplied `plotly.toImage`. The adapter owns the copy, including nested arrays and objects the exporter can mutate. It excludes editor chrome, placeholders and transient point/box/lasso selections while retaining deliberate source styling, source selections and saved visibility/ranges. An empty editor can save its recipe; image export with no panels reports `empty-figure`.
- **Save:** `JSON.stringify(editor.recipe)`.
- **Reopen:** `createEditor` with `parseRecipe(JSON.parse(saved))` and the matching source revisions. Use the same fixed dimensions or viewport to reproduce the same output size.

## 10. Packaging

- `package.json` `exports` gains `"./editor"` (ESM, CJS and types). tsup builds both entries.
- The core entry gains the recipe types, `createRecipe`, `toRecipe`, `parseRecipe`, `RecipeError`, every operation, `composeRecipe` and `checkAxisCompatibility`.
- The editor entry exports `createEditor`, its types and `PlotlyLike`.

## 11. Testing and acceptance

**Unit tests (Node, Vitest)**
- Recipe validation.
- Every operation is checked for immutability. Deep-freeze ordinary structures and snapshot the contents of populated typed arrays.
- `composeRecipe`: overrides, notes, links and the owner table.
- `panelOrder`: a swap leaves trace order, axis ids and merged settings unchanged. Without the option, existing v0.1 data, layout and meta fields keep their behavior; allow the documented meta additions and version change.
- Add, remove and replace panels, including that ids are never reused and that removal from a design layout leaves a spacer.
- Equal sizes: the lowest-common-composition cases, `spans-tracks` and `sizes-not-equal`.
- The compatibility checker.
- The event-to-operation mapper is tested with owner maps and previous/resulting values. Browser cases also verify the event forms Plotly actually emits.

**Browser acceptance** (Playwright, plotly.js 2.35.2 and 4.3.0, at `examples/editor/`)
- **Sources:**
  - A: a scatter, titled "Treatment response";
  - B: a bar chart with an overlaying secondary y-axis `y2`;
  - C: a line chart.
- **Recipe:** `createRecipe(['a','b','c'])` with `annotation.tagLevels = 'A'`. Use a two-trace C for the visibility test.
- Sources and recipe are deep-frozen. Real pointer and keyboard input is used throughout.

**The flow:**
1. Drag B's handle onto A.
   - B’s rect is now the left cell; its trace retains its creation order. Tag "A" is on B.
   - An auto-coloured trace keeps its colour, and the figure-wide settings are unchanged.
2. Click B's `y2` axis-title placeholder and type "Dose (mg)". The recipe has the override, and source B is unchanged (deep-equal to the original).
3. Add a panel note on B, then a page note.
4. Swap B with C:
   - The panel note follows B: the same local position in B's new cell.
   - The page note keeps its paper position.
   - A's title is still "Treatment response".
5. Undo returns the state before step 4. Redo brings it back.
6. Hide one of C's traces with a legend click. Switch to pan mode, then edit a note.
   - The trace stays hidden.
   - Pan mode stays on.
7. Save to JSON, destroy the editor and reopen it in an element of the same size.
   - `editor.figure` deep-equals the one before saving.
   - It also deep-equals `composeRecipe` run in Node with the same recipe, sources and size, except for dragged guides under axis automargin (see above).
8. Export an SVG through `editor.exportImage({ format: 'svg' })`.
   - It is the element's size.
   - It contains the notes and "Dose (mg)".
   - It omits the hidden trace.
   - It has no "Click to enter" text and no editor elements.
9. **Commands:**
   - Match appearance from A to C copies a changed `gridcolor` and leaves C's series colours alone.
   - Equal sizes after `setTrackSizes([2,1,1])` evens the widths.
   - Copy axis range between two numeric x axes works. Between category axes with different categories it is refused, and nothing changes.
   - Link axes: zooming one x axis moves the other.
10. **Plot interactions are intact.** A drag inside a plotting area zooms it (a range edit) and does not move any card.

### Regression cases required before release

Run the interaction cases on **both pinned Plotly bundles**; exercise recipe-only cases in Node. Use fresh export/reopen as the oracle for persisted state.

| Case | Required result |
|---|---|
| Hide two collected identical bars, save, reopen, reveal | One entry throughout; one click restores both; undo reverses the entire gesture. |
| Hide a slice shared by label across two pies; toggle a grouped shape and trace | Reopen and SVG preserve both visibility decisions. Shape and trace toggle undo together. |
| Export with point selection active | All canonically visible points keep canonical styling; deliberate source styling survives. A deep snapshot of sources, recipe and `editor.figure` is identical after export. |
| Add p4, undo, save, reopen, add; also branch before saving | The new panel never receives p4. Ordinary redo restores p4 when redo is still available. |
| Reorder traces on source refresh; duplicate a trace uid or an annotation name; replace the source | The intended unique uid follows its trace; stale index edits are skipped with diagnostics. Replacement retains panel notes and clears source edits. |
| Refresh a member of a three-axis link with incompatible categories or unknown type | The link suspends as a whole. Zoom A and reopen. B and C retain their prior windows. Confirm the link can resume on compatible data and that a missing source suspends it. |
| Higher-priority style override on a target secondary axis | Match appearance changes the selected style keys, preserves other styles and leaves that axis’s title and range intact. |
| Remove the last ordinary or nested panel, undo, then add again; repeat in a one-slot design | No grid-size exception. A fixed design exposes its vacant slot; adding fills it. An additional add reports `grid-full` without changing history. |
| Select a point and zoom on A; swap, remove A, then reuse its output axis for B | A pure swap preserves A’s selection. B never inherits A’s selection or range. Delay a render, then replace the document: late events and completions cannot modify the replacement. |
| Zoom A, refresh its data with the same axis type and categories, then refresh with new categories | The zoom survives the first refresh, in the editor and in a Node rebuild. After the second it is skipped with `stale-override`, and the recipe still holds it. |
| Empty-axis annotation precedes an editable note | Editing the note updates its id; the hidden annotation has an internal owner and cannot create a patch. |
| Swap across nested collect/keep containers | Panel ids, notes and automatic colours follow the panels. Legend grouping and click membership follow the destination scope. |

### Headed end-to-end suite (decided by the user, 2026-11-23)

The automated tests above prove each rule. The headed suite proves the whole product works the way a person uses it.

- **`npm run e2e` opens a visible Chromium window.**
  - It walks through every feature on both pinned Plotly versions, v0.1 composition and v0.2 editing alike, using real pointer and keyboard input.
  - It records a video and a final screenshot per feature, as evidence anyone can watch.
  - `E2E_HEADLESS=1` runs the same suite without a window.
- A feature registry lists each walkthrough. Its coverage ledger starts empty for every invocation and requires a success in that same run.
- **The suite ends with the R head-to-head** (below), so one command shows both what works and how it compares.

### Head-to-head with R patchwork (part of v0.2, decided by the user, 2026-11-23)

**Toolchain.** The local R install is used: R 4.6.0 with patchwork 1.3.2, ggplot2 4.0.3, ragg, svglite and jsonlite. The benchmark installs nothing.

**Parity: does js-patchwork lay plots out the way patchwork does?**
- **The cases.** patchwork's 41 active snapshot cases at 6b1d88c: 12 arithmetic, 6 collection and 23 layout. Each is rebuilt in both R and js-patchwork from our own scripts, which name the case they mirror.
  - Both sides use the same mtcars data and plots p1–p4, with patchwork's test theme (`theme_test()` without grid lines).
  - Both render at 960 × 640 px.
- **What is compared** (semantics, not pixels):
  - the number of panels;
  - their arrangement into rows and columns;
  - their relative sizes;
  - plot-title reading order;
  - legend containers and their contents, including discrete entries and continuous colour bars;
  - the named feature in each case. For axis collection, record visible ticks and titles per panel and side. For styling, measure the targeted and untouched panels. Take observations independently from the rendered R and JS figures.
- **Verdict per case:** `match` requires the geometry, titles and required visible features to agree. Use `partial` for the same arrangement with differing sizes, guides, styling or collection. Use `differs` when the structure or title order differs. Use `unsupported` when there is no meaningful JS counterpart. State the evidence or reason in the report.
- Keep all 41 reference cases. Physical units, fixed aspect, grob insertion, insets and `free()` have known limitations. Score each case on its evidence. Missing measurements fail verification.
- **Declared expectations.** Each case declares its expected verdict, with a reason for anything other than `match`.
  - The run fails when a measured verdict differs from its declaration, in either direction. A better result than declared usually means a measurement is wrong.
  - Changing a declaration is a recorded decision, and its reason appears in the report. Never change one only to make the run pass.
- **p3's colour bar.** Amended 2026-11-24: js-patchwork draws colour bars (§6).
  - Outside the three guide-collection cases, both sides still draw p3 without its colour bar, so those layout cases compare like with like.
  - **The three guide-collection cases** are declared `match`. The JS fixture gives the third case its second title (`"another"`), as R's does.
  - **The 14 layout cases that use p3** are also scored against a second R rendering with upstream's guide visible. The JS side renders them with `p3_bar`, and each is declared `match` through `expectedUpstream`.
  - **Guide containers** are compared on both sides. A container is a guide box holding one or more guides, bars included. JS groups stacked bars into one container.
  - **These declarations were made before the implementation**, as acceptance criteria. Changing one needs a recorded reason, never just the measured result.

**Performance**
- **Two datasets:**
  - the p1–p3 mtcars composition;
  - nine panels of 100,000 points.

  Both sides generate the points from the same formula, and both render at the same output size.
- For a cross-engine time comparison, measure prepared in-memory data through complete SVG text at 960 × 640, including plot construction, composition, drawing and encoding on both sides. Use fresh figures with matching mark types, one warm-up and five repetitions. Exclude disk I/O, recording and browser startup. Report a JS/R ratio only for equivalent output, checking embedded raster versus vector marks for the dense case.
- Report engine-specific measurements separately. R's gtable construction and heap high-water estimate, core JS composition, first browser render and Chromium JS heap samples remain useful diagnostics. None supplies a comparable peak process-memory measure. Keep the visible walkthrough separate from the timed runs.

**Usability.** The editor flow (§11) is reported as a capability R does not have.

**Report.** One Markdown report has a per-case parity table, the performance table, environment versions and a summary.

## 12. Performance

- A card drag makes **zero** compose or Plotly calls until the drop. Tests count the calls.
- `composeRecipe` median is at most 2 ms for 9 panels × 100k points (v0.1 `compose` is about 0.09 ms).
- Drop-to-`plotly_afterplot` time for 9 dense panels is measured and reported on both Plotly versions. It is not gated, because the time is Plotly's.

## 13. Roadmap after v0.2

The head-to-head with R patchwork is now part of v0.2 (§11).

**v0.3 candidates** (ordered by what the parity results show):
- `guideArea()`. Per-panel colour bars, per-panel legends, dragging guides and shared colour scales moved into v0.2 on 2026-11-24;
- axis and axis-title collection;
- insets;
- named design areas;
- insert-style reordering;
- drag-to-resize cards;
- notes anchored to data points.

**Later:** polar, ternary, geo, map and 3D panels; absolute-size tracks; text-measured gaps; fixed aspect ratios.

## 14. Decisions

**Decided by the user (2026-11-23):**
- **Reorder is a swap.** Dropping a card on another swaps their positions. Tags and guide policies follow the destination. Panel-owned edits travel with their panel.
- **No drag-to-resize in v0.2.** It is a v0.3 candidate. Hosts can offer size fields through `setTrackSizes`, and Equal sizes evens them out.
- **v0.2 ships with a headed end-to-end suite** covering every feature, ending with the R patchwork head-to-head (§11).

**Calls made in this design (to check while reading):**

1. **Layout-placed text snaps back if dragged.** This covers panel titles, tags, the figure title, subtitle and caption. Their text stays editable, except tags.
2. **Zoom and pan are saved in the recipe and can be undone**, so the export matches the screen. A saved zoom survives data refreshes unless the axis is known to have changed type or categories.
3. **Ownership is fixed at creation.** A click inside a plotting area makes a panel note; anywhere else makes a page note.
4. **Commands use the first selected panel as the reference** and act on each panel's first axis per letter.
5. **A missing source shows an empty panel and a warning**, not an error.
6. **Old roadmap items move to v0.3**, except style broadcast and axis linking, which v0.2 delivers as commands.
7. **Moving a panel never recolours anything.**
   - Traces, axis ids and figure-wide settings follow the order panels were created in, not their position.
   - The cost: the legend lists entries in creation order, not visual order.
   - Auto colours still continue across panels, as in v0.1. Giving each panel exactly the colours it had on its own is a v0.3 candidate.
8. **Legend clicks are saved; other view state is not.**
    - Save the resulting trace, shape and figure-wide slice visibility as one edit per gesture. Export reads these decisions from the canonical figure.
    - View modes and point selections are transient. Scope retention to the document and its surviving owners (§9).
9. **Export size is the element's size**, unless the recipe fixes one with `setFigureSize`.
10. **Adding, removing and replacing panels are in v0.2.**
    - Ids come from a stored counter and are never reused.
    - Removing a panel from a design layout leaves a spacer, so other panels keep their areas.

## 15. Left to the builder

- Module and file layout within each entry.
- Overlay styling: colours, the handle icon and focus rings, within the behaviour above.
- Implementation of render generations and event suppression, subject to the ordering and ownership contract in §9.
- Which Plotly `edits` flags the editor enables, provided that:
  - every visible text in the table in §9 can be clicked to edit;
  - no duplicate title or subtitle placeholders appear.

  A render test checks both.
- Error and warning message wording.
