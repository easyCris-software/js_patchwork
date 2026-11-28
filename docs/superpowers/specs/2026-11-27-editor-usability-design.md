# Editor usability: design

**Date:** 2026-11-27. **Status:** for the maintainer's review. **Base:** main at 7138017.
**Sources:** the maintainer’s hand test and the editor interaction review against both supported Plotly bundles.

## Intent

The editor is meant to let a person combine plots and arrange them by hand. In a hand test it felt broken, although every end-to-end check passed:
- a plot could not be dragged;
- a dragged title jumped back;
- a nudged legend hid its data;
- there was no way to remove a plot;
- buttons that had nothing to do gave no sign of life.

Existing checks cover real downloads and drags from the grip. They do not prove that the same operations are discoverable from a plot body or that command results appear on screen.

This work makes the editor do what a person expects, using only visible controls. It also proves this with a check that uses the editor the way a person does.

## Goals

1. **Feedback.** Every command says what happened on screen, including "already done" and "can't".
2. **Moving plots.** In Arrange, dragging a plot by its body moves it. Legends, colour bars, notes and plot titles drag to new places and stay there.
3. **Removing plots.** Removing a plot leaves an empty slot, and another plot can be dropped into it.
4. **Export.** There is one export path, with one meaning.
5. **Entry point.** A person viewing the example can open that same figure in the editor.

## Non-goals

- Resizing panels by dragging.
- Insets.
- `guideArea()`.
- Movable subtitles, captions, figure titles and tags.
- Changing how compose lays out a figure without these edits.

## Anti-goals

- A drag in Arrange must never zoom, pan or select data points. A click can select a panel.
- A press on a legend in Arrange must never hide data.
- A command that changes nothing must never add an undo step.
- No editor control may upload a figure anywhere.

## Decisions

### §1 Feedback

Keep the existing command methods and refusal codes. A successful `CommandResult` retains `ok` and `warnings` and adds `changed` and `message`. An unchanged success also has a reason code. A refusal retains `ok: false`, `code` and `reason`. `changed` means a recipe edit was committed. Drawing the same picture after a deliberate range pin can still be a meaningful edit.

| Command | Applied | Unchanged code and message |
|---|---|---|
| Match appearance | Appearance matched to A. | `already-matched` — Appearance already matches. |
| Equal sizes | Sizes evened. | `already-equal` — Sizes are already equal. |
| Make uniform | Plots made uniform. | `already-uniform` — Plots are already uniform. |
| Copy x range | x range copied from A. | `already-ranged` — The x range is already saved on the targets. |
| Link / Unlink x | x axes linked. / x axes unlinked. | `already-linked` / `not-linked` |
| Collect axes | Axes collected. / Axes no longer collected. / Axes no longer collected. Axis titles collected. (axes off, titles still shared; maintainer review) | `already-collected` |
| Reset guides | Legends and colour bars reset. | `nothing-to-reset` |
| Remove from layout | Removed A. / Removed 2 plots. | With no selection, explain “Select a plot to remove.” |

The unchanged codes are exactly `already-matched`, `already-equal`, `already-uniform`, `already-ranged`, `already-linked`, `not-linked`, `already-collected`, `nothing-to-reset` and `layout-limited` (exported as `NoChangeCode`).

Use the current tag or panel id and the relevant axis letter. For operations requiring two plots, explain that the first selection supplies the reference. When nesting leaves dimensions unequal, report which dimensions still differ and why, including on a repeat. Use `layout-limited` for a successful unchanged size/uniform command with that limitation. Never display “already uniform” alongside a contrary warning.

