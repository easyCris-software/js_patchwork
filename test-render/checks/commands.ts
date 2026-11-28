import type { Page } from 'playwright-core'
import { expect } from 'vitest'
import { afterRender, clickText } from '../serve'
import { apiCommand, applyOp, command, dragGuide, dragZoom, plotBox, recordWarnings, statusText, typeInto, warnings, xRange } from './helpers'

/** Matches C's appearance to A without touching C's series colours. */
export async function editorMatchAppearance(page: Page) {
  await applyOp(page, 'setAxisStyle', ['p2'], 'both', { gridcolor: 'red', showgrid: true })
  const before = await page.evaluate(() => __renderedTraceColorsByUid())
  expect(await command(page, ['p2', 'p4'], 'Match appearance')).toBe('Appearance matched to A.')
  const after = await page.evaluate(() => {
    const gd = document.querySelector('.jsp-plot') as any
    return { a: gd.layout.xaxis.gridcolor, c: gd.layout.xaxis3.gridcolor, cy: gd.layout.yaxis4.gridcolor, colors: __renderedTraceColorsByUid() }
  })
  expect([after.a, after.c, after.cy]).toEqual(['red', 'red', 'red'])
  expect(after.colors).toEqual(before)
}

/**
 * The structured result of each command (editor usability spec §1, Task 2): applied with a message; repeated with
 * changed false, a reason code and message, no change event, no render and no undo step; refused; not ready; and a
 * no-op on a redo branch keeps Redo. The visible status line is tested separately.
 */
