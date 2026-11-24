import type { Recipe } from './types'

export type IdPrefix = 'p' | 's' | 'g' | 'n' | 'l'
const ID = /^[psgnl]([1-9]\d*)$/

/** The number of a recipe id (`p12` → 12), or undefined when it is not one. */
export function idNumber(id: string): number | undefined {
  const match = typeof id === 'string' ? ID.exec(id) : null
  if (!match) return undefined
  const n = Number(match[1])
  return Number.isSafeInteger(n) ? n : undefined
}

/** The next id with `prefix`, and the recipe with its counter advanced. */
export function allocateId(recipe: Recipe, prefix: IdPrefix): { id: string; recipe: Recipe } {
  return { id: `${prefix}${recipe.nextId}`, recipe: { ...recipe, nextId: recipe.nextId + 1 } }
}

/** A canonical source-axis id: `x`, `y`, or a letter and an integer ≥ 2 without leading zeros. Never `x1`. */
export function isAxisId(id: string): boolean {
  return typeof id === 'string' && /^[xy](?:[2-9]|[1-9]\d+)?$/.test(id)
}
