import type { Page } from 'playwright-core'
import { expect } from 'vitest'
import { afterRender } from '../serve'
import { exportSvg, statusText } from './helpers'

/**
 * The release gate (editor usability spec §7): a person opens the plain example, clicks Edit this figure and
 * arranges it with visible controls and real input only. Internal state is read for invariants and diagnostics,
 * never to act. Plots are found by their titles, since their A/B/C tags follow panel order.
 */

/** The reader's guide-acceptance variant: the example with the Counts legend drawn (spec §6). */
export const LEGEND_VARIANT = 'example=counts-legend'
export const readerPath = (bundle: string, legend: boolean) => `examples/browser/index.html?plotly=${bundle}${legend ? `&${LEGEND_VARIANT}` : ''}`
export const readerReady = () => (window as any).__composeReady || (window as any).__composeError

/** Pixels a drawn title or guide may differ from where it was dropped, or between screen and exported SVG. */
const TOLERANCE = 2

type Rect = { x: number; y: number; width: number; height: number }
const centre = (r: Rect) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 })

/** Every card's box with the title its grip names ("Panel A, Growth: …"); a card with no plot title is a blank. */
const cards = (page: Page) => page.evaluate(() => Array.from(document.querySelectorAll('.jsp-card')).map(card => {
  const r = card.getBoundingClientRect()
  const label = card.querySelector('.jsp-handle')?.getAttribute('aria-label') ?? ''
  const title = /^Panel [^,:]+, (.+?):/.exec(label)?.[1]
  return { title, blank: title === undefined, x: r.x, y: r.y, width: r.width, height: r.height }
}))
const inside = (p: { x: number; y: number }, r: Rect) => p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height
const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
const disabled = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).isDisabled()
/**
 * Titles of the placed plots column by column: left to right, then top to bottom within a column. The example is a
 * column of two beside one tall plot, whose top lines up with the first, so row order would interleave them.
 */
async function visibleOrder(page: Page) {
  const placed = (await cards(page)).filter(c => c.title !== undefined)
  return placed.sort((a, b) => (Math.abs(a.x - b.x) > 2 ? a.x - b.x : a.y - b.y)).map(c => c.title)
}
async function cardOf(page: Page, title: string) {
  const card = (await cards(page)).find(c => c.title === title)
  expect(card, `a plot titled ${title}`).toBeDefined()
  return card!
}
/** A point on the plot's body: inside its plotting area, clear of its title above and its legend strip. */
const bodyPoint = (r: Rect) => ({ x: r.x + r.width * 0.4, y: r.y + r.height * 0.5 })

/** The drawn rect of the SVG text reading `text` inside the editor's plot. */
const textRect = (page: Page, text: string) => page.evaluate(text => {
  const t = Array.from(document.querySelectorAll('.jsp-plot svg text')).find(e => e.textContent === text)
  if (!t) return null
  const r = t.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }
}, text)
const legendRect = (page: Page) => page.evaluate(() => {
  const l = document.querySelector('.jsp-plot g.legend')
  if (!l) return null
  const r = l.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }
})

