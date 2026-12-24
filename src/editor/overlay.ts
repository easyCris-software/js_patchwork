import type { Rect, SlotMeta } from '../types'
import { hitAt, isAround, scrollerOf, scrollScopes, visibleArea, type Axis, type Point } from './viewport'

export interface OverlayView {
  /** Plotly's plotting area in pixels. */
  area: { l: number; t: number; w: number; h: number }
  slots: SlotMeta[]
  /** Accessible names for panel handles, by panel id. */
  labels: Record<string, string>
  selection: string[]
  /** The root id when the root has no children: one "Add a plot here" covers the plot. */
  emptyRoot?: string
  /**
   * The plotting rectangles of the panels a press on their body can move in Arrange (editor usability, Task 5): every
   * placed panel except those whose plots keep their own drags (sankey, parcoords, parcats).
   */
  bodies?: Record<string, Rect>
  /**
   * Every placed panel's plotting rectangle. Keep the grip and remove button inside it, clear of the guide strip.
   */
  plots?: Record<string, Rect>
  /** How controls name each panel, by id: "Panel A" (Task 11, the × button). */
  names?: Record<string, string>
}

export interface OverlayHandlers {
  swap(a: string, b: string): void
  /** Resolve the neighbour from the latest installed card positions when the edit can run. */
  move(id: string, neighbour: () => string | undefined): void
  select(id: string, add: boolean): void
  /** Escape on the page: clear the selection. Returns whether anything was selected. */
  deselect(): boolean
  add(into: string, at: number): void
  /** Add-text mode: a click at overlay pixel (x, y). */
  text(x: number, y: number): void
  /** A plot drag already under way was ended by a redraw; nothing was moved (editor usability, Task 7). */
  interrupted(): void
  /**
   * The × on a panel's card, or Delete on its focused grip: remove that panel, keeping its slot (Task 11). Returns the
   * id of the blank it leaves, or undefined when it did nothing: a press while the plot redraws, or on a panel already
   * gone.
   */
  remove(id: string): string | undefined
  /** A panel dropped on an empty cell the layout shows: slot `at` of composition `into` (Task 11). */
  place(id: string, into: string, at: number): void
}

/** An empty cell's drop key, kept apart from node ids: `@<into>@<at>`. */
const holeKey = (into: string, at: number) => `@${into}@${at}`
/** The cell an empty cell's drop key names, or undefined for a node id. */
export function holeOf(key: string): { into: string; at: number } | undefined {
  const m = /^@(.+)@(\d+)$/.exec(key)
  return m ? { into: m[1]!, at: Number(m[2]) } : undefined
}

