import { expect, it } from 'vitest'
import { arrangeLayout, copyOptions, exportCopy, renderCopy, traceUid } from '../../src/editor/render-copy'
import { composeRecipe, createRecipe, setAxisCollection, swapNodes } from '../../src/index'
import { deepFreeze } from '../helpers'
import { sources } from '../recipe/fixtures'
import { p1 } from '../collect/fixtures'

it('a blanked member title is a zero-width space in the drawn copy only (axis collection, Task 12)', () => {
  const both = setAxisCollection(createRecipe(['a', 'a', 'a', 'a'], { ncol: 2 }), 'g1', 'collect')
  const keepTitles = setAxisCollection(createRecipe(['a', 'a'], { ncol: 1 }), 'g1', 'collect', 'collect')
  const s = { a: p1 }
  const shared = composeRecipe(both, s), copy = renderCopy(shared, both, s, { document: 'd', selectionEpoch: 0, generation: 1 })
  const keys = ['xaxis', 'xaxis2', 'xaxis3', 'xaxis4', 'yaxis', 'yaxis2', 'yaxis3', 'yaxis4']
  for (const k of keys) expect((copy.layout[k] as any).title.text).toBe('​') // every member of a shared title
  for (const k of keys) expect((shared.layout[k] as any).title.text).toBe('') // the canonical figure stays blank
  const native = composeRecipe(keepTitles, s), drawn = renderCopy(native, keepTitles, s, { document: 'd', selectionEpoch: 0, generation: 1 })
  expect((drawn.layout.xaxis as any).title.text).toBe('​') // the blanked upper plot
  expect((drawn.layout.xaxis2 as any).title.text).toBe('mpg') // the kept native title
})

it('shares trace coordinates and owns mutable options on both copy paths', () => {
  const x = [1,2], y = new Float64Array([3,4]), range = [0,10], colors = ['red','blue']
  const src = { a: { data: [{ type: 'scatter', x, y, marker: { color: colors } }], layout: { xaxis: { range } } } }
  const recipe = createRecipe(['a']), figure = deepFreeze(composeRecipe(recipe, src))
  for (const out of [renderCopy(figure, recipe, src, { document: 'd', selectionEpoch: 0, generation: 1 }), exportCopy(figure)]) {
    expect(out.data[0]!.x).toBe(x); expect(out.data[0]!.y).toBe(y)
    const axis = out.layout.xaxis as { range: number[] }
    axis.range[0] = 2
    expect((figure.layout.xaxis as {range: number[]}).range).toEqual([0,10])
    expect(range).toEqual([0,10])
    expect((out.data[0]!.marker as {color: string[]}).color).not.toBe(colors)
  }
  expect(Array.from(y)).toEqual([3,4])
})
it('adds stable uids and axis revisions only to the render copy', () => {
  const s = sources(), r = createRecipe(['a', 'a']), canonical = deepFreeze(composeRecipe(r, s))
  const copy = renderCopy(canonical, r, s, { document: 'd1', selectionEpoch: 0, generation: 7 })
  expect(copy.data.map(t => t.uid)).toEqual([traceUid('p2', 'a', 'uid:u-t1'), traceUid('p3', 'a', 'uid:u-t1')])
  expect(traceUid('p2', 'a', 'uid:u-t1')).toBe('p2_007ca_007cuid_003au-t1')
  for (const uid of copy.data.map(t => String(t.uid))) expect(uid).toMatch(/^[A-Za-z0-9_-]+$/) // Plotly builds CSS selectors from uids
  expect(copy.layout).toMatchObject({ uirevision: 'd1', selectionrevision: 'd1|0', editrevision: 7 })
  expect((copy.layout.xaxis as any).uirevision).toBe('p2|x|a')
  expect(canonical.data[0]!.uid).toBe('u-t1'); expect(canonical.layout).not.toHaveProperty('uirevision')
  const swapped = swapNodes(r, 'p2', 'p3')
  expect(renderCopy(composeRecipe(swapped, s), swapped, s, { document: 'd1', selectionEpoch: 0, generation: 8 }).data.map(t => t.uid))
    .toEqual(copy.data.map(t => t.uid))
})

