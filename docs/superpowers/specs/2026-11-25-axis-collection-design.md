# js-patchwork: axis and axis-title collection — design

**Builds on:** `feat/v0.3` at `11d5a64` (v0.3 guides plan, M5 Task 20).
**Date:** 2026-11-25
**Status:** Draft for the maintainer's approval. The acceptance cases describe work to build and verify.

## 1. Intent

When plots in a grid share an axis, patchwork can draw it once instead of on every plot (`plot_layout(axes = "collect", axis_titles = "collect")`). The figure gets less cluttered, and the plots get the room the repeated labels took.

js-patchwork draws every plot's axes today. This is the next R-parity step in the [decision record](../../benchmarks/v0.2-guide-decisions.md) ("Scope and the next R milestone"). It is what the three partial cases in the [R comparison](../../benchmarks/v0.2-r-vs-js-patchwork.md) lack: `multi-cell-collect`, `long-axis-labels` and `empty-areas-collect`.

js-patchwork figures are interactive, and patchwork's are not. A collected label stands for several plots, so it must stay true when someone zooms or clicks a legend.

## 2. Goals, non-goals, anti-goals

**Goals**
1. Collect axes and axis titles per group, with patchwork's options and run rules.
2. Collect only axes that provably draw the same.
3. A collected run stays linked: zooming one plot zooms them all.
4. Give the freed room back to the plots.
5. Bring the three partial R cases to "match".
6. Make it editable: a recipe edit, an editor command, title edits, and zooms saved for the whole run.

**Non-goals**
- Collecting across nesting levels. A nested group has its own setting, and breaks its parent's runs.
- Panels with more than one axis of a letter (secondary or overlaying axes). They keep all their axes (my call; added when a fixture needs it).
- Polar, ternary, geo, map, 3-D and other unsupported subplots.
- Computing Plotly's autorange in Node.
- Making unlike axes share a range.
- Detecting overlapping tick labels.

**Anti-goals.** Any of these makes the feature a failure, even if it works otherwise:
- **A wrong label:** a collected label describes a plot wrongly, at any time, including after a zoom or a legend click in the editor.
- **A changed plot:** collecting changes what any plot shows (its range, type, categories or direction).
- **A disagreement:** `composeRecipe` on a server and the editor disagree about what is collected.

## 3. Constraints

The v0.3 Global Constraints apply:
- zero runtime dependencies;
- no DOM or Plotly in `src/` outside `src/editor/`;
- only `src/editor/plotly-facts.ts` reads `_fullLayout`;
- immutability;
- both pinned bundles (`plotly2`, `plotly4`) in every browser test;
- MIT;
- no push without the maintainer's go-ahead.

Two more:
- **patchwork's rule is ported, not copied.** We read patchwork 1.3.2's `collect_axes` and `collect_axis_titles` to learn the rule; the code is our own.
- **New public API is limited to:**
  - `LayoutSpec.axes` and `LayoutSpec.axisTitles`;
  - the recipe edit `setAxisCollection`;
  - the editor command `collectAxes`;
  - the read-only meta field `meta.compose.collectedAxes` and its type;
  - one new `ComposeWarningCode`, `axes-kept`.

## 4. patchwork's rule (1.3.2, read from its source)

- **Options.** `axes` takes `"keep"` (the default), `"collect"`, `"collect_x"` or `"collect_y"`. `axis_titles` takes the same values and defaults to `axes`.
- **One level.** Collection works on one patchwork level's grid. A nested patchwork is a barrier, and so is an empty cell, because neither has that axis.
- **Axes, and which one is kept:**
  - x axes collect down each column. At the bottom (`axis-b`), the lowest axis of a run is kept; at the top (`axis-t`), the highest.
  - y axes collect along each row. On the left (`axis-l`), the leftmost is kept; on the right (`axis-r`), the rightmost.
- **When two axes match.** Two neighbouring axes are the same only if their drawings are identical (patchwork hashes the grob) and they span the same columns (x) or rows (y). A plot spanning two rows never collects its y axis with a one-row neighbour.
- **Titles** have runs of their own, worked out apart from the axes.
  - Titles compare by drawing only, without the span condition, so a run can stretch across several columns (x) or rows (y).
  - When every title on a side of the grid is the same, they form one run over the whole grid, whatever the empty cells. This is the case named "Empty areas doesn't interfere with title collection". Otherwise, runs break at empty cells, nested patchworks and differing titles.
  - The kept title is stretched across all the plots it stands for, such as one "mpg" under the whole bottom row.
  - A title can collect where its axis does not. In `long-axis-labels`, the plot with red tick labels keeps its axis but loses its titles.
