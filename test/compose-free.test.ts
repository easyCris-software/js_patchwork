// Layout picker, Tasks 4–5: an isolated design slot keeps its own guides inside its own cell (spec §7).
import { describe, expect, it } from 'vitest'
import { compose, composeRecipe, createRecipe, setLegendPosition, spacer, wrap } from '../src/index'
import type { ComposeResult, Figure, Layout, PanelMeta } from '../src/types'
import { heat, p1, pA, pB } from '../test-render/legend-figures'
import { fixedX, p1 as mt1, size } from './collect/fixtures'

const CENTRED_DESIGN = 'AABB\n#CC#'
const centred = (c: Figure, free?: number[], options = {}) => compose(wrap([p1(), p1(), c], { design: 'AABB\n#CC#', ...(free && { free }) }), options)
const meta = (r: ComposeResult) => (r.layout.meta as { compose: { panels: PanelMeta[]; legends: Array<{ id: string; owner: { kind: string; panel?: string } }> } }).compose
const panels = (r: ComposeResult) => meta(r).panels
const w = (p: PanelMeta) => p.rect.x1 - p.rect.x0
/** The anchor of the legend a panel owns. */
const legendOf = (r: ComposeResult, panel: string) => r.layout[meta(r).legends.find(l => l.owner.panel === panel)!.id] as Layout
/** The colour bar of the first trace drawing one. */
const barOf = (r: ComposeResult) => r.data.map(t => t.colorbar as Layout | undefined).find(b => b?.x !== undefined)!
const hbar = (): Figure => ({ data: [{ type: 'heatmap', z: [[1, 2, 3], [4, 5, 6]], colorbar: { orientation: 'h' } }] })
const longTitle = () => pA({ title: { text: 'a very looooooong legend title' } })

describe('an isolated panel', () => {
  it("widens B by exactly C's strip without free", () => {
    const [a, b, c] = panels(centred(pA()))
    expect(w(b!) - w(a!)).toBeCloseTo(c!.cell.x1 - c!.rect.x1, 9)
    expect(w(b!) - w(a!)).toBeGreaterThan(0.05)
  })
  it("keeps A and B equal when C is isolated, and C's legend in C's cell", () => {
    const r = centred(pA(), [2]); const [a, b, c] = panels(r)
    expect(Math.abs(w(a!) - w(b!))).toBeLessThan(1e-9)
    const legend = legendOf(r, c!.id)
    expect(legend.x as number).toBeGreaterThanOrEqual(c!.rect.x1)
    expect(legend.x as number).toBeLessThanOrEqual(c!.cell.x1)
    expect(c!.rect.x1).toBeLessThan(c!.cell.x1)
  })
  it('keeps the same rect for a C without guides', () => {
    expect(panels(centred(p1(), [2]))).toEqual(panels(centred(p1())))
  })
  it('keeps a vertical colour bar beside C, inside its cell', () => {
    const r = centred(heat(), [2]); const [a, b, c] = panels(r)
    expect(Math.abs(w(a!) - w(b!))).toBeLessThan(1e-9)
    const bar = barOf(r)
    expect(bar.x as number).toBeGreaterThanOrEqual(c!.rect.x1)
    expect(bar.x as number).toBeLessThanOrEqual(c!.cell.x1)
  })
  it('keeps a horizontal colour bar under C, inside its cell', () => {
    const r = centred(hbar(), [2]); const [a, b, c] = panels(r)
    expect(Math.abs(w(a!) - w(b!))).toBeLessThan(1e-9)
    expect(c!.rect.y0).toBeGreaterThan(c!.cell.y0)
    const bar = barOf(r)
    expect(bar.y as number).toBeLessThanOrEqual(c!.rect.y0)
    expect(bar.y as number).toBeGreaterThanOrEqual(c!.cell.y0)
  })
  it('credits a strip its column already reserves before shrinking', () => {
    // B's legend (three entries, "gear") is wider than C's ("vs"): C needs nothing beyond what B's column reserves.
    const r = compose(wrap([p1(), pB(), pA()], { design: 'AB\nCC', free: [2] })); const [, b, c] = panels(r)
    expect(c!.rect.x1).toBeCloseTo(b!.rect.x1, 12)
    const legend = legendOf(r, c!.id)
    expect(legend.x as number).toBeGreaterThanOrEqual(c!.rect.x1)
  })
  it('keeps the drawn axis domains on the shrunk plotting area', () => {
    const r = centred(pA(), [2]); const c = panels(r)[2]!
    const x = r.layout[c.axes.x[0]!.replace(/^x/, 'xaxis')] as { domain: [number, number] }
    expect(x.domain[0]).toBeCloseTo(c.rect.x0, 12); expect(x.domain[1]).toBeCloseTo(c.rect.x1, 12)
  })
  it('caps a crowded private strip at 35% of its cell and warns', () => {
    const r = centred(longTitle(), [2], { width: 300, height: 200 }); const c = panels(r)[2]!
    expect(r.warnings.some(x => x.code === 'guides-crowded')).toBe(true)
    expect(w(c) / (c.cell.x1 - c.cell.x0)).toBeGreaterThanOrEqual(0.65 - 1e-9)
  })
})

