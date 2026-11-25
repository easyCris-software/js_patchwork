import { describe, expect, it } from 'vitest'
import { collectLegends, effectiveGuides, isCollectedGroup } from '../src/legend'
import type { Trace } from '../src/types'

// Every fixture has a point: Plotly drops a trace without data, and so does collection (M2 review L2).
const bar = (name: string, color: unknown): Trace => ({ type: 'bar', x: [1], y: [1], name, marker: { color } })
const hidden = (out: Trace[][]) => out.flat().filter(t => t.showlegend === false)

it('lets a collecting parent collect from auto children but not keep children', () => {
  expect(effectiveGuides('collect', undefined)).toBe('collect'); expect(effectiveGuides('collect', 'keep')).toBe('keep')
  expect(effectiveGuides('auto', 'collect')).toBe('collect'); expect(effectiveGuides('auto', undefined)).toBe('auto')
})
it('hides duplicate legend entries among collecting panels and links them', () => {
  const [a, b] = [bar('Treated', 'red'), bar('Treated', 'red')]
  const out = collectLegends([{ traces: [a], mode: 'collect' }, { traces: [b], mode: 'collect' }])
  const group = out[0]![0]!.legendgroup; expect(typeof group).toBe('string'); expect(group).not.toBe('Treated')
  expect(isCollectedGroup(group)).toBe(true)
  expect(out[0]![0]).not.toHaveProperty('showlegend')
  expect(out[1]![0]).toMatchObject({ showlegend: false, legendgroup: group })
  expect(a).not.toHaveProperty('legendgroup'); expect(b).not.toHaveProperty('showlegend')
})
it('collects outlined bars when the outline matches, and keeps different outlines apart', () => {
  const outlined = (width: unknown) => ({ type: 'bar', x: [1], y: [1], name: 'Treated', marker: { color: 'red', line: { color: '#000000', width } } })
  const same = collectLegends([{ traces: [outlined(1)], mode: 'collect' }, { traces: [outlined(1)], mode: 'collect' }])
  expect(same[1]![0]).toMatchObject({ showlegend: false })
  const differ = collectLegends([{ traces: [outlined(1)], mode: 'collect' }, { traces: [outlined(2)], mode: 'collect' }])
  expect(hidden(differ)).toEqual([])
  const partial = { type: 'bar', x: [1], y: [1], name: 'Treated', marker: { color: 'red', line: { width: 1 } } }
  const half = collectLegends([{ traces: [partial], mode: 'collect' }, { traces: [{ ...partial }], mode: 'collect' }])
  expect(hidden(half)).toEqual([])
})
it('keeps entries that differ, arrays of colours, and non-collecting panels', () => {
  const out = collectLegends([
    { traces: [bar('T', 'red'), bar('T', 'blue'), bar('A', ['red'])], mode: 'collect' },
    { traces: [bar('A', ['red'])], mode: 'collect' },
    { traces: [bar('T', 'red')], mode: 'keep' },
  ])
  expect(hidden(out)).toEqual([])
})

