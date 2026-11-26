# js-patchwork: axis and axis-title collection — design

**Builds on:** `feat/v0.3` at `11d5a64` (v0.3 guides plan, M5 Task 20).
**Date:** 2026-11-25
**Status:** Reviewed for build planning. The acceptance cases describe work to build and verify.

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
- **A changed plot:** at the same final plotting dimensions, collection changes a panel’s range, type, categories or direction. Giving space back may change ordinary Plotly pixel padding or automatic tick density, as resizing does. Verify the geometry change separately.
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

## 4. R reference and the three fixtures

R patchwork constructs a compact matrix for each side from the plotted objects’ track endpoints. Axis identity includes the drawing and its along-axis span. Bottom/top x runs go down columns and keep the bottommost/topmost member. Left/right y runs go along rows and keep the leftmost/rightmost. Title runs are calculated separately, without the span key. R remeasures affected axis tracks from their surviving contents; even a partially occupied track can shrink. [Reference implementation](https://github.com/thomasp85/patchwork/blob/6b1d88c/R/collect_axes.R)

The following distinctions were checked against installed R patchwork 1.3.2:

- With two identical plots in `A#B`, or with an explicit `plot_spacer()` between them in one row, R keeps one outer left y axis and stretches one x title across both. The physical gap exists; a wholly unrepresented track is absent from that side’s comparison grid. A hole in an otherwise represented track can interrupt an axis run.
- An explicitly untitled middle plot can break a title run. With titles `A A / A B`, x titles merge down the first column and y titles across the first row. Rectangles with the same identity can join only when their run endpoints agree; an L-shaped region is not one title.
- The red-labelled plot in `long-axis-labels` retains its differently drawn ticks. Its own title object can be removed while a shared title remains visible along its edge. Benchmark observations of visible titles and editor membership are separate (§7).

## 5. Public contract

- `LayoutSpec.axes` and `LayoutSpec.axisTitles` each accept `'keep' | 'collect' | 'collect_x' | 'collect_y'`. Axes default to keep. Missing `axisTitles` follows the group’s axes setting. Settings apply to direct, placed children. Nested compositions own their settings and form barriers. Panels with secondary/overlaying axes keep their axes and titles in M5.
- `setAxisCollection(recipe, groupId, axes, axisTitles?)` replaces the two options, leaving unrelated layout fields alone. Omission/undefined removes that field: titles may follow axes, titles-only collection is possible, and passing both undefined restores defaults. Validate the same values in raw layouts, the edit and `parseRecipe`; recipe errors identify the offending path. Keep `RECIPE_FORMAT` and version 1 for these optional keys, as with `mergeLegends`. A current reader opens old recipes unchanged; an older strict reader rejects a recipe using the new keys.
- `editor.collectAxes(axes, axisTitles?)` operates on the lowest group containing all selected panels, the immediate parent for a single panel, or the root for an empty selection. A changing command is one undo step; skip no-ops and answer `not-ready` while a render is pending. The demo toggle must identify and operate on the same target. Keep `equalSizes` and `makeUniform` signatures.
- Emit `axes-kept` once per group with the affected panel IDs only when the range is the *sole* unproven part and linking or copying from a **fixed** reference would resolve it. Copy range writes to its targets only. Copying from an automatic reference leaves that reference automatic. This feature does not silently freeze it. [Existing copy command](../../../src/editor/commands.ts)
- `meta.compose.collectedAxes` describes axis and title runs separately: kind, letter, side, group, kept and member source panel/axis identities, current output axes, and the native title or generated annotation owner. Make anonymous raw groups identifiable within the result. Do not use display text as identity. Omit new metadata when collection is unset so legacy figure output stays identical.

## 6. Behaviour

### 6.1 Locate candidate runs

Use direct, placed, unambiguously occupied children and the compact per-side grid in §4. Preserve the physical slot grid for placement and hit testing. Treat nested groups and ambiguous overlapping areas as barriers; a spanning panel contributes its axis once. Retain a bottom x axis on the bottommost member and a top x axis on the topmost. For left/right y axes retain the leftmost/rightmost member. Only suppress a run with at least two distinct eligible members. For x require the same column span and aligned physical x endpoints, for y the same row span and aligned y endpoints. Validate effective domain lengths after source remapping, guide strips and gap allocation. Inset/free-positioned axes, source-constrained axes and the **targets** of valid incoming source `matches` or `scaleanchor` constraints stay out. Preserve a disabled axis, an originally hidden label set and any source lock. Do not use an invisible member as a visible representative.

### 6.2 Prove the visible scale and ticks

At the same final geometry compare the effective range, type, category order, direction, tick/label appearance and other relevant axis settings after recipe overrides and source revision checks. Canonicalise generated axis IDs only where their semantics agree. Preserve known unit differences; axis titles have their own drawing comparison. An active recipe link proves a shared scale, never equal tick formatting. Compare tick mode/values/text, prefix/suffix, font, step, range mode and axis drawing; a differing colour on the ticks keeps both axes. Keep the title identity independent of tick identity. A copied range alone cannot reconcile different axis types. Reuse `checkAxisCompatibility` for type and known category order; unknown facts are not proof. [Axis compatibility](../../../src/recipe/facts.ts)

Three admissible range proofs:

1. **Fixed range.** Both endpoints are fixed and provably equal in the representation for that axis type (log ranges use log units). Preserve reversal. Partial autoranges, unknown type and ambiguous date/number coercions supply no proof. Add coercions only with same-result tests in both bundles.
   *Amended 2026-11-25, maintainer approval of the build's Task 11 ruling:* on an axis of unknown type, identical traces prove that both axes share their type. These are the traces the independent-autorange proof compares, with their final visibility (the `basis`). So equal fixed endpoints between them are a fixed-range proof, and their string endpoints read as dates, as Plotly saves a date zoom. Fixed ranges with different bases never compare equal. Without this, the first zoom the editor saves on a collected run of bare figures would dissolve the run.
2. **Existing link.** Both axes already participate in one active, validated recipe-link component. Suspended links cannot justify hiding labels.
3. **Independent autoranges.** Start with simple repeated scatter data as used by the R fixtures. At equal final axis lengths prove equivalent data, padding/mark geometry, final visibility and all effective range contributors. A data-referenced shape or annotation, independent legend toggles, categorical ordering, histogram binning or a range break can invalidate a trace-only comparison. If unsure, retain independent axes. Shared source identity is a cheap positive check only after overrides and decorations have been considered. Keep the no-collection path free of data scans.

**Measured counterexample.** In both Plotly 2.35.2 and 4.3.0, identical scatter traces with x values 1 and 2 gave ranges of approximately [0.93, 2.07] and [−5.09, 100.22] when only the second panel had a line shape reaching x = 100. Adding `matches` changed the first panel to the wider range. Even without a shape, growing a panel changes Plotly’s ordinary marker-padding calculation. The oracle is separate axes at the **same final dimensions**, plus an independent geometry check. [Plotly matches semantics](https://plotly.com/javascript/reference/layout/xaxis/#layout-xaxis-matches)

Check equality without browser-only facts in the decision path; explicit source facts of the current revision are usable in Node too. A bare `compose()` figure has no recipe listener: decline derived autorange matching when a native toggle or shared bin/category calculation can silently change another panel’s scale. Editor and Node use the same eligibility rule. Re-evaluate when the recipe or sources change. For the visibility-edit test, a panel may initially have no independently toggleable legend entry; a subsequent recipe visibility edit still invalidates the proof.

*Amended 2026-11-26, the maintainer's decision in their second review:* every path declines derived autorange matching when a legend click could change one panel's traces alone: `compose()`, `composeRecipe()` and the editor alike. A recipe drawn in a plain Plotly host, as the README's recipe example does, then keeps each plot's own rescale after a click, and the figure a recipe rebuilds anywhere collects what the editor drew. Fixed ranges and explicit links are unaffected.

### 6.3 Apply matches and persist gestures

Plan active recipe links from original source constraints using the existing validation before considering derived collection ties. The current link pass suspends a link that already has a source constraint; it must never mistake our generated tie for one. Geometric runs decide which labels disappear; effective link components decide which ranges move together. Consider all members, including members outside the grid. Preserve explicit link IDs and reference precedence. Decline a derived bridge unless it preserves every member’s scale; identical local traces cannot establish that if an external linked panel extends to 100. Emit acyclic native ties with one reference per component. Turning collection off removes only its derived ties. [Current validation](../../../src/recipe/links.ts)

Hide repeated major labels and tick marks while keeping lines, mirror frames, grids, zero lines, hover, spikes and original interaction policy. Either preserve the required visible edges for mirrored/minor tick configurations or keep those axes ineligible. In Explore, map a relayout from the last confirmed render to the full component once, including events sent for only one output axis. Save a zoom as one undo step. On autoscale, clear each automatic source’s override and give each fixed-range source its own auto override. Reopening, undo and redo reproduce the same ranges. Arrange stays locked. Never write derived constraints into source figures or persistent recipe links.

### 6.4 Titles and their editor owners

Collect titles independently according to `axisTitles`; titles-only collection creates no range links. Match nonempty effective text, font, standoff and other appearance/placement settings. Keep titles native when equivalent drawing cannot be established. Use the rectangle rules in §4: for x find vertical runs, then join neighbouring columns only if the value and both row endpoints agree; transpose for y. On a single-width x run or single-height y run, repeated spanning cells count only once. A single repeated title identity can span empty slots; nested barriers and explicitly untitled panels cannot disappear under that shortcut.

For x titles choose the first occupied column on the retained bottom/top row. For y choose the first occupied row on the retained left/right column. Keep one native title for a single-column x run or single-row y run. Singleton titles keep their original position and ownership. Otherwise clear *all* native titles in the run, including the keeper’s, and draw one centred paper annotation spanning the members at the kept edge. Account for surviving tick labels, title style, standoff, rotation and outer margins. Keep the native form if clearance cannot be established. Give the generated title a run owner in `meta.compose.annotations`. Editing its text, or a keeper’s native title, updates all title members in one undo step. Preserve original overrides on undo, disable position changes for generated titles, and suppress blank-member title placeholders in edit and export. The literal same text on another run must remain independently editable.

### 6.5 Give freed room back

Use a per-boundary gap. At the target figure size compare the maximum decoration requirement before removal with the maximum surviving requirement across the boundary, including both facing sides. Account separately for labels, ticks, native/shared axis titles, panel headings and tags. Preserve space occupied by guide strips; avoid charging the same decoration twice. `axisRoom` currently measures clearance for right/bottom guides; it does not provide all four measurements. Retain the original gap when a nested or unknown occupant prevents a sound estimate.

Reduce the configured gap by at most the positive saving. Keep the necessary surviving clearance and an 8 px breathing allowance where space permits. Clamp the result between zero and the original gap: a zero gap stays zero, a boundary with nothing removed cannot shrink, and an already tight user gap cannot grow as a side effect. A short axis remaining after long labels are removed may still permit a saving. Derive plotting rects, spanning panels, guides, annotations, slots and hit targets from the same final track geometry. Check that any membership justified by axis length remains valid at that geometry; fall back to the safe layout if uncertain.

The core `equalSizes` warning is a recipe-only estimate when source-dependent collection changes nested gaps. The synchronous editor commands should verify the *proposed* recipe against its projected composed panel rects at the current size. They cannot inspect the next DOM render before returning. This also applies to Make uniform. [Current command contract](../../../src/editor/commands.ts)

## 7. Build and acceptance gates

Run browser checks on both pinned bundles. Use raw `compose`, `composeRecipe` and the editor for their respective public contracts.

1. **R parity.** Enable collection in the three named JS inputs. Preserve the existing geometry, guide and title gates and all other 38 verdicts. Count actual native and generated titles and verify their centres independently of metadata. Associate a stretched title with a panel only when it spans its projected edge and no overlapping sibling intervenes, as [the R observer](../../../bench/r/parity.R) does. For `long-axis-labels` the observed x titles are `["","","mpg","mpg"]` and y titles `["disp","","disp",""]`; this differs from the list of edit targets. Also run the shortened-label control on JS: with only the removed long labels shortened, the interior gutter differs by less than 1 px at the fixture size, and surviving labels fit. Promote the three declarations only after measurement. Target 21 match, 0 partial, 20 unsupported. [Current R self-checks](../../../e2e/03-parity.e2e.ts)
2. **Topology.** Cover top/right as well as bottom/left, unequal spans, a physical slot omitted from the compact grid, explicit spacer, untitled middle panel, mixed title rectangle, nested group and overlapping design areas. Native counts and observed positions decide success.
3. **Scale proof.** Test the x=100 shape, unequal geometry, incoming constraint, different types/category order, fixed ranges, reversed/partial autorange, unequal tick formatting, secondary axes and an external link member. Compare independent ranges at final geometry. Equal but unsupported inputs keep labels. Verify warning deduplication and silence for incompatible axes. Copy from a fixed reference can collect; copying from an automatic one must not pretend it is fixed.
4. **Lifecycle.** From both keeper and hidden member exercise Explore zoom, hover, per-member autoscale, one undo step, redo and fresh reopen. Include links extending outside the run, a native toggle in a bare figure, recipe visibility changes and source refresh dissolving a run. Disabling collection preserves explicit links and previously saved ranges. Reject stale events after swap/removal.
5. **Drawing and editing.** Verify a fully and a partly freed track, a very small user gap, spanning panels, labelled tags, a guide and a resize. Measure actual panel growth and overlay hit targets. In the identical 2 × 2, editing one centred x or y title updates four panel overrides, leaves other runs alone and restores each original title on undo. Verify clean export and both Arrange/Explore behaviour.
6. **Compatibility.** Test old recipes, no options, explicit keep, titles-only, reset-to-inherit, invalid values with paths, no-op history and raw immutable sources. Preserve the existing fast path and honour the existing performance checks.

## 8. Implementation boundaries

Reuse the existing placement, source remapping, recipe validation, ownership and event pipeline. Plan collection inside group layout so released space reaches the panels. Determine effective inputs and link eligibility before laying out the group; resolve generated output IDs during assembly. Rendering can verify the output, but server-side composition needs the same decision without a DOM. The build plan may choose internal shapes and split milestones. It must preserve the contracts and independent oracles above.
