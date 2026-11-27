// Editor usability, Task 13: a panel title's stored position. `titlePosition` is the title's left-bottom anchor,
// relative to that occurrence's plotting rectangle, x rightwards and y upwards (spec §4).
import { describe, expect, it } from 'vitest'
import * as api from '../../src/index'
import { createRecipe } from '../../src/recipe/create'
import { setPanelTitle, setPanelTitlePosition } from '../../src/recipe/edits'
import { parseRecipe } from '../../src/recipe/parse'
import { replaceSource } from '../../src/recipe/structure'
import { findPanel } from '../../src/recipe/tree'
import type { Recipe } from '../../src/recipe/types'
import { deepFreeze } from '../helpers'

const two = () => deepFreeze(createRecipe(['a', 'b'], { design: 'AB\nC#' }))
/** The recipe with child 0 (`p2`) patched, for the parser. */
const withFirst = (r: Recipe, patch: Record<string, unknown>) => ({ ...r, root: { ...r.root, children: [{ ...r.root.children[0]!, ...patch }, ...r.root.children.slice(1)] } })

describe('a panel title position in the recipe', () => {
  it('parses a finite x and y and rejects anything else with its path', () => {
    const r = two()
    const good = withFirst(r, { titlePosition: { x: 0.5, y: 1.02 } })
    expect(parseRecipe(JSON.parse(JSON.stringify(good)))).toEqual(good)
    const bad = (titlePosition: unknown, path: string) =>
      expect(() => parseRecipe(withFirst(r, { titlePosition }))).toThrow(expect.objectContaining({ code: 'bad-value', path }))
    bad({ x: Number.NaN, y: 0 }, 'root.children[0].titlePosition.x')
    bad({ x: 0, y: Infinity }, 'root.children[0].titlePosition.y')
    bad({ x: 0 }, 'root.children[0].titlePosition.y')
    bad({ y: 0 }, 'root.children[0].titlePosition.x')
    bad({ x: '0', y: 0 }, 'root.children[0].titlePosition.x')
    bad({ x: 0, y: 0, xanchor: 'left' }, 'root.children[0].titlePosition.xanchor')
    bad([0, 0], 'root.children[0].titlePosition')
    bad(null, 'root.children[0].titlePosition')
  })

  it('setPanelTitlePosition stores a copy and clears to the recipe it started from', () => {
    const r = two()
    const at = { x: 0.25, y: 0.9 }
    const set = setPanelTitlePosition(r, 'p2', at)
    expect(findPanel(set, 'p2').titlePosition).toEqual({ x: 0.25, y: 0.9 })
    expect(findPanel(set, 'p2').titlePosition).not.toBe(at)
    expect(findPanel(set, 'p3')).toEqual(findPanel(r, 'p3'))
    expect(setPanelTitlePosition(set, 'p2', undefined)).toStrictEqual(r)
    expect(JSON.stringify(setPanelTitlePosition(set, 'p2', undefined))).toBe(JSON.stringify(r))
  })

  it('refuses an unknown panel, a spacer or a composition, and a bad position', () => {
    const r = two()
    expect(() => setPanelTitlePosition(r, 'p9', { x: 0, y: 0 })).toThrow(expect.objectContaining({ code: 'unknown-id' }))
    expect(() => setPanelTitlePosition(r, 'g1', { x: 0, y: 0 })).toThrow(expect.objectContaining({ code: 'unknown-id' }))
    expect(() => setPanelTitlePosition(r, 'p2', { x: 0, y: Number.NaN })).toThrow(expect.objectContaining({ code: 'bad-value', path: 'titlePosition.y' }))
    expect(() => setPanelTitlePosition(r, 'p2', { x: 0, y: 0, extra: 1 } as never)).toThrow(expect.objectContaining({ code: 'bad-value', path: 'titlePosition.extra' }))
  })

  it('an old recipe without a title position reads and writes exactly as before', () => {
    const old = JSON.stringify(two())
    expect(JSON.stringify(parseRecipe(JSON.parse(old)))).toBe(old)
    expect(old).not.toContain('titlePosition')
  })

  it('survives a source replacement, beside the title text and font', () => {
    let r: Recipe = setPanelTitlePosition(two(), 'p2', { x: 0.1, y: 0.95 })
    r = setPanelTitle(r, 'p2', 'Moved')
    const replaced = replaceSource(r, 'p2', 'b')
    expect(findPanel(replaced, 'p2')).toEqual({ kind: 'panel', id: 'p2', source: 'b', title: 'Moved', titlePosition: { x: 0.1, y: 0.95 } })
  })

  it('stays while the title is hidden and is there when it is shown again', () => {
    let r: Recipe = setPanelTitlePosition(two(), 'p2', { x: 0.6, y: 1.05 })
    r = setPanelTitle(r, 'p2', null)
    expect(findPanel(r, 'p2').titlePosition).toEqual({ x: 0.6, y: 1.05 })
    r = setPanelTitle(r, 'p2', undefined)
    expect(findPanel(r, 'p2')).toEqual({ kind: 'panel', id: 'p2', source: 'a', titlePosition: { x: 0.6, y: 1.05 } })
  })

  it('is part of the public API', () => {
    expect(api.setPanelTitlePosition).toBeTypeOf('function')
    expect(api.setPanelTitlePosition).toBe(setPanelTitlePosition)
  })
})
