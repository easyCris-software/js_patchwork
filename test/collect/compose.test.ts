// Collection in compose (axis-collection plan, Task 7; spec §5, §6.1-§6.3).
import { describe, expect, it } from 'vitest'
import { keyFromAxisId } from '../../src/axes'
import { compose, composeRecipe, createRecipe, linkAxes, replaceSource, setAxisCollection, setTraceVisibility, wrap } from '../../src/index'
import type { ComposeMeta, ComposeResult, Figure, Layout } from '../../src/types'
import { recipeOf, tCol, tRow } from '../recipe/fixtures'
import { categoryX, fixedX, formatted, hiddenX, logY, otherData, p1, p5l, p6, shaped, size, xDomain } from './fixtures'
import { edgeRoom } from '../../src/collect/room'

const metaOf = (out: ComposeResult) => (out.layout.meta as { compose: ComposeMeta }).compose
const isObj = (v: unknown): v is Layout => typeof v === 'object' && v !== null && !Array.isArray(v)
const tied = (out: ComposeResult) => Object.entries(out.layout).filter(([k, v]) => /^[xy]axis\d*$/.test(k) && isObj(v) && 'matches' in v)
const axisRunsOf = (out: ComposeResult) => metaOf(out).collectedAxes!.filter(r => r.kind === 'axes')
/** The figure with extra settings on its x and y axes. */
const withXY = (figure: Figure, x: Layout, y: Layout): Figure =>
  ({ ...figure, layout: { ...figure.layout, xaxis: { ...(figure.layout?.xaxis as Layout), ...x }, yaxis: { ...(figure.layout?.yaxis as Layout), ...y } } })

