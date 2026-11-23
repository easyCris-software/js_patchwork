import { ComposeError } from './errors'

const isPositiveInteger = (value: number) => Number.isSafeInteger(value) && value > 0

/**
 * Grid dimensions for `n` children, following `ggplot2::wrap_dims`: the
 * default is `grDevices::n2mfrow(n)` transposed, so 3 plots sit in one row.
 */
export function wrapDims(n: number, nrow?: number, ncol?: number): { nrow: number; ncol: number } {
  if (!isPositiveInteger(n)) {
    throw new ComposeError('grid-too-small', `Nothing to place: ${n} is not a positive number of children.`)
  }
  for (const [name, value] of [['nrow', nrow], ['ncol', ncol]] as const) {
    if (value !== undefined && !isPositiveInteger(value)) {
      throw new ComposeError('invalid-size', `${name} must be a positive integer, got ${value}.`)
    }
  }
  if (nrow === undefined && ncol === undefined) {
    const root = Math.ceil(Math.sqrt(n))
    const [a, b] =
      n <= 3 ? [n, 1]
        : n <= 6 ? [Math.floor((n + 1) / 2), 2]
          : n <= 12 ? [Math.floor((n + 2) / 3), 3]
            : [root, Math.ceil(n / root)]
    return { nrow: b, ncol: a }
  }
  const rows = nrow ?? Math.ceil(n / (ncol as number))
  const cols = ncol ?? Math.ceil(n / rows)
  if (rows * cols < n) {
    throw new ComposeError(
      'grid-too-small',
      `Need ${n} cells, but nrow ${rows} and ncol ${cols} only provide ${rows * cols}.`,
    )
  }
  return { nrow: rows, ncol: cols }
}