// ---- Task 5: isolation through nesting, collect scopes, dragged and ancestor-collected guides, axis collection.
describe('isolation in context', () => {
  it('keeps a nested group on C inside its own cell', () => {
    const r = compose(wrap([p1(), p1(), wrap([pA()])], { design: 'AABB\n#CC#', free: [2] }))
    const [a, b, inner] = panels(r)
    expect(Math.abs(w(a!) - w(b!))).toBeLessThan(1e-9)
    const legend = legendOf(r, inner!.id)
    expect(legend.x as number).toBeGreaterThanOrEqual(inner!.rect.x1)
    expect(legend.x as number).toBeLessThanOrEqual(inner!.cell.x1)
  })
  it("never lets an isolated slot's guide reach a grandparent's strip", () => {
    // The inner design's C ends on its last column, the boundary the grandparent row shares with the peer.
    const outer = (c: Figure, free?: number[]) => compose(wrap([wrap([p1(), p1(), c], { design: 'AB\nCC', ...(free && { free }) }), p1()], { nrow: 1 }))
    const peer = (r: ComposeResult) => panels(r)[3]!
    expect(peer(outer(pA(), [2]))).toEqual(peer(outer(p1(), [2])))
    // Without isolation the same guide does reach it: the peer narrows.
    expect(w(peer(outer(pA())))).toBeLessThan(w(peer(outer(p1()))) - 1e-6)
  })
  it('changes nothing in a collect scope, whose guides stand in its strip', () => {
    const scoped = (free?: number[]) => compose(wrap([p1(), p1(), pA()], { design: 'AABB\n#CC#', guides: 'collect', ...(free && { free }) }))
    expect(panels(scoped([2]))).toEqual(panels(scoped()))
    expect(meta(scoped([2])).legends).toEqual(meta(scoped()).legends)
  })
  it('changes nothing for a legend an ancestor collects, counted once', () => {
    const collected = (free?: number[]) => compose(wrap([wrap([p1(), p1(), pA()], { design: 'AABB\n#CC#', ...(free && { free }) })], { guides: 'collect' }))
    expect(panels(collected([2]))).toEqual(panels(collected()))
    expect(meta(collected([2])).legends.length).toBe(meta(collected()).legends.length)
    expect(meta(collected([2])).legends.every(l => l.owner.kind === 'scope')).toBe(true)
  })
  it('changes nothing for a dragged legend, which floats', () => {
    const recipe = (free?: number[]) => setLegendPosition(createRecipe(['a', 'b', 'c'], { design: 'AABB\n#CC#', ...(free && { free }) }), 'p4', { x: 0.9, y: 0.2, xanchor: 'left', yanchor: 'top' })
    const sources = { a: p1(), b: p1(), c: pA() }
    expect(panels(composeRecipe(recipe([2]), sources))).toEqual(panels(composeRecipe(recipe(), sources)))
  })
  it('collects an eligible pair beside an isolated row, and suspends a run whose domains isolation changed', () => {
    const runs = (r: ComposeResult) => ((r.layout.meta as { compose: { collectedAxes?: Array<{ kind: string; letter: string; members: Array<{ panel: string }> }> } }).compose.collectedAxes ?? [])
      .filter(run => run.kind === 'axes').map(run => `${run.letter}:${run.members.map(m => m.panel).join(',')}`)
    // The benchmark's p1 (collect fixtures) draws provably alike; duplicating its trace under two names adds a legend.
    const named = { ...mt1, data: [{ ...mt1.data[0]!, name: 'one', showlegend: true }, { ...mt1.data[0]!, name: 'two', showlegend: true }] }
    const full = compose(wrap([mt1, mt1, named], { design: 'AB\nCC', free: [2], axes: 'collect' }), size)
    const [a, b] = panels(full)
    expect(Math.abs(w(a!) - w(b!))).toBeLessThan(1e-9)
    expect(runs(full)).toContain(`y:${a!.id},${b!.id}`)
    // One column: the legend-bearing B narrows only when isolated, so its x axis no longer lines up with A's.
    // A legend click could hide a trace and change an autorange, so the column fixes its x range to be provable.
    const column = (free?: number[]) => compose(wrap([fixedX(mt1, [10, 35]), fixedX(named, [10, 35])], { design: 'A\nB', axes: 'collect_x', ...(free && { free }) }), size)
    const [ca, cb] = panels(column())
    expect(runs(column())).toEqual([`x:${ca!.id},${cb!.id}`])
    const [ia, ib] = panels(column([1]))
    expect(w(ib!)).toBeLessThan(w(ia!) - 1e-6)
    expect(runs(column([1]))).toEqual([])
  })
})

