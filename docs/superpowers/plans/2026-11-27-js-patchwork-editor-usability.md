# Editor usability implementation plan

**Branch:** `feat/editor-usability`, based on `7138017`. **Execution:** native, in task order. **Contract:** [editor usability design](../specs/2026-11-27-editor-usability-design.md). These are implementation tasks; this review changes the two documents only.

Use a failing regression first for each behavior. Keep the core browser-free, the v1 recipe field optional, both supported Plotly bundles, and existing callers of `removePanel`. Do not add dependencies or replace the layout engine. Keep the demo toolbar outside the reusable editor. Each milestone ends with the two requested independent feature reviews, test-first corrections and rerunning the affected gates on the corrected tree. Keep changes local pending the maintainer's release decision.

**Verification commands:** `npx vitest run <unit-file>`; `npx tsup && npx vitest run --config vitest.render.config.ts <browser-file>`. Run browser cases against both `plotly2` (2.35.2) and `plotly4` (4.3.0). For a milestone run `npm run typecheck`, `npm test` and `npm run test:render`. Run the headed editor walkthroughs after interaction changes. At release run `npm run e2e` alone with R available.

**Coverage registry:** when a shared editor feature passes, add its implementation to `test-render/checks/`, register it in `EDITOR_CHECKS` and `e2e/features.ts`, include it in the headless area's IDS, and update the area count in `e2e/99-coverage.e2e.ts` in the same commit. Existing baseline counts are 23 compose, 43 editor, 3 benchmark. The cross-page workflow has its own area and one registration in Task 19. A skipped case or missing evidence cannot count as covered.

## M1 — Feedback

### Task 1. Write the human walkthrough first

- [ ] Put the shared walkthrough in `test-render/checks/workflow.ts` with a small headless wrapper using `useBrowser/openPage` starting on the **reader**. In Task 19 the headed runner will call the same function via `feature(..., 'compose', ...)`. The recorder currently rejects unregistered ids; do not call it for an unregistered red test.
- [ ] Run it once as an ordinary test against the base; verify the specific first failure (missing **Edit this figure**). Mark this single unfinished integration case explicitly skipped until Task 18 provides its final prerequisite. Keep all milestone-level regressions ordinary failing-then-passing tests. Avoid a blanket `it.fails` that can accept a broken selector, setup error or missing download as success.
- [ ] Define the visible actions and assertions exactly as spec §7. Use source titles, real pointer/keyboard input, real downloads and a status locator. Read internal state only for diagnostics/invariants. No forced click, editor method, synthetic relayout or direct recipe mutation performs a walkthrough action.

### Task 2. Return the actual command outcome

- [ ] Extend `src/editor/types.ts`, `commands.ts`, `editor.ts` and editor type exports following spec §1. Keep structured `ok`/`warnings`/refusal assertions. On success, use the existing recipe-equality guard to decide whether to commit; use distinct reason metadata for an actual no-op. Never interpret mere presence of a command's default no-op code as an instruction to skip **every** edit.
- [ ] In `src/recipe/links.ts`, reuse the validated merged members. With one existing link and semantically identical validated members, facts and revisions, return its recipe/id without allocating. Cover repeated, reordered and subset requests for the same existing link; cover changed revisions/facts, invalid input and a request that really merges separate links. Preserve the existing refreshed-member and compatibility behavior.
- [ ] Test applied, repeated, refused, missing selection, unavailable render and layout-limited outcomes. On repetition assert no change event, render request or extra undo entry; undo once must undo the original action. On a redo branch a no-op preserves Redo. Keep current per-command selection counts.

### Task 3. Detect a visual no-op without comparing plot data

- [ ] In `commands.ts` reuse the confirmed projection, panel-to-axis mapping, current style keys, effective source/override resolution and existing size projection. Extract only the comparison needed. Compare the relevant before/after **command-owned** appearance of each target, including secondary target axes and panel-title font. Compare font objects by values. Exclude generated collection effects and fields such as trace colours or title text. A composed layout is an input to Plotly, not its resolved defaults. Test an omitted default against its explicit equivalent. Only treat a missing axis/title as comparable when that property is genuinely inapplicable; an unplaced selected panel or missing source cannot silently qualify as matching. If a default needs a browser read, isolate the narrow read in `plotly-facts.ts` under the project's existing internal-field policy and pin it on both bundles. Avoid private fields when the existing input or a public DOM observation settles the case.
- [ ] Use the existing same-source `collect` fixture for the unchanged case. For a real difference, seed an explicit controlled property as `editorMatchAppearance` already does; two different series types do not establish a styling difference. Include a secondary-axis-only difference, unchanged trace colours, identical title text with differing fonts, and the `parts` filter. No trace-array comparison, extra Plotly render or independent style engine.
- [ ] Compare only the requested dimensions of confirmed plotting rectangles. Use `projectedSizes` for remaining limitations; identical nested track weights that cannot fix the layout must not claim success at evening the widths. Test Make uniform when only style differs, only size differs, both differ, and neither differs. Avoid writing unnecessary weights/style overrides. A meaningful change is one undo step.
- [ ] Copy range validates via the current checks first, including type/category compatibility and `titles-differ`. Two targets can have equal live autoranges but no saved range. Keep the first explicit copy; the second identical saved override can be a no-op. Test incompatible axes with numerically identical bounds.