- Validate the command and its inputs first, including current render, selected panels, ranges and link compatibility. Retain existing warnings. Compare the appearance keys the command copies (including panel-title font for text, relevant secondary target axes, nested font values and effective defaults). Exclude titles’ text, series colours and collection-generated styling. Compare sizes using selected panels’ plotting rectangles in the confirmed figure, in the requested dimensions, to 1e−9 in paper units. Do not compare entire figures or walk trace data to detect a no-op. When equality cannot be established, use the normal validated edit and report only what can be established.
- Make uniform performs only the necessary style/size edits as one undo step. Identical operations emit no change event, create no history entry and preserve Redo. Copy range retains its existing saved-range contract: equal live autoranges alone do not prove a saved target override. An identical validated link (including fresh facts and revisions) retains its id and the id counter. Re-linking validates all members even if their ids already match.
- The demo reports command results, actionable warnings, removal, addition and export outcomes in one visible polite `role="status"`. Report the result once, including warnings, without accumulating stale messages across actions. Bind listeners on each editor open. Status and overlay select/remove controls work after Reopen. The Collect toggle passes the group's existing `axisTitles` on **both** transitions. Keep the structured API contract and visible UI assertions as separate tests.

### §2 Arrange is the move tool

In Arrange (default), a primary press on a panel body can select or move that panel. Use the occupied panel under the pointer and the existing card rectangles. Body surfaces include cartesian plots, pies and other supported domain traces, and unpainted space inside their plotting rectangle. A `.draglayer` selector alone excludes real bodies. Decorations and controls take priority: legend entries, colour bars, titles, editable text, notes, Add, Remove and grips keep their own gestures. Add-text mode owns its next click. A translucent overlay that covers legends or intercepts Explore would break existing editing. Body detection fails closed: only cartesian plots, pies and the other supported domain traces start a body move. Sankey, parcoords and parcats keep their own node, axis and brush interactions in both modes, as the README promises; their grip still moves them.

- A click selects; Shift, Ctrl or Meta toggles. Beyond the existing movement threshold, reuse the grip preview, destination highlight and swap. On release, resolve the actual target from the release coordinates. Same panel, outside, cancellation or Escape produce no edit. Accept only the initiating pointer; clean up on lost capture, mode change, rerender and destroy. Suppress just the click belonging to a completed drag. A later click or keyboard activation must still work. Touch scrolling outside the gesture area and Explore interactions remain available.
- Grips stay visible and keyboard reachable. The label explains selection and Alt+Arrow movement. A body swap never commits a range edit. Hide Plotly’s modebar in Arrange; turn off tips in both modes. In Explore preserve host-configured navigation, and the source's original legend behavior.
- In Arrange a legend click, double-click or tiny nudge cannot hide data, including pie slices and grouped traces. A real legend drag still persists. Apply this to each drawn legend in the disposable rendering configuration. Check the actual result on both bundles before introducing custom handlers.
- If a recognized user move cannot be saved, emit one `move-reverted` warning and show the reason. Fixed captions/subtitles and shared axis titles stay in place. A card drag cancelled by a render can be identified directly. Ignore late Plotly callbacks from an old generation or destroyed editor; an unidentifiable event cannot safely be attributed to a user. Never let a stale callback edit the current recipe, start a render loop or announce a spurious failure.
- The demo has visible Arrange and Explore controls with `aria-pressed`. Its initial instruction is “Drag a plot to move it. Drag legends, panel titles and notes to place them.”

### §3 Remove from layout

- `removePanel(r, id, { keepSlot: true })` replaces the occurrence in its immediate parent with a fresh spacer and removes its notes and link memberships. Keep the existing default for callers omitting the option. Source entries and other occurrences of the same source survive.
- `removeSelected()` removes the selected panels in one undo step. A panel’s × or Delete/Backspace on its grip removes only that panel. Text editing and other inputs keep those keys. Give the × a name such as “Remove panel A from the layout”. When its focused control disappears, return focus to the newly empty slot. Take feedback labels before retagging.
- A panel can swap with an occupied panel or spacer using `swapNodes`. For a displayed vacancy use its `addTarget.into/at`, including slot zero of an empty nested flowing composition. `movePanel(r, id, { into, at })` preserves the moved occurrence, overrides, notes and links; it leaves a spacer behind. Validate source, destination and capacity before allocating. No invisible arbitrary padding in flowing groups. Existing fixed groups may pad to a valid slot using the same rules as `addPanel`. Both pointer and Alt+Arrow can target a displayed vacancy. Never pass a synthetic target to `swapNodes`.
- Keep the slot, not a promise of identical plotting pixels after deleting the only legend in a track. Existing tag ordering, track sizing and axis-collection rules still apply. An all-spacer document has no panels to export. Its visible Add buttons and Undo still work. Retag using the existing traversal; a tag is a display label, not an occurrence id. The host continues to choose the source on `add`. The demo picks the first unplaced source, then the first available one, and reports what it added (or that no source is available).

