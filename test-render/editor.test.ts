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

  it('records an edit, undoes and redoes it, and emits change events', () =>
    withEditor(bundle, async page => {
      const result = await page.evaluate(async () => {
        const causes: string[] = []
        __editor.on('change', (e: { cause: string }) => causes.push(e.cause))
        const title = () => __api.findPanel(__editor.recipe, 'p2').title
        __editor.apply((r: any) => __api.setPanelTitle(r, 'p2', 'Edited'), 'title')
        const afterApply = [title(), __editor.canUndo, __editor.canRedo]
        __editor.undo()
        const afterUndo = [title(), __editor.canUndo, __editor.canRedo]
        __editor.redo()
        const afterRedo = [title(), __editor.canUndo, __editor.canRedo]
        let thrown = ''
        try { __editor.apply(() => { throw new Error('boom') }) } catch (e) { thrown = (e as Error).message }
        return { causes, afterApply, afterUndo, afterRedo, thrown, stillRedoable: __editor.canUndo }
      })
      expect(result.afterApply).toEqual(['Edited', true, false])
      expect(result.afterUndo).toEqual([undefined, false, true])
      expect(result.afterRedo).toEqual(['Edited', true, false])
      expect(result.causes).toEqual(['title', 'undo', 'redo'])
      expect(result.thrown).toBe('boom'); expect(result.stillRedoable).toBe(true)
    }))

  it('ignores an old completion and a late event after document replacement', () =>
    withEditor(bundle, async page => {
      const actual = await page.evaluate(async () => {
        const { started, release, oldRelayout } = __armNextRender()
        __editor.apply((r: any) => __api.setPanelTitle(r, 'p2', 'Old'))
        await started
        const confirmed = __nextConfirmedRenderFor('c')
        __editor.setRecipe(__api.createRecipe(['c']))
        release(); await confirmed
        oldRelayout({ 'xaxis.title.text': 'Stale edit' })
        return __currentViewSnapshot()
      })
      expect(actual.sourceKeys).toEqual(['c'])
      expect(actual.canonicalNames).toEqual(['L1', 'L2']); expect(actual.liveNames).toEqual(['L1', 'L2'])
      expect(actual.xOwnerSource).toBe('c'); expect(actual.liveTitle).not.toBe('Stale edit')
      expect(actual.savedAxisTitle).toBeUndefined(); expect(actual.canUndo).toBe(false)
    }, { delay: true }))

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