### Task 4. Report results and preserve the independent title setting

- [ ] Add a polite `role="status"` in `examples/editor/index.html`. Wire each toolbar command, add/remove and actionable editor warnings to it. Show command warnings even when nothing changed. Rebind on each demo open and avoid duplicate listeners or repeated/stale warning text. Give Undo/Redo, Save/Reopen and export an outcome or disabled state when applicable. Overlay-originated removals also report visibly.
- [ ] Keep tests of the structured package result separate from status tests. The existing `command(page, selection, label)` helper selects plots; retain this ability. Click actual buttons and assert the human-readable result without retrieving `window.__lastCommand` as a surrogate for visible feedback. Cover refusal, already matched, applied, partial size result and repeating after reopen.
- [ ] Inspect `collectAxes` / `setAxisCollection`. Pass the current group's `axisTitles` both when turning axes on and off. Test an explicit title setting through both directions in a nested selection, with another group untouched.

## M2 — Arrange is the move tool

### Task 5. Drag from the plot body with one existing drag implementation

- [ ] Refactor `src/editor/overlay.ts` grip handling into shared start/move/finish/cancel, wired from `editor.ts`. Use panel geometry for the source, exclude controls/decorations at the actual event target, and preserve native guide/text gestures. Inspect actual event targets. Pie slices are SVG paths outside `.draglayer` on **both** bundles. A rule limited to `.nsewdrag` / `.draglayer` will miss them. Cover cartesian blank space, a drawn mark, a pie slice and a supported WebGL plot. Verify an empty gap, axis-margin dragger or spacer cannot start a panel-body move. Preserve grip behavior for intentional spacers. Fail closed: a body move starts only from a recognised body surface (cartesian drag layer and trace layers, pie and other supported domain-trace layers). A sankey node drag, a parcoords axis drag or brush, and a parcats drag keep their native behaviour and never swap; test a sankey node drag on both bundles, and that its grip still moves it.
- [ ] An Arrange click selects with existing modifiers. Drag reuses the existing threshold, preview, highlight, `swapNodes` and keyboard path. Check a visible cue and genuine mouse and touch input; use a touch-capable context and browser touch dispatch, not mouse events relabelled as touch. Scope touch-action to intended targets. If Plotly’s pie or other trace handler receives a compatibility mouse event before the swap, arbitrate it at the editor boundary; check that dragging a pie slice does not hide it or select data. Avoid stealing focus/clicks for active text editing, range exploration, guides, text placement or the Remove/Add controls.
- [ ] Keep one initiating pointer and one confirmed render generation. On release recompute the destination at the actual point; swap only if it is still valid. Clear preview, capture and listeners on Escape, outside release, pointer cancellation/lost capture, redraw, mode change or disposal. Suppress only the compatibility click attributable to that finished drag; test the following ordinary click. Include a cross-group swap and a cancelled drag that has briefly crossed a valid target.
- [ ] Real gesture tests compare the **same occurrence and source axis** before/after; input ranges in the recipe stay unchanged. During the drag there is no Plotly redraw. Release creates one swap and one undo step. A drop back on the source does nothing; Explore still zooms. Keep `editor-arrange.test.ts` coverage for unintentional box zoom.

### Task 6. Make grips and legend behavior discoverable

- [ ] Make the grip visible at rest (opacity at least 0.5), with a visible focus ring, accessible name and tooltip explaining select and Alt+Arrow. Keep grip/×/title hit targets distinct. Check a cramped row, not just an isolated card.
- [ ] In `render-copy.ts` set legend click/double-click behavior only on disposable Arrange layout copies, for primary and numbered legends; do not mutate caller legend objects. In `editor.ts` hide the modebar in Arrange and disable tips in both modes, while respecting the host's Explore configuration. Test clicks, double clicks, a 5 px nudge and a larger real drag; compare effective trace visibility **and** pie `hiddenlabels` to the previous state. Verify a group/shape click cannot hide series. Return to Explore and demonstrate hide/show still works, including when the source has disabled item clicks.
- [ ] Audit callers of `clickLegend`, raw legend clicks and mode buttons across `test-render` and `e2e` (including the chained acceptance and guide tests). Switch intentional legend visibility tests to Explore and await the render; keep legend drag and Arrange negative tests in Arrange. Keep default-tip checks meaningful after a real gesture.

