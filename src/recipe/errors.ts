export type RecipeErrorCode =
  | 'bad-format'
  | 'unknown-version'
  | 'duplicate-id'
  | 'bad-node'
  | 'bad-value'
  | 'unknown-id'
  | 'slot-occupied'
  | 'grid-full'
  | 'spans-tracks'
  | 'incompatible-axes'
  /** A layout choice for a group with no plots or groups to arrange (layout picker §1). */
  | 'need-cells'
  /** A layout choice that needs more than 26 slots, or a group of more than 26 cells (layout picker §1). */
  | 'too-many-cells'

/** Thrown for an invalid recipe or operation; `path` names the offending field, e.g. `root.children[0].axes.y.range`. */
export class RecipeError extends Error {
  readonly code: RecipeErrorCode
  readonly path: string

  constructor(code: RecipeErrorCode, message: string, path = '') {
    super(path ? `${path}: ${message}` : message)
    this.name = 'RecipeError'
    this.code = code
    this.path = path
  }
}