/** Invariant: the drawn ranges of the plot titled `title`, by its output axes (read-only). */
const rangesOf = (page: Page, title: string) => page.evaluate(title => {
  const gd = document.querySelector('.jsp-plot') as any
  const meta = gd.layout.meta.compose, annotations = gd.layout.annotations ?? []
  const owner = meta.annotations.findIndex((o: any, i: number) => o.kind === 'panel-title' && annotations[i]?.text === title)
  const panel = meta.panels.find((p: any) => p.id === meta.annotations[owner]?.panel)
  return [...panel.axes.x, ...panel.axes.y].map((id: string) => gd._fullLayout[`${id[0]}axis${id.slice(1)}`].range.slice())
}, title)
/** The plotting area of the plot titled `title`, in page px, from its first axes as Plotly drew them (read-only). */
const plotOf = (page: Page, title: string) => page.evaluate(title => {
  const gd = document.querySelector('.jsp-plot') as any, g = gd.getBoundingClientRect(), fl = gd._fullLayout
  const meta = gd.layout.meta.compose, annotations = gd.layout.annotations ?? []
  const owner = meta.annotations.findIndex((o: any, i: number) => o.kind === 'panel-title' && annotations[i]?.text === title)
  const panel = meta.panels.find((p: any) => p.id === meta.annotations[owner]?.panel)
  const xa = fl[`xaxis${panel.axes.x[0].slice(1)}`], ya = fl[`yaxis${panel.axes.y[0].slice(1)}`]
  return { x: g.left + xa._offset, y: g.top + ya._offset, width: xa._length, height: ya._length }
}, title)
/** Invariant: no plot gained a saved zoom; the example sets none. */
const expectNoZoomOverrides = async (page: Page) => expect(await page.evaluate(() =>
  (window as any).__api.allPanels((window as any).__editor.recipe).flatMap((p: any) => Object.values(p.axes ?? {}).filter((a: any) => a.range !== undefined)).length)).toBe(0)
/** Invariant: every trace is drawn (none hidden by a legend press). */
const allDataVisible = (page: Page) => page.evaluate(() => (document.querySelector('.jsp-plot') as any)._fullData.every((t: any) => t.visible === true))

/** A real press-move-release from `from` to `to`; `during` runs halfway, with the button still down. */
async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, during?: () => Promise<void>) {
  await page.mouse.move(from.x, from.y); await page.mouse.down()
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 8 })
  await during?.()
  await page.mouse.move(to.x, to.y, { steps: 8 }); await page.mouse.up()
}
const expectNear = (actual: { x: number; y: number }, expected: { x: number; y: number }, what: string) => {
  expect(Math.abs(actual.x - expected.x), `${what} x`).toBeLessThanOrEqual(TOLERANCE)
  expect(Math.abs(actual.y - expected.y), `${what} y`).toBeLessThanOrEqual(TOLERANCE)
}

/** Clicks the reader's Edit this figure link and waits for the editor's first render. */
async function editThisFigure(page: Page) {
  const link = page.getByRole('link', { name: 'Edit this figure', exact: true })
  expect(await link.count(), 'the reader offers Edit this figure').toBe(1)
  await Promise.all([page.waitForURL(/examples\/editor\/index\.html/), link.click()])
  await page.waitForFunction(() => window.__ready || window.__editorError, undefined, { timeout: 20000 })
  expect(await page.evaluate(() => window.__editorError ?? null)).toBeNull()
}

/** Where each exported element sits relative to the SVG's origin, measured by drawing the downloaded SVG in the page. */
const svgRects = (page: Page, svg: string, title: string) => page.evaluate(({ svg, title }) => {
  const host = document.createElement('div')
  host.style.cssText = 'position:absolute;left:0;top:0;visibility:hidden'
  host.innerHTML = svg
  document.body.append(host)
  const root = host.querySelector('svg')!.getBoundingClientRect()
  const rel = (e: Element | null | undefined) => { if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x - root.x, y: r.y - root.y, width: r.width, height: r.height } }
  const out = { title: rel(Array.from(host.querySelectorAll('text')).find(t => t.textContent === title)), legend: rel(host.querySelector('g.legend')) }
  host.remove()
  return out
}, { svg, title })
const plotOrigin = (page: Page) => page.evaluate(() => { const r = document.querySelector('.jsp-plot')!.getBoundingClientRect(); return { x: r.x, y: r.y } })

/**
 * Spec §7 on the legend variant: swap Growth and Decline by their bodies, remove Growth, move Counts into the hole,
 * move Counts' title and legend, Undo and Redo, Save, Reopen and export, checking each visible result.
 */
