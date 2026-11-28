# Releasing js-patchwork 0.5.0

> Superseded: 0.5.0 was not published. Release [0.5.1](release-0.5.1.md) instead; the notes below still describe everything in it.

0.3.0 and 0.4.0 were prepared but never published, so 0.5.0 is the first js-patchwork release on npm. The [0.3.0 note](release-0.3.0.md) and the [0.4.0 note](release-0.4.0.md) still describe everything up to 0.4.0; hosts that ran an earlier build from source need all three.

## What to tell users

- **Layout picker.** The editor demo's **Layout** button opens a panel of shapes for the group holding the selection, or the whole figure when nothing is selected. Grids are offered by number of columns, with the short last row placed left, centred, right or full width. For 3 to 6 plots there is also one featured plot on a side, at equal, 2:1 or 1:2 widths or heights. The picker draws a shape at the current size before keeping it, so a shape that cannot fit is refused and nothing changes.
- **Layout presets in the library.** `layoutChoices(n)` lists the shapes the picker offers for `n` plots, and `layoutFor(choice, n)` returns a shape's layout. `arrangeGroup(recipe, groupId, choice)` applies one to a group: its plots keep their ids, order and edits. In the editor, `arrange(choice)` lays out the group holding the selection, and `layoutTarget(prefer?)` says which group that is and which shape describes it now.
- **Isolated slots.** A group's `layout.free` lists the slots whose legends and colour bars stay inside their own cell, so a short last row's legend never takes room from the plots above it.
- **New results.** `already-arranged` reports a shape that changes nothing. Make uniform returns `appearance-unchecked` when the sizes already match but a plot whose source is missing could not be checked. When a new shape moves the slot of a dragged legend, that legend returns to its place, named in a `guides-reset` warning.
- **Deselecting plots.** Escape anywhere on the page clears the selection. An Escape that cancels a drag, ends add-text mode or closes the Layout panel does not, and neither does one typed in a text field. A click on a plot now leaves keyboard focus on its handle, so Enter toggles it, Delete removes it and Alt+Arrow moves it. The handle's tooltip says so.
- **Recipe compatibility.** A recipe whose group isolates slots stores `layout.free`. 0.4.0 refuses that key at its path (`root.layout.free`); remove it to open the recipe there, keeping the design and weights with the older shared guide spacing.

The [comparison with R patchwork](benchmarks/v0.2-r-vs-js-patchwork.md) keeps its 41 cases unchanged: on both supported Plotly versions, 21 match and 20 are unsupported. Four Layout picker cases are recorded beside them, against R's `free()`: two match, and two match except for one named difference each, given in the report.

## Release sequence

Follow the [0.3.0 release sequence](release-0.3.0.md#release-sequence), using 0.5.0 wherever it says 0.3.0:

- tag `v0.5.0`;
- publish `./js-patchwork-0.5.0.tgz`;
- compare the result with `npm view js-patchwork@0.5.0 dist.integrity`.

The maintainer chose to make the repository public with its history as it is, so the local account name in two early commits stays visible.