describe('collection in compose', () => {
  it('a collected 2 × 2 hides interior labels, ties each run and records it', () => {
    const out = compose(wrap([p1, p1, p1, p1], { ncol: 2, axes: 'collect' }), size)
    const runs = axisRunsOf(out)
    expect(runs.map(r => [r.side, r.kept.panel, r.members.map(m => m.panel)])).toEqual([
      ['bottom', 'panel-3', ['panel-1', 'panel-3']], ['bottom', 'panel-4', ['panel-2', 'panel-4']],
      ['left', 'panel-1', ['panel-1', 'panel-2']], ['left', 'panel-3', ['panel-3', 'panel-4']]])
    expect(runs.every(r => r.group === 'root' && r.id === `root|axes|${r.side}|${r.kept.panel}`)).toBe(true)
    for (const r of runs) {
      expect((out.layout[keyFromAxisId(r.kept.output)] as Layout).showticklabels).toBeUndefined()
      for (const m of r.members) {
        if (m === r.kept) continue
        expect(out.layout[keyFromAxisId(m.output)]).toMatchObject({ showticklabels: false, ticks: '', showline: true, mirror: true, matches: r.kept.output })
      }
    }
  })

  it('collection with nothing to collect changes nothing but the meta field', () => {
    const keep = compose(wrap([p1, p6], { ncol: 2 })), on = compose(wrap([p1, p6], { ncol: 2, axes: 'collect', axisTitles: 'keep' }))
    const { collectedAxes, ...rest } = metaOf(on)
    expect(collectedAxes).toEqual([])
    expect({ ...on, layout: { ...on.layout, meta: { compose: rest } } }).toEqual(keep)
    expect(on.warnings).toEqual(keep.warnings)
    expect(metaOf(compose(wrap([p1], { axes: 'collect' }))).collectedAxes).toEqual([])
  })

  it('no options, or explicit keep: no new metadata and no change', () => {
    expect('collectedAxes' in metaOf(compose(wrap([p1, p1], { ncol: 2 })))).toBe(false)
    const { collectedAxes, ...rest } = metaOf(compose(wrap([p1, p1], { ncol: 2, axes: 'keep' })))
    expect(collectedAxes).toEqual([])
    expect(rest).toEqual(metaOf(compose(wrap([p1, p1], { ncol: 2 }))))
  })

  it('unequal plotting lengths keep an autorange run apart', () => {
    // The same traces, but one source draws its x axis on 80% of its panel: the lengths differ after remapping.
    const out = compose(wrap([xDomain(p1, [0, 0.8]), p1], { ncol: 1, axes: 'collect', axisTitles: 'keep' }), size)
    expect(axisRunsOf(out).filter(r => r.letter === 'x')).toEqual([])
    expect(tied(out)).toEqual([])
  })

  it('autoranged plots with different data keep their labels and raise axes-kept once', () => {
    const other = otherData(p1)
    const out = compose(wrap([p1, other, p1, other], { ncol: 2, axes: 'collect', axisTitles: 'keep' }), size)
    const kept = out.warnings.filter(w => w.code === 'axes-kept')
    expect(kept).toHaveLength(1)
    expect(kept[0]!.panels).toEqual(['panel-1', 'panel-2', 'panel-3', 'panel-4'])
    expect(kept[0]!.message).toContain('link their axes, or copy a range from a fixed one, to collect them')
    expect(axisRunsOf(out).filter(r => r.letter === 'y')).toEqual([])
  })

  it('unlike axes stay drawn and raise no warning', () => {
    const reference = fixedX(p1, [0, 40])
    const cases: Array<[Figure, 'x' | 'y']> = [[logY(reference), 'y'], [formatted(reference, '.2f'), 'y'], [categoryX(p1), 'x'], [fixedX(p1, [0, 50]), 'x']]
    for (const [unlike, letter] of cases) {
      // y runs go along a row (two columns); x runs go down a column (two rows)
      const out = compose(wrap([reference, unlike], { ncol: letter === 'y' ? 2 : 1, axes: 'collect', axisTitles: 'keep' }), size)
      expect(axisRunsOf(out).filter(r => r.letter === letter)).toEqual([])
      expect(out.warnings.map(w => w.code)).not.toContain('axes-kept')
    }
  })

  it('the x = 100 shape keeps both axes separate and untied', () => {
    const out = compose(wrap([p1, shaped(p1)], { ncol: 1, axes: 'collect', axisTitles: 'keep' }), size)
    expect(axisRunsOf(out).filter(r => r.letter === 'x')).toEqual([])
    expect(tied(out)).toEqual([])
  })

  it('a recipe link proves the scale; the link keeps its reference', () => {
    const linked = linkAxes(createRecipe(['a', 'b'], { ncol: 1 }), [
      { panel: 'p2', axis: 'x', revision: 'a', facts: { type: 'linear' } }, { panel: 'p3', axis: 'x', revision: 'b', facts: { type: 'linear' } }])
    const r = setAxisCollection(linked.recipe, 'g1', 'collect', 'keep')
    const out = composeRecipe(r, { a: p1, b: otherData(p1) }, size)
    expect(metaOf(out).activeLinkIds).toEqual([linked.id])
    expect(axisRunsOf(out).filter(r => r.letter === 'x').map(r => r.members.map(m => m.panel))).toEqual([['p2', 'p3']])
    expect(new Set(tied(out).map(([, v]) => (v as Layout).matches))).toEqual(new Set(['x']))
  })

  it('a link reaching outside the run blocks an autorange bridge', () => {
    const base = recipeOf(tRow(tCol('p2', 'p3'), 'p4'))
    const column = (base.root.children[0] as { id: string }).id
    const withShape = replaceSource(base, 'p4', 'b')
    const linked = linkAxes(withShape, [
      { panel: 'p3', axis: 'x', revision: 'a', facts: { type: 'linear' } }, { panel: 'p4', axis: 'x', revision: 'b', facts: { type: 'linear' } }]).recipe
    const out = composeRecipe(setAxisCollection(linked, column, 'collect', 'keep'), { a: p1, b: shaped(p1) }, size)
    expect(axisRunsOf(out).some(r => r.members.some(m => m.panel === 'p3'))).toBe(false)
  })

  it('a missing source breaks a run', () => {
    const r = setAxisCollection(createRecipe(['a', 'a', 'gone'], { ncol: 1 }), 'g1', 'collect')
    const out = composeRecipe(r, { a: p1 }, size)
    expect(out.warnings.map(w => w.code)).toContain('missing-source')
    expect(axisRunsOf(out).filter(r => r.letter === 'x').map(r => r.members.map(m => m.panel))).toEqual([['p2', 'p3']])
  })

  it('titles-only collection writes no ties', () => {
    const out = compose(wrap([p1, p1, p1, p1], { ncol: 2, axisTitles: 'collect' }), size)
    expect(tied(out)).toEqual([])
    expect(metaOf(out).collectedAxes!.length).toBeGreaterThan(0)
    expect(metaOf(out).collectedAxes!.every(r => r.kind === 'titles')).toBe(true)
  })

  it('a one-track title run blanks the duplicates and keeps the kept title', () => {
    const out = compose(wrap([p1, p1], { ncol: 1, axes: 'collect' }), size)
    const titles = metaOf(out).collectedAxes!.find(r => r.kind === 'titles' && r.letter === 'x')!
    expect(titles).toMatchObject({ side: 'bottom', kept: { panel: 'panel-2' }, title: 'native' })
    expect((out.layout[keyFromAxisId(titles.kept.output)] as Layout).title).toEqual({ text: 'mpg' })
    expect((out.layout[keyFromAxisId(titles.members[0]!.output)] as Layout).title).toEqual({ text: '' })
  })

  it('the 2 × 2 draws one x title under the bottom row and one y title beside the left column (Task 9)', () => {
    const out = compose(wrap([p1, p1, p1, p1], { ncol: 2, axes: 'collect' }), size)
    const owners = metaOf(out).annotations, notes = out.layout.annotations as Layout[]
    const shared = owners.flatMap((o, i) => (o.kind === 'axis-title' ? [{ owner: o, note: notes[i]! }] : []))
    expect(shared.map(s => s.note.text).sort()).toEqual(['disp', 'mpg'])
    const rects = Object.fromEntries(metaOf(out).panels.map(p => [p.id, p.rect]))
    const mpg = shared.find(s => s.note.text === 'mpg')!.note, disp = shared.find(s => s.note.text === 'disp')!.note
    expect(mpg.x).toBeCloseTo((rects['panel-3']!.x0 + rects['panel-4']!.x1) / 2, 12)
    expect(mpg).toMatchObject({ xref: 'paper', yref: 'paper', y: rects['panel-3']!.y0, yanchor: 'top', xanchor: 'center', showarrow: false })
    expect(disp.y).toBeCloseTo((rects['panel-1']!.y1 + rects['panel-3']!.y0) / 2, 12)
    expect(disp).toMatchObject({ x: rects['panel-1']!.x0, xanchor: 'right', textangle: -90 })
    expect((mpg.yshift as number) < 0 && (disp.xshift as number) < 0).toBe(true)
    for (const k of ['xaxis', 'xaxis2', 'xaxis3', 'xaxis4', 'yaxis', 'yaxis2', 'yaxis3', 'yaxis4']) expect((out.layout[k] as Layout).title).toMatchObject({ text: '' })
    const titleRuns = metaOf(out).collectedAxes!.filter(r => r.kind === 'titles')
    expect(titleRuns.map(r => r.title)).toEqual(['annotation', 'annotation'])
    expect(shared.map(s => (s.owner as { run: string }).run).sort()).toEqual(titleRuns.map(r => r.id).sort())
  })

  it('a shared title stands at the drawn axes: the members\' domains, not their cells (review P2)', () => {
    const inset = withXY(p1, { domain: [0.3, 0.9] }, { domain: [0.25, 1] })
    const out = compose(wrap([inset, inset, inset, inset], { ncol: 2, axisTitles: 'collect' }), size)
    const notes = out.layout.annotations as Layout[]
    const note = (text: string) => notes[metaOf(out).annotations.findIndex((o, i) => o.kind === 'axis-title' && notes[i]!.text === text)]!
    const domain = (panel: number, letter: 'x' | 'y') => (out.layout[keyFromAxisId(metaOf(out).panels[panel]!.axisMap[letter]!)] as Layout).domain as [number, number]
    expect(note('mpg').x).toBeCloseTo((domain(2, 'x')[0] + domain(3, 'x')[1]) / 2, 12)
    expect(note('mpg').y).toBeCloseTo(domain(2, 'y')[0], 12)
    expect(note('disp').y).toBeCloseTo((domain(2, 'y')[0] + domain(0, 'y')[1]) / 2, 12)
    expect(note('disp').x).toBeCloseTo(domain(0, 'x')[0], 12)
  })

  it('an explicit title standoff sets the shared title\'s distance past the labels, as it does natively (review P2)', () => {
    const shift = (standoff?: number) => {
      const p = standoff === undefined ? p1 : withXY(p1, { title: { text: 'mpg', standoff } }, {})
      const out = compose(wrap([p, p], { ncol: 2, axisTitles: 'collect' }), { ...size, margin: { b: 160 } })
      const notes = out.layout.annotations as Layout[]
      return -(notes[metaOf(out).annotations.findIndex((o, i) => o.kind === 'axis-title' && notes[i]!.text === 'mpg')]!.yshift as number)
    }
    const labels = edgeRoom(p1, 'bottom', { labels: false, title: true })! - 6
    expect([shift(0), shift(75)]).toEqual([labels, labels + 75])
    expect(shift()).toBe(labels + 3)
  })

  it('labels whose size cannot be estimated keep titles native and the gap as it was (review P2)', () => {
    for (const [name, x] of [
      ['rotated', { tickangle: 45 }], ['multi-line', { tickvals: [15, 25], ticktext: ['fifteen<br>mpg', '25'] }],
      ['strings Plotly may rotate', { type: 'category' }], ['default date labels', { type: 'date' }],
    ] as const) {
      const p = withXY(p1, x, {})
      expect(edgeRoom(p, 'bottom', { labels: false, title: true }), name).toBeUndefined()
      const out = compose(wrap([p, p, p, p], { ncol: 2, axisTitles: 'collect' }), size)
      expect(metaOf(out).collectedAxes!.filter(r => r.letter === 'x').map(r => r.title), name).toEqual(['native', 'native'])
    }
    expect(edgeRoom(withXY(p1, { tickangle: 0 }, {}), 'bottom', { labels: false, title: true })).toBeDefined()
    // a formatted date held level (at the automatic angle Plotly may rotate it: second maintainer review P2)
    expect(edgeRoom(withXY(p1, { type: 'date', tickformat: '%Y', tickangle: 0 }, {}), 'bottom', { labels: false, title: true })).toBeDefined()
    expect(edgeRoom(withXY(p1, {}, { tickangle: -30 }), 'left', { labels: false, title: true })).toBeUndefined()
  })

  it('formatted y labels, and x string data with line breaks, cannot be estimated either (review gate)', () => {
    for (const y of [{ tickformat: '$,.0f' }, { tickprefix: '$' }, { ticksuffix: ' kg' }, { exponentformat: 'e' }, { showexponent: 'none' }, { separatethousands: true }]) {
      expect(edgeRoom(withXY(p1, {}, y), 'left', { labels: false, title: true }), JSON.stringify(y)).toBeUndefined()
      const p = withXY(p1, {}, y)
      const out = compose(wrap([p, p, p, p], { ncol: 2, axisTitles: 'collect' }), size)
      expect(metaOf(out).collectedAxes!.filter(r => r.letter === 'y').map(r => r.title), JSON.stringify(y)).toEqual(['native', 'native'])
    }
    expect(edgeRoom(withXY(p1, {}, { exponentformat: 'B', showexponent: 'all', separatethousands: false }), 'left', { labels: false, title: true })).toBeDefined()
    const broken: Figure = { ...p1, data: [{ type: 'scatter', x: ['one<br>two', 'three'], y: [1, 2] }], layout: { ...p1.layout, xaxis: { ...(p1.layout?.xaxis as Layout), tickangle: 0 } } }
    expect(edgeRoom(broken, 'bottom', { labels: false, title: true })).toBeUndefined()
  })

  it('x labels Plotly can draw on two lines or rotate cannot be estimated (review gate A3)', () => {
    const data = (x: unknown[], xaxis: Layout = {}): Figure => ({ data: [{ type: 'scatter', x: x as number[], y: [1, 2, 3] }], layout: { xaxis: { tickangle: 0, ...xaxis } } })
    for (const [name, figure] of [
      ['inferred multicategory', data([['2019', '2019', '2020'], ['Q1', 'Q2', 'Q1']])],
      ['date strings, no type', data(['2020-01-01', '2020-02-01', '2020-03-01'])],
      ['Date objects, no type', data([new Date(0), new Date(1e10), new Date(2e10)])],
      ["a date axis with Plotly's empty tickformat", data([1, 2, 3], { type: 'date', tickformat: '' })],
      ['a numeric-string angle', data([1, 2, 3], { tickangle: '45' })],
      ['a break in the prefix', data([1, 2, 3], { tickprefix: 'a<br>' })],
    ] as const) expect(edgeRoom(figure, 'bottom', { labels: false, title: true }), name).toBeUndefined()
    expect(edgeRoom(data([1, 2, 3]), 'bottom', { labels: false, title: true })).toBeDefined()
  })

  it('formatted x numbers Plotly may rotate, label aliases and multi-line titles cannot be estimated (second maintainer review P2)', () => {
    const room = (figure: Figure, side: 'bottom' | 'left') => edgeRoom(figure, side, { labels: false, title: true })
    // A format makes x numbers wider than the estimate knows, so at the automatic angle Plotly may rotate them.
    for (const x of [{ tickprefix: 'distance travelled ' }, { ticksuffix: ' km' }, { tickformat: ',.2f' }, { separatethousands: true }, { exponentformat: 'e' }, { type: 'date', tickformat: '%d %B %Y' }])
      expect(room(withXY(p1, x, {}), 'bottom'), JSON.stringify(x)).toBeUndefined()
    expect(room(withXY(p1, { tickprefix: 'distance travelled ', tickangle: 0 }, {}), 'bottom'), 'held level, one line').toBeDefined()
    // An alias can add a line, or widen labels Plotly may then rotate; on y it changes the width the estimate reads.
    expect(room(withXY(p1, { tickangle: 0, labelalias: { 20: 'twenty<br>mpg' } }, {}), 'bottom')).toBeUndefined()
    expect(room(withXY(p1, { labelalias: { 20: 'twenty' } }, {}), 'bottom')).toBeUndefined()
    expect(room(withXY(p1, { tickangle: 0, labelalias: { 20: 'twenty' } }, {}), 'bottom')).toBeDefined()
    expect(room(withXY(p1, {}, { labelalias: { 200: 'two hundred' } }), 'left')).toBeUndefined()
    // A title of several lines: its own room is unknown, and a shared one stays native.
    const multi = withXY(p1, { title: { text: 'miles<br>per<br>gallon' } }, {})
    expect(edgeRoom(multi, 'bottom', { labels: false, title: false })).toBeUndefined()
    // Plotly breaks a line at any br tag, `</br>` and `<br/>` included (second review gate)
    for (const text of ['miles</br>per gallon', 'miles<br/>per gallon', 'miles<BR class="a">per gallon'])
      expect(edgeRoom(withXY(p1, { title: { text } }, {}), 'bottom', { labels: false, title: false }), text).toBeUndefined()
    const out = compose(wrap([multi, multi], { ncol: 2, axisTitles: 'collect' }), { ...size, margin: { b: 160 } })
    expect(metaOf(out).annotations.filter(o => o.kind === 'axis-title')).toEqual([])
    expect(metaOf(out).panels.map(p => ((out.layout[keyFromAxisId(p.axisMap.x!)] as Layout).title as Layout).text), 'each plot keeps its own').toEqual(['miles<br>per<br>gallon', 'miles<br>per<br>gallon'])
  })

  it('y category labels with a prefix or suffix, or numbers drawn as categories, cannot be estimated (second review gate)', () => {
    const room = (y: Layout, figure: Figure = p1) => edgeRoom(withXY(figure, {}, y), 'left', { labels: false, title: true })
    const words: Figure = { ...p1, data: [{ type: 'scatter', x: [1, 2], y: ['low', 'high'] as never }] }
    expect(room({}, words)).toBeDefined()
    expect(room({ tickprefix: 'level: ' }, words)).toBeUndefined()
    expect(room({ ticksuffix: ' (band)' }, words)).toBeUndefined()
    expect(room({ type: 'category' })).toBeUndefined() // p1's numbers, drawn as category text
    const dates: Figure = { ...p1, data: [{ type: 'scatter', x: [1, 2], y: ['2020-01-01', '2020-02-01'] as never }] }
    expect(room({}, dates), 'dates inferred from the data, drawn as Plotly formats them').toBeUndefined()
    const dateObjects: Figure = { ...p1, data: [{ type: 'scatter', x: [1, 2], y: [new Date(2020, 0, 1), new Date(2020, 5, 1)] as never }] }
    expect(room({}, dateObjects), 'Date objects too').toBeUndefined()
    const years: Figure = { ...p1, data: [{ type: 'bar', orientation: 'h', x: [3, 5], y: new Float64Array([2019, 2020]) as never }] }
    expect(room({ type: 'category' }, years), 'typed-array numbers drawn as categories').toBeUndefined()
    expect(room({ tickprefix: 'level: ', tickvals: [1, 2], ticktext: ['a', 'b'] }, words), 'ticktext takes no prefix').toBeDefined()
  })

  it('tickformatstops format labels too: formatted, and their breaks count as lines (second review gate)', () => {
    const stops = (value: string) => [{ dtickrange: [null, null], value }]
    expect(edgeRoom(withXY(p1, {}, { tickformatstops: stops('$,.2f') }), 'left', { labels: false, title: true })).toBeUndefined()
    expect(edgeRoom(withXY(p1, { type: 'date', tickformat: '%Y', tickangle: 0, tickformatstops: stops('%b<br>%Y') }, {}), 'bottom', { labels: false, title: true })).toBeUndefined()
    expect(edgeRoom(withXY(p1, { tickformatstops: stops('.2f') }, {}), 'bottom', { labels: false, title: true }), 'formatted x at the automatic angle').toBeUndefined()
    expect(edgeRoom(withXY(p1, { tickformatstops: [] }, {}), 'bottom', { labels: false, title: true }), 'no stops, no format').toBeDefined()
  })

  it('numbers written as text are read as Plotly reads them: standoffs, tick lengths and font sizes (second review gate)', () => {
    const room = (x: Layout) => edgeRoom(withXY(p1, x, {}), 'bottom', { labels: false, title: true })!
    expect(room({ ticklabelstandoff: '20' })).toBe(room({ ticklabelstandoff: 20 }))
    expect(room({ ticks: 'outside', ticklen: '30' })).toBe(room({ ticks: 'outside', ticklen: 30 }))
    expect(room({ tickfont: { size: '20' } })).toBe(room({ tickfont: { size: 20 } }))
    // a shared title's standoff and font size written as text
    const shift = (title: Layout) => {
      const p = withXY(p1, { title: { text: 'mpg', ...title } }, {})
      const out = compose(wrap([p, p], { ncol: 2, axisTitles: 'collect' }), { ...size, margin: { b: 160 } })
      const notes = (out.layout.annotations ?? []) as Layout[]
      const note = notes[metaOf(out).annotations.findIndex((o, i) => o.kind === 'axis-title' && notes[i]!.text === 'mpg')]
      return note === undefined ? undefined : -(note.yshift as number)
    }
    expect(shift({ standoff: '40' })).toBe(shift({ standoff: 40 }))
    const tight = (font: Layout) => compose(wrap([withXY(p1, { title: { text: 'mpg', font } }, {}), withXY(p1, { title: { text: 'mpg', font } }, {})], { ncol: 2, axisTitles: 'collect' }), { ...size, margin: { b: 40 } })
    const shared = (out: ComposeResult) => metaOf(out).annotations.filter(o => o.kind === 'axis-title').length
    expect(shared(tight({ size: '40' })), 'a 40 px title written as text does not fit 40 px either').toBe(shared(tight({ size: 40 })))
  })

  it('an explicit label standoff counts toward the room; a negative one never shrinks it (second maintainer review P2)', () => {
    const room = (figure: Figure, side: 'bottom' | 'left') => edgeRoom(figure, side, { labels: false, title: true })!
    expect(room(withXY(p1, { ticklabelstandoff: 12 }, {}), 'bottom')).toBe(room(p1, 'bottom') + 12)
    expect(room(withXY(p1, {}, { ticklabelstandoff: 12 }), 'left')).toBe(room(p1, 'left') + 12)
    expect(room(withXY(p1, { ticklabelstandoff: -12 }, {}), 'bottom')).toBe(room(p1, 'bottom'))
    expect(edgeRoom(withXY(p1, { ticklabelstandoff: 12 }, {}), 'bottom', { labels: true, title: true }), 'hidden labels take no standoff').toBe(0)
  })

  it('members drawn on different edges keep native titles; ticks of a source-hidden member count (review gate A4)', () => {
    const inset = withXY(p1, {}, { domain: [0.3, 1] })
    const out = compose(wrap([inset, p1], { nrow: 1, axisTitles: 'collect' }), size)
    expect(metaOf(out).annotations.filter(o => o.kind === 'axis-title')).toEqual([])
    expect(metaOf(out).panels.map(p => ((out.layout[keyFromAxisId(p.axisMap.x!)] as Layout).title as Layout).text)).toEqual(['mpg', 'mpg'])
    const ticked = withXY(p1, { showticklabels: false, ticks: 'outside', ticklen: 30 }, {})
    const shared = compose(wrap([p1, ticked], { nrow: 1, axisTitles: 'collect' }), { ...size, margin: { b: 120 } })
    const notes = shared.layout.annotations as Layout[]
    const note = notes[metaOf(shared).annotations.findIndex((o, i) => o.kind === 'axis-title' && notes[i]!.text === 'mpg')]!
    expect(-(note.yshift as number), 'clears the 30 px ticks').toBeGreaterThanOrEqual(30)
  })

  it('a shared title that would leave the figure stays native: one plot per column keeps its own (Task 9, M4 gate)', () => {
    const tight = compose(wrap([p1, p1], { ncol: 2, axes: 'collect' }), { ...size, margin: { b: 4 } })
    expect(metaOf(tight).collectedAxes!.filter(r => r.kind === 'titles' && r.letter === 'x'), 'two single-plot columns form no run').toEqual([])
    expect(metaOf(tight).panels.map(p => (tight.layout[keyFromAxisId(p.axisMap.x!)] as Layout).title)).toEqual([{ text: 'mpg' }, { text: 'mpg' }])
    expect(metaOf(tight).annotations.some(o => o.kind === 'axis-title')).toBe(false)
  })

  it('a stretched title with no room falls back to one native title per track (long-axis-labels, M4 gate)', () => {
    // At the fixed 60 px left margin: an automatic margin gives the title room (auto-margins plan, Task 4).
    const out = compose(wrap([p5l, p5l, p5l, p6], { ncol: 2, nrow: 2, axes: 'collect' }), { ...size, margin: { l: 60 } })
    const yTitles = metaOf(out).panels.map(p => (out.layout[keyFromAxisId(p.axisMap.y!)] as Layout).title)
    expect(yTitles.map(t => (isObj(t) ? t.text : t))).toEqual(['disp', '', 'disp', ''])
    const runs = metaOf(out).collectedAxes!.filter(r => r.kind === 'titles' && r.letter === 'y')
    const ids = metaOf(out).panels.map(p => p.id)
    expect(runs.map(r => [r.title, r.kept.panel, r.members.map(m => m.panel)])).toEqual([
      ['native', ids[0], [ids[0], ids[1]]], ['native', ids[2], [ids[2], ids[3]]]])
    expect(metaOf(out).annotations.filter(o => o.kind === 'axis-title').map(o => (o as { run: string }).run).some(r => r.includes('|left|'))).toBe(false)
  })

  it('an invisible axis never keeps a title run (M2 gate)', () => {
    const invisible = { ...p1, layout: { ...p1.layout, xaxis: { ...(p1.layout!.xaxis as Layout), visible: false } } }
    const out = compose(wrap([p1, invisible], { ncol: 1, axes: 'collect' }), size)
    expect(metaOf(out).collectedAxes!.filter(r => r.kind === 'titles' && r.letter === 'x')).toEqual([])
    expect((out.layout.xaxis as Layout).title).toEqual({ text: 'mpg' }) // the visible plot keeps its own title
  })

  it('a shared title clears the widest labels on its edge, not just the kept one\'s (M2 gate)', () => {
    // A y title run down one column: p1 keeps it, but p5l's long labels stand on the same left edge.
    const out = compose(wrap([p1, p5l], { ncol: 1, axisTitles: 'collect' }), { ...size, margin: { l: 300 } })
    const run = metaOf(out).collectedAxes!.find(r => r.kind === 'titles' && r.letter === 'y')!
    expect(run.title).toBe('annotation')
    const note = (out.layout.annotations as Layout[])[metaOf(out).annotations.findIndex(o => o.kind === 'axis-title' && o.run === run.id)]!
    expect(-(note.xshift as number)).toBeGreaterThanOrEqual(edgeRoom(p5l, 'left', { labels: false, title: true })! - 3)
    // with a fixed 60 px margin the same title cannot clear p5l's labels, so each row keeps its own (M4 gate); an
    // automatic margin would grow to give it room (auto-margins plan, Task 4)
    const tight = compose(wrap([p1, p5l], { ncol: 1, axisTitles: 'collect' }), { ...size, margin: { l: 60 } })
    expect(metaOf(tight).collectedAxes!.find(r => r.kind === 'titles' && r.letter === 'y')).toBeUndefined()
    expect(metaOf(tight).panels.map(p => ((tight.layout[keyFromAxisId(p.axisMap.y!)] as Layout).title as Layout).text)).toEqual(['disp', 'disp'])
  })

  it('room and shared titles follow the figure font (M2 gate)', () => {
    const big = (f: Figure): Figure => ({ ...f, layout: { ...f.layout, font: { size: 16 } } })
    const out = compose(wrap([big(p1), big(p1), big(p1), big(p1)], { ncol: 2, axes: 'collect' }), { ...size, margin: { l: 120, b: 120 } })
    const notes = (out.layout.annotations as Layout[]).filter((_, i) => metaOf(out).annotations[i]!.kind === 'axis-title')
    for (const note of notes) expect((note.font as Layout).size).toBe(19) // Plotly's axis title: round(1.2 × 16)
    // a size written as text is the same number to Plotly (second review gate)
    const text = (f: Figure): Figure => ({ ...f, layout: { ...f.layout, font: { size: '16' } } })
    const out2 = compose(wrap([text(p1), text(p1), text(p1), text(p1)], { ncol: 2, axes: 'collect' }), { ...size, margin: { l: 120, b: 120 } })
    const notes2 = (out2.layout.annotations as Layout[]).filter((_, i) => metaOf(out2).annotations[i]!.kind === 'axis-title')
    expect(notes2.map(n => (n.font as Layout).size)).toEqual(notes.map(n => (n.font as Layout).size))
    const disp = notes.find(n => n.text === 'disp')!
    expect(-(disp.xshift as number)).toBeGreaterThanOrEqual(5 + 0.6 * 16 * 4) // ticks plus four 16 px characters
  })

  it('a missing source in the middle breaks the run (Review Focus 2)', () => {
    const r = setAxisCollection(createRecipe(['a', 'gone', 'a'], { ncol: 1 }), 'g1', 'collect')
    const out = composeRecipe(r, { a: p1 }, size)
    expect(axisRunsOf(out).filter(r => r.letter === 'x')).toEqual([])
  })

  it('a source-hidden member keeps its settings and breaks the run; a null keeper end is skipped', () => {
    const middle = compose(wrap([p1, hiddenX(p1), p1], { ncol: 1, axes: 'collect', axisTitles: 'keep' }), size)
    expect(axisRunsOf(middle).filter(r => r.letter === 'x')).toEqual([])
    expect((middle.layout.xaxis2 as Layout).showticklabels).toBe(false)
    expect((middle.layout.xaxis as Layout).showticklabels).toBeUndefined()
    const end = compose(wrap([p1, p1, hiddenX(p1)], { ncol: 1, axes: 'collect', axisTitles: 'keep' }), size)
    expect(axisRunsOf(end).filter(r => r.letter === 'x').map(r => [r.kept.panel, r.members.map(m => m.panel)])).toEqual([['panel-2', ['panel-1', 'panel-2']]])
  })
})