const DRAG_START_PX = 4
/** How near an edge of the visible workspace a drag scrolls it, and how fast at the very edge, in pixels a second. */
const EDGE_PX = 40
const EDGE_SPEED = 900
/** The longest a frame counts for, in milliseconds: after a pause the workspace goes on from where it was. */
const LONGEST_FRAME = 50
/** What a grip's name and tooltip say after the panel's name (Task 6). */
export const GRIP_HELP = 'click or press Enter to select, Escape to deselect; drag or press Alt+Arrow to move'
const MOVE_HELP = 'drag or press Alt+Arrow to move'
const CSS = `
.jsp-overlay .jsp-card { position: absolute; box-sizing: border-box; pointer-events: none; border-radius: 3px; }
.jsp-overlay .jsp-card.jsp-selected { outline: 2px solid #1a73e8; outline-offset: 1px; }
.jsp-overlay .jsp-card.jsp-drop-target { outline: 2px dashed #1a73e8; background: rgba(26, 115, 232, 0.08); }
.jsp-overlay .jsp-card.jsp-reference::before { content: 'Reference'; position: absolute; left: 0; top: -18px; font: 11px/14px system-ui, sans-serif; color: #1a73e8; }
/* Grips and × stack above a blank's "Add a plot here", which fills the card (M3 gate). */
.jsp-overlay .jsp-handle { position: absolute; z-index: 1; right: 2px; top: 2px; width: 24px; height: 20px; padding: 0; border: 1px solid #c4c4c4; border-radius: 4px;
  background: #fff; color: #555; font: 13px/18px system-ui, sans-serif; cursor: grab; pointer-events: auto; opacity: 0.6; transition: opacity 0.12s; touch-action: none; }
.jsp-overlay .jsp-card.jsp-hover .jsp-handle, .jsp-overlay .jsp-card.jsp-selected .jsp-handle,
.jsp-overlay .jsp-handle:hover, .jsp-overlay .jsp-handle:focus-visible { opacity: 1; }
.jsp-overlay .jsp-handle:focus-visible, .jsp-overlay .jsp-remove:focus-visible { outline: 2px solid #1a73e8; outline-offset: 1px; }
.jsp-overlay .jsp-remove { position: absolute; z-index: 1; width: 20px; height: 20px; padding: 0; border: 1px solid #c4c4c4; border-radius: 4px; background: #fff;
  color: #555; font: 14px/16px system-ui, sans-serif; cursor: pointer; pointer-events: auto; opacity: 0.6; transition: opacity 0.12s; }
.jsp-overlay .jsp-card.jsp-hover .jsp-remove, .jsp-overlay .jsp-card.jsp-selected .jsp-remove,
.jsp-overlay .jsp-remove:hover, .jsp-overlay .jsp-remove:focus-visible { opacity: 1; }
.jsp-overlay .jsp-add { position: absolute; inset: 6px; pointer-events: auto; border: 2px dashed #b0b0b0; border-radius: 6px; background: rgba(255, 255, 255, 0.7);
  color: #555; font: 14px system-ui, sans-serif; cursor: pointer; }
.jsp-overlay .jsp-add:hover, .jsp-overlay .jsp-add:focus-visible { border-color: #1a73e8; color: #1a73e8; }
.jsp-overlay.jsp-text-mode { cursor: crosshair; }
.jsp-overlay .jsp-preview { position: absolute; box-sizing: border-box; pointer-events: none; border: 2px solid #1a73e8; border-radius: 4px; background: rgba(26, 115, 232, 0.15); }
.jsp-arrange > .jsp-plot .draglayer .nsewdrag, .jsp-arrange > .jsp-plot .pielayer, .jsp-arrange > .jsp-plot .funnelarealayer,
.jsp-arrange > .jsp-plot .sunburstlayer, .jsp-arrange > .jsp-plot .treemaplayer, .jsp-arrange > .jsp-plot .iciclelayer { cursor: grab !important; touch-action: none; }
.jsp-arrange.jsp-moving > .jsp-plot.js-plotly-plot *, .jsp-moving { cursor: grabbing !important; user-select: none; }
`
/**
 * Where a press can start moving a plot by its body (Task 5): Plotly's cartesian plotting-area drag layer and the
 * supported domain-trace layers. Everything else fails closed: legends, colour bars, annotations and titles (all in
 * the info layer), the modebar, menus and sliders, axis-margin draggers, and the overlay's own controls keep their
 * gestures. Plotly draws pie slices outside the drag layer, so a drag-layer rule alone would miss them.
 */
const BODY = '.draglayer .nsewdrag, .pielayer, .funnelarealayer, .sunburstlayer, .treemaplayer, .iciclelayer'
const NOT_BODY = '.infolayer, .legend, .colorbar, .annotation, .modebar, .updatemenu-container, .slider-container, .rangeslider-container, .rangeselector, .jsp-overlay'
/**
 * Unpainted space: the figure's own background under a body's plotting rectangle. Plotly's svg ignores the pointer, so
 * a press there lands on its container div (M2 gate, measured on both bundles).
 */
const UNPAINTED = '.svg-container, svg.main-svg, .bglayer rect, rect.bg'

