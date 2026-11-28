# Releasing js-patchwork 0.5.1

0.5.0 was prepared but never published. 0.5.1 is 0.5.0 plus one packaging fix, and it is the first js-patchwork release on npm. The [0.5.0 note](release-0.5.0.md) describes everything in it. Hosts that ran an earlier build from source also need the [0.3.0](release-0.3.0.md) and [0.4.0](release-0.4.0.md) notes.

## What to tell users

- Everything in the [0.5.0 note](release-0.5.0.md): the Layout picker and layout presets, isolated slots, deselecting with Escape, and the recipe compatibility of `layout.free`.
- **Package metadata.** `js-patchwork/package.json` can now be imported or required, for tools that read the installed version. Every other file in the package is the same as the 0.5.0 build.

## Release sequence

Follow the [0.3.0 release sequence](release-0.3.0.md#release-sequence), using 0.5.1 wherever it says 0.3.0:

- tag `v0.5.1`;
- publish `./js-patchwork-0.5.1.tgz`;
- compare the result with `npm view js-patchwork@0.5.1 dist.integrity`.

The full checks (type check, unit tests, render tests and the headed end-to-end run with R) passed on a clean checkout of the 0.5.0 build. 0.5.1 changes only `package.json`, so it was checked with the type check, the unit tests and an install of the packed file, whose other files match the 0.5.0 build byte for byte.