- **Room.** Rows and columns of the grid that held only deleted axes shrink.

Mapped to the bench's reading order, this rule predicts every mismatch in the three partial cases. In that order, a tall plot is its own row band.

## 5. Decisions

### The maintainer's (2026-11-25)

1. **Zoom together.** A collected run is linked, as plotly.py's `make_subplots(shared_xaxes=True)` links its axes (`matches`, inner `showticklabels: false`). The one set of labels is always right. A collected plot cannot be zoomed on its own; to do that, turn collection off for its group.
2. **Provable only.** Only axes Node can prove draw the same are collected. Autoranged plots with different data keep their own labels until the user links them (Link x) or copies a range, and then they collect. The rule is the same in Node and in the editor. The safe failure is extra labels, never wrong ones.
3. **Give the room back.** Where every axis drawn into a gap was collected, the gap shrinks and the plots grow, as in patchwork.

### My calls (correct any of them)

- **Secondary axes stay out.** A panel with more than one axis of a letter keeps all its axes drawn.
- **A constrained source axis** (it sets `matches` or `scaleanchor`) stays out of collection and keeps its labels. A recipe link is not a constraint here (see §6.4).
- **What a collected axis hides.** Its tick labels and tick marks. It keeps its axis line, so a frame drawn with `mirror` stays whole, as R keeps its panel border. It also keeps its grid, zero line, hover, spikes and zoom.
- **The smallest gap.** A shrunk gap keeps the room that the panel titles and tags drawn in it need, plus 8 px (about patchwork's 5.5 pt panel spacing).
- **Spacers in title runs.** A spacer breaks a title run, as an untitled panel does. An empty design cell (`#`) breaks one only when the titles on that side differ.
- **`equalSizes` keeps its signature.** The recipe edit judges `sizes-not-equal` with the recipe's own gaps, so across nested groups it can misjudge a figure whose gaps collection shrank. The editor's command checks the drawn plotting areas instead.
- **`axes-kept`** fires only for the case the user can act on. That is two neighbours alike in everything except a range Node cannot prove equal.

## 6. Behaviour

### 6.1 Options and recipe

- **The options.** `LayoutSpec.axes?: 'keep' | 'collect' | 'collect_x' | 'collect_y'` (default `'keep'`) and `LayoutSpec.axisTitles?` with the same values (default: follows `axes`).
  - Each applies to the group's own grid only.
  - A nested group follows only its own options and is a barrier in its parent.
- **The recipe.** The recipe stores the options in `RecipeComposition.layout`.
  - `parseRecipe` checks their values and reports a bad one with its `path`.
  - `setAxisCollection(recipe, groupId, axes, axisTitles?)` sets them. Passing `undefined` restores the defaults.
  - A recipe without the new keys parses and composes exactly as before.

### 6.2 Axis runs

These rules are for axes; titles have their own runs (§6.5). Inside one group, take the grid of its direct children. An empty cell, a spacer or a nested group has no axes, so it breaks a run, as does a panel without an axis on that side.

For each side (bottom x, top x, left y, right y), a run is a maximal line of neighbouring panels whose axes on that side match (§6.3):
- for x, neighbours in the same columns, one above the other;
- for y, neighbours in the same rows, side by side.

Each run keeps one axis: the bottom one for bottom x, the top for top x, the leftmost for left y and the rightmost for right y. The others are collected.

### 6.3 When two axes match

Two axes on the same side match when every part of their drawing can be proven equal from the composed figure, after the recipe's overrides (saved ranges, axis titles, axis styles, visibility):
- **Type:** the same type, from an explicit `type` or the source's `axisFacts`. Identical inputs (below) also prove the type.
- **Categories:** for category axes, the same categories in the same order (the existing `checkAxisCompatibility` rule).
- **Range,** proven in one of three ways:
  - both have an explicit range (a saved zoom counts) and the two are equal as Plotly reads them; or
  - both are members of the same active recipe link; or
  - neither has an explicit range, and the traces drawn on each axis are identical (data, type, style and final visibility), so Plotly autoranges them the same over axes of the same length.
- **Direction and settings:** every other setting of the axis is equal, compared whatever the key order. That covers direction (`autorange: 'reversed'`), tick mode, values, text and format, prefix and suffix, tick font, `rangemode`, line and grid. Only these are left out: the axis's place (`domain`, `anchor`, `position`, `side`), its title (compared for titles only), its range keys (above) and render-only keys.

For titles, two titles match when their text (a string title is read as `{ text }`) and their font and standoff are equal. An empty title has nothing to collect.

**The negative case.** Any difference keeps both axes drawn: a log axis beside a linear one, other categories, different explicit ranges, or another tick format. Unlike axes raise no warning.

When the only unproven part is an autorange over different traces, compose raises `axes-kept`. It is raised once per group, names the panels, and says to link their axes or copy a range to collect them.

### 6.4 What a collected axis becomes

- **What it hides and keeps.** Its tick labels (`showticklabels: false`) and tick marks (`ticks: ''`) are hidden. The axis itself stays: its line (with `mirror`), grid, zero line, hover, spikes and zoom work as before.
- **Linking.** Every member of an axis run is tied to the kept axis with `matches`, so the run zooms as one.
  - A member already tied by an active recipe link keeps that tie, and the run's ties are added so that every member ends in one Plotly match group.
  - Plotly is the oracle: check the groups on both bundles.
- **Re-decided on every render.** Collection is worked out again on every compose.
  - If a legend click hides a trace in one of two otherwise identical autoranged plots, they stop matching, so on the next render each draws its own labels again.
  - If a saved zoom leaves explicit ranges equal across the run, the run stays collected.

### 6.5 Title runs

Titles collect on their own, under `axisTitles`, whether or not their axes collect.
- **What matches.** Two titles match when their text (a string title is read as `{ text }`), font and standoff are equal. There is no span condition. An empty title has nothing to collect.
- **The runs.** A title run on a side (bottom x, top x, left y, right y) is a block of panels whose titles on that side match.
  - x title runs go down columns and join neighbouring columns; y title runs go along rows and join neighbouring rows.
  - When every titled panel in the group's grid has the same title on that side, and no nested group is in the grid, they form one run over the whole grid, whatever empty design cells lie between them.
  - Otherwise, a run breaks at empty cells, spacers, nested groups, untitled panels and differing titles.
- **The kept title.** In each run, the title kept is:
  - for bottom x, the leftmost panel of the run's bottom row;
  - for top x, the leftmost panel of its top row;
  - for left y, the top panel of its left column;
  - for right y, the top panel of its right column.

  The other members' titles are blanked.
- **Drawing it.**
  - A run one plot wide (x) or tall (y) keeps the kept panel's own axis title.
  - A wider or taller run draws its title once as a paper-positioned annotation at the kept edge, where the axis title would sit, rotated for y. It is centred across every member's span: all the run's columns for x, all its rows for y.
  - The annotation's offset from the plot clears the tick labels on that edge. Their width is estimated with `textWidth`, from `ticktext` when it is given.
  - The annotation is listed in `meta.compose.annotations` with an owner naming the run.
- **In the editor,** editing a collected title (the kept axis title or the annotation) sets that text on every member of the title run, as one undo step. The editor shows no "Click to enter … axis title" placeholder on a blanked member.

### 6.6 Room

Each boundary between two grid tracks gets its own gap:
- **When it shrinks.** A row boundary shrinks when every panel drawing its bottom x axis into it (panels ending above it) and every panel drawing a top x axis into it (panels starting below it) has those labels and title collected. Column boundaries shrink the same way for right and left y axes.
- **What doesn't block.** Empty cells don't block shrinking. A nested group does: its inner axes are not collected at this level.
- **How much.** The gap shrinks by the largest room the hidden labels and title took there. That is the `axisRoom` estimate: tick length, labels, title and padding.
- **The floor.** A gap never shrinks below the room needed by the panel titles and tags drawn into it, plus 8 px. Panel titles and tags sit just above each plotting area, in the row gap above it; tags also reach into the column gap to the left.
- **The rest of the grid.** Weights still share out the remaining space, and guide strips are unaffected.
- **Everything else follows.** The editor's cards and slots, and every reader of the composed geometry, use the same per-boundary gaps. `equalSizes` is the one exception (§5).

### 6.7 Editor

- **The command.** `editor.collectAxes(axes, axisTitles?)` acts on the innermost group holding the selection, or the root when nothing is selected.
  - It returns a `CommandResult` and is one undo step.
  - Like other commands, it answers `not-ready` while a render is pending.
  - The demo gains a **Collect axes** button that toggles the root between `'keep'` and `'collect'`.
- **Zooms.** In explore mode, a zoom on any member of a collected run saves the range on every member as one undo step, as linked axes do today. A double-click autoscale resets every member.
- **Arrange mode** is unchanged: no zoom.

### 6.8 Metadata

`meta.compose.collectedAxes` lists each run of two or more members, axis runs and title runs apart. Each entry gives:
- whether it is an axis run or a title run;
- its letter, side and group;
- the kept panel and axis;
- every member;
- for a title run, whether its title is the kept axis title or a drawn annotation.

The editor reads it to spread zooms (axis runs) and title edits (title runs); a host can read it too.

## 7. Acceptance

All browser checks run on both bundles.

1. **The R cases.** `multi-cell-collect`, `long-axis-labels` and `empty-areas-collect` report `match` for `xTicks`, `yTicks`, `xTitle` and `yTitle`. The bench's JS side passes `axes: 'collect', axisTitles: 'collect'`. The report then reads 21 match, 0 partial, 20 unsupported.
2. **The negative case.** In one collected grid, none of these collects, and none raises a warning:
   - a log y beside a linear y;
   - a category x beside a numeric x;
   - two explicit ranges that differ;
   - two tick formats that differ.
3. **Autorange.** Two autoranged plots with different data keep their labels and raise `axes-kept`. After `linkAxes`, or after copying a range, they collect.
4. **Zoom together.** In the editor's explore mode, a drag-zoom on a collected member zooms the whole run and saves the range on every member as one step, and undo restores them all. A plot whose labels are hidden still zooms and still shows hover.
5. **A legend click.** One click that hides a trace in one of two identical autoranged plots makes both show their own labels after the render. Undo collects them again.
6. **Room.** For a 2 × 2 of the same titled plot, collected:
   - the interior gaps shrink by the label room, but no further than the lower row's panel titles (and the right column's tags) need plus 8 px;
   - no panel title or tag overlaps a plot;
   - the plots grow;
   - all four plotting areas stay equal.