it('shares heatmap samples and per-point text and custom data on render and export', () => {
  const z = [[2, 3], [5, 7]], text = ['a','b'], customdata = [[0],[1]], colors = ['red','blue']
  const s = { a: { data: [{ type: 'heatmap', z, showscale: false }, { type: 'scatter', x: [0,1], y: [0,1], text, customdata, marker: { color: colors } }] } }
  const r = createRecipe(['a']), figure = deepFreeze(composeRecipe(r,s))
  for (const copy of [renderCopy(figure, r, s, { document:'d', selectionEpoch:0, generation:1 }), exportCopy(figure)]) {
    expect(copy.data[0]!.z).toBe(z)
    expect(copy.data[1]!.text).toBe(text)
    expect(copy.data[1]!.customdata).toBe(customdata)
    expect((copy.data[1]!.marker as { color: string[] }).color).not.toBe(colors)
  }
})
it('exports canonical options and preserves source identity', () => {
  const r = createRecipe(['a']), s = sources(), figure = composeRecipe(r,s)
  const copy = exportCopy(figure)
  expect(copy).toEqual({ data: figure.data, layout: figure.layout })
  expect(copy.layout).not.toBe(figure.layout); expect(copy.data[0]!.uid).toBe('u-t1')
  expect(copy.data[0]!.x).toBe(figure.data[0]!.x)
})

it('copies typed arrays in mutable options and leaves the source buffer untouched', () => {
  const sizes = new Float64Array([4, 5])
  const figure = composeRecipe(createRecipe(['a']), { a: { data: [{ type: 'scatter', x: [1, 2], y: [1, 2], marker: { size: sizes } }] } })
  const out = exportCopy(figure)
  const copied = (out.data[0]!.marker as { size: Float64Array }).size
  expect(copied).not.toBe(sizes); expect(copied).toBeInstanceOf(Float64Array); copied[0] = 9
  expect(Array.from(sizes)).toEqual([4, 5])
})

it('M3 fix: keeps Date values as Dates in owned copies', () => {
  const when = new Date(Date.UTC(2026, 0, 2))
  const copy = copyOptions({ shapes: [{ x0: when }], xaxis: { range: [when, when] } })
  expect(copy.shapes[0]!.x0).toBeInstanceOf(Date); expect(copy.shapes[0]!.x0).not.toBe(when)
  expect((copy.shapes[0]!.x0 as Date).getTime()).toBe(when.getTime())
  expect((copy.xaxis.range[1] as Date).getTime()).toBe(when.getTime())
})

it("hides Plotly's subtitle placeholder in the render copy only, with or without a subtitle (M4 fix)", () => {
  const s = sources(), r = { ...createRecipe(['a']), annotation: { title: 'Fig', subtitle: 'Sub' } }
  const canonical = composeRecipe(r, s)
  const copy = renderCopy(canonical, r, s, { document: 'd', selectionEpoch: 0, generation: 1 })
  expect(copy.layout.title).toMatchObject({ text: 'Fig', subtitle: { text: '​' } })
  expect(canonical.layout.title).not.toHaveProperty('subtitle')
  expect(exportCopy(canonical).layout.title).not.toHaveProperty('subtitle')
  const plain = createRecipe(['a'])
  expect(renderCopy(composeRecipe(plain, s), plain, s, { document: 'd', selectionEpoch: 0, generation: 1 }).layout.title).toEqual({ subtitle: { text: '\u200b' } })
})

it('arrangeLayout locks every cartesian axis and every legend\'s clicks on a copy, leaving the rest and the input alone', () => {
  const layout = deepFreeze({ dragmode: 'select', xaxis: { range: [0, 1] }, yaxis2: {}, xaxis10: { fixedrange: false }, polar: { radialaxis: {} }, xaxisfoo: {}, legend: { x: 1 }, legend3: { y: 0 } })
  const locked = arrangeLayout(layout)
  const lockedLegend = { itemclick: false, itemdoubleclick: false }
  expect(locked).toEqual({
    dragmode: 'zoom', xaxis: { range: [0, 1], fixedrange: true }, yaxis2: { fixedrange: true }, xaxis10: { fixedrange: true }, polar: { radialaxis: {} }, xaxisfoo: {},
    legend: { x: 1, ...lockedLegend }, legend3: { y: 0, ...lockedLegend },
  })
  // Fresh objects: the caller's legends and axes are never changed (editor usability, Task 6).
  expect(locked.legend).not.toBe(layout.legend); expect(layout.legend).toEqual({ x: 1 })
  expect(layout.xaxis).toEqual({ range: [0, 1] })
  // A layout without a legend key still gets the default legend locked.
  expect(arrangeLayout({}).legend).toEqual(lockedLegend)
})
