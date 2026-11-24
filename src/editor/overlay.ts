import type { Rect, SlotMeta } from '../types'

export interface OverlayView {
  /** Plotly's plotting area in pixels. */
  area: { l: number; t: number; w: number; h: number }
  slots: SlotMeta[]
  /** Accessible names for panel handles, by panel id. */
  labels: Record<string, string>
  selection: string[]
  /** The root id when the root has no children: one "Add a plot here" covers the plot. */
  emptyRoot?: string
}

export interface OverlayHandlers {
  swap(a: string, b: string): void
  /** Resolve the neighbour from the latest installed card positions when the edit can run. */
  move(id: string, neighbour: () => string | undefined): void
  select(id: string, add: boolean): void
  add(into: string, at: number): void
  /** Add-text mode: a click at overlay pixel (x, y). */
  text(x: number, y: number): void
}

const DRAG_START_PX = 4
const CSS = `
.jsp-overlay .jsp-card { position: absolute; box-sizing: border-box; pointer-events: none; border-radius: 3px; }
.jsp-overlay .jsp-card.jsp-selected { outline: 2px solid #1a73e8; outline-offset: 1px; }
.jsp-overlay .jsp-card.jsp-drop-target { outline: 2px dashed #1a73e8; background: rgba(26, 115, 232, 0.08); }
.jsp-overlay .jsp-card.jsp-reference::before { content: 'Reference'; position: absolute; left: 0; top: -18px; font: 11px/14px system-ui, sans-serif; color: #1a73e8; }
.jsp-overlay .jsp-handle { position: absolute; right: 0; top: -24px; width: 24px; height: 20px; padding: 0; border: 1px solid #c4c4c4; border-radius: 4px;
  background: #fff; color: #555; font: 13px/18px system-ui, sans-serif; cursor: grab; pointer-events: auto; opacity: 0; transition: opacity 0.12s; touch-action: none; }
.jsp-overlay .jsp-card.jsp-hover .jsp-handle, .jsp-overlay .jsp-card.jsp-selected .jsp-handle,
.jsp-overlay .jsp-handle:hover, .jsp-overlay .jsp-handle:focus-visible { opacity: 1; }
.jsp-overlay .jsp-add { position: absolute; inset: 6px; pointer-events: auto; border: 2px dashed #b0b0b0; border-radius: 6px; background: rgba(255, 255, 255, 0.7);
  color: #555; font: 14px system-ui, sans-serif; cursor: pointer; }
.jsp-overlay .jsp-add:hover, .jsp-overlay .jsp-add:focus-visible { border-color: #1a73e8; color: #1a73e8; }
.jsp-overlay.jsp-text-mode { cursor: crosshair; }
.jsp-overlay .jsp-preview { position: absolute; pointer-events: none; border: 2px solid #1a73e8; border-radius: 4px; background: rgba(26, 115, 232, 0.15); }
`

type Box = { left: number; top: number; width: number; height: number }
const contains = (b: Box, x: number, y: number) => x >= b.left && x <= b.left + b.width && y >= b.top && y <= b.top + b.height
const centre = (b: Box) => ({ x: b.left + b.width / 2, y: b.top + b.height / 2 })
const ARROWS: Record<string, [number, number]> = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }

/**
 * Card boxes over the plot: one per placed panel or spacer, plus add-only
 * blanks. Only handles and add buttons take pointer events, so the plot
 * underneath keeps its zoom, pan and hover. Nothing calls Plotly while a
 * card is dragged; a drop asks the editor for one swap.
 */
