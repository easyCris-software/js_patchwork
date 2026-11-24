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
