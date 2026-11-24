import { describe, expect, it } from 'vitest'
import { composeRecipe } from '../src/index'
import { exerciseIndexedRelayout, useBrowser, withEditor } from './serve'

useBrowser()

describe.each(['plotly2', 'plotly4'])('the editor shell with %s', bundle => {
  it('renders the recipe; editor.figure deep-equals composeRecipe in Node at the element size', () =>
    withEditor(bundle, async page => {
      const { figure, recipe, sources, size } = await page.evaluate(() => ({ figure: __editor.figure, recipe: __editor.recipe, sources: __sources, size: [960, 640] }))
      expect(figure).toEqual(JSON.parse(JSON.stringify(composeRecipe(recipe, sources, { width: size[0], height: size[1] }))))
    }))

  // Undo/redo events and late completions after a document change are the shared checks editor-undo-redo and
  // editor-selection-isolation (test-render/checks/document.ts).

  it('owns the axis range during real Plotly edits', () =>
    withEditor(bundle, async page => {
      const result = await exerciseIndexedRelayout(page, { initial: [0, 10], next: [2, 7] })
      expect(result.originalSourceRange).toEqual([0, 10]); expect(result.previousCanonicalRange).toEqual([0, 10])
      expect(result.previousRecipeRange).toBeUndefined(); expect(result.savedRange).toEqual([2, 7])
      expect(result.liveRange).toEqual([2, 7]); expect(result.afterUndo).toEqual([0, 10])
    }, { recipe: 'ranged' }))

  it('destroy purges the plot and removes overlays and listeners', () =>
    withEditor(bundle, async page => {
      const result = await page.evaluate(() => {
        const element = document.getElementById('editor')!
        const before = element.children.length
        __editor.destroy()
        let code = ''
        try { __editor.apply((r: any) => r) } catch (e) { code = `${(e as Error).name}:${(e as { code?: string }).code}` }
        return { before, after: element.children.length, code }
      })
      expect(result.before).toBe(2); expect(result.after).toBe(0)
      expect(result.code).toBe('EditorError:destroyed')
    }))
})
