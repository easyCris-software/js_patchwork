// Drops on visible plots and edge scrolling (0.5.2): the two shared checks, then when a drag starts and stops scrolling,
// what follows a wheel, how every way a drag can end stops it, and an editor in a shadow root. Both bundles.
import type { Page } from 'playwright-core'
import { describe, expect, it } from 'vitest'
import { EDITOR_CHECKS } from './checks'
import { bodyOf } from './checks/body'
import { boxNow, frames, grip, highlighted, scrollBox, setScroll, startDrag } from './checks/edge'
import { recipeJson } from './checks/helpers'
import { afterRender, useBrowser, withEditor } from './serve'

useBrowser()

/** Room under the editor for a scroll to go on for longer than any test watches it. */
const LONG = 20_000
const scrollOf = async (page: Page) => (await boxNow(page)).scroll
/** The workspace keeps its place while the pointer rests where it is, though it could go further down. */
async function still(page: Page, what: string) {
  await frames(page, 2)
  const now = await boxNow(page), before = now.scroll
  expect(before[1]! + now.bottom - now.top, `${what}: there is more to scroll`).toBeLessThan(now.extent[1]! - 50)
  await frames(page, 20)
  expect(await scrollOf(page), what).toEqual(before)
}
/** The workspace scrolls while the pointer rests where it is. */
async function scrolling(page: Page, axis: 0 | 1, what: string) {
  const before = (await scrollOf(page))[axis]!
  await page.waitForFunction(({ axis, before }) => {
    const box = document.querySelector('#jsp-check-box')!
    return Math.abs((axis === 0 ? box.scrollLeft : box.scrollTop) - before) > 12
  }, { axis, before }, { timeout: 5000 }).catch(() => { throw new Error(`${what}: the workspace stayed at ${before}`) })
}