### Task 7. Report a rejected move without reviving stale events

- [ ] Add `move-reverted` to the warning codes and reuse `MappedEvent.warnings` for current-view legend/bar drops missing ownership or bounds and fixed subtitle/caption/shared-title moves. Revert once. Preserve combined text edits when appropriate. Keep stale, programmatic and post-destroy Plotly callbacks ignored **before** mapping. Do not call render or emit a warning for every dropped callback.
- [ ] Test a known active body drag interrupted by redraw (one warning, no swap), a superseded callback on a different recipe (zero edits, renders and warnings), and a current fixed-title/caption drag (one visible explanation). Reuse the existing held-render fixture. Do not infer a user's gesture solely from an old `plotly_relayout` event.

### Task 8. Expose Arrange and Explore

- [ ] In the demo replace the toggle with separate labelled buttons and `aria-pressed`. Update shared helpers that identify the old toggle from its text. Click the buttons, verify the mode and available interactions across repeated round trips and reopen. In Explore keep Plotly navigation for the user. Do not expose it over the Arrange grip.

## M3 — Remove from layout

### Task 9. Add keep-slot removal

- [ ] Add optional `{ keepSlot?: boolean }` to `removePanel` in `src/recipe/structure.ts`. Reuse its existing spacer allocation and link cleanup. Test flow, counts/fixed grids, explicit design, nested group, two occurrences of one source, notes and link cleanup, refill and default reflow. On default [a,b,c], removing p3 with keepSlot gives [p2,s5,p4], nextId 6. Assert group slot order and source retention.

### Task 10. Move into a displayed empty slot

- [ ] Add `movePanel(r, panelId, { into, at })` to core exports. If the receiver is an existing spacer, use `swapNodes`. For a synthetic vacancy use its exact `addTarget`; materialize a spacer there with the existing capacity/allocation rules and swap the original node into it. This avoids removing/recreating the panel or dropping its links. Never publish intermediate state. An empty nested flow group admits slot 0; do not admit arbitrary overflowing indexes.
- [ ] Test same group, different groups, destination inside a nested composition and moving out to an ancestor group's vacancy. A four-area fixed design with [p2,p3] becomes [spacer,p3,spacer,p2] on move to slot 3. A two-member axis link remains intact; title, notes and id follow the node. Refuse missing ids, occupied destinations, unsafe/negative/out-of-capacity indices and non-panel sources using existing error conventions. Input recipe and nextId survive a refusal.

### Task 11. Remove by ×, keyboard or toolbar; drop into the hole

- [ ] Wire `removeSelected` as one undoable editor command operating on a snapshot of valid selection. The per-panel × and focused-grip Delete/Backspace operate on the named panel only. Keep ordinary deletion inside editable text; avoid page navigation, accidental form submission and duplicate click/remove. Restore focus to the empty target after the confirmed render. No remove control on spacers. A control names the panel before retagging.
- [ ] Extend existing pointer and Alt+Arrow target resolution for `SlotMeta.addTarget`. Keep actual node ids distinct from vacancy addresses. Resolve target at commit time, including an empty nested group whose slot id can be a composition id. Validate mouse and keyboard moves, refilling after moving, undo/redo and source occurrence identity.
- [ ] Test deleting the last panel (visible Add and empty export), multiselection removal then **one** Undo, and three separate removes then **three** Undos. Verify surviving plots hold the same layout slots; use fixtures with identical guide requirements for any exact pixel-size assertion.

### Task 12. Wire demo Remove and Add on every open

- [ ] Toolbar Remove uses the selection; Add fills the clicked group/slot using the shared demo source-selection rule. Show “Removed B.” after removal and an addition message **after** adding. If the host supplies no sources, keep the slot and explain. Check both actions after Save/Reopen. The existing showVacancyFixture installs its own Add handler. Run that fixture with a single test-owned handler or on a separate minimal host; two handlers must never fill one click twice. The production demo should use the sources belonging to its current open document.

## M4 — Movable panel titles

### Task 13. Add the optional recipe position

- [ ] Extend `src/recipe/types.ts`, `edits.ts`, `parse.ts` and recipe/core exports with `titlePosition` and `setPanelTitlePosition`. Accept finite x and y, reject missing fields/extra keys with paths and reject unknown panels. Clearing removes the field. Old recipes serialize as before. Update `replaceSource` to preserve this panel-level edit alongside the current title/titleFont. Test set, clear, source replacement and a hidden title restored later.

### Task 14. Place the title in the common compose path

