// Arrange mode (2026-11-25, the maintainer's choice after agent B's review): the editor opens arranging, so a drag
// across a plot never zooms it; Explore mode brings zoom and pan back. The plain composition example starts with
// dragging off. Both bundles.
import { describe, expect, it } from 'vitest'
import { cardBox } from './checks/helpers'
import { afterRender, openPage, useBrowser, withEditor } from './serve'

useBrowser()

type Page = import('playwright-core').Page
/** Every axis range Plotly drew, by axis key. */
const ranges = (page: Page) => page.evaluate(() => {
  const fl = (document.querySelector('.jsp-plot') as any)._fullLayout
  return Object.fromEntries(Object.keys(fl).filter(k => /^[xy]axis\d*$/.test(k)).map(k => [k, [...fl[k].range]]))
})
/** A real mouse drag across a panel's plotting area, from and to fractions of its card. */
async function dragAcross(page: Page, panel: string) {
  const c = await cardBox(page, panel)
  await page.mouse.move(c.x + c.width * 0.25, c.y + c.height * 0.3); await page.mouse.down()
  await page.mouse.move(c.x + c.width * 0.65, c.y + c.height * 0.7, { steps: 8 }); await page.mouse.up()
  await page.waitForTimeout(400)
}
const buttons = (page: Page) => page.evaluate(() => Array.from(document.querySelectorAll('.jsp-plot .modebar-btn')).map(b => b.getAttribute('data-title')))

describe.each(['plotly2', 'plotly4'])('arranging and exploring with %s', bundle => {
  it('opens arranging: a drag across a plot leaves its axes and the recipe alone', () => withEditor(bundle, async page => {
    expect(await page.evaluate(() => (window as any).__editor.mode)).toBe('arrange')
    const before = await ranges(page)
    await dragAcross(page, 'p2')
    expect(await ranges(page), 'no zoom').toEqual(before)
    expect(await page.evaluate(() => (window as any).__editor.canUndo), 'no edit').toBe(false)
    expect(await buttons(page)).not.toContain('Zoom')
    expect(await buttons(page)).not.toContain('Pan')
  }))

  it('explores on request: zoom comes back, is saved, and arranging locks it again', () => withEditor(bundle, async page => {
    const documentState = () => page.evaluate(() => { const ed = (window as any).__editor; return JSON.stringify([ed.recipe, ed.figure, ed.canUndo]) })
    const opened = await documentState()
    await afterRender(page, () => page.evaluate(() => (window as any).__editor.setMode('explore')))
    expect(await page.evaluate(() => (window as any).__editor.mode)).toBe('explore')
    expect(await documentState(), 'a mode is neither an edit nor an undo step, and leaves the figure alone').toBe(opened)
    expect(await buttons(page)).toContain('Zoom')
    const before = await ranges(page)
    await afterRender(page, () => dragAcross(page, 'p2'))
    expect(await ranges(page), 'zoomed').not.toEqual(before)
    expect(await page.evaluate(() => (window as any).__api.findPanel((window as any).__editor.recipe, 'p2').axes?.x?.range), 'saved').toBeDefined()
    await afterRender(page, () => page.evaluate(() => (window as any).__editor.setMode('arrange')))
    const zoomed = await ranges(page)
    await dragAcross(page, 'p2')
    expect(await ranges(page), 'locked again, keeping the saved zoom').toEqual(zoomed)
  }))
})

describe.each(['plotly2', 'plotly4'])('the plain composition example with %s', bundle => {
  it('starts with dragging and wheel zoom off', () =>
    openPage(`examples/browser/index.html?plotly=${bundle}`, () => (window as any).__composeReady || (window as any).__composeError, async page => {
      const state = await page.evaluate(() => { const gd = document.getElementById('chart') as any; return { dragmode: gd._fullLayout.dragmode, scrollZoom: gd._context.scrollZoom } })
      expect(state).toEqual({ dragmode: false, scrollZoom: false })
    }))
})