describe('scale safety in compose (review P1)', () => {
  it('a panel with a second x axis keeps its y axis and its titles out of every run', () => {
    const stacked = (second: boolean): Figure => ({
      data: [{ type: 'scatter', showlegend: false, x: [1, 2, 3], y: [3, 6, 9], stackgroup: 'one' }, { type: 'scatter', showlegend: false, x: [1, 2, 3], y: [3, 6, 9], stackgroup: 'one', ...(second && { xaxis: 'x2' }) }],
      layout: { xaxis: { title: { text: 'x' } }, yaxis: { title: { text: 'y' } }, ...(second && { xaxis2: { overlaying: 'x', side: 'top' } }) },
    })
    expect(metaOf(compose(wrap([stacked(false), stacked(true)], { nrow: 1, axes: 'collect' }), size)).collectedAxes).toEqual([])
    expect(axisRunsOf(compose(wrap([stacked(false), stacked(false)], { nrow: 1, axes: 'collect' }), size)).map(r => r.letter), 'the same panels without the second axis collect y').toEqual(['y'])
  })
})

describe('legend clicks and automatic ranges (second maintainer review)', () => {
  it('a trace the recipe reveals is listed at its final visibility: the axes stay apart (second review gate)', () => {
    const a: Figure = { data: [{ type: 'scatter', mode: 'markers', name: 'far', visible: false, x: [1, 50], y: [1, 50] }, { type: 'scatter', mode: 'markers', showlegend: false, x: [1, 2], y: [1, 2] }], layout: { showlegend: true } }
    let r = setAxisCollection(createRecipe(['a', 'a'], { ncol: 1 }), 'g1', 'collect')
    for (const p of ['p2', 'p3']) r = setTraceVisibility(r, p, 'index:' + JSON.stringify(['a', 0]), true)
    const out = composeRecipe(r, { a }, size)
    expect(out.data.filter(t => t.name === 'far').map(t => t.visible)).toEqual([true, true])
    expect((metaOf(out).collectedAxes ?? []).filter(r => r.kind === 'axes')).toEqual([])
  })

  it('a listed shape in a trace\'s legend group reaches the trace: the axes stay apart (second review gate)', () => {
    const banded: Figure = {
      data: [{ type: 'scatter', mode: 'markers', showlegend: false, legendgroup: 'far', x: [1, 50], y: [1, 50] }, { type: 'scatter', mode: 'markers', showlegend: false, x: [1, 2], y: [1, 2] }],
      layout: { shapes: [{ type: 'line', xref: 'paper', yref: 'paper', x0: 0, x1: 1, y0: 1, y1: 1, showlegend: true, legendgroup: 'far', name: 'far points' }] },
    }
    expect((metaOf(compose(wrap([banded, banded], { ncol: 1, axes: 'collect' }), size)).collectedAxes ?? []).filter(r => r.kind === 'axes')).toEqual([])
  })

  // Two listed traces: Plotly draws the plot's legend, and a click on `far` can hide it in one plot alone.
  const toggly: Figure = {
    data: [{ type: 'scatter', mode: 'markers', name: 'near', x: [1, 2], y: [1, 2] }, { type: 'scatter', mode: 'markers', name: 'far', x: [1, 50], y: [1, 50] }],
    layout: { xaxis: { title: { text: 'x' } }, yaxis: { title: { text: 'y' } } },
  }
  const runsOf = (out: ComposeResult) => (metaOf(out).collectedAxes ?? []).filter(r => r.kind === 'axes').length

  it('composeRecipe declines automatic ranges a legend click could change, as compose() does', () => {
    const r = setAxisCollection(createRecipe(['a', 'a'], { ncol: 1 }), 'g1', 'collect')
    expect(runsOf(composeRecipe(r, { a: toggly }, size))).toBe(0)
    expect(runsOf(compose(wrap([toggly, toggly], { ncol: 1, axes: 'collect' }), size))).toBe(0)
  })

  it('fixed ranges and explicit links still collect beside a clickable legend', () => {
    const fixed = withXY(toggly, { type: 'linear', range: [0, 60] }, { type: 'linear', range: [0, 60] })
    const r = setAxisCollection(createRecipe(['a', 'a'], { ncol: 1 }), 'g1', 'collect')
    expect(runsOf(composeRecipe(r, { a: fixed }, size))).toBeGreaterThan(0)
    const linked = linkAxes(createRecipe(['a', 'a'], { ncol: 1 }), [
      { panel: 'p2', axis: 'x', revision: 'a', facts: { type: 'linear' } }, { panel: 'p3', axis: 'x', revision: 'a', facts: { type: 'linear' } }])
    expect(runsOf(composeRecipe(setAxisCollection(linked.recipe, 'g1', 'collect'), { a: toggly }, size))).toBeGreaterThan(0)
  })
})