export async function editorCommandOutcomes(page: Page) {
  await page.evaluate(() => { (window as any).__changes = 0; __editor.on('change', () => { (window as any).__changes++ }) })
  const quiet = () => page.evaluate(async () => {
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
    // Render requests are counted as they start (__reactCalls), not only when a render ends (M1 gate).
    return { changes: (window as any).__changes as number, renders: window.__renderCount, reactCalls: window.__reactCalls, recipe: JSON.stringify(__editor.recipe), canUndo: __editor.canUndo, canRedo: __editor.canRedo }
  })
  /** Calls `editor[call]` (written as `name(args)`) with `selection` selected, through the structured API. */
  const run = (call: string, selection: string[]) => page.evaluate(({ call, selection }) => {
    __editor.select(selection)
    const [, name, args] = /^(\w+)\((.*)\)$/.exec(call)!
    return (__editor as any)[name!](...(args ? [args!.replace(/'/g, '')] : []))
  }, { call, selection })
  await applyOp(page, 'setAxisStyle', ['p2'], 'both', { gridcolor: 'red', showgrid: true })
  const styled = await quiet()

  // Applied, then repeated.
  expect(await afterRender(page, () => run('matchAppearance()', ['p2', 'p4']))).toEqual({ ok: true, changed: true, message: 'Appearance matched to A.', warnings: [] })
  const matched = await quiet()
  expect(matched.changes).toBe(styled.changes + 1)
  expect(await run('matchAppearance()', ['p2', 'p4'])).toEqual({ ok: true, changed: false, code: 'already-matched', message: 'Appearance already matches.', warnings: [] })
  expect(await quiet()).toEqual(matched)

  // Undo once undoes the match; a no-op on the redo branch keeps Redo.
  await afterRender(page, () => page.evaluate(() => __editor.undo()))
  expect((await quiet()).recipe).toBe(styled.recipe)
  expect(await run('resetGuides()', [])).toEqual({ ok: true, changed: false, code: 'nothing-to-reset', message: 'No legend or colour bar was moved.', warnings: [] })
  expect((await quiet()).canRedo).toBe(true)

  // Link and unlink, each repeated.
  expect(await afterRender(page, () => run("linkAxes('x')", ['p2', 'p4']))).toEqual({ ok: true, changed: true, message: 'x axes linked.', warnings: [] })
  const linked = await quiet()
  expect(await run("linkAxes('x')", ['p2', 'p4'])).toEqual({ ok: true, changed: false, code: 'already-linked', message: 'These x axes are already linked.', warnings: [] })
  expect(await quiet()).toEqual(linked)
  expect(await afterRender(page, () => run("unlinkAxes('x')", ['p2', 'p4']))).toEqual({ ok: true, changed: true, message: 'x axes unlinked.', warnings: [] })
  expect(await run("unlinkAxes('x')", ['p2', 'p4'])).toEqual({ ok: true, changed: false, code: 'not-linked', message: 'These x axes are not linked.', warnings: [] })

  // Collect axes, repeated.
  expect(await afterRender(page, () => run("collectAxes('collect')", []))).toMatchObject({ ok: true, changed: true, message: 'Axes collected.' })
  const collected = await quiet()
  expect(await run("collectAxes('collect')", [])).toMatchObject({ ok: true, changed: false, code: 'already-collected', message: 'Axes are already set that way.' })
  expect(await quiet()).toEqual(collected)

  // Refused: a lone selection names the reference rule and changes nothing.
  expect(await run('matchAppearance()', ['p2'])).toEqual({ ok: false, code: 'need-selection', reason: 'Select at least two plots; the first is the reference.' })
  expect(await quiet()).toEqual(collected)

  // Not ready while a render is held.
  const pending = await page.evaluate(async () => {
    const gate = window.__armNextRender()
    __editor.apply((r: any) => __api.setPanelTitle(r, 'p2', 'Held'), 'title')
    await gate.started
    __editor.select(['p2', 'p4'])
    const result = __editor.matchAppearance()
    const rendered = new Promise<void>(done => { const off = __editor.on('render', () => { off(); done() }) })
    gate.release(); await rendered
    return result
  })
  expect(pending).toMatchObject({ ok: false, code: 'not-ready' })
}

/**
 * Equal widths on panels that nesting keeps apart never claims "already equal": it reports `layout-limited` with the
 * dimension that still differs and why, including on a repeat (Task 2, recipe 'nested').
 */
export async function editorLayoutLimited(page: Page) {
  const run = () => page.evaluate(() => { __editor.select(['p3', 'p6']); return __editor.equalSizes('width') as any })
  const renders = await page.evaluate(() => window.__renderCount)
  const first = await run()
  if (first.changed) await page.waitForFunction(n => window.__renderCount > n, renders)
  const again = await run()
  expect(again).toMatchObject({ ok: true, changed: false, code: 'layout-limited', message: 'Widths still differ because of the nested layout.' })
  expect(again.warnings).toContainEqual(expect.objectContaining({ code: 'sizes-not-equal' }))
  for (const result of [first, again]) expect(result.code).not.toBe('already-equal')
}

/**
 * What a person reads in the demo's status line (Task 4): the opening instruction, a refusal, an applied command, an
 * "already" result, and the same after Save and Reopen; Undo starts disabled. The structured results are tested
 * apart (editor-command-outcomes).
 */
export async function editorStatusFeedback(page: Page) {
  expect(await statusText(page)).toBe('Drag a plot to move it. Drag legends, panel titles and notes to place them.')
  expect(await page.getByRole('button', { name: 'Undo', exact: true }).isDisabled()).toBe(true)
  expect(await command(page, ['p2'], 'Match appearance')).toBe('Select at least two plots; the first is the reference.')
  await applyOp(page, 'setAxisStyle', ['p2'], 'both', { gridcolor: 'red', showgrid: true })
  expect(await page.getByRole('button', { name: 'Undo', exact: true }).isDisabled()).toBe(false)
  expect(await command(page, ['p2', 'p4'], 'Match appearance')).toBe('Appearance matched to A.')
  expect(await command(page, ['p2', 'p4'], 'Match appearance')).toBe('Appearance already matches.')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  expect(await statusText(page)).toBe('Saved.')
  await afterRender(page, () => page.getByRole('button', { name: 'Reopen', exact: true }).click())
  expect(await statusText(page)).toBe('Reopened the saved figure.')
  expect(await command(page, ['p2', 'p4'], 'Match appearance')).toBe('Appearance already matches.')
  // A new action replaces the last message (M1 gate): Undo and Redo say what they did, and a gesture's warning reads
  // alone, never after a stale message.
  await applyOp(page, 'setAxisStyle', ['p2'], 'both', { gridcolor: 'blue' })
  expect(await command(page, ['p2', 'p4'], 'Match appearance')).toBe('Appearance matched to A.')
  await afterRender(page, () => page.getByRole('button', { name: 'Undo', exact: true }).click())
  expect(await statusText(page)).toBe('Undone.')
  await afterRender(page, () => page.getByRole('button', { name: 'Redo', exact: true }).click())
  expect(await statusText(page)).toBe('Redone.')
  await page.evaluate(() => { (window as any).__warningMessages = []; __editor.on('warning', (w: any) => (window as any).__warningMessages.push(w.message)) })
  await clickText(page, 'A', { panel: 'p2' })
  await typeInto(page, 'Z')
  const told = await page.evaluate(() => (window as any).__warningMessages as string[])
  expect(told.length).toBeGreaterThan(0)
  expect(await statusText(page)).toBe(told.join(' '))
}

/** A size command nesting limits says which dimension still differs, once (Task 4, recipe 'nested'). */
export async function editorStatusLayoutLimited(page: Page) {
  const said = await command(page, ['p3', 'p6'], 'Equal widths')
  expect(said).toMatch(/[Ww]idths still differ because of the nested layout\.$/)
  expect(said).not.toContain('Nesting keeps')
}

/** Reads the change-event count and history flags after the editor has settled (two frames). */
const settled = (page: Page) => page.evaluate(async () => {
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
  return { changes: (window as any).__changes as number, reactCalls: window.__reactCalls, recipe: JSON.stringify(__editor.recipe), canUndo: __editor.canUndo }
})
const countChanges = (page: Page) => page.evaluate(() => { (window as any).__changes = 0; __editor.on('change', () => { (window as any).__changes++ }) })
/** Sets one panel's fields directly: test setup for state no command writes (a title font, a per-axis style). */
const setPanel = (page: Page, id: string, fields: Record<string, unknown>) => afterRender(page, () => page.evaluate(({ id, fields }) => __editor.apply((r: any) => {
  const visit = (n: any): any => n.id === id ? { ...n, ...fields } : n.children ? { ...n, children: n.children.map(visit) } : n
  return { ...r, root: visit(r.root) }
}, 'setup'), { id, fields }))
const call = (page: Page, selection: string[], method: string, ...args: unknown[]) =>
  page.evaluate(({ selection, method, args }) => { __editor.select(selection); return (__editor as any)[method](...args) }, { selection, method, args })
const callAndRender = async (page: Page, selection: string[], method: string, ...args: unknown[]) => {
  const renders = await page.evaluate(() => window.__renderCount)
  const result = await call(page, selection, method, ...args)
  if (result.changed) await page.waitForFunction(n => window.__renderCount > n, renders)
  return result
}

/**
 * "Already done" is judged from what is drawn, on the keys a command controls (Task 3; recipe 'collect': p2–p4 draw
 * the same framed plot `f`). Identical plots, an omitted default against its explicit value and a title-font
 * difference outside the requested parts all count as matched; no command writes what it does not need.
 */
export async function editorAlreadyDone(page: Page) {
  await countChanges(page)
  const start = await settled(page)
  // Identical plots: nothing to match, size or copy beyond the first explicit range.
  expect(await call(page, ['p2', 'p3'], 'matchAppearance')).toMatchObject({ ok: true, changed: false, code: 'already-matched', message: 'Appearance already matches.' })
  expect(await call(page, ['p2', 'p3'], 'equalSizes', 'both')).toMatchObject({ ok: true, changed: false, code: 'already-equal' })
  expect(await call(page, ['p2', 'p3'], 'makeUniform')).toMatchObject({ ok: true, changed: false, code: 'already-uniform', message: 'Plots are already uniform.' })
  expect(await settled(page)).toEqual(start)
  // Equal live autoranges are not a saved range: the first copy saves it, the second is a no-op.
  expect(await callAndRender(page, ['p2', 'p3'], 'copyRange', 'x')).toMatchObject({ ok: true, changed: true, message: 'x range copied from p2.' })
  expect(await call(page, ['p2', 'p3'], 'copyRange', 'x')).toMatchObject({ ok: true, changed: false, code: 'already-ranged' })
  await afterRender(page, () => page.evaluate(() => __editor.undo()))

  // An explicit value equal to Plotly's default draws the same: still matched.
  const gridwidth = await page.evaluate(() => (document.querySelector('.jsp-plot') as any)._fullLayout.xaxis.gridwidth)
  await afterRender(page, () => page.evaluate(w => __editor.apply((r: any) => __api.setAxisStyle(r, ['p3'], 'x', { gridwidth: w }), 'setup'), gridwidth))
  const explicit = await settled(page)
  expect(await call(page, ['p2', 'p3'], 'matchAppearance')).toMatchObject({ changed: false, code: 'already-matched' })
  expect(await settled(page)).toEqual(explicit)

  // Identical title text, different fonts: the axes part matches, the text part changes, then matches.
  await setPanel(page, 'p3', { titleFont: { size: 20 } })
  expect(await call(page, ['p2', 'p3'], 'matchAppearance', ['axes'])).toMatchObject({ changed: false, code: 'already-matched' })
  expect(await callAndRender(page, ['p2', 'p3'], 'matchAppearance', ['text'])).toMatchObject({ changed: true, message: 'Appearance matched to p2.' })
  expect(await call(page, ['p2', 'p3'], 'matchAppearance', ['text'])).toMatchObject({ changed: false, code: 'already-matched' })

  // Make uniform writes only what differs: style alone, size alone, then both.
  await afterRender(page, () => page.evaluate(() => __editor.setRecipe(__api.createRecipe(['f', 'f', 'f', 'g'], { ncol: 2 }))))
  await afterRender(page, () => page.evaluate(() => __editor.apply((r: any) => __api.setAxisStyle(r, ['p2'], 'both', { gridcolor: 'red', showgrid: true }), 'setup')))
  expect(await callAndRender(page, ['p2', 'p3'], 'makeUniform')).toMatchObject({ changed: true, message: 'Plots made uniform.' })
  expect(await page.evaluate(() => ({ widths: __editor.recipe.root.layout.widths, heights: __editor.recipe.root.layout.heights }))).toEqual({ widths: undefined, heights: undefined })
  await afterRender(page, () => page.evaluate(() => __editor.setRecipe(__api.createRecipe(['f', 'f', 'f', 'g'], { ncol: 2 }))))
  await afterRender(page, () => page.evaluate(() => __editor.apply((r: any) => __api.setTrackSizes(r, r.root.id, { widths: [2, 1] }), 'setup')))
  expect(await callAndRender(page, ['p2', 'p3'], 'makeUniform')).toMatchObject({ changed: true, message: 'Plots made uniform.' })
  expect(await page.evaluate(() => __api.findPanel(__editor.recipe, 'p3').axisStyle ?? null)).toBeNull()
  await afterRender(page, () => page.evaluate(() => __editor.apply((r: any) => __api.setAxisStyle(__api.setTrackSizes(r, r.root.id, { widths: [3, 1] }), ['p2'], 'both', { gridcolor: 'red', showgrid: true }), 'setup')))
  expect(await callAndRender(page, ['p2', 'p3'], 'makeUniform')).toMatchObject({ changed: true })
  // Equal sizes gives every track the reference's weight, as patchwork's weights do.
  expect(await page.evaluate(() => [__editor.recipe.root.layout.widths, __api.findPanel(__editor.recipe, 'p3').axisStyle?.x?.gridcolor])).toEqual([[3, 3], 'red'])
  expect(await call(page, ['p2', 'p3'], 'makeUniform')).toMatchObject({ changed: false, code: 'already-uniform' })
}

/**
 * M1 gate: untitled plots have no title font to differ; axes a collected run hides draw no tick style to compare; and
 * Make uniform refuses what Equal sizes refuses even when the drawn sizes already agree (recipe 'collect').
 */
export async function editorAlreadyDoneEdges(page: Page) {
  // Two identical untitled plots already match.
  await afterRender(page, () => page.evaluate(() => {
    let r = __api.createRecipe(['f', 'f'])
    for (const id of ['p2', 'p3']) r = __api.setPanelTitle(r, id, null)
    __editor.setRecipe(r)
  }))
  expect(await call(page, ['p2', 'p3'], 'matchAppearance')).toMatchObject({ ok: true, changed: false, code: 'already-matched' })
  expect(await call(page, ['p2', 'p3'], 'makeUniform')).toMatchObject({ ok: true, changed: false, code: 'already-uniform' })
  // A collected run of identical plots already matches: the hidden members' tick style is collection's, not theirs.
  await afterRender(page, () => page.evaluate(() => __editor.setRecipe(__api.createRecipe(['f', 'f', 'f', 'g'], { ncol: 2, axes: 'collect' }))))
  expect(await page.evaluate(() => __editor.figure.layout.meta.compose.collectedAxes.length)).toBeGreaterThan(0)
  expect(await call(page, ['p2', 'p3'], 'matchAppearance')).toMatchObject({ ok: true, changed: false, code: 'already-matched' })
  expect(await call(page, ['p2', 'p4'], 'matchAppearance')).toMatchObject({ ok: true, changed: false, code: 'already-matched' })
  // A hidden member shows its labels through the run's kept axis: Match compares what is shown (maintainer review,
  // 2026-11-27). Red, red and blue y tick labels in a row; the two red plots collect their y axes.
  await afterRender(page, () => page.evaluate(() => {
    let r = __api.createRecipe(['f', 'f', 'f'], { nrow: 1, axes: 'collect' })
    r = __api.setAxisStyle(r, ['p2', 'p3'], 'y', { tickfont: { color: 'red' } })
    __editor.setRecipe(__api.setAxisStyle(r, ['p4'], 'y', { tickfont: { color: 'blue' } }))
  }))
  expect(await page.evaluate(() => __editor.figure.layout.meta.compose.collectedAxes.filter((run: any) => run.kind === 'axes' && run.letter === 'y')
    .map((run: any) => run.members.map((m: any) => m.panel))), 'the red plots collect their y axes').toEqual([['p2', 'p3']])
  expect(await callAndRender(page, ['p3', 'p4'], 'matchAppearance'), 'a hidden reference').toMatchObject({ ok: true, changed: true, message: 'Appearance matched to p3.' })
  expect(await page.evaluate(() => __api.findPanel(__editor.recipe, 'p4').axisStyle?.y?.tickfont)).toEqual({ color: 'red' })
  await afterRender(page, () => page.evaluate(() => __editor.undo()))
  expect(await callAndRender(page, ['p4', 'p3'], 'matchAppearance'), 'a hidden target').toMatchObject({ ok: true, changed: true, message: 'Appearance matched to p4.' })
  // A plot whose figure is missing has nothing drawn to compare: the commands save the style and say which plot.
  await afterRender(page, () => page.evaluate(() => __editor.setRecipe(__api.createRecipe(['f', 'gone']))))
  const absent = { code: 'missing-source', message: 'Panel p3\'s source "gone" is missing, so its appearance cannot be checked; the style is saved for when it returns.', panels: ['p3'] }
  for (const method of ['matchAppearance', 'makeUniform']) {
    const result = await callAndRender(page, ['p2', 'p3'], method)
    expect(result, method).toMatchObject({ ok: true, changed: true })
    expect(result.warnings, method).toContainEqual(absent)
    await afterRender(page, () => page.evaluate(() => __editor.undo()))
  }
  // Panels that span two rows and already draw alike (layout picker §5): what is drawn is checked first, so both
  // commands report it unchanged instead of refusing the spanning holders.
  await afterRender(page, () => page.evaluate(() => __editor.setRecipe(__api.createRecipe(['f', 'f'], { design: 'AB\nAB' }))))
  const equal = await call(page, ['p2', 'p3'], 'equalSizes', 'both')
  expect(equal).toMatchObject({ ok: true, changed: false, code: 'already-equal' })
  expect(await call(page, ['p2', 'p3'], 'makeUniform')).toMatchObject({ ok: true, changed: false, code: 'already-uniform' })
}

/** A difference on a target's secondary axis alone still needs matching (Task 3; the default demo's B has an overlaying y2). */
export async function editorMatchSecondaryAxis(page: Page) {
  expect(await callAndRender(page, ['p2', 'p3'], 'matchAppearance')).toMatchObject({ ok: true })
  expect(await call(page, ['p2', 'p3'], 'matchAppearance')).toMatchObject({ changed: false, code: 'already-matched' })
  await setPanel(page, 'p3', { axes: { y2: { style: { gridcolor: 'blue', showgrid: true } } } })
  expect(await callAndRender(page, ['p2', 'p3'], 'matchAppearance')).toMatchObject({ changed: true, message: 'Appearance matched to A.' })
  expect(await page.evaluate(() => __api.findPanel(__editor.recipe, 'p3').axes?.y2?.style ?? null)).toBeNull()
  expect(await call(page, ['p2', 'p3'], 'matchAppearance')).toMatchObject({ changed: false, code: 'already-matched' })
}

/** Evens widths after setTrackSizes([2,1,1]). */
export async function editorEqualSizes(page: Page) {
  await applyOp(page, 'setTrackSizes', 'g1', { widths: [2, 1, 1] })
  // Equal widths evens the plotting areas, as patchwork's weights do; cards also hold the guide strips (M1, M2).
  const widths = () => Promise.all(['p2', 'p3', 'p4'].map(async id => (await plotBox(page, id)).width))
  const uneven = await widths()
  expect(uneven[0]! - uneven[1]!).toBeGreaterThan(50)
  expect(await command(page, ['p2', 'p3', 'p4'], 'Equal widths')).toBe('Sizes evened.')
  const even = await widths()
  for (const w of even) expect(Math.abs(w - even[0]!)).toBeLessThan(1)
}

/** Runs Make uniform as one undoable step. */
export async function editorMakeUniform(page: Page) {
  await applyOp(page, 'setAxisStyle', ['p2'], 'both', { gridcolor: 'red', showgrid: true })
  await applyOp(page, 'setTrackSizes', 'g1', { widths: [2, 1, 1] })
  const before = await page.evaluate(() => JSON.stringify(__editor.recipe))
  expect(await command(page, ['p2', 'p3', 'p4'], 'Make uniform')).toBe('Plots made uniform.')
  const after = await page.evaluate(() => ({ c: __api.findPanel(__editor.recipe, 'p4').axisStyle?.x?.gridcolor, widths: __editor.recipe.root.layout.widths }))
  expect(after).toEqual({ c: 'red', widths: [2, 2, 2] })
  await afterRender(page, () => page.getByRole('button', { name: 'Undo', exact: true }).click())
  expect(await page.evaluate(() => JSON.stringify(__editor.recipe))).toBe(before)
}

/** Copies a numeric x range; different axis titles copy with a titles-differ warning naming the panel and axis. */
export async function editorCopyRange(page: Page) {
  expect(await command(page, ['p2', 'p4'], 'Copy x range')).toBe('x range copied from A.')
  const live = await page.evaluate(() => [...(document.querySelector('.jsp-plot') as any).layout.xaxis.range])
  expect(await xRange(page, 'p4')).toEqual(live)
  await applyOp(page, 'setAxisTitle', 'p2', 'x', 'Time (s)')
  await applyOp(page, 'setAxisTitle', 'p4', 'x', 'Time (ms)')
  // The same range is already saved; the titles warning still reads after the message, once.
  expect(await command(page, ['p2', 'p4'], 'Copy x range')).toMatch(/^The x range is already saved on the targets\. Panel C's x axis: /)
  const titled = await apiCommand(page, ['p2', 'p4'], 'copyRange', 'x')
  expect(titled.warnings![0]!.code).toBe('titles-differ')
}

/** Refuses category axes, axes of another type and a lone selection, changing nothing. */
export async function editorCopyRangeRefused(page: Page) {
  const before = await page.evaluate(() => ({ recipe: JSON.stringify(__editor.recipe), canUndo: __editor.canUndo }))
  expect(await apiCommand(page, ['p2', 'p3'], 'copyRange', 'x')).toMatchObject({ ok: false, code: 'type-differs' })
  expect(await apiCommand(page, ['p2'], 'copyRange', 'x')).toMatchObject({ ok: false, code: 'need-selection' })
  expect(await command(page, ['p2'], 'Copy x range')).toBe('Select at least two plots; the first is the reference.')
  expect(await page.evaluate(() => ({ recipe: JSON.stringify(__editor.recipe), canUndo: __editor.canUndo }))).toEqual(before)
  await afterRender(page, () => page.evaluate(() => __editor.setSources({ ...__sources, d: { data: [{ type: 'bar', name: 'E', x: ['north', 'south', 'east'], y: [2, 1, 3] }] } })))
  await afterRender(page, () => page.evaluate(() => __editor.apply((r: any) => __api.addPanel(r, 'd').recipe, 'add')))
  const added = await page.evaluate(() => ({ recipe: JSON.stringify(__editor.recipe), canUndo: __editor.canUndo }))
  const d = await page.evaluate(() => __api.allPanels(__editor.recipe).find((p: any) => p.source === 'd').id as string)
  expect(await apiCommand(page, ['p3', d], 'copyRange', 'x')).toMatchObject({ ok: false, code: 'categories-differ' })
  expect(await page.evaluate(() => ({ recipe: JSON.stringify(__editor.recipe), canUndo: __editor.canUndo }))).toEqual(added)
}

/** Links x axes so zooming one moves the other, refuses categories that differ, and unlinks them. */
export async function editorLinkAxes(page: Page) {
  expect(await command(page, ['p2', 'p4'], 'Link x')).toBe('x axes linked.')
  await dragZoom(page, 'p2', [0.2, 0.3], [0.6, 0.7])
  const a = await xRange(page, 'p2'), c = await xRange(page, 'p4')
  expect(Array.isArray(a)).toBe(true); expect(c).toEqual(a)
  expect(await page.evaluate(() => (document.querySelector('.jsp-plot') as any).layout.xaxis3.matches)).toBe('x')
  expect(await command(page, ['p2'], 'Unlink x')).toBe('x axes unlinked.')
  expect(await page.evaluate(() => __editor.recipe.links)).toBeUndefined()
  await dragZoom(page, 'p2', [0.3, 0.3], [0.5, 0.6])
  expect(await xRange(page, 'p2')).not.toEqual(a)
  expect(await xRange(page, 'p4')).toEqual(c)
  await afterRender(page, () => page.evaluate(() => __editor.setSources({ ...__sources, d: { data: [{ type: 'bar', name: 'E', x: ['north', 'south', 'east'], y: [2, 1, 3] }] } })))
  await afterRender(page, () => page.evaluate(() => __editor.apply((r: any) => __api.addPanel(r, 'd').recipe, 'add')))
  const d = await page.evaluate(() => __api.allPanels(__editor.recipe).find((p: any) => p.source === 'd').id as string)
  expect(await apiCommand(page, ['p3', d], 'linkAxes', 'x')).toMatchObject({ ok: false, code: 'categories-differ' })
  expect(await page.evaluate(() => __editor.recipe.links)).toBeUndefined()
}

/** Suspends a three-axis link when a refreshed source becomes incompatible, and restores it. */
export async function editorLinkSuspended(page: Page) {
  await afterRender(page, () => page.evaluate(() => __editor.setRecipe(__api.createRecipe(['a', 'c', 'a']))))
  expect(await command(page, ['p2', 'p3', 'p4'], 'Link x')).toBe('x axes linked.')
  const matches = () => page.evaluate(() => ['xaxis2', 'xaxis3'].map(k => __editor.figure.layout[k].matches))
  expect(await matches()).toEqual(['x', 'x'])
  await recordWarnings(page)
  await afterRender(page, () => page.evaluate(() => __editor.setSources({ ...__sources, c: { figure: __sources.c, revision: 'c2', axisFacts: { x: { type: 'log' } } } })))
  expect(await matches()).toEqual([undefined, undefined])
  expect(await warnings(page)).toContain('link-skipped')
  await afterRender(page, () => page.evaluate(() => __editor.setSources({ ...__sources, c: { figure: __sources.c, revision: 'c3', axisFacts: { x: { type: 'linear' } } } })))
  expect(await matches()).toEqual(['x', 'x'])
}

/**
 * After a legend drag and a colour-bar drag, resetGuides() returns both to their strips in one undo step, and
 * answers not-ready while a render is pending. (Recipe 'bars', with a render that can be held.)
 */
export async function editorResetGuides(page: Page) {
  const legend = '.jsp-plot .infolayer .legend .bg', bar = '.jsp-plot .infolayer g.colorbar .cbfills'
  const box = async (selector: string) => (await page.locator(selector).first().boundingBox())!
  const automatic = { legend: await box(legend), bar: await box(bar) }
  await dragGuide(page, legend, 'corner', -160, 90)
  await dragGuide(page, bar, 'centre', -160, 90)
  const stored = () => page.evaluate(() => ({ legend: __api.findPanel(__editor.recipe, 'p2').legend ?? null, bars: __api.findPanel(__editor.recipe, 'p3').colorbars ?? null }))
  const dragged = await stored()
  expect(dragged.legend).not.toBeNull(); expect(dragged.bars).not.toBeNull()
  // Mid-render it answers not-ready and changes nothing.
  const pending = await page.evaluate(async () => {
    const editor = window.__editor, gate = window.__armNextRender()
    editor.apply((r: any) => window.__api.setPanelTitle(r, 'p2', 'Held'), 'title')
    await gate.started
    const before = JSON.stringify(editor.recipe), result = editor.resetGuides()
    const unchanged = JSON.stringify(editor.recipe) === before
    const rendered = new Promise<void>(done => { const off = editor.on('render', () => { off(); done() }) })
    gate.release(); await rendered
    return { code: result.ok ? 'ok' : result.code, unchanged }
  })
  expect(pending).toEqual({ code: 'not-ready', unchanged: true })
  await afterRender(page, () => page.evaluate(() => __editor.undo())) // the held title
  const result = await afterRender(page, () => page.evaluate(() => __editor.resetGuides()))
  expect(result).toEqual({ ok: true, changed: true, message: 'Legends and colour bars reset.', warnings: [] })
  expect(await stored()).toEqual({ legend: null, bars: null })
  const near = (a: { x: number; y: number }, b: { x: number; y: number }, what: string) => {
    expect(Math.abs(a.x - b.x), `${what} x`).toBeLessThanOrEqual(1.5); expect(Math.abs(a.y - b.y), `${what} y`).toBeLessThanOrEqual(1.5)
  }
  near(await box(legend), automatic.legend, 'legend back in its strip'); near(await box(bar), automatic.bar, 'bar back in its strip')
  // One undo restores both drops.
  await afterRender(page, () => page.evaluate(() => __editor.undo()))
  expect(await stored()).toEqual(dragged)
}

/** Opens another document in the demo editor and waits for its first render (layout picker, Task 11). */
const openRecipe = (page: Page, keys: string[], layout: object) =>
  afterRender(page, () => page.evaluate(({ keys, layout }) => { __editor.setRecipe(__api.createRecipe(keys, layout)) }, { keys, layout }))
/** The selected panels' drawn plotting sizes, as fractions of the figure. */
const drawnSizes = (page: Page, ids: string[]) => page.evaluate(ids => ids.map(id => {
  const r = __editor.figure.layout.meta.compose.panels.find((p: any) => p.id === id).rect
  return { w: r.x1 - r.x0, h: r.y1 - r.y0 }
}), ids)

/**
 * Equal sizes judges what is drawn first (layout picker §5): plots spanning two tracks that already draw alike are
 * already equal; a needed change still refuses a spanning holder.
 */
export async function editorEqualWidthsSpanning(page: Page) {
  await openRecipe(page, ['a', 'a', 'c'], { design: 'AABB\n#CC#', free: [2] })
  expect(await apiCommand(page, ['p2', 'p3'], 'equalSizes', 'width'), 'A and B span two columns each').toMatchObject({ ok: true, changed: false, code: 'already-equal' })
  expect(await apiCommand(page, ['p2', 'p3'], 'equalSizes', 'height')).toMatchObject({ ok: true, changed: false, code: 'already-equal' })
  await openRecipe(page, ['a', 'a', 'a'], { design: 'AABB\n#CC#', free: [2] })
  expect(await apiCommand(page, ['p2', 'p4'], 'equalSizes', 'both'), 'A and the centred C without guides').toMatchObject({ ok: true, changed: false, code: 'already-equal' })
  await openRecipe(page, ['a', 'a', 'a', 'a'], {})
  expect(await apiCommand(page, [], 'arrange', { kind: 'featured', side: 'left' })).toMatchObject({ ok: true, changed: true })
  expect(await apiCommand(page, ['p2', 'p3'], 'equalSizes', 'width'), 'the tall A and B draw equally wide').toMatchObject({ ok: true, changed: false, code: 'already-equal' })
  expect(await apiCommand(page, ['p2', 'p3'], 'equalSizes', 'height'), 'evening the heights needs a spanning track').toMatchObject({ ok: false, code: 'spans-tracks' })
}

/**
 * Make uniform compares appearance as well as sizes (layout picker §5): equal sizes with different styles commit the
 * styles; a refused size edit leaves the styles as they were; what it says matches what it draws.
 */
export async function editorUniformAppearance(page: Page) {
  // The collect demo's four copies of one plot: same sizes, one restyled.
  await applyOp(page, 'setAxisStyle', ['p3'], 'both', { tickfont: { size: 20 } })
  const before = await drawnSizes(page, ['p2', 'p3'])
  expect(await apiCommand(page, ['p2', 'p3'], 'makeUniform')).toMatchObject({ ok: true, changed: true, message: 'Plots made uniform.' })
  expect(await apiCommand(page, ['p2', 'p3'], 'matchAppearance'), 'the styles now match').toMatchObject({ ok: true, changed: false, code: 'already-matched' })
  const after = await drawnSizes(page, ['p2', 'p3'])
  after.forEach((s, k) => { expect(Math.abs(s.w - before[k]!.w)).toBeLessThan(1e-9); expect(Math.abs(s.h - before[k]!.h)).toBeLessThan(1e-9) })

  // Featured left: A is taller than B, and evening heights needs A's spanning row. Nothing changes, styles included.
  await openRecipe(page, ['f', 'f', 'f', 'f'], {})
  expect(await apiCommand(page, [], 'arrange', { kind: 'featured', side: 'left' })).toMatchObject({ ok: true, changed: true })
  await applyOp(page, 'setAxisStyle', ['p3'], 'both', { gridcolor: 'red', showgrid: true })
  const styled = await page.evaluate(() => JSON.stringify(__editor.recipe))
  expect(await apiCommand(page, ['p2', 'p3'], 'makeUniform')).toMatchObject({ ok: false, code: 'spans-tracks' })
  expect(await page.evaluate(() => JSON.stringify(__editor.recipe))).toBe(styled)

  // Nested: g2 collects axes, so its gaps follow its tick labels and matching a font changes a plot's size.
  await afterRender(page, () => page.evaluate(() => __editor.setRecipe(__api.parseRecipe({
    format: 'js-patchwork.recipe', version: 1, nextId: 8,
    root: { kind: 'composition', id: 'g1', layout: { nrow: 1 }, children: [
      { kind: 'composition', id: 'g2', layout: { nrow: 1, axes: 'collect' }, children: [{ kind: 'panel', id: 'p3', source: 'f' }, { kind: 'panel', id: 'p4', source: 'f' }] },
      { kind: 'composition', id: 'g5', layout: { nrow: 1 }, children: [{ kind: 'panel', id: 'p6', source: 'f' }, { kind: 'panel', id: 'p7', source: 'f' }] },
    ] },
  }))))
  await applyOp(page, 'setAxisStyle', ['p6'], 'both', { tickfont: { size: 24 } })
  const [plain] = await drawnSizes(page, ['p3'])
  expect(await apiCommand(page, ['p6', 'p3'], 'matchAppearance')).toMatchObject({ ok: true, changed: true })
  const [matched] = await drawnSizes(page, ['p3'])
  expect(Math.abs(matched!.w - plain!.w), 'the style-only change moves p3').toBeGreaterThan(1e-4)
  await afterRender(page, () => page.evaluate(() => __editor.undo()))
  const result = await apiCommand(page, ['p6', 'p3'], 'makeUniform')
  expect(result).toMatchObject({ ok: true })
  const [a, b] = await drawnSizes(page, ['p6', 'p3'])
  const equal = Math.abs(a!.w - b!.w) <= 1e-9 && Math.abs(a!.h - b!.h) <= 1e-9
  expect(equal, `"${result.message}" against widths ${a!.w} / ${b!.w}, heights ${a!.h} / ${b!.h}`).toBe(result.message === 'Plots made uniform.')
}
