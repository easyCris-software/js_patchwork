import { describe, expect, it } from 'vitest'
import { afterRender, useBrowser, withEditor } from './serve'

useBrowser()

describe.each(['plotly2', 'plotly4'])('M6 fixes with %s', bundle => {
  it('M6 fix: commands run after undoing an edit that allocated an id', () => withEditor(bundle, async page => {
    await afterRender(page, () => page.evaluate(() => __editor.apply((r: any) => __api.addNote(r, 'p3', { text: 'Note', x: 0.5, y: 0.5 }).recipe, 'note')))
    await afterRender(page, () => page.evaluate(() => __editor.undo()))
    const result = await page.evaluate(() => {
      __editor.select(['p2', 'p4'])
      return { same: __editor.recipe === __editor.recipe, copy: __editor.copyRange('x') }
    })
    expect(result.same).toBe(true)
    expect(result.copy).toMatchObject({ ok: true })
  }))
})