7. **Titles collect apart from axes.** In `long-axis-labels`, the plot with red tick labels keeps its axes but loses its titles. In `empty-areas-collect`, a title collects across an empty cell while its axis stays drawn.
8. **Titles.** For the same 2 × 2:
   - one x title is drawn centred under the bottom row, and one y title centred beside the left column;
   - editing either in the editor sets the title on all four plots, as one undo step.
9. **No change without the options.** Every existing fixture composes exactly as before when the new options are unset.

## 8. Approaches

1. **Chosen: decide collection inside compose's layout walk, per group.** Compose already walks each group's grid and sizes its tracks, so it can work out runs, per-boundary gaps, hidden axes, `matches` ties and merged titles in one place. The editor and a server get the same figure.
2. **Rejected: a pass over the finished figure** (a pure `collectAxes(result)` using the metadata). It can hide labels, but it cannot give the room back without laying the grid out again (decision 3).
3. **Rejected: hiding labels in the editor after drawing.** `compose()` users and the R comparison would get nothing, and a server's figure would differ from the editor's (decision 2).

## 9. Left to the builder

- The names and shape of the `collectedAxes` entries and the title annotation's owner, within §6.8.
- How a run's `matches` ties combine with recipe links into one Plotly match group, verified on both bundles. Today `applyLinks` writes the recipe links after compose, and it suspends a link whose member already has a `matches` tie. So compose needs to know the active links, and the order must never let a run's ties suspend the link that proves the run.
- What "equal as Plotly reads them" means for ranges: numbers against numeric text, and date strings. Measure it, as the colour-range rule was measured.
- Whether `RECIPE_FORMAT` needs a new version, given how `parseRecipe` treats unknown layout keys. A recipe without the new keys must still parse.
- How the bench's JS observation reads hidden tick labels and a merged title. A merged title counts as the title of every panel it spans, as the R side associates a stretched title.
- The split into tasks and milestones.
