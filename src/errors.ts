export type ComposeErrorCode =
  | 'grid-too-small'
  | 'design-ragged'
  | 'design-not-rectangular'
  | 'invalid-area'
  | 'invalid-size'
  | 'unsupported-subplot'
  | 'mode-conflict'
  | 'panel-grid'
  | 'unsupported-feature'
  | 'duplicate-panel-id'
  | 'invalid-panel-order'

/** Thrown when a composition cannot be built faithfully. */
export class ComposeError extends Error {
  readonly code: ComposeErrorCode
  readonly panels: string[]

  constructor(code: ComposeErrorCode, message: string, panels: string[] = []) {
    super(message)
    this.name = 'ComposeError'
    this.code = code
    this.panels = panels
  }
}