describe('the calendar date ends are read in (second review gate)', () => {
  it('a world calendar one panel sets becomes the figure\'s, so other panels\' date strings prove nothing', () => {
    const dated = (layout: Layout = {}): Figure => ({ data: [{ type: 'scatter', mode: 'markers', x: ['2000-01-05', '2000-01-20'], y: [1, 2] }], layout: { xaxis: { type: 'date', range: ['2000-01-01', '2000-01-31'] }, ...layout } })
    const plain: Figure = { data: [{ type: 'scatter', mode: 'markers', x: [1, 2], y: [1, 2] }], layout: { calendar: 'ethiopian' } }
    const xRunsOf = (out: ComposeResult) => (metaOf(out).collectedAxes ?? []).filter(r => r.kind === 'axes' && r.letter === 'x').length
    expect(xRunsOf(compose(wrap([dated(), dated(), plain], { ncol: 1, axes: 'collect' }), size))).toBe(0)
    expect(xRunsOf(compose(wrap([dated(), dated()], { ncol: 1, axes: 'collect' }), size)), 'Gregorian throughout').toBe(1)
    // an axis that names its own Gregorian calendar keeps it whatever the figure's
    const own = dated({ xaxis: { type: 'date', range: ['2000-01-01', '2000-01-31'], calendar: 'gregorian' } })
    expect(xRunsOf(compose(wrap([own, own, plain], { ncol: 1, axes: 'collect' }), size))).toBe(1)
  })
})

