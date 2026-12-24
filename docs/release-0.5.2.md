# Releasing js-patchwork 0.5.2

## What changes in the editor

- Drag a plot near the edge of a scrolling workspace and hold it there to reach more panels. Release on a visible panel or empty slot to move the plot. A header, dialog or clipped area blocks the drop, even if it appears during the drag.
- Cancelling a touch drag on a laptop with a touch screen leaves the page usable. A second finger no longer starts a competing Plotly drag.
- If a legend or colour bar covers the usual top-right corner, the handle and remove button move together to a clear corner when one is available. The guide keeps its saved position.

This patch requires no changes to saved recipes or the editor API. Keyboard moves still reach panels outside the viewport.

## Release checks

Follow the [release sequence](release-0.3.0.md#release-sequence) for version 0.5.2. Check visible drops and edge scrolling on both Plotly bundles, including the headed walkthroughs. Verify both entry points from the packed archive. After publication, compare the integrity of `js-patchwork@0.5.2` on npm with the tested tarball.