type Box = { left: number; top: number; width: number; height: number }
/** Prefer top right, then another corner that fits the 20px-high controls without obscuring a guide. */
function controlCorner(area: Box, origin: DOMRect, guides: DOMRect[], width: number) {
  const right = area.left + area.width - 2, top = area.top + 2
  if (guides.length && area.width >= width + 4 && area.height >= 24) {
    for (const y of [top, area.top + area.height - 22]) {
      for (const x of [right, area.left + width + 2]) {
        const r = origin.left + x, t = origin.top + y
        if (!guides.some(g => r > g.left && r - width < g.right && t < g.bottom && t + 20 > g.top)) return { right: x, top: y }
      }
    }
  }
  return { right, top }
}
const contains = (b: Box, x: number, y: number) => x >= b.left && x <= b.left + b.width && y >= b.top && y <= b.top + b.height
const centre = (b: Box) => ({ x: b.left + b.width / 2, y: b.top + b.height / 2 })
const ARROWS: Record<string, [number, number]> = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }
/** A drag under way, from its press to its end. */
interface Drag {
  id: string; pointerId: number; add: boolean; box: Box
  /** Where it was pressed, and where the pointer was last seen, in client pixels. */
  from: Point; at: Point
  moved: boolean; target?: string; preview?: HTMLElement
  /** Which way the pointer is going on each axis (-1, 0 or 1), judged from `mark`: only a move towards an edge scrolls. */
  way: Record<Axis, number>; mark: Point
  /** The frame that scrolls next, when the last one ran, and the part of a pixel each axis still owes. */
  frame?: number; time?: number; owed: Record<Axis, number>
  scopes: EventTarget[]
}
/** Escapes an editor has deselected on: they still clear every other editor on the page, though marked handled. */
const deselecting = new WeakSet<Event>()
/** A field the user types in, Plotly's title editor included: its Escape is its own. */
const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement)

/**
 * Card boxes over the plot: one per placed panel or spacer, plus add-only blanks. Only handles and add buttons take
 * pointer events, so the plot underneath keeps its zoom, pan and hover. In Arrange a press on a plot's body starts the
 * same move a grip does (editor usability, Task 5). Nothing calls Plotly while a card is dragged; a drop asks the
 * editor for one swap.
 */