- [ ] Feed positioned titles by panel id from `composeRecipe` into the existing internal placement path in `src/compose.ts`. Convert panel-local anchor via `PanelMeta.rect`, clamp anchor to `cell`; retain native title fonts and anchor direction. Keep title room unchanged. Test .5,1, a point outside the cell, inset panel/guide strip, swaps and different output sizes. A hidden title draws nothing; changing its text/source keeps its position. No font measurement, text-to-note conversion or live DOM dependency in core.
- [ ] Compare deterministic layout output for **unmoved** titles against the base, including existing title and R fixtures. A benchmark timing report is not a serialized layout baseline.

### Task 15. Save a title drag as one edit

- [ ] Use the existing annotation owner in `src/editor/map-events.ts` and the same coordinate convention as Task 14. Handle x-only/y-only and text+position events, unchanged or zero-area results and clipping at the cell edge. A drag can update only its owner; layout-generated shared axis titles remain fixed. Undo once returns original position; Redo restores it.
- [ ] Browser test with real input moves “Treatment response” a known distance and checks its drawn anchor, swaps the plot and checks the same relative position, then saves/reopens and exports. Test **Undo before Reopen**; a reopened document starts a new history. Keep separate tests for fixed subtitle and caption and rename their walkthrough description.

## M5 — Export and entry point

### Task 16. Give the editor one publication-export path

- [ ] Remove native `toImage` and `sendChartToCloud` from the editor’s built-in Explore buttons; Arrange already hides its modebar. Preserve existing removals, zoom/pan and consumer-owned toolbar configuration; do not introduce a Share opt-in. Test Explore on both bundles, default Share on Plotly 4, mode round trips and the absence of the native camera. Leave bare `compose()/Plotly.newPlot` behavior up to that host.

### Task 17. Download the canonical PNG and SVG with feedback

- [ ] Reuse the demonstrated data-URL download from `editor.exportImage` in one demo handler. Avoid publishing a DOM downloader. Wire explicit Export PNG/SVG plus accessible success/failure status and catch rejections without disturbing the session.
- [ ] Click the actual controls and read downloaded bytes. Test PNG signature and both IHDR dimensions at the demo’s default scale (960 × 640 for its fixed-size fixture); separately ask the API for scale 2 and expect 1920 × 1280. For SVG inspect actual elements, moved annotations and absent chrome. After Explore point selection compare selected and clean PNG pixels (including an unselected marker) and SVG; the exported image must preserve intentional recipe visibility without transient selection fading. Keep no-mutation checks and empty/failure cases. Do not assert a browser saved the file until the download completes.

### Task 18. Open the same example in the editor

- [ ] Move reader figure creation into `examples/shared/example-figure.js`. Build the raw tree and source map from one set of instances, e.g. `makeExample(api, { legend }) -> { tree, sources }`. Use it for `compose` and `toRecipe`. Keep the ordinary example identical; on the acceptance variant explicitly enable Counts' single-trace legend in the reader **and** editor. Pass the whitelisted variant and Plotly bundle in the “Edit this figure” link. Do not serialize data in a URL or use test globals to transfer it.
- [ ] Check nesting, visible series, colours, bracket, titles and legend in the corresponding presentations. The demo editor's size can differ; compare content and relative arrangement. Protect the shared input objects from mutation, preserve all existing demo presets, and verify the ordinary link as well as the legend variant on each bundle.

## M6 — Release gate and documentation

### Task 19. Make the walkthrough ordinary required coverage

- [ ] Remove the development skip. The shared walkthrough starts in the reader with the visible Counts legend variant. Use `openPage` for the headless case and `feature` for the headed one. If needed, extend the existing compose-entry harness with one optional demo variant; wait for the reader to finish its initial draw before the real link click. Keep coverage tied to the current run and record only after all assertions and downloads succeed. Add a single workflow-area entry and update coverage counts.
- [ ] Run §7 on Plotly 2 and 4. Locate plots by titles or their visible accessible controls, never by a tag presumed to stay attached to a source. Assert moved positions from rendered geometry and downloaded SVG, not from the same compose helper that placed them. Demonstrate the oracle catches a disabled swap and a discarded title/guide move. Check undo/redo, persisted results, no unwanted zoom, clean export and user feedback. Separate Arrange and Explore behaviors. No test-only action, force click, fixed sleep or expected failure in this gate.

### Task 20. Document and verify the finished tree

- [ ] Update README and editor API comments with modes, ownership of native vs host controls, returned results, keep-slot vs compact removal, title **anchor** clamping, export, and the edit link. Retain core vs host distinction. Verify documented exports on the built package’s core and editor entry points.
- [ ] Run typecheck, units, both browser suites and the full headed suite with R on the final source tree. Check R parity remains 21 match, 0 partial and 20 unsupported. Record the commit, actual counts/skips, walkthrough artifacts and any platform limitation. Review the whole branch after the milestone reviews. Do not merge, push or publish as part of this plan review.
