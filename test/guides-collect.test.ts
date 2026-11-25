// Guides plan, Task 6: collected colour bars, compared by what they draw.
import { describe, expect, it } from 'vitest'
import { barIdentity, visibleColourBars } from '../src/guides'
import { compose, composeRecipe, parseRecipe, plot, row, wrap, type ComposeMeta, type ComposeResult, type Figure } from '../src/index'
import { ownerKey } from '../src/recipe/sources'

type Obj = Record<string, unknown>
// Unlisted, as ggplotly writes colour-mapped traces: a bar a legend click could hide on its own is never shared
// (M2 review F4; test/guides-review pins the listed case).
const scatterBar = (marker: Obj, extra: Obj = {}): Figure => ({
  data: [{ type: 'scatter', mode: 'markers', x: [1, 2, 3], y: [1, 2, 3], showlegend: false, ...extra, marker: { color: [10, 20, 30], showscale: true, colorbar: { title: { text: 'mpg' } }, ...marker } }],
})
const meta = (r: ComposeResult) => (r.layout.meta as { compose: ComposeMeta }).compose
/** Each drawn bar of a composed figure: the trace index, its panel and its bar. */
const drawn = (r: ComposeResult) => r.data.flatMap((trace, i) => visibleColourBars(trace).map(host => ({
  i, panel: meta(r).traces[i]!.panel, bar: ((host === '' ? trace : trace[host]) as { colorbar: Obj }).colorbar,
})))
const collect = (...figures: Figure[]) => compose(wrap(figures.map(f => plot(f)), { guides: 'collect' }), { width: 960, height: 640 })

describe('barIdentity', () => {
  it('is equal for bars that draw the same guide', () => {
    const a = scatterBar({}).data[0]!, b = scatterBar({}, { x: [5, 6, 7] }).data[0]!
    expect(barIdentity(a, 'marker')).toBeDefined()
    expect(barIdentity(a, 'marker')).toBe(barIdentity(b, 'marker'))
  })
  it('treats a bar with an unresolvable range as unique', () => {
    expect(barIdentity(scatterBar({ color: [10, 'twenty', 30] }).data[0]!, 'marker')).toBeUndefined()
    expect(barIdentity(scatterBar({ color: [] }).data[0]!, 'marker')).toBeUndefined()
  })
})

describe('collected colour bars', () => {
  it('draws identical bars of unlisted traces once in a collected scope', () => {
    const out = collect(scatterBar({}), scatterBar({}, { x: [4, 5, 6] }))
    expect(drawn(out)).toHaveLength(1)
  })
  it('keeps bars with different tick labels, ranges or directions apart', () => {
    const ggplotly = (ticktext: string[]) => scatterBar({ color: [0, 1], colorscale: [[0, '#132B43'], [1, '#56B1F7']], colorbar: { title: 'mpg', tickmode: 'array', tickvals: [0.2, 0.8], ticktext } })
    expect(drawn(collect(ggplotly(['15', '30']), ggplotly(['100', '300'])))).toHaveLength(2)
    expect(drawn(collect(scatterBar({}), scatterBar({ reversescale: true })))).toHaveLength(2)
    expect(drawn(collect(scatterBar({}), scatterBar({ cmin: 0, cmax: 30 })))).toHaveLength(2)
    expect(drawn(collect(scatterBar({}), scatterBar({ colorbar: { title: { text: 'another' } } })))).toHaveLength(2)
  })
  it('keeps unresolvable bars apart', () => {
    expect(drawn(collect(scatterBar({ color: [1, 'x', 3] }), scatterBar({ color: [1, 'x', 3] })))).toHaveLength(2)
  })
  it('puts the collected strip beside the scope, not beside each panel', () => {
    const plain: Figure = { data: [{ type: 'scatter', mode: 'markers', x: [1], y: [1] }] }
    const out = compose(row(plot(plain), wrap([plot(scatterBar({})), plot(scatterBar({}))], { guides: 'collect' })), { width: 960, height: 640 })
    const m = meta(out), bars = drawn(out)
    expect(bars).toHaveLength(1)
    const scoped = m.panels.slice(1)
    for (const p of scoped) expect(p.cell).toEqual(p.rect) // no per-panel strip inside a collect scope
    const right = Math.max(...scoped.map(p => p.rect.x1))
    expect(bars[0]!.bar.x).toBeGreaterThanOrEqual(right - 1e-12)
    expect(bars[0]!.bar.x as number).toBeLessThan(1)
    expect(m.panels[0]!.rect.x1).toBeLessThan(m.panels[1]!.rect.x0)
  })
  it('stacks the distinct bars of a scope in its strip', () => {
    const out = collect(scatterBar({}), scatterBar({ colorbar: { title: { text: 'another' } } }))
    const ys = drawn(out).map(b => b.bar.y as number)
    expect(ys[0]).toBeGreaterThan(ys[1]!)
    expect(new Set(drawn(out).map(b => b.bar.x)).size).toBe(1)
  })
  it('does not collect across a keep boundary', () => {
    const out = compose(wrap([plot(scatterBar({})), wrap([plot(scatterBar({}))], { guides: 'keep' })], { guides: 'collect' }), { width: 960, height: 640 })
    expect(drawn(out)).toHaveLength(2)
    const kept = meta(out).panels[1]!
    expect(kept.cell.x1).toBeGreaterThan(kept.rect.x1) // the kept panel has its own strip
  })
  it('hands the collected bar to the next visible trace', () => {
    const a = scatterBar({}), b = scatterBar({}, { x: [4, 5, 6] })
    const recipe = parseRecipe({
      format: 'js-patchwork.recipe', version: 1, nextId: 4,
      root: {
        kind: 'composition', id: 'g1', layout: { guides: 'collect' }, children: [
          { kind: 'panel', id: 'p2', source: 'a', traces: { [ownerKey('trace', a.data, 0, 'a')]: { visible: 'legendonly' } } },
          { kind: 'panel', id: 'p3', source: 'b' },
        ],
      },
    })
    const out = composeRecipe(recipe, { a, b }, { width: 960, height: 640 })
    const bars = drawn(out)
    expect(bars).toHaveLength(1)
    expect(bars[0]!.panel).toBe('p3')
    for (const p of meta(out).panels) expect(p.cell).toEqual(p.rect) // the scope strip, not per-panel strips
    expect(bars[0]!.bar.x).toBeGreaterThanOrEqual(Math.max(...meta(out).panels.map(p => p.rect.x1)) - 1e-12)
  })
})
