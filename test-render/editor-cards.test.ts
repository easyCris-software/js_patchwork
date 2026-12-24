import { describe, expect, it } from 'vitest'
import { EDITOR_CHECKS } from './checks'
import { afterRender, useBrowser, withEditor } from './serve'

useBrowser()

const IDS = ['editor-select', 'editor-swap-drag', 'editor-swap-keyboard', 'editor-add-action', 'editor-add-remove-replace', 'editor-cards-follow-resize', 'editor-zoom-inside-plot',
  'editor-body-drag-swap', 'editor-body-click-selects', 'editor-body-drag-cancels', 'editor-body-drag-spares', 'editor-body-drag-pie',
  'editor-body-drag-nested', 'editor-body-drag-native', 'editor-grip-visible',
  'editor-drag-interrupted', 'editor-stale-callback-ignored', 'editor-grip-clear-legends', 'editor-grip-clear-bars',
  'editor-body-drag-unpainted', 'editor-body-drag-cleanup', 'editor-body-drag-sunburst',
  'editor-remove-keeps-slot', 'editor-remove-by-key', 'editor-remove-selected', 'editor-remove-last', 'editor-remove-while-drawing', 'editor-drop-on-vacancy',
  'editor-demo-remove-add', 'editor-demo-add-no-sources']

describe.each(['plotly2', 'plotly4'])('editor cards with %s', bundle => {
  for (const id of IDS) it(id, () => withEditor(bundle, EDITOR_CHECKS[id]!.run, EDITOR_CHECKS[id]!.opts))

  it('keeps both Arrange controls usable when a moved legend covers their usual corner', () => withEditor(bundle, async page => {
    await afterRender(page, () => page.evaluate(() =>
      __editor.setRecipe(__api.setLegendPosition(__api.createRecipe(['c']), 'p2', { x: 0.5, y: 0.5, xanchor: 'left', yanchor: 'top' }))))
    const grip = page.locator('.jsp-handle')
    const corner = await grip.boundingBox()
    const position = await grip.evaluate(el => {
      const box = el.getBoundingClientRect(), page = document.querySelector('.jsp-plot')!.getBoundingClientRect()
      return { x: (box.right - page.left) / page.width, y: (page.bottom - box.top) / page.height, xanchor: 'right', yanchor: 'top' }
    })
    await afterRender(page, () => page.evaluate(at =>
      __editor.apply((r: any) => __api.setLegendPosition(r, 'p2', at), 'legend'), position))
    const legend = (await page.locator('.infolayer .legend .bg').boundingBox())!
    const overlaps = (b: typeof legend) => b.x < legend.x + legend.width && b.x + b.width > legend.x && b.y < legend.y + legend.height && b.y + b.height > legend.y
    expect(overlaps(corner!), 'the legend occupies the old grip position').toBe(true)
    for (const control of [grip, page.locator('.jsp-remove')]) {
      expect(overlaps((await control.boundingBox())!)).toBe(false)
      await control.click({ trial: true })
    }
    await afterRender(page, () => page.evaluate(() => __editor.undo()))
    expect(await grip.boundingBox()).toEqual(corner)
  }))
})
