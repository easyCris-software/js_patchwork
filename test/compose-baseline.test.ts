// Layout picker, Task 4: geometry of layouts without `free`, pinned before isolation was added. The snapshot was
// written at 817ce41 and confirmed against 53c6cc2 (src checked out from that commit); never update it to make
// changed geometry pass.
import { expect, it } from 'vitest'
import { compose, wrap } from '../src/index'
import type { ComposeResult, Figure, Layout, PanelMeta } from '../src/types'
import { heat, p1, pA, pB, pC } from '../test-render/legend-figures'

const round = (v: number) => Math.round(v * 1e9) / 1e9
const box = (r: { x0: number; x1: number; y0: number; y1: number }) => [r.x0, r.x1, r.y0, r.y1].map(round)
const anchor = (o: Layout | undefined) => (o === undefined ? undefined : { x: round(o.x as number), y: round(o.y as number), xanchor: o.xanchor, yanchor: o.yanchor })

/** The parts isolation could move: each panel's plotting area and cell, each legend's anchor and each colour bar's. */
function projection(result: ComposeResult) {
  const meta = (result.layout.meta as { compose: { panels: PanelMeta[]; legends: Array<{ id: string }> } }).compose
  return {
    panels: meta.panels.map(p => ({ id: p.id, rect: box(p.rect), cell: box(p.cell) })),
    legends: meta.legends.map(l => ({ id: l.id, at: anchor(result.layout[l.id] as Layout) })),
    bars: result.data.flatMap((t, i) => {
      const bar = (t.colorbar ?? (t.marker as { colorbar?: Layout } | undefined)?.colorbar) as Layout | undefined
      return bar?.x === undefined ? [] : [{ trace: i, at: anchor(bar) }]
    }),
  }
}

const hbar = (): Figure => ({ data: [{ type: 'heatmap', z: [[1, 2, 3], [4, 5, 6]], colorbar: { orientation: 'h' } }] })
const FIXTURES: Record<string, () => ComposeResult> = {
  'plain row': () => compose(wrap([p1(), p1(), p1()])),
  'guided row': () => compose(wrap([pA(), heat(), p1()])),
  nested: () => compose(wrap([pA(), wrap([heat(), pB()], { ncol: 1 })])),
  collected: () => compose(wrap([pA(), pC()], { guides: 'collect' })),
  'centred legend': () => compose(wrap([p1(), p1(), pA()], { design: 'AABB\n#CC#' })),
  'centred vertical bar': () => compose(wrap([p1(), p1(), heat()], { design: 'AABB\n#CC#' })),
  'centred horizontal bar': () => compose(wrap([p1(), p1(), hbar()], { design: 'AABB\n#CC#' })),
  'full row under a legend': () => compose(wrap([p1(), pB(), pA()], { design: 'AB\nCC' })),
  'at 960 x 640': () => compose(wrap([p1(), p1(), pA()], { design: 'AABB\n#CC#' }), { width: 960, height: 640 }),
}

it.each(Object.keys(FIXTURES))('keeps the geometry of %s', name => {
  expect(projection(FIXTURES[name]!())).toMatchSnapshot()
})