export async function arrangeExampleWithVisibleControls(page: Page) {
  expect(await page.locator('#chart g.legend').count(), 'the reader draws the Counts legend').toBe(1)
  await editThisFigure(page)
  expect(await statusText(page)).toBe('Drag a plot to move it. Drag legends, panel titles and notes to place them.')
  expect(await page.getByRole('button', { name: 'Arrange', exact: true }).getAttribute('aria-pressed'), 'the editor opens arranging').toBe('true')
  expect(await visibleOrder(page)).toEqual(['Growth', 'Decline', 'Counts'])
  expect(await legendRect(page), 'the editor draws the Counts legend').not.toBeNull()

  // Swap Growth and Decline by their bodies; Growth's axes never zoom during the gesture.
  const growthRanges = await rangesOf(page, 'Growth')
  await afterRender(page, async () => drag(page, bodyPoint(await cardOf(page, 'Growth')), bodyPoint(await cardOf(page, 'Decline')),
    async () => expect(await rangesOf(page, 'Growth'), 'no zoom while dragging').toEqual(growthRanges)))
  expect(await visibleOrder(page)).toEqual(['Decline', 'Growth', 'Counts'])
  await expectNoZoomOverrides(page)

  // Select Growth by clicking its body, then Remove it with the toolbar.
  await page.mouse.click(bodyPoint(await cardOf(page, 'Growth')).x, bodyPoint(await cardOf(page, 'Growth')).y)
  expect(await page.locator('.jsp-card.jsp-selected').count()).toBe(1)
  await afterRender(page, () => page.getByRole('button', { name: 'Remove', exact: true }).click())
  expect(await statusText(page)).toMatch(/^Removed [A-Z]\.$/)
  expect(await visibleOrder(page)).toEqual(['Decline', 'Counts'])
  const hole = (await cards(page)).find(c => c.blank)
  expect(hole, 'Growth leaves an empty slot').toBeDefined()

  // Move Counts into the hole: Counts' old slot is empty now, and Decline stays. The slots can differ in size (Counts
  // brings its legend strip), so placement is judged by overlap, not by matching centres.
  const countsBefore = await cardOf(page, 'Counts')
  await afterRender(page, () => drag(page, bodyPoint(countsBefore), centre(hole!)))
  expect(inside(centre(await cardOf(page, 'Counts')), hole!), 'Counts sits in the hole').toBe(true)
  const blanks = (await cards(page)).filter(c => c.blank)
  expect(blanks.some(b => overlaps(b, countsBefore)), 'Counts left a blank where it was').toBe(true)
  expect(await visibleOrder(page)).toEqual(['Decline', 'Counts'])
  await expectNoZoomOverrides(page)
  // Decline's own explicit ranges (its source sets x 0–5 and y 0–6) are drawn as saved after the plots moved around it.
  expect(await rangesOf(page, 'Decline'), "Decline's explicit ranges").toEqual([[0, 5], [0, 6]])

  // Move Counts' title by a deliberate displacement; the plot does not swap.
  const t0 = (await textRect(page, 'Counts'))!
  await afterRender(page, () => drag(page, centre(t0), { x: centre(t0).x + 60, y: centre(t0).y + 30 }))
  const t1 = (await textRect(page, 'Counts'))!, plotAtDrop = await plotOf(page, 'Counts')
  expectNear(t1, { x: t0.x + 60, y: t0.y + 30 }, 'the moved title')
  expect(await visibleOrder(page)).toEqual(['Decline', 'Counts'])

  // Move the legend by its box; the plot does not swap.
  const l0 = (await legendRect(page))!
  await afterRender(page, () => drag(page, { x: l0.x + 4, y: l0.y + 4 }, { x: l0.x + 4 - 50, y: l0.y + 4 + 40 }))
  const l1 = (await legendRect(page))!
  expectNear(l1, { x: l0.x - 50, y: l0.y + 40 }, 'the moved legend')
  expect(await visibleOrder(page)).toEqual(['Decline', 'Counts'])

  // Undo the legend move, then Redo it: each is visible before reopening, and the buttons and status say so.
  await afterRender(page, () => page.getByRole('button', { name: 'Undo', exact: true }).click())
  expectNear((await legendRect(page))!, l0, 'the legend after Undo')
  expectNear((await textRect(page, 'Counts'))!, t1, 'the title after Undo, back in the narrower plot')
  expect(await statusText(page)).toBe('Undone.')
  expect(await disabled(page, 'Redo')).toBe(false)
  await afterRender(page, () => page.getByRole('button', { name: 'Redo', exact: true }).click())
  expectNear((await legendRect(page))!, l1, 'the legend after Redo')
  expect(await statusText(page)).toBe('Redone.')
  expect(await disabled(page, 'Redo')).toBe(true)

  // Save and Reopen: a fresh history, the same recipe, and the title and legend where they were dropped.
  // The title keeps its place relative to Counts' plot through the legend move: the dragged legend gave back its strip,
  // so the plot widened and the title moved with it (spec §4). Reopen and the export are judged from here.
  const plotNow = await plotOf(page, 'Counts')
  const t2 = (await textRect(page, 'Counts'))!
  expect(Math.abs((t2.x - plotNow.x) / plotNow.width - (t1.x - plotAtDrop.x) / plotAtDrop.width) * plotNow.width, 'the title keeps its place in its plot, across').toBeLessThanOrEqual(TOLERANCE)
  expect(Math.abs((t2.y - plotNow.y) / plotNow.height - (t1.y - plotAtDrop.y) / plotAtDrop.height) * plotNow.height, 'the title keeps its place in its plot, down').toBeLessThanOrEqual(TOLERANCE)
  const saved = await page.evaluate(() => JSON.stringify((window as any).__editor.recipe))
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  expect(await statusText(page)).toBe('Saved.')
  await afterRender(page, () => page.getByRole('button', { name: 'Reopen', exact: true }).click())
  expect(await statusText(page)).toBe('Reopened the saved figure.')
  expect(await disabled(page, 'Undo'), 'Reopen starts a fresh history').toBe(true)
  expect(await page.evaluate(() => JSON.stringify((window as any).__editor.recipe))).toBe(saved)
  expectNear((await textRect(page, 'Counts'))!, t2, 'the title after Reopen')
  expectNear((await legendRect(page))!, l1, 'the legend after Reopen')

  // Export SVG: the download shows the title and legend where the screen does, without editor chrome.
  const svg = await exportSvg(page)
  expect(await statusText(page)).toMatch(/^Export started: figure\.svg\.$/)
  expect(svg).not.toContain('Click to enter'); expect(svg).not.toContain('jsp-')
  const exported = await svgRects(page, svg, 'Counts'), origin = await plotOrigin(page)
  expect(exported.title, 'the exported title').not.toBeNull(); expect(exported.legend, 'the exported legend').not.toBeNull()
  expectNear(exported.title!, { x: t2.x - origin.x, y: t2.y - origin.y }, 'the exported title')
  expectNear(exported.legend!, { x: l1.x - origin.x, y: l1.y - origin.y }, 'the exported legend')

  // A 5 px nudge on a legend entry in Arrange hides no data and swaps nothing. Plotly decides a click only after its
  // double-click delay, so wait that configured delay (not an arbitrary sleep) before reading the result.
  const entry = await page.evaluate(() => {
    const t = Array.from(document.querySelectorAll('.jsp-plot .infolayer g.traces > text[class^="legend"]'))[0]!
    const r = t.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  })
  await drag(page, entry, { x: entry.x + 5, y: entry.y })
  const pressed = await page.evaluate(() => Date.now())
  await page.waitForFunction(t => Date.now() - t > ((document.querySelector('.jsp-plot') as any)._context.doubleClickDelay ?? 300) + 200, pressed)
  expect(await allDataVisible(page), 'a nudge hides no data').toBe(true)
  expect(await visibleOrder(page)).toEqual(['Decline', 'Counts'])
}

/** The ordinary link: the same example without the legend variant opens with its three plots and no legend. */
export async function editPlainExample(page: Page) {
  expect(await page.locator('#chart g.legend').count()).toBe(0)
  await editThisFigure(page)
  expect(await visibleOrder(page)).toEqual(['Growth', 'Decline', 'Counts'])
  expect(await legendRect(page)).toBeNull()
}
