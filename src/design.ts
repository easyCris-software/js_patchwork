import { ComposeError } from './errors'
import type { Area } from './types'

/** A grid area spanning rows t..b and columns l..r (1-based, inclusive). */
export function area(t: number, l: number, b: number = t, r: number = l): Area {
  const values = { t, l, b, r }
  validateArea(values)
  return values
}

export function validateArea(values: Area): void {
  for (const name of ['t', 'l', 'b', 'r'] as const) {
    const value = values?.[name]
    if (!Number.isSafeInteger(value) || value < 1) {
      throw new ComposeError('invalid-area', `Area ${name} must be a positive integer, got ${value}.`)
    }
  }
  const { t, l, b, r } = values
  if (t > b) throw new ComposeError('invalid-area', `Area top ${t} is below its bottom ${b}.`)
  if (l > r) throw new ComposeError('invalid-area', `Area left ${l} is right of its right ${r}.`)
}

/**
 * Areas from a patchwork design string, in label sort order. Each character
 * is a cell, `#` is empty, and every label must fill a rectangle.
 */
export function parseDesign(design: string): Area[] {
  const lines = design.split('\n').map(line => line.trim())
  if (lines[0] === '') lines.shift()
  if (lines[lines.length - 1] === '') lines.pop()
  const rows = lines.map(line => [...line])
  const width = rows[0]?.length ?? 0
  if (rows.some(cells => cells.length !== width)) {
    throw new ComposeError('design-ragged', 'Every row of a design string must have the same length.')
  }
  const labels = [...new Set(rows.flat())].filter(label => label !== '#').sort((a, b) => a.localeCompare(b, 'en'))
  return labels.map(label => {
    let t = Infinity, l = Infinity, b = 0, r = 0
    rows.forEach((cells, i) => cells.forEach((cell, j) => {
      if (cell !== label) return
      t = Math.min(t, i + 1); b = Math.max(b, i + 1)
      l = Math.min(l, j + 1); r = Math.max(r, j + 1)
    }))
    for (let i = t; i <= b; i++) {
      for (let j = l; j <= r; j++) {
        if (rows[i - 1]?.[j - 1] !== label) {
          throw new ComposeError('design-not-rectangular', `Design area "${label}" must be rectangular.`)
        }
      }
    }
    return { t, l, b, r }
  })
}
