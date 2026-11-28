# Layout picker: design

**Date:** 2026-11-27. **Status:** reviewed for implementation planning. **Base:** main at 53c6cc2 (v0.4.0).
**Sources:**
- the maintainer's idea while using the editor;
- three research reports: js-patchwork's layout engine and editor, R patchwork's source and layout guide, and five other plotting libraries;
- a second session's answer, which agreed with the reports.

## Intent

While combining three plots in the editor, the maintainer wanted to change their arrangement:
- all in one row, or all in one column;
- two on top and one below, or one on top and two below;
- two on the left and one tall plot on the right, or the reverse;
- the lone last plot on the left, in the centre, on the right, or stretched to full width;
- one plot bigger than the others.

The layout engine can already draw every one of these:
- **Design strings** such as `"AB\nCC"`, with `#` for empty space.
- **Row and column counts** (`nrow`, `ncol`).
- **Relative widths and heights.**

R patchwork supports the same arrangements. Guide spacing and plotting widths need their own measurements (§7). The editor offers none of them. Arrange can swap plots or move one into an empty slot, but it cannot change the shape of the grid.

This work adds a **Layout picker**: one editor command and the data a host needs to show its choices. The person picks a shape, then where a short last row sits, then the proportions. Plots keep their identity and their edits, and each pick is one undo step.

## Goals

1. **Shapes within the picker's 26-slot limit.** For the group being arranged, the library lists the shapes available for its number of cells:
   - grids by number of columns;
   - "one big plot" on the left, right, top or bottom.
2. **The last row.** When a grid leaves plots over, the last row can sit Left, Centre or Right, or stretch to Full width.
3. **Proportions.** Equal, 2:1 and 1:2 for the main split.
4. **One command.** Applying a choice rewrites only that group's layout, as one undo step:
   - every panel keeps its id, its order and its edits;
   - repeating a choice with the same layout and drop targets changes nothing.