describe('collection boundaries', () => {
  it('keeps red and blue entries with the same name independently toggleable', () => {
    const out = collectLegends([
      { traces: [bar('T', 'red'), bar('T', 'blue')], mode: 'collect' },
      { traces: [bar('T', 'red'), bar('T', 'blue')], mode: 'collect' },
    ])
    const [red1, blue1] = out[0]!; const [red2, blue2] = out[1]!
    expect(red2).toMatchObject({ showlegend: false, legendgroup: red1!.legendgroup })
    expect(blue2).toMatchObject({ showlegend: false, legendgroup: blue1!.legendgroup })
    expect(red1!.legendgroup).not.toBe(blue1!.legendgroup)
  })
  it('does not collect across sibling scopes', () => {
    const out = collectLegends([
      { traces: [bar('T', 'red')], mode: 'collect', scope: 1 },
      { traces: [bar('T', 'red')], mode: 'collect', scope: 2 },
    ])
    expect(hidden(out)).toEqual([])
  })
  it('namespaces existing groups per panel and never collects them', () => {
    const grouped = (name: string): Trace => ({ ...bar(name, 'red'), legendgroup: 'g' })
    const out = collectLegends([
      { traces: [grouped('A'), grouped('B')], mode: 'collect' },
      { traces: [grouped('A')], mode: 'collect' },
    ])
    expect(hidden(out)).toEqual([])
    expect(out[0]![0]!.legendgroup).toBe(out[0]![1]!.legendgroup)
    expect(out[0]![0]!.legendgroup).not.toBe(out[1]![0]!.legendgroup)
    expect(out[0]![0]!.legendgroup).not.toBe('g')
  })
  it('skips automatic colours, slice legends and hidden traces', () => {
    const cases: Trace[] = [
      { type: 'bar', x: [1], y: [1], name: 'T' },
      { type: 'pie', name: 'T', marker: { colors: ['red'] } },
      { ...bar('T', 'red'), visible: false },
      { ...bar('T', 'red'), showlegend: false },
      { ...bar('T', 'red'), opacity: 0.5 },
      { ...bar('T', 'red'), marker: { color: 'red', pattern: { shape: '/' } } },
    ]
    for (const trace of cases) {
      const out = collectLegends([{ traces: [trace], mode: 'collect' }, { traces: [{ ...trace }], mode: 'collect' }])
      expect(out.flat().filter(t => t.showlegend === false && trace.showlegend !== false)).toEqual([])
    }
  })
  it('pools legend-only duplicates, but never a visible: false one (K4)', () => {
    const shown = bar('T', 'red'), legendOnly = { ...bar('T', 'red'), visible: 'legendonly' }
    expect(hidden(collectLegends([{ traces: [legendOnly], mode: 'collect' }, { traces: [{ ...legendOnly }], mode: 'collect' }]))).toHaveLength(1)
    expect(hidden(collectLegends([{ traces: [shown], mode: 'collect' }, { traces: [legendOnly], mode: 'collect' }]))).toHaveLength(1)
    const off = { ...bar('T', 'red'), visible: false }
    expect(hidden(collectLegends([{ traces: [shown], mode: 'collect' }, { traces: [off], mode: 'collect' }]))).toEqual([])
    // The visibility a recipe gives wins over the source's.
    const revealed = collectLegends([{ traces: [shown], mode: 'collect' }, { traces: [off], mode: 'collect', visible: () => true }])
    expect(hidden(revealed)).toHaveLength(1)
    const removed = collectLegends([{ traces: [shown], mode: 'collect' }, { traces: [{ ...shown }], mode: 'collect', visible: () => false }])
    expect(hidden(removed)).toEqual([])
  })
  it("shows the visible member as a pooled entry's representative (K4)", () => {
    const legendOnly = { ...bar('T', 'red'), visible: 'legendonly' }, shown = bar('T', 'red')
    const out = collectLegends([{ traces: [legendOnly], mode: 'collect' }, { traces: [shown], mode: 'collect' }])
    expect(out[0]![0]).toMatchObject({ showlegend: false })
    expect(out[1]![0]).not.toHaveProperty('showlegend')
    expect(out[1]![0]!.legendgroup).toBe(out[0]![0]!.legendgroup)
    expect(isCollectedGroup(out[1]![0]!.legendgroup)).toBe(true)
    // With every member hidden in the legend, the first represents the entry.
    const all = collectLegends([{ traces: [legendOnly], mode: 'collect' }, { traces: [{ ...legendOnly }], mode: 'collect' }])
    expect(all[0]![0]).not.toHaveProperty('showlegend'); expect(all[1]![0]).toMatchObject({ showlegend: false })
  })
  it('keeps a line-only and a marker-only scatter apart', () => {
    const line: Trace = { type: 'scatter', x: [1], y: [1], mode: 'lines', name: 'T', line: { color: 'red' } }
    const marks: Trace = { type: 'scatter', x: [1], y: [1], mode: 'markers', name: 'T', marker: { color: 'red' } }
    expect(hidden(collectLegends([{ traces: [line], mode: 'collect' }, { traces: [marks], mode: 'collect' }]))).toEqual([])
    expect(hidden(collectLegends([{ traces: [line], mode: 'collect' }, { traces: [{ ...line }], mode: 'collect' }]))).toHaveLength(1)
  })
  it('keeps scatters apart when their outlines, fills or per-point styles differ', () => {
    const marks = (extra: Record<string, unknown>): Trace => ({ type: 'scatter', x: [1], y: [1], mode: 'markers', name: 'T', marker: { color: 'red', ...extra } })
    expect(hidden(collectLegends([{ traces: [marks({})], mode: 'collect' }, { traces: [marks({ line: { color: 'black', width: 3 } })], mode: 'collect' }]))).toEqual([])
    const line = (extra: Record<string, unknown>): Trace => ({ type: 'scatter', x: [1], y: [1], mode: 'lines', name: 'T', line: { color: 'red' }, ...extra })
    expect(hidden(collectLegends([{ traces: [line({})], mode: 'collect' }, { traces: [line({ fill: 'tozeroy' })], mode: 'collect' }]))).toEqual([])
    const sized = marks({ size: [1, 2] })
    expect(hidden(collectLegends([{ traces: [sized], mode: 'collect' }, { traces: [{ ...sized }], mode: 'collect' }]))).toEqual([])
  })
  it('namespaces numeric legend groups per panel, as Plotly reads them as text', () => {
    const out = collectLegends([
      { traces: [{ ...bar('A', 'red'), legendgroup: 1 }], mode: 'auto' },
      { traces: [{ ...bar('B', 'red'), legendgroup: 1 }], mode: 'auto' },
    ])
    expect(typeof out[0]![0]!.legendgroup).toBe('string')
    expect(out[0]![0]!.legendgroup).not.toBe(out[1]![0]!.legendgroup)
  })
  it('shares data arrays and leaves untouched traces as the same objects', () => {
    const plain: Trace = { type: 'scatter', x: [1, 2], y: [3, 4] }
    const out = collectLegends([{ traces: [plain], mode: 'collect' }])
    expect(out[0]![0]).toBe(plain)
  })
})

it('leaves typed per-point marker sizes uncollected', () => {
  const trace = { type: 'scatter', mode: 'markers', x: [1, 2], y: [1, 2], name: 'Dots', marker: { color: 'blue', size: new Float32Array([3, 8]) } }
  const out = collectLegends([{ traces: [trace, trace], mode: 'collect' }])
  expect(out[0]![1]!.showlegend).toBeUndefined()
})
