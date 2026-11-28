// The drawn geometry of a composed figure, shared by the legend and free-guide browser tests (moved unchanged from
// test-render/legends.test.ts in the layout picker's Task 6).
import type { Page } from 'playwright-core'
import type { ComposeResult } from '../src/index'

export type Box = { x0: number; x1: number; y0: number; y1: number }
export type Measured = {
  panels: Array<{ id: string; plot: Box; cell: Box; xLabelsBottom: number }>
  legends: Array<{ id: string; box: Box; entries: string[] }>
  fills: Box[]
  marginR: number
}

/** Draws a composed figure (at 960 x 640 by default) and measures, in px (y down), each panel, each legend and each colour bar's fill. */
export async function measure(page: Page, figure: ComposeResult, size = { width: 960, height: 640 }): Promise<Measured> {
  return page.evaluate(async ([f, at]) => {
    const gd = document.getElementById('chart') as any
    gd.style.width = `${at.width}px`; gd.style.height = `${at.height}px`
    await (window as any).Plotly.newPlot(gd, f.data, { ...f.layout, width: at.width, height: at.height })
    const fl = gd._fullLayout, size = fl._size, svg = gd.querySelector('.main-svg').getBoundingClientRect()
    const box = (el: Element) => { const r = el.getBoundingClientRect(); return { x0: r.left - svg.left, x1: r.right - svg.left, y0: r.top - svg.top, y1: r.bottom - svg.top } }
    const px = (c: Box) => ({ x0: size.l + c.x0 * size.w, x1: size.l + c.x1 * size.w, y0: size.t + (1 - c.y1) * size.h, y1: size.t + (1 - c.y0) * size.h })
    const panels = (f.layout.meta as any).compose.panels.map((p: any) => {
      // A domain-only panel (a pie) has no axes: its plotting area is its rect.
      if (p.axes.x.length === 0) { const plot = px(p.rect); return { id: p.id, plot, cell: px(p.cell), xLabelsBottom: plot.y1 } }
      const xa = fl[p.axes.x[0].replace(/^x/, 'xaxis')], ya = fl[p.axes.y[0].replace(/^y/, 'yaxis')]
      const labels = Array.from(gd.querySelectorAll(`.xaxislayer-above .${xa._id}tick text, .infolayer .g-${xa._id}title`)).map(t => box(t as Element))
      return {
        id: p.id, plot: { x0: xa._offset, x1: xa._offset + xa._length, y0: ya._offset, y1: ya._offset + ya._length },
        cell: px(p.cell), xLabelsBottom: Math.max(ya._offset + ya._length, ...labels.map(l => l.y1)),
      }
    })
    const legends = (Array.from(gd.querySelectorAll('.infolayer > g')) as Element[])
      .map(g => ({ g, id: (g.getAttribute('class') ?? '').split(' ')[0]! }))
      .filter(({ id }) => /^legend\d*$/.test(id))
      .map(({ g, id }) => ({ id, box: box(g.querySelector('.bg') ?? g), entries: Array.from(g.querySelectorAll(`.traces text.${id}text`)).map(t => t.textContent ?? '') }))
    const fills = Array.from(gd.querySelectorAll('.infolayer g.colorbar')).map(g => box((g as Element).querySelector('.cbfills') ?? (g as Element)))
    return { panels, legends, fills, marginR: size.r }
  }, [figure as any, size] as const) as Promise<Measured>
}