export function createOverlay(root: HTMLElement, handlers: OverlayHandlers): {
  update(view: OverlayView): void; setTextMode(on: boolean): void; setArrange(on: boolean): void; destroy(): void
} {
  const style = document.createElement('style')
  style.textContent = CSS
  root.append(style)
  const layer = document.createElement('div')
  root.append(layer)
  const host = root.parentElement
  const plot = host?.querySelector(':scope > .jsp-plot')
  let boxes = new Map<string, Box>() // swappable cards (panels and spacers) by id
  let cards = new Map<string, HTMLElement>()
  let bodies = new Map<string, Box>() // plotting areas a body press can move, by panel id
  let panels = new Set<string>() // placed panel ids: only panels move into empty cells or have a remove control
  let refocusTo: string | undefined // where focus goes after a removal: the blank it leaves, by id
  let arranging = false
  let drag: Drag | undefined

  const local = (e: { clientX: number; clientY: number }) => {
    const r = root.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  const pointOf = (e: { clientX: number; clientY: number }): Point => ({ x: e.clientX, y: e.clientY })
  const cardAt = (x: number, y: number, except?: string) => [...boxes].find(([id, b]) => id !== except && contains(b, x, y))?.[0]
  /**
   * Removes panel `id`; once the layout redraws, focus goes to the blank it leaves, wherever the redraw puts that blank
   * (a narrower margin moves every card). A removal that does nothing (pressed mid-redraw) leaves focus where the next
   * redraw puts it, never on whatever took that place; a refused repeat keeps the blank an earlier removal named.
   */
  const remove = (id: string) => { refocusTo = handlers.remove(id) ?? refocusTo }
  /** Whether `hit`, the topmost element at a point, is this editor's own: its plot, or a control over it. */
  const isOurs = (hit: Element) => root.contains(hit) || plot?.contains(hit) === true
  /**
   * Where a dragged node would land at client point `at`: a card, or for a panel an empty cell too (Task 11). Only what
   * the person sees there counts, so nothing lands on a card its workspace has scrolled away or something else covers.
   */
  const targetAt = (at: Point, from: string) => {
    const hit = hitAt(root, at)
    if (hit === null || !isOurs(hit)) return undefined
    const p = local({ clientX: at.x, clientY: at.y }), key = cardAt(p.x, p.y, from)
    return key !== undefined && holeOf(key) !== undefined && !panels.has(from) ? undefined : key
  }

  // One drag at a time, from a grip or a plot's body: window listeners follow its pointer until it ends.
  const endDrag = () => {
    if (!drag) return
    drag.preview?.remove()
    if (drag.target) cards.get(drag.target)?.classList.remove('jsp-drop-target')
    if (drag.frame !== undefined) cancelAnimationFrame(drag.frame)
    for (const scope of drag.scopes) scope.removeEventListener('scroll', onScroll, true)
    window.removeEventListener('blur', endDrag)
    window.removeEventListener('pointermove', onDragMove, true)
    window.removeEventListener('pointerup', onDragUp, true)
    window.removeEventListener('pointercancel', onDragCancel, true)
    window.removeEventListener('keydown', onEscape, true)
    host?.classList.remove('jsp-moving')
    drag = undefined
  }
  // Only the pointer that started the drag cancels it: a second finger's cancellation leaves it alone.
  const onDragCancel = (e: PointerEvent) => { if (drag?.pointerId === e.pointerId) endDrag() }
  const onEscape = (e: KeyboardEvent) => { if (e.key === 'Escape' && drag) { e.preventDefault(); e.stopPropagation(); endDrag() } }
  const beginDrag = (id: string, e: PointerEvent, box: Box) => {
    endDrag()
    const from = pointOf(e)
    drag = {
      id, pointerId: e.pointerId, add: e.shiftKey || e.ctrlKey || e.metaKey, box, from, at: from, moved: false,
      way: { x: 0, y: 0 }, mark: from, owed: { x: 0, y: 0 }, scopes: scrollScopes(root),
    }
    for (const scope of drag.scopes) scope.addEventListener('scroll', onScroll, true)
    window.addEventListener('blur', endDrag)
    window.addEventListener('pointermove', onDragMove, true)
    window.addEventListener('pointerup', onDragUp, true)
    window.addEventListener('pointercancel', onDragCancel, true)
    window.addEventListener('keydown', onEscape, true)
  }
  function onDragMove(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.pointerId) return
    // A mouse released outside the window sends no pointerup: its next move has no button down.
    if (e.pointerType === 'mouse' && (e.buttons & 1) === 0) { endDrag(); return }
    const at = pointOf(e)
    if (!drag.moved && Math.hypot(at.x - drag.from.x, at.y - drag.from.y) < DRAG_START_PX) return
    drag.moved = true
    drag.at = at
    host?.classList.add('jsp-moving')
    // The way the pointer goes, by its larger part; a tremble of less than a drag's first step changes nothing.
    const dx = at.x - drag.mark.x, dy = at.y - drag.mark.y, step = Math.hypot(dx, dy)
    if (step >= DRAG_START_PX) {
      const way = (d: number) => (Math.abs(d) >= step / 2 ? Math.sign(d) : 0)
      drag.way = { x: way(dx), y: way(dy) }
      drag.mark = at
    }
    showDrag(drag)
    scrollSoon(drag)
  }
  /** Draws the preview at the pointer and marks where a release would land, for the cards as they lie now. */
  const showDrag = (drag: Drag) => {
    if (!drag.preview) {
      drag.preview = document.createElement('div')
      drag.preview.className = 'jsp-preview'
      drag.preview.style.width = `${Math.min(drag.box.width, 220)}px`
      drag.preview.style.height = `${Math.min(drag.box.height, 160)}px`
      layer.append(drag.preview)
    }
    // Inside the plot: past its edge the preview would give the workspace more to scroll.
    const p = local({ clientX: drag.at.x, clientY: drag.at.y })
    const inside = (v: number, size: number, room: number) => Math.max(0, Math.min(v + 8, room - size))
    drag.preview.style.left = `${inside(p.x, drag.preview.offsetWidth, root.clientWidth)}px`
    drag.preview.style.top = `${inside(p.y, drag.preview.offsetHeight, root.clientHeight)}px`
    const target = targetAt(drag.at, drag.id)
    if (target !== drag.target) {
      if (drag.target) cards.get(drag.target)?.classList.remove('jsp-drop-target')
      if (target) cards.get(target)?.classList.add('jsp-drop-target')
      drag.target = target
    }
  }
  // A scroll by the wheel or by the drag itself brings other cards under a pointer that has not moved.
  const onScroll = () => { if (drag?.moved) { showDrag(drag); scrollSoon(drag) } }

  /**
   * What the drag scrolls along `axis`, and how fast: the workspace whose visible edge the pointer nears and moves
   * towards. Nothing outside that workspace, over its scrollbars, or on something that covers it.
   */
  const edgeOf = ({ way, at }: Drag, axis: Axis): { scroller: Element; speed: number } | undefined => {
    const scroller = way[axis] === 0 || host === null ? undefined : scrollerOf(host, axis)
    if (scroller === undefined || host === null) return undefined
    const { left, top, right, bottom } = visibleArea(scroller)
    if (at.x < left || at.x >= right || at.y < top || at.y >= bottom) return undefined
    const [start, end] = axis === 'x' ? [left, right] : [top, bottom]
    const zone = Math.min(EDGE_PX, (end - start) / 3), near = way[axis] > 0 ? end - at[axis] : at[axis] - start
    if (near >= zone) return undefined
    // Over the workspace's own padding too, which lies around the editor: a place to scroll from, never to drop on.
    const hit = hitAt(root, at)
    if (hit === null || !(isOurs(hit) || isAround(host, hit, scroller))) return undefined
    return { scroller, speed: way[axis] * EDGE_SPEED * (1 - near / zone) }
  }
  const scrollSoon = (drag: Drag) => { drag.frame ??= requestAnimationFrame(scrollFrame) }
  /** One frame of edge scrolling; asks for the next only while something still scrolls. */
  const scrollFrame = (now: number) => {
    if (!drag) return
    drag.frame = undefined
    const elapsed = Math.min(now - (drag.time ?? now), LONGEST_FRAME)
    drag.time = now
    let going = false, scrolled = false
    for (const axis of ['x', 'y'] as const) {
      const edge = edgeOf(drag, axis)
      if (!edge) { drag.owed[axis] = 0; continue }
      drag.owed[axis] += (edge.speed * elapsed) / 1000
      const step = Math.trunc(drag.owed[axis])
      if (step === 0) { going = true; continue }
      drag.owed[axis] -= step
      const place = () => (axis === 'x' ? edge.scroller.scrollLeft : edge.scroller.scrollTop), before = place()
      edge.scroller.scrollBy({ [axis === 'x' ? 'left' : 'top']: step, behavior: 'instant' })
      if (place() !== before) going = scrolled = true // at its end it stops, and nothing around it takes over
    }
    if (scrolled) showDrag(drag)
    if (going) scrollSoon(drag)
    else drag.time = undefined
  }
  function onDragUp(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.pointerId) return
    const { id: from, moved, add } = drag
    // The destination is where the pointer is released, judged against the cards as drawn now.
    const target = moved ? targetAt(pointOf(e), from) : undefined
    endDrag()
    if (!moved) {
      handlers.select(from, add)
      // A click on a plot's body puts keyboard focus on its handle, as a press on the handle does, so Enter, Delete and
      // Alt+Arrow act on the plot just clicked. The redraw the selection made has replaced the handles.
      cards.get(from)?.querySelector<HTMLElement>('.jsp-handle')?.focus({ preventScroll: true })
      return
    }
    swallowClick()
    if (target === undefined) return
    const hole = holeOf(target)
    if (hole) handlers.place(from, hole.into, hole.at)
    else handlers.swap(from, target)
  }
  // The click a finished drag's release produces is not a click on what lies under it; a later click is.
  let swallowing = false
  const swallowClick = () => { swallowing = true; setTimeout(() => { swallowing = false }, 0) }
  const onClickCapture = (e: MouseEvent) => { if (swallowing) { swallowing = false; e.preventDefault(); e.stopPropagation() } }
  window.addEventListener('click', onClickCapture, true)

  // Escape anywhere on the page clears the selection, after everything else has had its turn: a drag takes it first and
  // stops it, text placement and any other handler that marks it handled keep it, and so does a field. An Escape that
  // deselected is marked handled, yet still reaches every other editor on the page.
  const onDeselectKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || typing(e.target) || (e.defaultPrevented && !deselecting.has(e))) return
    if (handlers.deselect()) { e.preventDefault(); deselecting.add(e) }
  }
  window.addEventListener('keydown', onDeselectKey)

  // Arrange owns presses on plot bodies. Decorations, controls and native-interaction plots keep their gestures.
  const onBodyDown = (e: PointerEvent) => {
    if (!arranging || textMode || drag || e.button !== 0 || !e.isPrimary) return
    const target = e.target instanceof Element ? e.target : null
    if (target === null || target.closest(NOT_BODY) || !(target.closest(BODY) || target.matches(UNPAINTED))) return
    const p = local(e)
    const id = [...bodies].find(([, b]) => contains(b, p.x, p.y))?.[0]
    if (id === undefined) return
    beginDrag(id, e, boxes.get(id) ?? bodies.get(id)!)
  }
  host?.addEventListener('pointerdown', onBodyDown, true)
  // While moving a card, don't let the same press or a second finger start Plotly's own drag.
  // Its page cover can outlive a touch cancellation on hybrid screens. Keep native scrolling in the gaps.
  const onBodyPress = (e: MouseEvent | TouchEvent) => {
    if (!drag || !plot?.contains(e.target as Node)) return
    if (e.type === 'touchstart') e.preventDefault()
    e.stopPropagation()
  }
  host?.addEventListener('mousedown', onBodyPress, true)
  host?.addEventListener('touchstart', onBodyPress, true)
  const setArrange = (on: boolean) => {
    const was = arranging
    arranging = on
    host?.classList.toggle('jsp-arrange', on)
    if (was && !on) endDrag() // only a switch to Explore ends a drag; a refresh in Explore leaves a grip drag to update()
  }

  const nearest = (id: string, [dx, dy]: [number, number]) => {
    const from = boxes.get(id)
    if (!from) return undefined
    const c = centre(from)
    let best: string | undefined, bestScore = Infinity
    for (const [other, b] of boxes) {
      if (other === id || (holeOf(other) !== undefined && !panels.has(id))) continue
      const o = centre(b), along = (o.x - c.x) * dx + (o.y - c.y) * dy, across = Math.abs((o.x - c.x) * dy - (o.y - c.y) * dx)
      if (along <= 1) continue
      const score = Math.hypot(along, across) + (across > along ? 10_000 : 0) // prefer cards within 45° of the direction
      if (score < bestScore) { best = other; bestScore = score }
    }
    return best
  }

  const makeHandle = (id: string, label: string, box: Box) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'jsp-handle'
    button.textContent = '⠿'
    button.setAttribute('aria-label', label)
    button.title = label // the same help on hover (Task 6)
    button.addEventListener('pointerdown', e => {
      // A drag under way stays with its pointer: a second finger on a grip neither ends nor takes it over. A mouse
      // press always comes from the same pointer, so it can still restart a drag whose release was missed.
      if (e.button !== 0 || (drag !== undefined && drag.pointerId !== e.pointerId)) return
      e.preventDefault()
      button.focus({ preventScroll: true })
      button.setPointerCapture(e.pointerId)
      beginDrag(id, e, box)
    })
    button.addEventListener('lostpointercapture', e => { if (drag?.pointerId === e.pointerId && drag.id === id) endDrag() })
    button.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handlers.select(id, true); return }
      // Delete or Backspace on a panel's focused grip removes it (Task 11); text inputs keep those keys.
      if ((e.key === 'Delete' || e.key === 'Backspace') && panels.has(id)) { e.preventDefault(); remove(id); return }
      const direction = e.altKey ? ARROWS[e.key] : undefined
      if (!direction) return
      e.preventDefault()
      handlers.move(id, () => nearest(id, direction))
    })
    return button
  }

  /** The × that removes a panel from the layout, keeping its slot (Task 11). Named before any retagging. */
  const makeRemove = (id: string, name: string) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'jsp-remove'
    button.textContent = '×'
    const label = `Remove ${name.charAt(0).toLowerCase()}${name.slice(1)} from the layout`
    button.setAttribute('aria-label', label)
    button.title = label
    button.addEventListener('pointerdown', e => e.stopPropagation()) // a press here is the button's, never a drag
    button.addEventListener('click', () => remove(id))
    return button
  }

  const makeAdd = (into: string, at: number) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'jsp-add'
    button.textContent = 'Add a plot here'
    button.dataset.into = into
    button.dataset.at = String(at)
    button.addEventListener('click', () => handlers.add(into, at))
    return button
  }

  // Add-text mode: the overlay takes the next click anywhere over the plot; Esc leaves the mode.
  let textMode = false
  const setTextMode = (on: boolean) => {
    if (on === textMode) return
    textMode = on
    root.classList.toggle('jsp-text-mode', on)
    root.style.pointerEvents = on ? 'auto' : 'none'
    if (on) window.addEventListener('keydown', onTextEscape, true)
    else window.removeEventListener('keydown', onTextEscape, true)
  }
  const onTextEscape = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); setTextMode(false) } }
  // Capture phase, so a pointer click on a handle or an add button places text instead of selecting, dragging or
  // adding. A keyboard activation (a click with no pointer, `detail === 0`) has no point to place text at: the
  // control acts and the mode ends.
  const onTextPointerDown = (e: PointerEvent) => {
    if (!textMode) return
    e.preventDefault()
    e.stopPropagation()
  }
  const onTextClick = (e: MouseEvent) => {
    if (!textMode) return
    if (e.detail === 0) { setTextMode(false); return }
    e.preventDefault()
    e.stopPropagation()
    const p = local(e)
    setTextMode(false)
    handlers.text(p.x, p.y)
  }
  root.addEventListener('pointerdown', onTextPointerDown, true)
  root.addEventListener('click', onTextClick, true)

  // Reveal a card's handle while the pointer is over the card (cards themselves ignore the pointer).
  const onHover = (e: MouseEvent) => {
    const p = local(e), over = cardAt(p.x, p.y)
    for (const [id, card] of cards) card.classList.toggle('jsp-hover', id === over)
  }
  const onLeave = () => { for (const card of cards.values()) card.classList.remove('jsp-hover') }
  host?.addEventListener('mousemove', onHover)
  host?.addEventListener('mouseleave', onLeave)

  return {
    update(view) {
      const focused = layer.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null
      const focusKey = focused?.closest<HTMLElement>('.jsp-card')?.dataset.slotId ?? (focused?.dataset.into !== undefined ? `${focused.dataset.into}@${focused.dataset.at}` : undefined)
      // A redraw moves the cards under a drag already under way: end it, and say so.
      const cut = drag?.moved === true
      endDrag()
      if (cut) handlers.interrupted()
      // A moved guide can sit on a different panel after a layout change. Move only the controls,
      // keeping the legend or colour bar and the saved figure exactly where the user placed them.
      const origin = root.getBoundingClientRect()
      const guides = Array.from(plot?.querySelectorAll('.infolayer > g[class^="legend"] > rect.bg, .infolayer .colorbar .cbbg') ?? [],
        el => el.getBoundingClientRect()).filter(r => r.width && r.height)
      layer.replaceChildren()
      boxes = new Map()
      cards = new Map()
      const { l, t, w, h } = view.area
      const boxOf = (r: Rect): Box => ({ left: l + r.x0 * w, top: t + (1 - r.y1) * h, width: (r.x1 - r.x0) * w, height: (r.y1 - r.y0) * h })
      bodies = new Map(Object.entries(view.bodies ?? {}).map(([id, r]) => [id, boxOf(r)]))
      panels = new Set(view.slots.filter(s => s.kind === 'panel' && s.id !== null).map(s => s.id as string))
      const place = (card: HTMLElement, box: Box) => {
        Object.assign(card.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` })
        layer.append(card)
      }
      let refocus: HTMLElement | undefined
      for (const slot of view.slots) {
        const box = boxOf(slot.rect)
        const card = document.createElement('div')
        card.className = 'jsp-card'
        if (slot.kind !== 'vacancy' && slot.id !== null) {
          card.dataset.slotId = slot.id
          boxes.set(slot.id, box)
          cards.set(slot.id, card)
          const label = view.labels[slot.id] ?? (slot.kind === 'spacer' ? `Blank ${slot.id}: ${MOVE_HELP}` : `Panel ${slot.id}: ${GRIP_HELP}`)
          const handle = makeHandle(slot.id, label, box)
          const plot = view.plots?.[slot.id]
          const area = plot === undefined ? box : boxOf(plot)
          const position = controlCorner(area, origin, guides, slot.kind === 'panel' ? 48 : 24)
          const right = box.left + box.width - position.right
          const top = position.top - box.top
          Object.assign(handle.style, { right: `${right}px`, top: `${top}px` })
          card.append(handle)
          if (slot.kind === 'panel') {
            // The × sits just left of the grip, inside the plotting area's corner (Task 11).
            const remove = makeRemove(slot.id, view.names?.[slot.id] ?? `Panel ${slot.id}`)
            Object.assign(remove.style, { right: `${right + 28}px`, top: `${top}px` })
            card.append(remove)
          }
          if (slot.id === focusKey) refocus = handle
          const at = view.selection.indexOf(slot.id)
          if (at >= 0) card.classList.add('jsp-selected')
          if (at === 0) card.classList.add('jsp-reference')
        }
        if (slot.addTarget) {
          const add = makeAdd(slot.addTarget.into, slot.addTarget.at)
          card.dataset.into = slot.addTarget.into
          card.dataset.at = String(slot.addTarget.at)
          card.append(add)
          if (`${slot.addTarget.into}@${slot.addTarget.at}` === focusKey) refocus = add
          // An empty cell with no node of its own takes a dropped panel, under a key no node id can have (Task 11).
          if (slot.kind === 'vacancy' || slot.id === null) {
            const key = holeKey(slot.addTarget.into, slot.addTarget.at)
            boxes.set(key, box)
            cards.set(key, card)
          }
        }
        place(card, box)
      }
      // After a removal, focus goes to the blank the removed panel left.
      if (refocusTo !== undefined) {
        const target = cards.get(refocusTo)?.querySelector<HTMLElement>('.jsp-handle, .jsp-add')
        if (target) refocus = target
        refocusTo = undefined
      }
      if (view.emptyRoot !== undefined && view.slots.length === 0) {
        const card = document.createElement('div')
        card.className = 'jsp-card'
        const add = makeAdd(view.emptyRoot, 0)
        card.append(add)
        place(card, boxOf({ x0: 0, y0: 0, x1: 1, y1: 1 }))
        if (`${view.emptyRoot}@0` === focusKey) refocus = add
      }
      refocus?.focus({ preventScroll: true })
    },
    setTextMode,
    setArrange,
    destroy() {
      endDrag()
      setTextMode(false)
      host?.classList.remove('jsp-arrange')
      host?.removeEventListener('pointerdown', onBodyDown, true)
      host?.removeEventListener('mousedown', onBodyPress, true)
      host?.removeEventListener('touchstart', onBodyPress, true)
      window.removeEventListener('click', onClickCapture, true)
      window.removeEventListener('keydown', onDeselectKey)
      root.removeEventListener('pointerdown', onTextPointerDown, true)
      root.removeEventListener('click', onTextClick, true)
      host?.removeEventListener('mousemove', onHover)
      host?.removeEventListener('mouseleave', onLeave)
      style.remove()
      layer.remove()
    },
  }
}
