// Layout picker, Tasks 4–5: an isolated design slot keeps its own guides inside its own cell (spec §7).
import { describe, expect, it } from 'vitest'
import { compose, wrap } from '../src/index'
import type { ComposeResult, Figure, Layout, PanelMeta } from '../src/types'
import { heat, p1, pA, pB } from '../test-render/legend-figures'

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
  it('caps a crowded private strip at 35% of its cell and warns', () => {
    const r = centred(longTitle(), [2], { width: 300, height: 200 }); const c = panels(r)[2]!
    expect(r.warnings.some(x => x.code === 'guides-crowded')).toBe(true)
    expect(w(c) / (c.cell.x1 - c.cell.x0)).toBeGreaterThanOrEqual(0.65 - 1e-9)
  })
})
