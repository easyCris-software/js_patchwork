/** What a person sees at a point of the window, and what scrolls it: for drops on visible plots and edge scrolling. */

export interface Point { x: number; y: number }
export type Axis = 'x' | 'y'
interface Area { left: number; top: number; right: number; bottom: number }

const isShadow = (root: Node): root is ShadowRoot => root.nodeType === Node.DOCUMENT_FRAGMENT_NODE && 'host' in root
/** The element that shows `el`: its slot, its parent, or the host of its shadow tree. */
const shownIn = (el: Element): Element | null => {
  const root = el.getRootNode()
  return el.assignedSlot ?? el.parentElement ?? (isShadow(root) ? root.host : null)
}

/**
 * The topmost element at client point `at`, clipping included: in the tree that
 * holds `el` or one it is slotted into, or what an outer page shows there instead of its shadow host. Null outside the
 * window and for a detached `el`.
 */
export function hitAt(el: Element, at: Point): Element | null {
  const root = el.getRootNode(), shadow = isShadow(root)
  if (!shadow && root.nodeType !== Node.DOCUMENT_NODE) return null
  if (shadow) {
    const outer = hitAt(root.host, at)
    if (outer !== root.host) return outer
  }
  const topOf = (tree: Document | ShadowRoot) => tree.elementFromPoint(at.x, at.y)
  let hit = topOf(root as Document | ShadowRoot)
  // A component that shows `el` in a slot answers for everything in its own tree, which knows the part that is on top.
  while (hit?.shadowRoot && scrollScopes(el).includes(hit.shadowRoot)) {
    const inner = topOf(hit.shadowRoot)
    if (inner === null || inner === hit) break
    hit = inner
  }
  return hit
}

/** Whether `hit` lies between `el` and `scroller`, or is the scroller: its own background and padding around `el`. */
export function isAround(el: Element, hit: Element, scroller: Element): boolean {
  for (let at: Element | null = el; at !== null; at = shownIn(at)) {
    if (at === hit) return true
    if (at === scroller) return false
  }
  return false
}

/** Where a scroll around `el` can be heard: the window, and each shadow tree it is shown in, which keep theirs. */
export function scrollScopes(el: Element): EventTarget[] {
  const scopes = new Set<EventTarget>([window])
  for (let at: Element | null = el; at !== null; at = shownIn(at)) {
    const root = at.getRootNode()
    if (isShadow(root)) scopes.add(root)
  }
  return [...scopes]
}

/**
 * What a person scrolls to move `el` along `axis`: the nearest scroll container around it with something to scroll, or
 * the page when none is nearer. Nothing beyond that is ever scrolled for it.
 */
export function scrollerOf(el: Element, axis: Axis): Element | undefined {
  const doc = el.ownerDocument, page = doc.scrollingElement, html = doc.documentElement
  const overflow = (of: Element) => getComputedStyle(of)[axis === 'x' ? 'overflowX' : 'overflowY']
  const longer = (of: Element) => (axis === 'x' ? of.scrollWidth > of.clientWidth : of.scrollHeight > of.clientHeight)
  // The window takes the root's overflow, or the body's when the root has none of its own.
  const viewport = overflow(html) === 'visible' && doc.body !== null ? doc.body : html
  for (let at: Element | null = el; at !== null && at !== html; at = shownIn(at)) {
    if (at !== viewport && /auto|scroll/.test(overflow(at)) && longer(at)) return at
    if (getComputedStyle(at).position === 'fixed') return undefined
  }
  return page !== null && !/hidden|clip/.test(overflow(viewport)) && longer(page) ? page : undefined
}

/** The part of a scroll container's client area that nothing around it clips, in client pixels. */
export function visibleArea(scroller: Element): Area {
  const doc = scroller.ownerDocument, page = doc.scrollingElement ?? doc.documentElement
  const area = { left: 0, top: 0, right: page.clientWidth, bottom: page.clientHeight }
  if (scroller === page) return area
  // The body can be a real scroll box when the root has its own overflow setting.
  const viewport = getComputedStyle(doc.documentElement).overflow === 'visible' ? doc.body : doc.documentElement
  for (let at: Element | null = scroller; at !== null && at !== viewport && at !== doc.documentElement; at = shownIn(at)) {
    const style = getComputedStyle(at), box = at.getBoundingClientRect()
    const left = box.left + at.clientLeft, top = box.top + at.clientTop
    if (style.overflowX !== 'visible') { area.left = Math.max(area.left, left); area.right = Math.min(area.right, left + at.clientWidth) }
    if (style.overflowY !== 'visible') { area.top = Math.max(area.top, top); area.bottom = Math.min(area.bottom, top + at.clientHeight) }
    if (style.position === 'fixed') break
  }
  return area
}