### §4 Movable panel titles

`RecipePanel.titlePosition?: { x: number; y: number }` is the left-bottom **anchor**, relative to that occurrence’s plotting rectangle, x rightwards and y upwards. `setPanelTitlePosition(r, panel, value | undefined)` sets or clears it. Strict v1 parsing accepts only finite x and y. Hide/restore of title text and source replacement keep the stored panel-level position. Without an override, keep the current corner annotation and title-room calculation exactly.

Reuse the existing internal per-panel placement map pattern and note coordinate conversion. Convert to paper using the plotted rectangle, clamp the **anchor** to the cell, then store panel-local coordinates from the displayed anchor. On composing at a new size, clamp the displayed anchor again without rewriting the recipe. Long text may extend beyond an anchor at the edge; this contract does not require font measurement. For one-coordinate events use the other coordinate already on the displayed title, and avoid division by zero. Text and position arriving together are one edit. A title follows the occurrence through a swap, resize, save, reopen and export. Axis-title collection, captions, figure titles and tags retain their existing layout ownership.

### §5 Export

The editor offers one clean publication export using `editor.exportImage`. Omit the native Plotly camera and built-in cloud Share control, including in Explore. Never enable Share through a local-export option. The editor already returns a data URL for host apps with a custom save dialog. Keep browser downloading in the demo: SVG and PNG at scale 1 use a shared small handler around the existing data-URL download link. No public download helper, new fetch permission or Blob lifecycle is needed for these two buttons. Catch rejection, report failures in the status line, and report “Add a plot to export.” when there are no panels. Do not report that a file was saved to disk merely because a download was requested.

### §6 Edit this figure

Share the example sources and builder tree between the plain page and the editor preset. `toRecipe` resolves sources by object identity: build the tree using the exact entries in the supplied map before drawing a disposable copy. Preserve the Plotly bundle, nested layout, titles, colours and significance bracket. Preserve the viewer’s existing default example. For the guide acceptance case provide a small query variant on that same example that explicitly enables the **Counts** legend in both viewer and editor (`showlegend: true` on its layout and trace). The link preserves this variant. This is a demo fixture, not a package option or a general figure-transfer protocol. Reader and editor may have different container sizes.

### §7 The release gate

Start in the plain example with the Counts legend visible. Click **Edit this figure**. Identify plots by their visible titles: tags change as plots move. Swap Growth and Decline by their bodies, remove Growth, then move Counts into the vacated slot. Check that the old Counts slot is empty and Decline is still present. Move the Counts title and legend, Undo the last move, Redo, Save, Reopen and download the SVG. Check the regular link without the legend variant separately.

On both bundles, use real pointer/keyboard input and visible controls for the actions. Inspect recipe/ranges read-only for invariants; assert visible order, feedback and downloaded SVG geometry independently. Compare a range to its own panel and source axis during a gesture. After a move to a differently sized slot compare explicit ranges to their saved values; legitimate autorange padding and output-axis renumbering may change. Verify no new recipe zoom overrides. Compare guide and title anchors to a deliberate screen displacement and to parsed SVG positions at the same size within a documented pixel tolerance. Undo/Redo must prove a visible change **before** reopening. Reopen starts fresh history. Also check that a 5 px legend nudge leaves data visible and that moving a legend or title never swaps its panel.

Implementation choices and task-by-task checks are in the [implementation plan](../plans/2026-11-27-js-patchwork-editor-usability.md).
