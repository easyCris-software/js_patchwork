// Arrange mode (2026-11-25, the maintainer's choice after agent B's review): the editor opens arranging, so a drag
// across a plot never zooms it; Explore mode brings zoom and pan back. The plain composition example starts with
// dragging off. Both bundles.
import { describe, expect, it } from 'vitest'
import { cardBox, modebar } from './checks/helpers'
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
    for (const hidden of ['Zoom', 'Pan', 'Box Select', 'Lasso Select']) expect(await buttons(page)).not.toContain(hidden)
    expect(await page.evaluate(() => (document.querySelector('.jsp-plot') as any)._context.scrollZoom), 'no wheel zoom').toBe(false)
  }))

  it('arranging after a box select selects nothing: a drag across a plot leaves its points alone', () => withEditor(bundle, async page => {
    await modebar(page, 'Box Select') // switches to explore first
    await afterRender(page, () => page.evaluate(() => (window as any).__editor.setMode('arrange')))
    await dragAcross(page, 'p2')
    const state = await page.evaluate(() => {
      const gd = document.querySelector('.jsp-plot') as any
      return { dragmode: gd._fullLayout.dragmode, selected: gd.data.filter((t: any) => t.selectedpoints !== undefined).length }
    })
    expect(state).toEqual({ dragmode: 'zoom', selected: 0 })
  }))

  it("arranging shows no Plotly modebar and no tips; exploring brings the modebar back (editor usability, Task 6)", () => withEditor(bundle, async page => {
    const tips = () => page.evaluate(() => (document.querySelector('.jsp-plot') as any)._context.showTips)
    expect(await page.locator('.jsp-plot .modebar').count(), 'no modebar while arranging').toBe(0)
    expect(await tips()).toBe(false)
    await afterRender(page, () => page.evaluate(() => (window as any).__editor.setMode('explore')))
    expect(await buttons(page)).toContain('Zoom')
    expect(await tips()).toBe(false)
  }))

  it("the demo's Arrange and Explore buttons show which mode is on, across round trips and Reopen (editor usability, Task 8)", () => withEditor(bundle, async page => {
    const arrange = page.getByRole('button', { name: 'Arrange', exact: true }), explore = page.getByRole('button', { name: 'Explore', exact: true })
    const state = async () => ({
      mode: await page.evaluate(() => (window as any).__editor.mode),
      arrange: await arrange.getAttribute('aria-pressed'), explore: await explore.getAttribute('aria-pressed'),
      modebar: await page.locator('.jsp-plot .modebar').count(),
    })
    expect(await state()).toEqual({ mode: 'arrange', arrange: 'true', explore: 'false', modebar: 0 })
    for (let round = 0; round < 2; round++) {
      await afterRender(page, () => explore.click())
      expect({ ...(await state()), modebar: undefined }).toEqual({ mode: 'explore', arrange: 'false', explore: 'true', modebar: undefined })
      expect(await buttons(page), "Explore keeps Plotly's navigation").toContain('Zoom')
      expect(await page.getByRole('status').textContent()).toBe('Explore: drag to zoom and pan; zooms are saved.')
      await afterRender(page, () => arrange.click())
      expect(await state()).toEqual({ mode: 'arrange', arrange: 'true', explore: 'false', modebar: 0 })
      expect(await page.getByRole('status').textContent()).toBe('Arrange: drag a plot to move it.')
    }
    await afterRender(page, () => explore.click())
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await afterRender(page, () => page.getByRole('button', { name: 'Reopen', exact: true }).click())
    expect(await state(), 'a reopened editor arranges').toEqual({ mode: 'arrange', arrange: 'true', explore: 'false', modebar: 0 })
  }))

  it('opens exploring when asked, and refuses a mode it does not know', () => withEditor(bundle, async page => {
    const result = await page.evaluate(async () => {
      const w = window as any
      const open = (mode: unknown): any => {
        const host = document.createElement('div')
        host.style.cssText = 'width:600px;height:400px'
        document.body.append(host)
        try { return { host, editor: w.__createEditor(host, { plotly: w.Plotly, recipe: w.__api.createRecipe(['a']), sources: w.__sources, mode }) } } catch (e) { return { host, error: `${(e as Error).name}: ${(e as Error).message}` } }
      }
      const exploring = open('explore')
      await new Promise<void>(done => { const off = exploring.editor.on('render', () => { off(); done() }) })
      const fixed = exploring.host.querySelector('.jsp-plot')._fullLayout.xaxis.fixedrange
      const typo = open('Explore')
      const outcome = { mode: exploring.editor.mode, fixed, typo: typo.error ?? 'opened', leftover: typo.host.childElementCount }
      exploring.editor.destroy(); exploring.host.remove(); typo.editor?.destroy(); typo.host.remove()
      return outcome
    })
    expect(result).toEqual({ mode: 'explore', fixed: false, typo: 'TypeError: unknown editor mode "Explore": expected arrange or explore', leftover: 0 })
  }))

  it("Explore offers no Plotly camera or cloud Share, keeps navigation and the host's own toolbar settings (editor usability, Task 16)", () => withEditor(bundle, async page => {
    const camera = /download plot/i, share = /share|cloud|chart studio/i
    // Bare Plotly is the host's business: Plotly 4 shows its Share button by default, Plotly 2 does not.
    const bare = await page.evaluate(async () => {
      const host = document.createElement('div'); host.style.cssText = 'width:400px;height:300px'; document.body.append(host)
      const w = window as any
      await w.Plotly.newPlot(host, [{ type: 'scatter', x: [1, 2], y: [1, 2] }], {})
      const titles = Array.from(host.querySelectorAll('.modebar-btn')).map(b => b.getAttribute('data-title') ?? '')
      w.Plotly.purge(host); host.remove()
      return titles
    })
    expect(bare.some(t => camera.test(t)), 'bare Plotly has its camera').toBe(true)
    expect(bare.some(t => share.test(t)), 'bare Plotly Share').toBe(bundle === 'plotly4')

    for (let round = 0; round < 2; round++) {
      await afterRender(page, () => page.evaluate(() => (window as any).__editor.setMode('explore')))
      const titles = (await buttons(page)).map(t => t ?? '')
      expect(titles, `round ${round}`).toEqual(expect.arrayContaining(['Zoom', 'Pan']))
      expect(titles.filter(t => camera.test(t) || share.test(t)), `round ${round}: no camera or Share`).toEqual([])
      await afterRender(page, () => page.evaluate(() => (window as any).__editor.setMode('arrange')))
    }

    // A host's own removals and settings stay, and asking for Plotly's Share brings no Share back.
    const hosted = await page.evaluate(async () => {
      const w = window as any, host = document.createElement('div'); host.style.cssText = 'width:600px;height:400px'; document.body.append(host)
      const editor = w.__createEditor(host, { plotly: w.Plotly, recipe: w.__api.createRecipe(['a']), sources: w.__sources, mode: 'explore',
        plotlyConfig: { modeBarButtonsToRemove: ['zoomIn2d'], displaylogo: false, showSendToCloud: true } })
      await new Promise<void>(done => { const off = editor.on('render', () => { off(); done() }) })
      const gd = host.querySelector('.jsp-plot') as any
      const out = { titles: Array.from(host.querySelectorAll('.modebar-btn')).map(b => b.getAttribute('data-title') ?? ''), displaylogo: gd._context.displaylogo, logo: host.querySelectorAll('.modebar-btn--logo').length }
      editor.destroy(); host.remove()
      return out
    })
    expect(hosted.titles).toEqual(expect.arrayContaining(['Zoom', 'Pan']))
    expect(hosted.titles, "the host's removal").not.toContain('Zoom in')
    expect(hosted.titles.filter(t => camera.test(t) || share.test(t)), 'no camera or Share for a host either').toEqual([])
    expect({ displaylogo: hosted.displaylogo, logo: hosted.logo }, "the host's own setting").toEqual({ displaylogo: false, logo: 0 })

    // A host's own button list, and Plotly 2's cloud "Edit chart" link, bring neither back either (M5 gate).
    const cloud = bundle === 'plotly4' ? 'sendChartToCloud' : 'sendDataToCloud'
    const listed = await page.evaluate(async cloud => {
      const w = window as any, host = document.createElement('div'); host.style.cssText = 'width:600px;height:400px'; document.body.append(host)
      const editor = w.__createEditor(host, { plotly: w.Plotly, recipe: w.__api.createRecipe(['a']), sources: w.__sources, mode: 'explore',
        plotlyConfig: { modeBarButtons: [['toImage', 'zoom2d', 'pan2d'], [cloud]], showLink: true, linkText: 'Edit chart', showSendToCloud: true } })
      await new Promise<void>(done => { const off = editor.on('render', () => { off(); done() }) })
      const out = { titles: Array.from(host.querySelectorAll('.modebar-btn')).map(b => b.getAttribute('data-title') ?? ''), link: host.querySelector('.js-plot-link-container')?.textContent ?? '' }
      editor.destroy(); host.remove()
      return out
    }, cloud)
    // Plotly's logo link is neither an export nor a cloud control, and this host leaves displaylogo on.
    expect(listed.titles.filter(t => !t.startsWith('Produced with Plotly')), "the host's list, less the native export").toEqual(['Zoom', 'Pan'])
    expect(listed.link, 'no cloud link').not.toMatch(/edit chart/i)

    // Nor does asking Plotly to add them to its own groups (final review).
    const added = await page.evaluate(async cloud => {
      const w = window as any, host = document.createElement('div'); host.style.cssText = 'width:600px;height:400px'; document.body.append(host)
      const editor = w.__createEditor(host, { plotly: w.Plotly, recipe: w.__api.createRecipe(['a']), sources: w.__sources, mode: 'explore',
        plotlyConfig: { modeBarButtonsToAdd: ['toImage', cloud] } })
      await new Promise<void>(done => { const off = editor.on('render', () => { off(); done() }) })
      const titles = Array.from(host.querySelectorAll('.modebar-btn')).map(b => b.getAttribute('data-title') ?? '')
      editor.destroy(); host.remove()
      return titles
    }, cloud)
    expect(added).toContain('Zoom')
    expect(added.filter(t => camera.test(t) || share.test(t)), 'no camera or Share added back').toEqual([])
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
    const zoomed = await ranges(page)
    expect(zoomed, 'zoomed').not.toEqual(before)
    expect(await page.evaluate(() => (window as any).__api.findPanel((window as any).__editor.recipe, 'p2').axes?.x?.range), 'saved').toBeDefined()
    await afterRender(page, () => page.evaluate(() => (window as any).__editor.setMode('arrange')))
    expect(await ranges(page), 'arranging keeps the saved zoom').toEqual(zoomed)
    await dragAcross(page, 'p2')
    expect(await ranges(page), 'locked again').toEqual(zoomed)
  }))
})

describe.each(['plotly2', 'plotly4'])('the plain composition example with %s', bundle => {
  it('starts with dragging and wheel zoom off', () =>
    openPage(`examples/browser/index.html?plotly=${bundle}`, () => (window as any).__composeReady || (window as any).__composeError, async page => {
      const state = await page.evaluate(() => { const gd = document.getElementById('chart') as any; return { dragmode: gd._fullLayout.dragmode, scrollZoom: gd._context.scrollZoom } })
      expect(state).toEqual({ dragmode: false, scrollZoom: false })
    }))
})