describe('data compared by content in compose (final review)', () => {
  const panel = (x: ArrayLike<number | string>, y: ArrayLike<number>): Figure => ({ data: [{ type: 'scatter', mode: 'markers', x, y }], layout: {} })
  const xs = Array.from({ length: 200 }, (_, i) => i), ys = Array.from({ length: 200 }, (_, i) => Math.sin(i))
  const xRuns = (out: ComposeResult) => axisRunsOf(out).filter(r => r.letter === 'x').length

  it('separate arrays with equal values collect; a typed array equals a plain one', () => {
    expect(xRuns(compose(wrap([panel([...xs], [...ys]), panel([...xs], Float64Array.from(ys))], { ncol: 1, axes: 'collect' }), size))).toBe(1)
  })

  it('one differing last value, or a number against its string, keeps the labels', () => {
    const changed = [...ys]
    changed[199] = 5
    expect(xRuns(compose(wrap([panel(xs, ys), panel(xs, changed)], { ncol: 1, axes: 'collect' }), size))).toBe(0)
    const text = xs.map((v, i) => (i === 7 ? String(v) : v))
    expect(xRuns(compose(wrap([panel(xs, ys), panel(text, ys)], { ncol: 1, axes: 'collect' }), size))).toBe(0)
  })

  it('NaN and the infinities are their own values, not null: Plotly can draw NaN as a category (review gate A5)', () => {
    const cats = (last: number | null): Figure => ({ data: [{ type: 'scatter', mode: 'markers', x: ['a', 'b', 'c', last] as never, y: [1, 2, 3, 4] }], layout: {} })
    expect(xRuns(compose(wrap([cats(NaN), cats(null)], { ncol: 1, axes: 'collect' }), size))).toBe(0)
    expect(xRuns(compose(wrap([cats(Infinity), cats(null)], { ncol: 1, axes: 'collect' }), size))).toBe(0)
    expect(xRuns(compose(wrap([cats(NaN), cats(NaN)], { ncol: 1, axes: 'collect' }), size))).toBe(1)
  })

  it('a NaN is never the text the comparison once wrote for it (second maintainer review P2)', () => {
    const cats = (last: unknown): Figure => ({ data: [{ type: 'scatter', mode: 'markers', x: ['a', 'b', 'c', last] as never, y: [1, 2, 3, 4] }], layout: {} })
    expect(xRuns(compose(wrap([cats(NaN), cats('\u0000NaN')], { ncol: 1, axes: 'collect' }), size))).toBe(0)
    expect(xRuns(compose(wrap([cats(Infinity), cats('\u0000Infinity')], { ncol: 1, axes: 'collect' }), size))).toBe(0)
  })

  it('no string in a trace reads as the token standing for an array (second maintainer review P2)', () => {
    // Plotly ignores a string x and draws the second plot at x = 0, 1; the first draws at x = 1, 2.
    const first: Figure = { data: [{ type: 'scatter', mode: 'markers', x: [1, 2], y: [3, 4] }], layout: {} }
    const second: Figure = { data: [{ type: 'scatter', mode: 'markers', x: '\u0000data:0' as never, y: [3, 4] }], layout: {} }
    expect(xRuns(compose(wrap([first, second], { ncol: 1, axes: 'collect' }), size))).toBe(0)
  })

  it('the sample hash only picks what to compare: a difference between samples still counts; -0 and 0 match (maintainer review)', () => {
    const long = Array.from({ length: 1000 }, (_, i) => i), y = Array.from({ length: 1000 }, (_, i) => Math.cos(i))
    const between = [...y]
    between[500] = 99 // between two sampled positions
    expect(xRuns(compose(wrap([panel(long, y), panel(long, between)], { ncol: 1, axes: 'collect' }), size))).toBe(0)
    const zero = [...y], negative = [...y]
    zero[500] = 0
    negative[500] = -0
    expect(xRuns(compose(wrap([panel(long, zero), panel([...long], negative)], { ncol: 1, axes: 'collect' }), size)), '-0 and 0 write alike').toBe(1)
    const nan = [...y] as Array<number | null>, nul = [...y] as Array<number | null>
    nan[3] = NaN
    nul[3] = null
    expect(xRuns(compose(wrap([panel(long, nan as number[]), panel([...long], nul as number[])], { ncol: 1, axes: 'collect' }), size)), 'NaN is not null (review gate A5)').toBe(0)
    expect(xRuns(compose(wrap([panel(long, nan as number[]), panel([...long], [...nan] as number[])], { ncol: 1, axes: 'collect' }), size)), 'NaN equals NaN').toBe(1)
  })
})