// ---- M2 gate: the paths the reviews found untested.
describe('isolation edge cases', () => {
  const hLegend = () => pA({ orientation: 'h' })
  it('keeps a horizontal legend under an isolated C, in its cell', () => {
    // At 700 x 450 the legend needs more than 35% of C's half-height cell and crowds; at 960 x 900 it fits.
    const r = centred(hLegend(), [2], { width: 960, height: 900 }); const [a, b, c] = panels(r)
    expect(r.warnings.filter(x => x.code === 'guides-crowded')).toEqual([])
    expect(Math.abs(w(a!) - w(b!))).toBeLessThan(1e-9)
    expect(c!.rect.y0).toBeGreaterThan(c!.cell.y0)
    const legend = legendOf(r, c!.id)
    expect(legend.y as number).toBeLessThanOrEqual(c!.rect.y0)
    expect(legend.y as number).toBeGreaterThanOrEqual(c!.cell.y0)
  })
  it('caps a crowded bottom strip, keeping most of the plot, and names the crowded plot', () => {
    const r = centred(hbar(), [2], { width: 960, height: 260 }); const c = panels(r)[2]!
    const crowded = r.warnings.filter(x => x.code === 'guides-crowded')
    expect(crowded.length).toBeGreaterThan(0)
    expect(crowded.some(x => x.panels?.includes(c.id))).toBe(true)
    expect((c.rect.y1 - c.rect.y0) / (c.cell.y1 - c.cell.y0)).toBeGreaterThanOrEqual(0.65 - 1e-9)
  })
  it('accepts an isolated blank, spacer or vacancy, with nothing to keep', () => {
    expect(panels(compose(wrap([p1(), p1(), spacer()], { design: CENTRED_DESIGN, free: [2] })))).toEqual(panels(compose(wrap([p1(), p1(), spacer()], { design: CENTRED_DESIGN }))))
    expect(panels(compose(wrap([p1(), p1()], { design: CENTRED_DESIGN, free: [2] })))).toEqual(panels(compose(wrap([p1(), p1()], { design: CENTRED_DESIGN }))))
  })
  it('isolates by design slot when the design drops children', () => {
    const r = compose(wrap([p1(), p1(), pA(), p1()], { design: CENTRED_DESIGN, free: [2] }))
    expect(r.warnings.some(x => x.code === 'dropped-panels')).toBe(true)
    const [a, b] = panels(r)
    expect(Math.abs(w(a!) - w(b!))).toBeLessThan(1e-9)
  })
  it('refuses an invalid free on a nested group the design drops', () => {
    expect(() => compose(wrap([p1(), wrap([p1()], { design: 'A', free: [3] })], { design: 'A' }))).toThrow(expect.objectContaining({ code: 'invalid-area' }))
  })
})

