# Releasing js-patchwork 0.3.0

## What to tell users

The editor opens in Arrange mode. Hosts upgrading from v0.2 can pass `mode: 'explore'` to keep drag-to-zoom. Users can still explore a composed figure in ordinary Plotly. The core and editor use the same conservative checks before collecting axes. If a legend interaction could change just one panel's automatic range, its labels stay independent. Explicit axis links remain available.

Distinct colour scales encoded as JSON text retain their colours when guides are collected. Two equivalent scales written differently may keep separate bars. This is intentional for a figure that may be interpreted by colour.

The [comparison with R patchwork](benchmarks/v0.2-r-vs-js-patchwork.md) covers 41 declared cases. Twenty match, one differs in its shared y title, and twenty are unsupported. In the long-label fixture, each row keeps a title when the left margin is too small. Giving the same 960 × 640 figure a 260 px left margin makes one title span both rows. The required margin depends on the labels and font. The [open-issues record](benchmarks/v0.3-open-issues.md) describes the remaining limits.

For a later parity milestone, six unsupported cases exercise fixed-aspect layouts, six exercise independent panel alignment (`free()`), five cover insets, two cover physical units, and one inserts an R grid object. Fixed aspect ratios are a useful first target for maps and figures that compare distances. Keep all six cases in the benchmark and check their drawn aspect ratios before changing their declarations.

## Release sequence

1. Review the final diff and benchmark report. Commit the approved changes, merge to main, and run the checks on that exact revision if its tree differs from the verified tree. Use a clean checkout with Node, the pinned dependencies, Chromium and the benchmark R packages. Run `npm ci`, `npm run typecheck`, `npm test`, `npm run test:render` and the headed `npm run e2e` in sequence. Set `E2E_HEADLESS=0` and supply `RSCRIPT` if Rscript is outside PATH. Check both Plotly verdict tables before accepting the report.
2. Before making the repository public, review the tracked files and Git history that will become visible. The current plan uses a portable upstream link. Earlier commits still contain the local Windows account name. If that historical disclosure is acceptable, retain the history. If it must be removed, resolve that before changing visibility. [GitHub guidance on rewriting published history](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository)
3. From the approved revision, run `npm pack --json`. Record the Git SHA and the reported tarball integrity. Inspect its file list and install the actual tarball in an empty consumer project. Verify both `js-patchwork` and `js-patchwork/editor` with ESM, CommonJS and TypeScript NodeNext. Check the public README images once the repository is accessible.
4. On approval to publish, verify the target registry and that the package name and version are available to the maintainer. Tag the tested commit `v0.3.0`. Publish the same tested file with `npm publish ./js-patchwork-0.3.0.tgz --access public`. Compare the registry's `npm view js-patchwork@0.3.0 dist.integrity` with the pack result and install by version in a fresh consumer. An occupied name or version needs a maintainer decision. [npm publish](https://docs.npmjs.com/cli/v11/commands/npm-publish/)