5. **What's current.** The host can tell which choice describes the group's current layout, if any, so it can mark it.
6. **Demo.** The demo page gets a visible Layout control, and its results are reported like those of every other command.
7. **R parity.** Compare the generated designs and relative weights against R. For a short centred or stretched row, compare the specific guide-spacing behaviour in §7 against R's `free()`.
8. **Even rows.** A centred or full-width last row never widens a plot above it, even when the last-row plots draw their own legends or colour bars (§7; the maintainer's pick).

## Non-goals

- Resizing by dragging dividers, physical units (cm, px), insets.
- General R `free()` support. This release isolates a slot's guide space (§7). Axis-label alignment, the R `label` and `space` modes and side selection are separate behaviours.
- Changing compose's default shape. With no layout given, R's `wrap_dims` rule stays: 1–3 plots in one row, 4 as 2×2, 5–6 as 2×3.
- Making, splitting or flattening nested groups. A nested group is one cell.
- Reflowing automatically when a plot is added to a full shape.
- Turning off the editor's on-plot controls (×, "Add a plot here") for a simpler host. This is a separate, small design.
- Adding the picker to easyCris. That is host work in another repository, held under the porting policy.

## Anti-goals

- A panel must never be lost, recreated or renumbered. Titles, notes, links, ranges and styles stay with their plots.
- A choice must never silently drop a plot. Every cell gets an area.
- A repeat pick keeps the original recipe and history. The same pixels can have different drop targets (§3).
- The editor delegates geometry to compose. A raw composition, a saved recipe and the editor use the same design, weights and optional guide-space rule. Existing designs without that option keep their rendering.

## Approaches considered

| | Layout picture (`design: "AB\nCC"`) | Nested row and column groups | Row and column counts only |
|---|---|---|---|
| One big plot spanning cells | yes | yes | no |
| Centred or full-width last row | yes | through spacers, whose sizes depend on the nesting level | no |
| Plot edges line up | all plots | only within each group | all plots |
| Adding a plot later | needs a blank, or a new shape | easy | easy |

**Chosen: the layout picture** (the maintainer's pick).
- One string per group covers every shape asked for.
- Plots can share row and column boundaries across the group.
- The recipe already saves, checks and round-trips `design`, `widths` and `heights`, and R draws them the same way.
- **Cost:** a design has a fixed number of slots, so a plot added to a full shape needs a blank or a new choice.
- **Why not the others:** nested groups break alignment across groups (R's layout guide says so too) and would change the group tree under per-group settings such as axis collection. Counts alone cannot express half of the shapes.

## Decisions

### §1 The group and its cells

- **Target group:** the picker acts on `lowestGroup(recipe, selection)`. That is the parent group of one selected plot, the deepest common group of several, or the root with nothing selected. This is the rule Collect axes already uses.
- **Cells:** the group's children that are panels or groups, in their current order. A nested group is one cell.
- **Cell count:** written *n* below. With *n* = 0 the picker refuses.
- **Letters:** the *i*-th cell gets the *i*-th capital letter, so *n* ≤ 26. Above that the picker refuses.
  - A variant that needs more than 26 letters, counting Left's fillable blanks (§2), is refused. Other variants of that family remain available.
  - Lowercase letters and digits are not used. `parseDesign` sorts labels with `localeCompare('en')`, which would break the order of the areas.
- **Blanks:** `RecipeSpacer` has no provenance. A hand-authored spacer and a vacancy left by Remove look alike. A real rearrangement compacts the old vacant positions. Preserve equivalent blanks on a no-op. Show how many old vacancies may be rearranged and how many fillable vacancies the proposed layout provides. Undo restores the original spacers, IDs and order. Do not add spacer provenance to the schema.
- Include every direct panel or group, even if the old design did not draw it. An empty nested group remains one cell with its existing add target. A group containing only spacers has no plots to arrange.

### §2 The choices

```ts
type LastRow = 'left' | 'center' | 'right' | 'full'
type Proportion = 'equal' | '2:1' | '1:2'
type LayoutChoice =
  | { kind: 'grid'; columns: number; lastRow?: LastRow; proportion?: Proportion }
  | { kind: 'featured'; side: 'left' | 'right' | 'top' | 'bottom'; proportion?: Proportion }
```

Defaults are `lastRow: 'left'` and `proportion: 'equal'`. API values use Plotly's `center`; on-screen text says "Centre".

#### Grid with *c* columns (1 ≤ *c* ≤ *n*)

The grid has *r* = ⌈*n*/*c*⌉ rows, and the last row holds *k* = *n* − (*r* − 1)·*c* cells. Cells fill row by row. When the last row is complete, normalize any valid `lastRow` to `left` before checking proportions. Do not add isolation or vacant cells to a complete row.

| lastRow | Design | Example, *n* = 3, *c* = 2 |
|---|---|---|
| left | *c* tracks. The empty cells after the last row's plots get the next letters, so they are lettered blanks that a plot can be dropped into, as with `nrow` + `ncol` today. | `AB\nCD` (D is a blank) |
| center | If *c* − *k* is even, use *c* tracks and half the spare cells on each side. Otherwise use 2*c* tracks, each cell spanning two, with *c* − *k* `#` on each side. | `AABB\n#CC#` |
| right | *c* tracks. The last row starts with *c* − *k* `#`. | `AB\n#C` |
| full | *L* = lcm(*c*, *k*) tracks. Full rows' cells span *L*/*c*, last-row cells span *L*/*k*. | `AB\nCC` |

`#` is whitespace: nothing can be dropped into it. Only lettered blanks are slots (`declaredAreas`, src/placement.ts:56).

#### Featured: one big plot and *n* − 1 others in one line (3 ≤ *n* ≤ 6)

| Side | Big plot | Design, *n* = 4 |
|---|---|---|
| left | first cell | `AB\nAC\nAD` |
| right | last cell | `AD\nBD\nCD` |
| top | first cell | `AAA\nBCD` |
| bottom | last cell | `ABC\nDDD` |

This matches R's idiom `p1 | (p2 / p3)` and `(p1 / p2) | p3`, so plots keep their order and the big slot is the first or the last.

#### Proportions

Each preset is the ratio of one track to each other track along one direction. `equal` writes no `widths` or `heights` key.

| Shape | Direction | `2:1` means |
|---|---|---|
| Featured left or right | widths | the big plot's column is twice the strip's |
| Featured top or bottom | heights | the big plot's row is twice the strip's |
| Grid, *c* ≥ 2 | widths | the first column is twice each other column. With *full*, each column's tracks carry that column's weight. |
| Grid, *c* = 1, *n* ≥ 2 | heights | the first row is twice each other row |

- `1:2` is the same with that track half the size.
- With *n* = 1 only `equal` exists.
- **Centre needs equal columns.** The preset promises a symmetric row. Using equal weights keeps this predictable for both odd and even offsets. `center` with a proportion other than `equal` is refused.

#### Catalogue

`layoutChoices(n)` lists, in this order:
- grids with *c* = 1 … min(*n*, 4) columns;
- *c* = *n* (one row) when *n* > 4;
- featured sides when 3 ≤ *n* ≤ 6.

Each entry gives `kind` and `columns` or `side`. The last row and the proportion are separate controls.

The catalogue contains arrangement families. Check the actual variant when listing or applying it. For example, 26 plots in four columns require 28 letters for Left, but Right fits in 26. Keep the family available for its valid variants. Offer no choices for zero or more than 26 cells. Accept integer column counts through *n* from code even when the demo omits the thumbnail. Reject unknown enum values and options belonging to the other kind. Validate before generating tracks.

The ratio label names what it changes, e.g. “First column : other columns” or “Featured row : other row”. A weighted full row uses the same fine tracks as the rows above; last-row plots can therefore have different widths. Featured bottom and Full can have identical equal-weight geometry. Give identical layouts identical guide isolation (§7). With a non-equal ratio they generally differ: Featured bottom weights **rows**, a full-row grid weights **columns**. Use catalogue order as the canonical answer when there is no active user choice. For an open picker, retain the last explicitly chosen family while it still matches the recipe. Otherwise choosing Featured bottom and then 2:1 could immediately switch the ratio control to grid column widths. This is transient UI state only.

### §3 Applying and recognising a choice

Use one pure preset generator, `layoutFor(choice, n)`, for the API, thumbnails and matching. It returns the design, optional widths/heights and optional `free` slot list (§7). `layoutChoices(n)` and the demo share its validation. Thumbnails distinguish shaded occupied areas, outlined fillable vacancies and plain whitespace. They illustrate allocated areas rather than predicting text or guide widths.

`arrangeGroup(recipe, groupId, choice): Recipe` validates the target and choice before making a change. Keep the group ID and every panel and nested group in their existing relative order. Replace only the placement keys (`design`, `nrow`, `ncol`, `byrow`, `widths`, `heights`, `free`) and compact obsolete blanks on a real change. Preserve all other settings and unrelated groups. Keep the recipe ID counter, annotations, page notes, sources, links, edited axes and title positions. Never renumber panels. A misplaced/dropped child in the old design must get an area in the new one.

**Equivalence and no-op.** Compare the structural layout in the target group. Use existing `placeChildren`, `declaredAreas` and `trackSizes` to compare track counts, ordered areas, proportional weights (including recycled and scaled equivalents), occupancy by ID, fillable vacancies and isolated slots. Include gaps created by extra tracks; a visually similar hand-authored picture need not be recognised. A spacer and a declared vacancy with the same drop behaviour may stand for the same blank. Keep existing IDs on a no-op. Never infer equivalence solely from one screen's pixels or from the thumbnail name.

- Three plots in the default one-row layout are already in one row. A repeat pick leaves it flowing. Equivalence need not encode hypothetical future growth when there is no current difference in drop targets.
- With three plots, a flowing `{ncol: 2}` has no trailing drop target. Picking Left creates D in `AB\nCD` and records one edit. A fixed `{nrow: 2, ncol: 2}` already has D; picking Left returns the original recipe object. Right's `#` is never a drop target.
- A repeated pick or an equivalent alias preserves all guide overrides and adds no undo step. `currentChoice` uses the same comparison and returns the complete canonical catalogue choice or undefined for custom layouts (including programmatic column counts outside the gallery). An unrecognised layout remains untouched until the user picks a preset.

**Dragged guides.** Preserve the agreed reset when the owner's slot moves or changes size. Compare old and new **allocated slot rectangles** in target-group coordinates, before guide strips, using the same gap and track arithmetic on both sides. This is a structural edit, so a font, viewport resize or a guide's own margin growth cannot trigger cleanup. Use the same reference container on both sides in the pure function and editor; use recipe gaps or composer defaults. A change of local guide isolation also counts for that slot. A newly placed child previously outside the design counts as moved. If explicit gaps already leave no room for that comparison at the reference size, use the ordered structural areas/weights to detect changed holders; measurement for cleanup must never block repair of an old layout.

- For each affected panel, clear only stored `legend` and `colorbars`. If its enclosing child group moves or resizes, clear these overrides in its subtree, including the child group's saved collected legend. Its independent layout settings survive. Retain the target group's own collected legend (the group itself stayed in place), ancestor legends, page notes and unchanged siblings' guides.
- The pure edit returns a recipe. The editor determines the warning from actual removed overrides (panel/group IDs), using the same edit result. Name the affected owners once. Do not warn for an automatically placed guide. Undo restores positions exactly.

### §4 Editor command

`editor.arrange(choice): CommandResult` uses the existing command path, current selection and pending-render guard. Keep selection. Prepare the complete edit, project it at the current size and configured gaps before recording history, and return a useful refusal if those gaps leave no plotting area. Do not silently shrink an explicit gap. A refused or unchanged pick leaves history, selection, guide overrides and view intact. A successful pick is one undo step with cause `arrange`. Redo, save/reopen and clean export use that same recipe.

| Outcome | Result |
|---|---|
| Applied | “Layout changed.” Mention removed blank positions and any reset guide owners when applicable. |
| Unchanged | `already-arranged`, “The plots are already laid out that way.” |
| No cells | `need-cells`, “There are no plots to lay out here.” |
| Variant exceeds 26 letters | `too-many-cells`, naming the number of slots needed. |
| Invalid combination or size | Existing relevant error code with a reason, e.g. “A centred last row needs equal columns.” |

`editor.layoutTarget()` provides the target group ID, occupied-cell count, existing blank count and current choice. Hosts reuse `layoutChoices` and `layoutFor`; a thumbnail can read the generated letter grid directly without exposing the internal design parser; keep `currentChoice` internal unless a standalone caller needs it as a public read. No preset name or picker state is persisted.

### §5 Equal sizes and Make uniform

Keep the selection, valid-dimension, distinct-panel and missing-source checks. Use plotted panel rectangles and the current dimension tolerance. In Equal sizes, check the requested drawn widths/heights before invoking the existing weight edit. When they already agree, return `already-equal` even for a spanning panel. If a size change is needed, existing `spans-tracks` rules apply. The pure recipe-only sizing API keeps its existing contract.

Make uniform also compares **appearance**. With equal sizes and different appearance, commit matching styles in one step if that makes the result uniform. Matching fonts can change guide measurements or side margins, so check the styled candidate using the existing projection before deciding whether sizing is needed. Return `already-uniform` only when both appearance and sizes already agree. If a necessary sizing change is refused, leave the original styles and sizes intact. A missing source cannot establish that two appearances match; keep the existing warning. Cover equal widths with unequal heights separately from equal sizes in both dimensions.

### §6 Demo page

A visible **Layout** button opens a keyboard-accessible panel, scoped to the group named in the heading. Show arrangement thumbnails, a short-row alignment control only when applicable, and proportions labelled for the actual split. Mark one current choice using the alias rule in §2; show “Custom layout” for unrecognised geometry. Present the compaction of old blank positions before applying a shape. A committed choice updates the existing status line.

Pressing Centre with 2:1 or 1:2 active applies Centre and Equal together, in one undo step. Disable unsupported combinations with a visible explanation. Opening the picker on a custom layout must not edit it. Regenerate choices after selection, remove/refill, undo/redo or reopen; do not apply a stale choice to a newly selected group. When a variant exceeds the letter budget, allow another valid alignment in the same family. Keep focus usable across redraw and return it to Layout when the panel closes.

### §7 Free guide space at the slot that needs it

**Visual decision.** Keep A and B equally wide above a centred C with its own legend. C gives up some of its own plotting width for that legend. At 960 × 640, the existing R benchmark observer measured A/B at 328.3/502.3 px without `free()`, and at 415.3/415.3 px with it (`wrap_plots(p1, p1, free(p_l2), design = "AABB\n#CC#")`, patchwork 1.3.2). C's plotting width fell from 342.1 to 218.9 px. In js-patchwork's compose at the default 700 px width (margins l60/r20, default gap), A/B plotting widths as fractions of the paper are 0.460/0.460 with no legend on C, 0.389/0.531 with a two-entry legend ("one"/"two") on C, and 0.286/0.634 with the long legend title of R's fixture. B is wider by exactly C's reserved strip, which falls inside B's span. These probes establish the defect and R's behaviour in this fixture. Compare properties in the two renderers; fonts and absolute pixel widths differ.

**Representation.** Store one optional field on the group's existing design layout: `free?: number[]`. Entries are zero-based **design slot indices in child order**, the same convention as `movePanel(..., { into, at })`. E.g. `{ design: "AABB\n#CC#", free: [2] }`. The raw `wrap` layout and recipe parser accept the same field. Use it only with an explicit design, validate finite integer indices against the design's declared areas (including vacancies), require unique indices, compare as a set, emit ascending indices and omit the empty field. Reject malformed input at its field path. This single field controls local guide allocation at the boundary between a group and one of its children. It does not claim the other alignment behaviours of R's public API. [R patchwork free](https://patchwork.data-imaginist.com/reference/free.html)

Centre and Full mark the short last row. Featured bottom uses the same local guide policy for its spanning last slot so its equal-weight alias is identical. Reapplying a new preset replaces the target group's slot policy as part of replacing that layout. A swap, Remove, cross-group move or refill leaves the policy with the **position**, whoever occupies it. A removed occupant can leave a temporarily empty isolated slot. No flags travel on a panel, no edit scans other groups to repair flags, and a nested group's own settings stay with it.

**Composer contract.** Reuse `trackStripsOf`, `trailingOf`, `areaRects`, guide placement, axis clearance, capping and crowding warnings. Omit the isolated child's contribution at its **parent** track boundary. Allocate guides it owns from its available cell exactly once; credit already reserved space at its trailing edge before shrinking its plotting rectangle. A nested group does the same within its cell, without promoting its trailing strip to the parent. An ancestor-collected guide still belongs to that ancestor; a dragged guide keeps the existing floating behaviour. Neither gets charged a second time. Apply isolation when gathering trailing demand as well as when placing children, so the same demand cannot leak through a grandparent. Keep positive finite domains and the existing crowding policy for a too-large guide; do not promise that an arbitrarily long legend fits.

The resulting cell and plotting rectangles must reach slots/hit targets, axes/axis collection, automatic margins, panel titles/notes, colour bars, legend placement and export through the normal compose path. Only an isolated child's own contribution changes. Other panels' strips and the relative-track/gap model still apply. Thus C's *slot* is centred by construction in a symmetric grid; its *plotting area* can legitimately be narrower or off-centre. Test the upper peers under equal weights and equivalent axis conditions, keeping their own settings fixed while varying C. Do not assert that unrelated fonts, inset axes or nested designs have identical data domains.

### §8 Compatibility and release

- Keep recipe format version 1 under the existing strict optional-key policy. A recipe written without the new field retains its previous compatibility. A 0.4.0 reader refuses `layout.free`; give the exact path and document the downgrade: remove that key to keep design and weights with legacy guide spacing. Do not promise that unrelated newer recipe fields work in older readers.
- Package target 0.5.0. Publish remains on hold. Document the new command, the unchanged-result code, the guide-reset warning and the limit on picker-generated slots. Check the public TypeScript exports and both package entry points.
- The R benchmark currently declares general `free()` cases unsupported. A success for guide spacing does not change those verdicts. Record the new fixtures separately and compare actual observations before declaring parity. [R layout guide](https://patchwork.data-imaginist.com/articles/guides/layout.html)

## Acceptance gates for the implementation plan

1. **Pure preset generation.** Exercise all allowed counts 1–26, all alignments, ratios and featured sides; assert panel order, non-overlap, valid rectangles, exact letter count, weights and optional isolated slots. Exercise zero, 27, fractional/unknown options, no remainder, missing target, a 26-cell Left overflow with a valid Right alternative, and JS callers passing invalid data. Check actual designs against independent expected examples, including a 5-plot Centre, left/right mirrors, and a many-track Full. A programmatic grid beyond the thumbnail set still works.
2. **Identity, blanks and history.** Test equivalent default/fixed/weighted layouts, fillable vs whitespace, an interior spacer, previously unplaced child, nested and empty groups, a sibling outside the target, and a genuinely custom layout. Repeating a pick keeps the original recipe and history. A real change including guide reset or blank compaction is one undo step. Undo restores the original layout, blank IDs, selection and guide overrides; redo/save/reopen yield the same layout and edits. Preserve the existing history allocator's high-water rule.
3. **Compose and browser geometry on Plotly 2 and 4.** Measure actual A/B plotting widths with C's legend off and on, then its vertical and horizontal bars, compared against raw compose without isolation. In ordinary uncrowded fixtures, assert guides are inside C's cell, outside its data rectangle, and that A/B widths agree within one CSS pixel. Test collected/floating guides, local nested groups, a shared trailing strip, a tiny figure with crowding, and the unflagged baseline. Swap a legend-bearing panel into and out of C, remove it, refill its slot and export; the new occupant always gets that slot's behaviour. Check a selected slot's overlay against its drawn rectangle. Assert a changed layout with an impossible explicit gap is refused without losing the previous drawing or edit history.
4. **Commands and UI.** Test Equal widths independently of heights. Make uniform on equal-size/different-style panels must change appearance; a refused size edit leaves styles intact. Include a style edit that changes guide width. Select Featured bottom at Equal, then 2:1 and verify that the bottom row height changes. On both Plotly versions, use visible controls to change shape, choose a ratio, centre in one step, remove/refill a Left vacancy, then undo, redo, save/reopen and export. Check both the rendered result and status. Cover custom layouts, keyboard operation and changes of target while the picker is open.
5. **R comparison.** Keep the existing 41 declarations and predeclare four new cases: `AB\nCC`, `AABB\n#CC#` with a legend on C, `AC\nBC` at 1:2, and `AABBCC\n#DDEE#` with guides on D and E. Pass `free()` to the corresponding occupied R plots for each isolated slot in JS. Compare panel widths/placement and guide ownership as well as counts. For the centred reproduction include the unfreed negative control so an observer that misses the guide or compares the wrong panels fails. Record any genuine difference as partial.
6. **Existing suites and docs.** Run unit, typecheck, both browser bundles and headed E2E with R on the final source. Keep the existing no-option base fixtures. Document public examples, downgraded rendering, eligible choices and the limits below.

## Known limits

- Where two offset last-row plots cross different strips from the row above, their data areas can have different widths. The picker promises the placement and isolation defined in §7. It does not normalize every panel's data area across unrelated rows.
- The existing default-gap cap counts grid tracks. Extra tracks for a Centre or Full picture can narrow the physical gutter on large or nested designs. Use the smallest integer grid that expresses the chosen picture (including the even-offset shortcut in §2). Seven plots in four columns with a full last row require twelve tracks in this equal-subdivision representation. Test the actual default gutter against raw compose and preserve caller-specified gaps or refuse when they cannot fit. Do not change spacing globally for existing raw designs to make a picker thumbnail match R. Document this case; compare it independently of guide parity.
- No draggable dividers or general implementation of `free()` is needed for this release. The interactive control lives in the standalone editor; easyCris can use the same public recipe and command.
