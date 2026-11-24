import type { Recipe } from '../recipe/types'

interface Entry { recipe: Recipe; cause: string; key?: string; at: number }

/** Range edits on the same axes within this many milliseconds merge into one undo step. */
export const COALESCE_MS = 1000

/**
 * Undo and redo over whole recipes. The id counter is a high-water mark:
 * every recipe handed out carries `nextId = max(its own, the highest seen)`,
 * so an undone id is never allocated again, before or after saving.
 */
export class History {
  private entries: Entry[]
  private index = 0
  private highWater: number

  constructor(initial: Recipe, private readonly limit = 100) {
    this.entries = [{ recipe: initial, cause: 'open', at: 0 }]
    this.highWater = initial.nextId
  }

  /**
   * Raises the current entry's `nextId` to the high-water mark once, in place, so `current` is one stable
   * object until the next edit, undo or redo (the editor compares the rendered recipe by identity).
   */
  private settle(): void {
    const entry = this.entries[this.index]!
    if (entry.recipe.nextId < this.highWater) this.entries[this.index] = { ...entry, recipe: { ...entry.recipe, nextId: this.highWater } }
  }

  get current(): Recipe { return this.entries[this.index]!.recipe }
  get canUndo(): boolean { return this.index > 0 }
  get canRedo(): boolean { return this.index < this.entries.length - 1 }

  /** Records an edit; one with the same `coalesceKey` within a second replaces the previous step. */
  push(recipe: Recipe, cause: string, opts: { coalesceKey?: string; now?: number } = {}): Recipe {
    const at = opts.now ?? Date.now()
    this.highWater = Math.max(this.highWater, recipe.nextId)
    this.entries.length = this.index + 1
    const top = this.entries[this.index]!
    if (opts.coalesceKey !== undefined && this.index > 0 && top.key === opts.coalesceKey && at - top.at <= COALESCE_MS) {
      this.entries[this.index] = { recipe, cause, key: opts.coalesceKey, at }
    } else {
      this.entries.push({ recipe, cause, key: opts.coalesceKey, at })
      this.index++
      const excess = this.entries.length - 1 - this.limit
      if (excess > 0) { this.entries.splice(0, excess); this.index -= excess }
    }
    this.settle()
    return this.current
  }

  undo(): Recipe | undefined {
    if (!this.canUndo) return undefined
    this.index--
    this.forgetCoalescing()
    this.settle()
    return this.current
  }

  redo(): Recipe | undefined {
    if (!this.canRedo) return undefined
    this.index++
    this.forgetCoalescing()
    this.settle()
    return this.current
  }

  /** Starts a new document: an independent history with its own counter. */
  reset(recipe: Recipe): void {
    this.entries = [{ recipe, cause: 'open', at: 0 }]
    this.index = 0
    this.highWater = recipe.nextId
  }

  /** After undo or redo, the next edit never merges into the step now on top. */
  private forgetCoalescing() {
    const top = this.entries[this.index]!
    if (top.key !== undefined) this.entries[this.index] = { ...top, key: undefined }
  }
}