// ---- Maintainer review: bottom guides take their room from the group's height, and only a real shortfall warns.
describe('isolated guide budget', () => {
  const crowded = (r: ComposeResult) => r.warnings.filter(x => x.code === 'guides-crowded')
  it('gives a horizontal legend under a centred plot its room at 700 x 450, without crowding', () => {
    const r = centred(pA({ orientation: 'h' }), [2]); const [a, b, c] = panels(r)
    expect(crowded(r)).toEqual([])
    expect(Math.abs(w(a!) - w(b!))).toBeLessThan(1e-9)
    const legend = legendOf(r, c!.id)
    expect(legend.y as number).toBeLessThanOrEqual(c!.rect.y0)
    expect(legend.y as number).toBeGreaterThan(c!.cell.y0)
    expect((c!.rect.y1 - c!.rect.y0) * 360, "C's plot keeps at least 64 px").toBeGreaterThanOrEqual(64 - 1e-6) // 450 - 40 - 50
  })
  it('gives a horizontal colour bar under a centred plot its room at 960 x 640, without crowding', () => {
    const r = centred(hbar(), [2], { width: 960, height: 640 }); const c = panels(r)[2]!
    expect(crowded(r)).toEqual([])
    expect(c.rect.y0).toBeGreaterThan(c.cell.y0)
  })
  it('does not warn when space its column already reserves covers the guide', () => {
    // B and the isolated D carry identical legends: D needs no room beyond B's strip.
    const r = compose(wrap([p1(), longTitle(), p1(), longTitle()], { design: 'AB\nCD', free: [3] }))
    expect((panels(r)[3]!.cell.x1 - panels(r)[3]!.rect.x1) / (panels(r)[3]!.cell.x1 - panels(r)[3]!.cell.x0), 'the legend needs more than 35% of the cell').toBeGreaterThan(0.35)
    const ps = panels(r)
    expect(crowded(r)).toEqual([])
    expect(ps[3]!.rect.x1).toBeCloseTo(ps[1]!.rect.x1, 12)
  })
  it("caps a bottom guide at 35% of its own group's height, not the figure's", () => {
    // A tall figure, the centred design nested in the top three quarters, and a far too thick bar: the cap decides.
    const thick = (): Figure => ({ data: [{ type: 'heatmap', z: [[1, 2]], colorbar: { orientation: 'h', thickness: 1000 } }] })
    const r = compose(wrap([wrap([p1(), p1(), thick()], { design: 'AABB\n#CC#', free: [2] }), p1()], { ncol: 1, heights: [3, 1] }), { width: 700, height: 1600 })
    const [a, , c] = panels(r)
    const group = a!.cell.y1 - c!.cell.y0
    expect(crowded(r).some(x => x.panels?.includes(c!.id))).toBe(true)
    expect(c!.rect.y0 - c!.cell.y0).toBeCloseTo(0.35 * group, 9)
  })
  it('still protects a tiny figure: a bottom guide never takes the last 64 px of the plot, and warns', () => {
    const r = centred(hbar(), [2], { width: 960, height: 260 }); const c = panels(r)[2]!
    expect(crowded(r).some(x => x.panels?.includes(c.id))).toBe(true)
    expect((c.rect.y1 - c.rect.y0) * (260 - 90)).toBeGreaterThanOrEqual(64 - 1e-6)
  })
})

// ---- Maintainer review: Centre with collected axes keeps its top pair independent, with correct domains and ranges.
it('leaves a centred design\'s axes uncollected, each on its own plotting area', () => {
  const named = { ...mt1, data: [{ ...mt1.data[0]!, name: 'one', showlegend: true }, { ...mt1.data[0]!, name: 'two', showlegend: true }] }
  const r = compose(wrap([mt1, mt1, named], { design: 'AABB\n#CC#', free: [2], axes: 'collect' }), size)
  // A documented limitation (README): the centred row interrupts the pair's shared row, so nothing is collected.
  expect(((r.layout.meta as { compose: { collectedAxes?: Array<{ kind: string }> } }).compose.collectedAxes ?? []).filter(run => run.kind === 'axes')).toEqual([])
  for (const p of panels(r)) {
    const x = r.layout[p.axes.x[0]!.replace(/^x/, 'xaxis')] as Layout, y = r.layout[p.axes.y[0]!.replace(/^y/, 'yaxis')] as Layout
    expect(x.domain, `${p.id} x domain`).toEqual([p.rect.x0, p.rect.x1])
    expect(y.domain, `${p.id} y domain`).toEqual([p.rect.y0, p.rect.y1])
    for (const axis of [x, y]) {
      expect(axis.matches, `${p.id} untied`).toBeUndefined(); expect(axis.showticklabels, `${p.id} labels shown`).not.toBe(false)
      // Each axis keeps its own autorange: collection set no range on it.
      expect(axis.range, `${p.id} range`).toBeUndefined(); expect(axis.autorange, `${p.id} autorange`).not.toBe(false)
    }
  }
  // Collection sizes each column gap from the tick labels at that boundary, so the pair can differ by label room (a
  // documented limitation). C's legend adds nothing to it: the difference equals that of a plain C.
  const [a, b] = panels(r)
  const plain = panels(compose(wrap([mt1, mt1, mt1], { design: 'AABB\n#CC#', free: [2], axes: 'collect' }), size))
  expect(w(a!) - w(b!), "C's legend does not leak into the gaps").toBeCloseTo(w(plain[0]!) - w(plain[1]!), 9)
  const [ka, kb] = panels(compose(wrap([mt1, mt1, named], { design: 'AABB\n#CC#', free: [2] }), size))
  expect(Math.abs(w(ka!) - w(kb!)), 'equal without collection').toBeLessThan(1e-9)
})

