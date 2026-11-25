import { expect, it } from 'vitest'
import { compose, plot, wrap } from '../../src/index'
import { composeRecipe } from '../../src/recipe/compose-recipe'
import { createRecipe } from '../../src/recipe/create'
import { addNote, setAxisRange, setAxisTitle, setFigureText, setPanelTitle, setShapeVisibility, setSliceVisibility, setSourceAnnotation, setTraceVisibility } from '../../src/recipe/edits'
import { addPanel, removePanel, swapNodes } from '../../src/recipe/structure'
import { ownerKey } from '../../src/recipe/sources'
import { updatePanel } from '../../src/recipe/tree'
import type { AxisFacts, Recipe } from '../../src/recipe/types'
import type { Figure, Layout, SlotMeta } from '../../src/types'
import { deepFreeze } from '../helpers'
import { annotationTexts, dose, recipeOf, sources, tCol, tRow } from './fixtures'

const omitMeta = ({ meta, ...rest }: Layout) => rest
it('matches compose() for a recipe without edits', () => {
  const s = sources(), r = createRecipe(['a', 'b'])
  const direct = compose(wrap([plot(s.a as Figure, { id: 'p2' }), plot(s.b as Figure, { id: 'p3' })]), { panelOrder: ['p2', 'p3'] })
  const built = composeRecipe(r, s)
  expect(built.data).toEqual(direct.data); expect(omitMeta(built.layout)).toEqual(omitMeta(direct.layout))
})
it('applies titles, axis titles with their font, ranges, layered style and annotation patches', () => {
  let r = createRecipe(['b'])
  r = setPanelTitle(r, 'p2', 'Dose response'); r = setAxisTitle(r, 'p2', 'y2', 'Dose (mg)')
  r = setAxisRange(r, 'p2', 'y', [0, 10]); r = setAxisRange(r, 'p2', 'y2', 'auto')
  r = updatePanel(r, 'p2', p => ({ ...p, axisStyle: { y: { gridcolor: 'red', zeroline: null } } }))
  const b = dose(), font = { size: 17 }
  const source = { ...b, layout: { ...b.layout, yaxis2: { ...b.layout!.yaxis2 as Layout, title: { text: 'Before', font } },
    annotations: [{name: 'measurement', text: 'Before', x: 1, y: 2}] } }
  r = setSourceAnnotation(r, 'p2', 'name:measurement', { text: 'After', x: 3 })
  const { layout } = composeRecipe(deepFreeze(r), deepFreeze({ b: source }))
  expect(layout.annotations).toContainEqual(expect.objectContaining({ name: 'measurement', text: 'After', x: 3, y: 2 }))
  expect((layout.yaxis2 as Layout).title).toStrictEqual({ text: 'Dose (mg)', font })
  expect((layout.yaxis as any)).toMatchObject({ range: [0, 10], autorange: false, gridcolor: 'red' })
  expect((layout.yaxis2 as any)).toMatchObject({ autorange: true, title: { text: 'Dose (mg)' }, gridcolor: 'red' })
  expect(annotationTexts(layout)).toContain('Dose response')
})
it('renders a missing source as an empty panel with a warning', () => {
  const out = composeRecipe(createRecipe(['a', 'zz']), sources())
  expect(out.warnings).toContainEqual(expect.objectContaining({ code: 'missing-source', panels: ['p3'] }))
  expect((out.layout.meta as any).compose.panels).toHaveLength(2)
})
it('skips stale owners with a warning and leaves the recipe untouched', () => {
  const r = deepFreeze(setSourceAnnotation(createRecipe(['a']), 'p2', 'index:["old",0]', { text: 'x' }))
  expect(composeRecipe(r, sources()).warnings).toContainEqual(expect.objectContaining({ code: 'stale-override', panels: ['p2'] }))
})
it('keeps a saved zoom across a refresh unless the axis is known to have changed', () => {
  const cat = (cats: string[]) => ({ type: 'category', categories: cats }) as const
  const r = setAxisRange(createRecipe(['b']), 'p2', 'x', [0, 1], cat(['lo', 'mid', 'hi']))
  const at = (facts?: AxisFacts) => composeRecipe(r, { b: { figure: dose(), revision: 'r2', ...(facts && { axisFacts: { x: facts } }) } })
  expect((at(cat(['lo', 'mid', 'hi'])).layout.xaxis as any).range).toEqual([0, 1])
  expect((at().layout.xaxis as any).range).toEqual([0, 1])
  const changed = at(cat(['a', 'b']))
  expect((changed.layout.xaxis as any).range).toBeUndefined()
  expect(changed.warnings).toContainEqual(expect.objectContaining({ code: 'stale-override' }))
})
it('places panel notes in their cell and page notes on the page, with owners', () => {
  let r = createRecipe(['a', 'b'])
  r = addNote(r, 'p3', { text: 'here', x: 0.5, y: 1 }).recipe; r = addNote(r, 'page', { text: 'page', x: 0.1, y: 0.2 }).recipe
  const { layout } = composeRecipe(r, sources()), meta = (layout.meta as any).compose
  const rect = meta.panels[1].rect, notes = (layout.annotations as any[]).slice(-2)
  expect(notes[0]).toMatchObject({ text: 'here', xref: 'paper', yref: 'paper', showarrow: false, x: (rect.x0 + rect.x1) / 2, y: rect.y1 })
  expect(notes[1]).toMatchObject({ text: 'page', x: 0.1, y: 0.2 })
  expect(meta.annotations.slice(-2)).toEqual([{ kind: 'panel-note', panel: 'p3', note: 'n4' }, { kind: 'page-note', note: 'n5' }])
})
it('hides collected duplicates together and keeps one legend entry', () => {
  const bar = { data: [{ type: 'bar', name: 'Ctl', x: ['a'], y: [1], marker: { color: '#000' } }] }
  let r = createRecipe(['k', 'm'], { guides: 'collect' })
  for (const p of ['p2', 'p3']) r = setTraceVisibility(r, p, 'index:' + JSON.stringify([p === 'p2' ? 'k' : 'm', 0]), 'legendonly')
  const { data } = composeRecipe(r, { k: bar, m: bar })
  expect(data.map(t => t.visible)).toEqual(['legendonly', 'legendonly'])
  expect(data.map(t => t.showlegend)).toEqual([undefined, false])
  expect(data[0]!.legendgroup).toBe(data[1]!.legendgroup)
})
it('applies figure-wide slice and shape visibility', () => {
  const pie = { data: [{ type: 'pie', labels: ['Control', 'Dose'], values: [1, 2] }], layout: { shapes: [{ name: 'cutoff', type: 'line' }] } }
  const r = setSliceVisibility(createRecipe(['p']), 'Control', false)
  const { layout } = composeRecipe(setShapeVisibility(r, 'p2', 'name:cutoff', 'legendonly'), { p: pie })
  expect(layout.hiddenlabels).toEqual(['Control'])
  expect(layout.shapes).toEqual([expect.objectContaining({name: 'cutoff', visible: 'legendonly'})])
})
it('composes an empty root without throwing, while compose(wrap([])) still throws', () => {
  const out = composeRecipe(setFigureText(createRecipe([]), { title: 'Empty' }), {})
  expect(out.data).toEqual([]); expect((out.layout.meta as any).compose.slots).toEqual([])
  expect((out.layout.title as any).text).toBe('Empty')
  expect(() => compose(wrap([]))).toThrow(expect.objectContaining({ code: 'grid-too-small' }))
})
it('adds to an unoccupied design area and inside an empty group', () => {
  const fixed = createRecipe(['a'], { design: 'AB' })
  const slots = (r: Recipe) => (composeRecipe(r, sources()).layout.meta as any).compose.slots
  const vacant = slots(fixed).find((s: SlotMeta) => s.kind === 'vacancy')
  expect(vacant.addTarget).toEqual({ into: 'g1', at: 1 })
  expect(vacant.rect.x0).toBeGreaterThan(slots(fixed)[0].rect.x1)
  expect(slots(addPanel(fixed, 'b', vacant.addTarget).recipe)[1].kind).toBe('panel')
  const r = removePanel(recipeOf(tRow('p2', tCol('p3'))), 'p3')
  const nested = slots(r).find((s: SlotMeta) => s.id === 'g4')
  expect(nested).toMatchObject({ kind: 'vacancy', addTarget: { into: 'g4', at: 0 } })
  expect(slots(addPanel(r, 'b', nested.addTarget).recipe)[1].parent).toBe('g4')
})
it('lets recipe options win over host options, merging margin and gap per member', () => {
  const r = { ...createRecipe(['a']), options: { margin: { t: 5 }, width: 600 } }
  const { layout } = composeRecipe(r, sources(), { margin: { l: 9 }, width: 900, height: 400 })
  expect(layout).toMatchObject({ width: 600, height: 400, margin: { t: 5, l: 9 } })
})
it('follows a unique trace uid after refresh and refuses an ambiguous one', () => {
  const r = setTraceVisibility(createRecipe(['a']), 'p2', 'uid:v', 'legendonly')
  const render = (ids: string[]) => composeRecipe(r, { a: { revision: 'updated', figure: {
    data: ids.map(uid => ({ type: 'scatter', uid, x: [0], y: [1] })) } } })
  const refreshed = render(['v','u'])
  expect(refreshed.data.map(t => [t.uid,t.visible])).toEqual([['v','legendonly'],['u',undefined]])
  const ambiguous = render(['v','v'])
  expect(ambiguous.warnings).toContainEqual(expect.objectContaining({ code: 'stale-override', panels: ['p2'] }))
  expect(ambiguous.data.every(t => t.visible !== 'legendonly')).toBe(true)
})
it('moves a duplicate across a keep/collect boundary on swap', () => {
  const r = createRecipe(['a','b','c'], { guides: 'collect' })
  const a = r.root.children[0]!, b = r.root.children[1]!, c = r.root.children[2]!
  const nested = { ...r, nextId: 6, root: { ...r.root, children: [a,b,
    { kind: 'composition' as const, id: 'g5', layout: { guides: 'keep' as const }, children: [c] }] } } satisfies Recipe
  // showlegend: true, so the keep child's single bar still shows its own legend (guides plan, M2).
  const bar = { data: [{ type: 'bar', name: 'Ctl', showlegend: true, marker: { color: '#000' }, x: ['a'], y: [1] }] }
  const src = { a: bar, b: bar, c: bar }
  const before = composeRecipe(nested, src), after = composeRecipe(swapNodes(nested,'p3','p4'), src)
  expect(after.data.map(t => t.showlegend === false)).toEqual([false,false,true])
  expect(before.data.map(t => t.showlegend === false)).toEqual([false,true,false])
  expect(after.data[0]!.legendgroup).toBe(after.data[2]!.legendgroup)
  expect(after.data.map(t => t.xaxis)).toEqual(before.data.map(t => t.xaxis))
})

