# Releasing js-patchwork 0.4.0

> Superseded: 0.4.0 was not published. Release [0.5.0](release-0.5.0.md) instead; the notes below still describe the changes up to 0.4.0.

0.3.0 was prepared but never published. 0.4.0 is 0.3.0 plus the editor usability work, so publish 0.4.0 instead. The [0.3.0 note](release-0.3.0.md) still describes everything up to 0.3.0, and users upgrading from v0.2 need both notes.

## What to tell users

- **Commands say what they did.** Every editor command returns whether it changed anything, and why not when it did not (`already-matched`, `layout-limited`, …). A command pressed while the plot is still drawing is refused with `not-ready`.
- **Moving and removing plots.** In Arrange, drag a plot by its body to move it. The × on a plot, Delete on its focused grip, or `editor.removeSelected()` removes it and leaves a blank in its place. Drag another plot into the blank, or fill it with **Add a plot here**.
- **Panel titles move.** A dragged panel title stays where it is dropped, within its plot's area, through swaps, Undo, saving and export.
- **Export.** The editor removes Plotly's camera and Share buttons, even when the host's own `plotlyConfig` adds them back. Export through `editor.exportImage()`.
- **Recipe compatibility.** A recipe with a dragged panel title stores `titlePosition` on that panel. Every earlier `parseRecipe` is strict and refuses the unknown key, for example `root.children[0].titlePosition`. That includes v0.2 and the unpublished 0.3.0 build that hosts may run from source. Such a recipe opens only in 0.4.0 or later. A recipe without a moved title still opens in the 0.3.0 build. A host that must hand a recipe to an older reader clears the position first with `setPanelTitlePosition(recipe, id, undefined)`.
- **Missing plots.** Match appearance and Make uniform cannot check a plot whose source is missing. They save the style and return a `missing-source` warning that names the plot.
- **API refusals.** `movePanel` refuses a slot past a design's areas or a fixed grid's cells, even when a spacer sits there, because the layout does not draw it.

The [comparison with R patchwork](benchmarks/v0.2-r-vs-js-patchwork.md) is unchanged: on both supported Plotly versions, 21 cases match and 20 are unsupported.

## Release sequence

Follow the [0.3.0 release sequence](release-0.3.0.md#release-sequence), including its review of the Git history before the repository goes public. Use 0.4.0 wherever that sequence says 0.3.0:

- tag `v0.4.0`;
- publish `./js-patchwork-0.4.0.tgz`;
- compare the result with `npm view js-patchwork@0.4.0 dist.integrity`.