export function createOverlay(root: HTMLElement, handlers: OverlayHandlers): { update(view: OverlayView): void; setTextMode(on: boolean): void; destroy(): void } {
  const style = document.createElement('style')
  style.textContent = CSS
  root.append(style)
  const layer = document.createElement('div')
  root.append(layer)
  let boxes = new Map<string, Box>() // swappable cards (panels and spacers) by id
  let cards = new Map<string, HTMLElement>()
  let drag: { id: string; pointerId: number; x: number; y: number; add: boolean; moved: boolean; target?: string; preview?: HTMLElement; box: Box } | undefined

  const local = (e: { clientX: number; clientY: number }) => {
    const r = root.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  const cardAt = (x: number, y: number, except?: string) => [...boxes].find(([id, b]) => id !== except && contains(b, x, y))?.[0]

  const endDrag = () => {
    if (!drag) return
    drag.preview?.remove()
    if (drag.target) cards.get(drag.target)?.classList.remove('jsp-drop-target')
    window.removeEventListener('keydown', onEscape, true)
    drag = undefined
  }
  const onEscape = (e: KeyboardEvent) => { if (e.key === 'Escape' && drag) { e.preventDefault(); e.stopPropagation(); endDrag() } }

  const nearest = (id: string, [dx, dy]: [number, number]) => {
    const from = boxes.get(id)
    if (!from) return undefined
    const c = centre(from)
    let best: string | undefined, bestScore = Infinity
    for (const [other, b] of boxes) {
      if (other === id) continue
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
    button.addEventListener('pointerdown', e => {
      if (e.button !== 0) return
      e.preventDefault()
      button.focus({ preventScroll: true })
      button.setPointerCapture(e.pointerId)
      drag = { id, pointerId: e.pointerId, x: e.clientX, y: e.clientY, add: e.shiftKey || e.ctrlKey || e.metaKey, moved: false, box }
      window.addEventListener('keydown', onEscape, true)
    })
    button.addEventListener('pointermove', e => {
      if (!drag || e.pointerId !== drag.pointerId) return
      if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < DRAG_START_PX) return
      drag.moved = true
      const p = local(e)
      if (!drag.preview) {
        drag.preview = document.createElement('div')
        drag.preview.className = 'jsp-preview'
        drag.preview.style.width = `${Math.min(drag.box.width, 220)}px`
        drag.preview.style.height = `${Math.min(drag.box.height, 160)}px`
        layer.append(drag.preview)
      }
      drag.preview.style.left = `${p.x + 8}px`
      drag.preview.style.top = `${p.y + 8}px`
      const target = cardAt(p.x, p.y, drag.id)
      if (target !== drag.target) {
        if (drag.target) cards.get(drag.target)?.classList.remove('jsp-drop-target')
        if (target) cards.get(target)?.classList.add('jsp-drop-target')
        drag.target = target
      }
    })
    button.addEventListener('pointerup', e => {
      if (!drag || e.pointerId !== drag.pointerId) return
      const { id: from, moved, target, add } = drag
      endDrag()
      if (!moved) handlers.select(from, add)
      else if (target !== undefined) handlers.swap(from, target)
    })
    button.addEventListener('pointercancel', endDrag)
    button.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handlers.select(id, true); return }
      const direction = e.altKey ? ARROWS[e.key] : undefined
      if (!direction) return
      e.preventDefault()
      handlers.move(id, () => nearest(id, direction))
    })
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
  const host = root.parentElement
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
      endDrag()
      layer.replaceChildren()
      boxes = new Map()
      cards = new Map()
      const { l, t, w, h } = view.area
      const boxOf = (r: Rect): Box => ({ left: l + r.x0 * w, top: t + (1 - r.y1) * h, width: (r.x1 - r.x0) * w, height: (r.y1 - r.y0) * h })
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
          const label = view.labels[slot.id] ?? (slot.kind === 'spacer' ? `Blank ${slot.id}: move` : `Panel ${slot.id}: select or move`)
          const handle = makeHandle(slot.id, label, box)
          card.append(handle)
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
        }
        place(card, box)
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
    destroy() {
      endDrag()
      setTextMode(false)
      root.removeEventListener('pointerdown', onTextPointerDown, true)
      root.removeEventListener('click', onTextClick, true)
      host?.removeEventListener('mousemove', onHover)
      host?.removeEventListener('mouseleave', onLeave)
      style.remove()
      layer.remove()
    },
  }
}