describe.each(['plotly2', 'plotly4'])('drags in a scrolling workspace with %s', bundle => {
  for (const id of ['editor-drop-visible', 'editor-edge-scroll']) it(id, () => withEditor(bundle, EDITOR_CHECKS[id]!.run, EDITOR_CHECKS[id]!.opts))

  it('scrolls only for a move towards the edge, one that jumps into the edge zone included', () => withEditor(bundle, async page => {
    await scrollBox(page, LONG)
    const box = await boxNow(page), a = await bodyOf(page, 'p2')
    const edge = box.bottom - 10
    // A press inside the edge zone, on the visible part of a plot, then a small move away.
    await setScroll(page, 0, 60)
    await page.mouse.move(a.x, edge)
    await page.mouse.down()
    await still(page, 'a press near the edge')
    await page.mouse.move(a.x + 2, edge - 8)
    expect(await page.locator('.jsp-preview').count()).toBe(1)
    await still(page, 'a move away from the edge')
    await page.mouse.move(a.x + 120, edge - 8, { steps: 6 })
    await still(page, 'a move along the edge')
    await page.mouse.move(a.x + 120, edge + 6)
    await scrolling(page, 1, 'a move towards the edge')
    // A trembling hand holds; a move along the edge does not.
    await page.mouse.move(a.x + 121, edge + 5)
    await scrolling(page, 1, 'a pixel of trembling')
    await page.mouse.move(a.x + 40, edge + 5)
    await still(page, 'a move along the edge while scrolling')
    // Up again, in one jump from the middle to the top edge.
    await setScroll(page, 0, 8000)
    await page.mouse.move(a.x, (box.top + box.bottom) / 2)
    await page.mouse.move(a.x, box.top + 6)
    await scrolling(page, 1, 'a jump into the edge zone')
    await page.mouse.move(a.x, box.top - 30)
    expect((await scrollOf(page))[1], 'the top is still far').toBeGreaterThan(1000)
    await still(page, 'out of the workspace')
    await page.mouse.up()
  }))

  it('stops at something that covers the edge, and at the end of the range without moving the page', () => withEditor(bundle, async page => {
    await scrollBox(page)
    const box = await boxNow(page), a = await bodyOf(page, 'p2')
    await page.evaluate(box => {
      const bar = document.createElement('div')
      bar.id = 'jsp-check-bar'
      bar.style.cssText = `position:fixed;z-index:5;background:#ddd;left:${box.left}px;top:${box.bottom - 60}px;width:120px;height:60px`
      document.body.append(bar)
    }, box)
    await startDrag(page, a)
    await page.mouse.move(box.left + 60, box.bottom - 10, { steps: 5 })
    expect(await scrollOf(page)).toEqual([0, 0])
    await still(page, 'on a bar over the edge')
    await page.mouse.move(box.left + 200, box.bottom - 20)
    await page.mouse.move(box.left + 200, box.bottom - 8)
    await scrolling(page, 1, 'beside the bar')
    await page.waitForFunction(() => { const b = document.querySelector('#jsp-check-box')!; return b.scrollTop + b.clientHeight >= b.scrollHeight - 1 }, undefined, { timeout: 8000 })
    await page.mouse.move(box.left + 200, box.bottom - 2)
    await frames(page, 20)
    expect((await boxNow(page)).page, 'the page never takes over').toEqual([0, 0])
    await page.mouse.up()
  }))

  it('stops when something opens over the resting pointer, and never scrolls from the frame of the workspace', () => withEditor(bundle, async page => {
    await scrollBox(page, LONG)
    // A frame as wide as a scrollbar would be: inside the box, outside what it shows.
    await page.evaluate(() => { document.getElementById('jsp-check-box')!.style.borderWidth = '20px' })
    const box = await boxNow(page), a = await bodyOf(page, 'p2')
    await startDrag(page, a)
    await page.mouse.move(a.x, box.bottom + 10, { steps: 5 })
    await still(page, 'on the frame')
    await page.mouse.move(a.x, box.bottom - 60)
    await page.mouse.move(a.x, box.bottom)
    await still(page, 'on the first pixel of the frame')
    await page.mouse.move(a.x, box.bottom - 60)
    await page.mouse.move(a.x, box.bottom - 10)
    await scrolling(page, 1, 'at the edge')
    await page.evaluate(at => {
      const top = document.createElement('div')
      top.style.cssText = `position:fixed;z-index:5;background:#ddd;width:80px;height:80px;left:${at.x - 40}px;top:${at.y - 40}px`
      document.body.append(top)
    }, { x: a.x, y: box.bottom - 10 })
    await still(page, 'under something that opened')
    await page.mouse.up()
  }))

  it('goes faster nearer the edge, by the time that passed, and does not leap after a pause', () => withEditor(bundle, async page => {
    await scrollBox(page, LONG)
    const box = await boxNow(page), a = await bodyOf(page, 'p2')
    /**
     * How far each frame scrolled and how long it took, for about `ms` milliseconds; halfway the page may stall, and
     * `each` milliseconds of work in every frame make a slow page of it.
     */
    const watch = (ms: number, stall = 0, each = 0) => page.evaluate(({ ms, stall, each }) => new Promise<Array<{ by: number; took: number }>>(done => {
      const el = document.getElementById('jsp-check-box')!, steps: Array<{ by: number; took: number }> = [], start = performance.now()
      const busy = (ms: number) => { const until = performance.now() + ms; while (performance.now() < until); }
      let last = el.scrollTop, then = start, left = stall
      const next = (now: number) => {
        steps.push({ by: el.scrollTop - last, took: now - then })
        last = el.scrollTop; then = now
        if (left > 0 && now - start > ms / 2) { busy(left); left = 0 }
        if (each > 0) busy(each)
        if (now - start < ms) requestAnimationFrame(next); else done(steps.slice(1))
      }
      requestAnimationFrame(next)
    }), { ms, stall, each })
    const rate = (steps: Array<{ by: number; took: number }>) => (1000 * steps.reduce((n, s) => n + s.by, 0)) / steps.reduce((n, s) => n + s.took, 0)
    await startDrag(page, a)
    await page.mouse.move(a.x, box.bottom - 60)
    await page.mouse.move(a.x, box.bottom - 30)
    await scrolling(page, 1, '30 px from the edge')
    const far = rate(await watch(500))
    await page.mouse.move(a.x, box.bottom - 5)
    await scrolling(page, 1, '5 px from the edge')
    const near = rate(await watch(500))
    // A quarter of the way in and seven eighths of the way in, at 900 px a second at the edge.
    expect(far, `${Math.round(far)} px a second at 30 px`).toBeLessThan(400)
    expect(near, `${Math.round(near)} px a second at 5 px`).toBeGreaterThan(far * 2)
    expect(near).toBeLessThan(1000)
    // A page that draws half as often scrolls as far in the same time: a fixed step a frame would give about half.
    const slow = await watch(900, 0, 28)
    expect(slow.reduce((n, s) => n + s.took, 0) / slow.length, 'the page did draw slowly').toBeGreaterThan(25)
    const due = slow.reduce((n, s) => n + Math.min(s.took, 50), 0) / 1000 * 900 * (1 - 5 / 40)
    expect(slow.reduce((n, s) => n + s.by, 0), 'on a slow page').toBeGreaterThan(due * 0.75)
    const paused = await watch(900, 400)
    expect(Math.max(...paused.map(s => s.took)), 'the page did stall').toBeGreaterThan(300)
    expect(Math.max(...paused.map(s => s.by)), 'no frame makes up for the pause').toBeLessThan(100)
    await page.mouse.up()
  }))

  it('scrolls each way in the nearest workspace that scrolls that way', () => withEditor(bundle, async page => {
    await page.evaluate(() => {
      const host = document.getElementById('editor')!, outer = document.createElement('div'), inner = document.createElement('div')
      outer.id = 'jsp-outer'; inner.id = 'jsp-inner'
      outer.style.cssText = 'width:620px;height:460px;overflow:hidden auto'
      inner.style.cssText = 'overflow:auto hidden'
      host.before(outer); outer.append(inner); inner.append(host)
    })
    const now = () => page.evaluate(() => {
      const at = (id: string) => { const el = document.getElementById(id)!; return [el.scrollLeft, el.scrollTop] }
      return { outer: at('jsp-outer'), inner: at('jsp-inner') }
    })
    const edges = await page.evaluate(() => { const r = document.getElementById('jsp-outer')!.getBoundingClientRect(); return { right: r.right, bottom: r.bottom } })
    const a = await bodyOf(page, 'p2')
    await startDrag(page, a)
    await page.mouse.move(edges.right - 8, a.y, { steps: 5 })
    await page.waitForFunction(() => document.getElementById('jsp-inner')!.scrollLeft > 40, undefined, { timeout: 5000 })
    expect(await now(), 'across, in the inner one').toMatchObject({ outer: [0, 0], inner: [expect.any(Number), 0] })
    await page.mouse.move(a.x + 60, a.y)
    await frames(page, 2)
    const across = (await now()).inner
    await page.mouse.move(a.x + 60, edges.bottom - 8, { steps: 5 })
    await page.waitForFunction(() => document.getElementById('jsp-outer')!.scrollTop > 40, undefined, { timeout: 5000 })
    expect((await now()).inner, 'down, in the outer one').toEqual(across)
    await page.keyboard.press('Escape')
    await page.mouse.up()
  }))

  it('takes the edge a person sees where something cuts the workspace off, the window included', () => withEditor(bundle, async page => {
    await scrollBox(page, LONG)
    const a = await bodyOf(page, 'p2', 0.4, 0.2)
    // A parent that shows only the upper 300 px of the box; then no parent, and a box that runs on below the window.
    for (const cut of ['parent', 'window'] as const) {
      const edge = await page.evaluate(cut => {
        const box = document.getElementById('jsp-check-box')!
        box.scrollTo(0, 0)
        if (cut === 'parent') {
          const port = document.createElement('div')
          port.id = 'jsp-check-port'
          port.style.cssText = 'height:300px;width:700px;overflow:hidden'
          box.before(port); port.append(box)
          return port.getBoundingClientRect().bottom
        }
        document.getElementById('jsp-check-port')!.replaceWith(box)
        box.style.height = '1200px'
        return innerHeight
      }, cut)
      await startDrag(page, a)
      await page.mouse.move(a.x, edge - 100)
      await page.mouse.move(a.x, edge - 8, { steps: 3 })
      await scrolling(page, 1, `cut off by the ${cut}`)
      expect((await boxNow(page)).page, 'the page stays').toEqual([0, 0])
      await page.keyboard.press('Escape')
      await page.mouse.up()
    }
  }))

  it('moves a plot from the keyboard onto one that is out of view', () => withEditor(bundle, async page => {
    await scrollBox(page)
    const box = await boxNow(page)
    expect((await bodyOf(page, 'p4')).x, 'C lies past the workspace').toBeGreaterThan(box.right)
    await page.evaluate(() => (document.querySelector('.jsp-card[data-slot-id="p3"] .jsp-handle') as HTMLElement).focus({ preventScroll: true }))
    await afterRender(page, () => page.keyboard.press('Alt+ArrowRight'))
    expect(await page.evaluate(() => __editor.recipe.root.children.map((c: { id: string }) => c.id))).toEqual(['p2', 'p4', 'p3'])
  }))

  it('keeps the preview at the pointer and the highlight on what is under it through a wheel scroll', () => withEditor(bundle, async page => {
    await scrollBox(page)
    const a = await bodyOf(page, 'p2')
    await startDrag(page, a)
    const placed = () => page.evaluate(() => { const r = document.querySelector('.jsp-preview')!.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top)] })
    const at = await placed()
    expect(await highlighted(page), 'over itself').toBeNull()
    await page.mouse.wheel((await bodyOf(page, 'p3')).x - a.x, 0)
    await page.waitForFunction(() => document.querySelector('.jsp-card.jsp-drop-target') !== null, undefined, { timeout: 5000 })
    await frames(page, 4)
    expect(await highlighted(page), 'B came under the resting pointer').toBe('p3')
    expect(await placed(), 'the preview stays at the pointer').toEqual(at)
    await afterRender(page, () => page.mouse.up())
    expect(await page.evaluate(() => __editor.recipe.root.children.map((c: { id: string }) => c.id))).toEqual(['p3', 'p2', 'p4'])
  }))

  const endings: Array<[string, 'body' | 'grip', (page: Page) => Promise<unknown>, boolean?]> = [
    ['a release', 'body', page => page.mouse.up()],
    ['Escape', 'body', page => page.keyboard.press('Escape')],
    ["the browser's own cancel", 'body', page => page.evaluate(() => window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: (window as any).__pressed })))],
    ['a lost capture of the grip', 'grip', page => page.evaluate(() => document.querySelector('.jsp-card[data-slot-id="p2"] .jsp-handle')!.dispatchEvent(new PointerEvent('lostpointercapture', { pointerId: (window as any).__pressed })))],
    ['a move with no button down', 'body', page => page.evaluate(() => window.dispatchEvent(new PointerEvent('pointermove', { pointerId: (window as any).__pressed, pointerType: 'mouse', buttons: 0 })))],
    ['the window losing the focus', 'body', page => page.evaluate(() => window.dispatchEvent(new Event('blur')))],
    ['a redraw', 'body', page => afterRender(page, () => page.evaluate(() => __editor.apply((r: any) => __api.setPanelTitle(r, 'p3', 'Redrawn'), 'title'))), true],
    ['leaving Arrange', 'body', page => afterRender(page, () => page.evaluate(() => __editor.setMode('explore')))],
    ['destroy', 'body', page => page.evaluate(() => __editor.destroy()), true],
  ]
  it.each(endings)('%s ends the scrolling with the drag', (_what, from, end, changes) => withEditor(bundle, async page => {
    await scrollBox(page, LONG)
    await page.evaluate(() => window.addEventListener('pointerdown', e => { (window as any).__pressed = e.pointerId }, true))
    const box = await boxNow(page), recipe = await recipeJson(page)
    const start = from === 'grip' ? await grip(page, 'p2') : await bodyOf(page, 'p2')
    await startDrag(page, start)
    // In the workspace's own padding at the bottom edge: a place to scroll from, never to drop on.
    await page.mouse.move(box.left + 6, box.bottom - 30, { steps: 4 })
    await page.mouse.move(box.left + 6, box.bottom - 12)
    await scrolling(page, 1, 'before')
    expect(await highlighted(page), 'padding is no destination').toBeNull()
    await end(page)
    expect(await page.evaluate(() => document.querySelectorAll('.jsp-preview, .jsp-drop-target, .jsp-moving').length), 'nothing of the drag is left').toBe(0)
    await still(page, 'after')
    await page.mouse.move(box.left + 6, box.bottom - 30)
    await page.mouse.move(box.left + 6, box.bottom - 10)
    await still(page, 'a later move of the same pointer')
    if (!changes) expect(await recipeJson(page), 'nothing moved').toBe(recipe)
  }))

  it("another pointer's cancel leaves the scrolling drag alone", () => withEditor(bundle, async page => {
    await scrollBox(page, LONG)
    const box = await boxNow(page), a = await bodyOf(page, 'p2')
    await startDrag(page, a)
    await page.mouse.move(a.x, box.bottom - 10, { steps: 5 })
    await scrolling(page, 1, 'before')
    await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 9999, pointerType: 'touch' })))
    await scrolling(page, 1, 'after')
    await page.keyboard.press('Escape')
    await page.mouse.up()
  }))

  it('scrolls the page itself when nothing nearer scrolls, and never for a fixed editor', () => withEditor(bundle, async page => {
    await page.evaluate(() => { document.body.style.minHeight = '3000px' })
    const down = async () => {
      const a = await bodyOf(page, 'p2')
      await startDrag(page, a)
      await page.mouse.move(a.x, 780, { steps: 6 })
      await frames(page, 30)
      const y = await page.evaluate(() => window.scrollY)
      await page.keyboard.press('Escape')
      await page.mouse.up()
      return y
    }
    expect(await down(), 'the page').toBeGreaterThan(20)
    await page.evaluate(() => { window.scrollTo(0, 0); document.getElementById('editor')!.style.cssText += 'position:fixed;top:130px;left:0' })
    await frames(page, 3)
    expect(await down(), 'an editor the page cannot move').toBe(0)
  }))

  it('uses the edge of a separately scrolling body when the page cannot scroll', () => withEditor(bundle, async page => {
    const edge = await page.evaluate(() => {
      document.documentElement.style.overflow = 'hidden'
      document.body.style.cssText = 'margin:0;height:550px;overflow:auto'
      document.getElementById('editor')!.style.marginBottom = '2000px'
      return document.body.getBoundingClientRect().bottom
    })
    const a = await bodyOf(page, 'p2')
    await startDrag(page, a)
    await page.mouse.move(a.x, edge - 10, { steps: 6 })
    await frames(page, 20)
    expect(await page.evaluate(() => document.body.scrollTop)).toBeGreaterThan(20)
    expect(await page.evaluate(() => window.scrollY)).toBe(0)
    await page.mouse.up()
  }))

  it('drops on another editor over the first change neither', () => withEditor(bundle, async page => {
    const b = await bodyOf(page, 'p3')
    await page.evaluate(async b => {
      const w = window as any, host = document.createElement('div')
      host.id = 'jsp-check-second'
      host.style.cssText = `position:absolute;z-index:5;background:#fff;width:260px;height:200px;left:${b.x - 130}px;top:${b.y - 100}px`
      document.body.append(host)
      w.__second = w.__createEditor(host, { plotly: w.Plotly, recipe: w.__api.createRecipe(['a']), sources: w.__sources })
      await new Promise<void>(done => { const off = w.__second.on('render', () => { off(); done() }) })
    }, b)
    const both = () => page.evaluate(() => [JSON.stringify(__editor.recipe), JSON.stringify((window as any).__second.recipe)])
    const before = await both()
    await startDrag(page, await bodyOf(page, 'p2'))
    await page.mouse.move(b.x, b.y, { steps: 6 })
    expect(await highlighted(page)).toBeNull()
    await page.mouse.up()
    await frames(page, 3)
    expect(await both()).toEqual(before)
  }))

  it('in a shadow root a plot still lands on a visible plot, and not under something of the outer page', () => withEditor(bundle, async page => {
    const [from, to] = await page.evaluate(async () => {
      const w = window as any
      __editor.destroy()
      const outer = document.getElementById('editor')!, inner = document.createElement('div')
      inner.style.cssText = 'width:900px;height:600px'
      outer.attachShadow({ mode: 'open' }).append(inner)
      w.__inner = w.__createEditor(inner, { plotly: w.Plotly, recipe: w.__api.createRecipe(['a', 'b']), sources: w.__sources })
      await new Promise<void>(done => { const off = w.__inner.on('render', () => { off(); done() }) })
      const centre = (id: string) => {
        const r = inner.querySelector(`.jsp-card[data-slot-id="${id}"]`)!.getBoundingClientRect()
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
      }
      const handle = inner.querySelector('.jsp-card[data-slot-id="p2"] .jsp-handle')!.getBoundingClientRect()
      return [{ x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 }, centre('p3')]
    }) as [{ x: number; y: number }, { x: number; y: number }]
    const order = () => page.evaluate(() => (window as any).__inner.recipe.root.children.map((c: { id: string }) => c.id))
    const drag = async () => { await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(to.x, to.y, { steps: 8 }); await page.mouse.up(); await frames(page, 30) }
    await page.evaluate(to => {
      const cover = document.createElement('div')
      cover.id = 'jsp-check-cover'
      cover.style.cssText = `position:fixed;z-index:5;background:#ddd;width:80px;height:80px;left:${to.x - 40}px;top:${to.y - 40}px`
      document.body.append(cover)
    }, to)
    await drag()
    expect(await order(), 'covered by the outer page').toEqual(['p2', 'p3'])
    await page.evaluate(() => document.getElementById('jsp-check-cover')!.remove())
    await drag()
    expect(await order(), 'visible').toEqual(['p3', 'p2'])
  }))

  it.each(['in the page around its shadow root', 'in the shadow root of what it is slotted into'])('with its workspace %s, the padding scrolls and the wheel is followed', where => withEditor(bundle, async page => {
    const slotted = where.includes('slotted')
    const place = await page.evaluate(async slotted => {
      const w = window as any
      __editor.destroy()
      const old = document.getElementById('editor')!, box = document.createElement('div'), inner = document.createElement('div'), shell = document.createElement('div')
      box.style.cssText = 'box-sizing:border-box;width:420px;height:300px;overflow:auto;padding:30px'
      inner.style.cssText = 'width:900px;height:600px'
      old.replaceWith(slotted ? shell : box)
      if (slotted) { shell.attachShadow({ mode: 'open' }).append(box); box.append(document.createElement('slot')); shell.append(inner) }
      else { box.append(shell); shell.attachShadow({ mode: 'open' }).append(inner) }
      w.__box = box; w.__host = inner
      w.__inner = w.__createEditor(inner, { plotly: w.Plotly, recipe: w.__api.createRecipe(['a', 'b']), sources: w.__sources })
      await new Promise<void>(done => { const off = w.__inner.on('render', () => { off(); done() }) })
      const centre = (el: Element) => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } }
      const r = box.getBoundingClientRect()
      return { grip: centre(inner.querySelector('.jsp-card[data-slot-id="p2"] .jsp-handle')!), b: centre(inner.querySelector('.jsp-card[data-slot-id="p3"]')!), left: r.left, bottom: r.bottom, middle: r.top + r.height / 2 }
    }, slotted)
    await page.mouse.move(place.grip.x, place.grip.y)
    await page.mouse.down()
    await page.mouse.move(place.left + 80, place.middle, { steps: 4 })
    await page.mouse.wheel(place.b.x - (place.left + 80), 0)
    await page.waitForFunction(() => (window as any).__host.querySelector('.jsp-drop-target')?.getAttribute('data-slot-id') === 'p3', undefined, { timeout: 5000 })
    await page.evaluate(() => (window as any).__box.scrollTo(0, 0))
    // The padding on the left, then its lower end.
    await page.mouse.move(place.left + 8, place.bottom - 60, { steps: 4 })
    await page.mouse.move(place.left + 8, place.bottom - 8)
    await page.waitForFunction(() => (window as any).__box.scrollTop > 40, undefined, { timeout: 5000 })
    // Something that opens beside the workspace, in the same tree, stops it.
    const top = await page.evaluate(async ({ left, bottom }) => {
      const box = (window as any).__box as HTMLElement, bar = document.createElement('div')
      bar.style.cssText = `position:fixed;z-index:5;background:#ddd;width:80px;height:60px;left:${left}px;top:${bottom - 50}px`
      box.scrollTop = 45
      box.after(bar)
      const frames = async (n: number) => { while (n-- > 0) await new Promise(requestAnimationFrame) }
      await frames(3)
      const before = box.scrollTop
      await frames(12)
      return { before, after: box.scrollTop, range: box.scrollHeight - box.clientHeight }
    }, place)
    expect(top.after, 'under a bar beside the workspace').toBe(top.before)
    expect(top.before, 'before the end').toBeLessThan(top.range - 50)
    await page.keyboard.press('Escape')
    await page.mouse.up()
  }))

  it('a workspace inside a shadow root scrolls at its edge, and by the wheel, which only that tree hears', () => withEditor(bundle, async page => {
    const place = await page.evaluate(async () => {
      const w = window as any
      __editor.destroy()
      const outer = document.getElementById('editor')!, box = document.createElement('div'), inner = document.createElement('div')
      box.style.cssText = 'width:420px;height:300px;overflow:auto'
      inner.style.cssText = 'width:900px;height:600px'
      box.append(inner)
      outer.attachShadow({ mode: 'open' }).append(box)
      w.__box = box
      w.__inner = w.__createEditor(inner, { plotly: w.Plotly, recipe: w.__api.createRecipe(['a', 'b']), sources: w.__sources })
      await new Promise<void>(done => { const off = w.__inner.on('render', () => { off(); done() }) })
      const centre = (el: Element) => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } }
      const r = box.getBoundingClientRect()
      return { grip: centre(inner.querySelector('.jsp-card[data-slot-id="p2"] .jsp-handle')!), b: centre(inner.querySelector('.jsp-card[data-slot-id="p3"]')!), right: r.right, middle: r.top + r.height / 2, left: r.left }
    })
    const left = () => page.evaluate(() => (window as any).__box.scrollLeft as number)
    const target = () => page.evaluate(() => (window as any).__box.querySelector('.jsp-drop-target')?.getAttribute('data-slot-id') ?? null)
    await page.mouse.move(place.grip.x, place.grip.y)
    await page.mouse.down()
    await page.mouse.move(place.left + 60, place.middle, { steps: 4 })
    expect(await target(), 'over itself').toBeNull()
    await page.mouse.wheel(place.b.x - (place.left + 60), 0)
    await page.waitForFunction(() => (window as any).__box.querySelector('.jsp-drop-target') !== null, undefined, { timeout: 5000 })
    expect(await target(), 'B came under the resting pointer').toBe('p3')
    await page.evaluate(() => { (window as any).__box.scrollLeft = 0 })
    await page.mouse.move(place.right - 8, place.middle, { steps: 4 })
    await page.waitForFunction(() => (window as any).__box.scrollLeft > 100, undefined, { timeout: 5000 })
    expect(await left()).toBeGreaterThan(100)
    await page.keyboard.press('Escape')
    await page.mouse.up()
  }))
})