it('M2 fix: edits a source axis written as xaxis1 without losing its definition', () => {
  const src = { s: { data: [{ x: [1, 10], y: [1, 2] }], layout: { xaxis1: { type: 'log', title: { text: 'Dose' } } } } }
  const out = composeRecipe(setAxisRange(createRecipe(['s']), 'p2', 'x', [0, 1]), src)
  expect(out.layout.xaxis).toMatchObject({ type: 'log', title: { text: 'Dose' }, range: [0, 1], autorange: false })
})

it('M2 fix: refuses an animated source like compose() does, instead of dropping its frames', () => {
  const animated = { data: [{ x: [1], y: [1] }], frames: [{ data: [{ x: [2], y: [2] }] }] }
  expect(() => composeRecipe(createRecipe(['f']), { f: animated as Figure })).toThrow(expect.objectContaining({ code: 'unsupported-feature' }))
})

it('M4 fix: centres notes on their point unless a note sets its own anchor, so a moved panel never shifts its note', () => {
  let r = createRecipe(['a', 'b'])
  r = addNote(r, 'p3', { text: 'here', x: 0.5, y: 0.5 }).recipe
  r = addNote(r, 'page', { text: 'page', x: 0.1, y: 0.2, xanchor: 'left' }).recipe
  const notes = (composeRecipe(r, sources()).layout.annotations as any[]).slice(-2)
  expect(notes[0]).toMatchObject({ xanchor: 'center', yanchor: 'middle' })
  expect(notes[1]).toMatchObject({ xanchor: 'left', yanchor: 'middle' })
})

it('keeps the legend entry of a shape the recipe reveals (agent B)', () => {
  // A source-hidden threshold line with its own legend entry: revealed, it must be labelled in a legend.
  const shaped: Figure = {
    data: [{ type: 'scatter', x: [1, 2], y: [1, 2], name: 'one' }],
    layout: { shapes: [{ type: 'line', name: 'Threshold', showlegend: true, visible: false, xref: 'x', yref: 'y', x0: 1, x1: 2, y0: 1.5, y1: 1.5 }] },
  }
  const s = { s: shaped }
  const hidden = composeRecipe(createRecipe(['s']), s)
  expect((hidden.layout.meta as any).compose.legends).toHaveLength(0)
  const r = setShapeVisibility(createRecipe(['s']), 'p2', ownerKey('shape', shaped.layout!.shapes as Layout[], 0, 's'), true)
  const out = composeRecipe(r, s)
  expect((out.layout.shapes as Layout[])[0]).toMatchObject({ visible: true, showlegend: true, name: 'Threshold' })
  expect((out.layout.meta as any).compose.legends).toHaveLength(1)
  expect(out.layout.showlegend).not.toBe(false)
})
