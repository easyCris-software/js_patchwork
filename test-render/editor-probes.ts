import type { Page } from 'playwright-core'

/** Only the browser test adapter reads Plotly's resolved colours and saved listeners. */
export async function installEditorProbes(page: Page) {
  await page.addInitScript(() => {
    const plot = () => document.querySelector('.jsp-plot') as any
    window.__armNextRender = () => {
      const handlers = plot()._ev.listeners('plotly_relayout')
      const gate = (window as any).__holdNextRender()
      return { ...gate, oldRelayout: (event: Record<string, unknown>) => handlers.forEach((handler: (e: unknown) => void) => handler(event)) }
    }
    window.__currentViewSnapshot = () => {
      const figure = window.__editor.figure, gd = plot()
      const owner = figure.layout.meta.compose.panels.find((p: any) => Object.values(p.axisMap).includes('x'))
      const first = window.__api.allPanels(window.__editor.recipe)[0]
      return {
        sourceKeys: window.__api.allPanels(window.__editor.recipe).map((p: any) => p.source),
        canonicalNames: figure.data.map((t: any) => t.name),
        liveNames: gd.data.map((t: any) => t.name),
        xOwnerSource: owner ? window.__api.findPanel(window.__editor.recipe, owner.id).source : '',
        liveTitle: gd._fullLayout.xaxis?.title?.text ?? '',
        savedAxisTitle: first?.axes?.x?.title,
        canUndo: window.__editor.canUndo,
      }
    }
    window.__renderedTraceColorsByUid = () => Object.fromEntries(plot()._fullData.map((t: any) => [t.uid, t.marker?.color ?? t.line?.color]))
  })
}
