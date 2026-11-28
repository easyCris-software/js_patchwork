// The demo's Layout control (layout picker §6): shapes for the group the editor's `arrange` acts on, then where a short
// last row sits, then the proportions. Every pick is one `arrange` call and one undo step; the status line reports it.

const SIDES = { left: 'Featured left', right: 'Featured right', top: 'Featured top', bottom: 'Featured bottom' }
const ROWS = [['left', 'Left'], ['center', 'Centre'], ['right', 'Right'], ['full', 'Full']]
const RATIOS = [['equal', 'Equal'], ['2:1', '2:1'], ['1:2', '1:2']]

const familyLabel = f => (f.kind === 'featured' ? SIDES[f.side] : f.columns === 1 ? '1 column' : `${f.columns} columns`)
const familyKey = f => (f.kind === 'featured' ? `featured-${f.side}` : `grid-${f.columns}`)
const sameFamily = (a, b) => a !== undefined && b !== undefined && familyKey(a) === familyKey(b)
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

/** What the current choice is called on screen: "2 columns, last row centre, 2:1". */
function describe(choice) {
  const row = choice.kind === 'grid' && choice.lastRow !== 'left' ? `, last row ${ROWS.find(([v]) => v === choice.lastRow)[1].toLowerCase()}` : ''
  return `${familyLabel(choice)}${row}${choice.proportion !== 'equal' ? `, ${choice.proportion}` : ''}`
}

/** An element with properties and children. `aria*` keys map to single-word ARIA attributes (`ariaPressed` → `aria-pressed`). */
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(props)) {
    if (key === 'dataset') Object.assign(node.dataset, value)
    else if (key.startsWith('aria') || key === 'role') node.setAttribute(key === 'role' ? 'role' : `aria-${key.slice(4).toLowerCase()}`, value)
    else node[key] = value
  }
  node.append(...children)
  return node
}

/** A small picture of a design at its weights: occupied areas shaded, fillable blanks outlined, `#` left plain. */
function thumbnail(design, cells, widths, heights) {
  const rows = design.split('\n'), grid = el('div', { className: 'layout-thumb', ariaHidden: 'true', dataset: { design } })
  const tracks = (weights, count) => (weights ? weights.map(w => `${w}fr`).join(' ') : `repeat(${count}, 1fr)`)
  grid.style.gridTemplateColumns = tracks(widths, rows[0].length)
  grid.style.gridTemplateRows = tracks(heights, rows.length)
  const seen = new Map()
  rows.forEach((row, r) => [...row].forEach((ch, c) => {
    if (ch === '#') return
    const box = seen.get(ch) ?? { t: r, b: r, l: c, r: c }
    seen.set(ch, { t: Math.min(box.t, r), b: Math.max(box.b, r), l: Math.min(box.l, c), r: Math.max(box.r, c) })
  }))
  for (const [ch, box] of seen) {
    const area = el('div', { className: ch.charCodeAt(0) - 65 < cells ? 'cell' : 'blank' })
    area.style.gridRow = `${box.t + 1} / ${box.b + 2}`
    area.style.gridColumn = `${box.l + 1} / ${box.r + 2}`
    grid.append(area)
  }
  return grid
}

/**
 * Mounts the Layout button after the toolbar's current buttons, with its panel. `editor` returns the open editor (it
 * changes on Reopen: call `refresh()` afterwards). Returns `{ refresh }`.
 */
export function mountLayoutPanel({ api, editor, toolbar, show, report }) {
  const button = el('button', { type: 'button', textContent: 'Layout', ariaExpanded: 'false', ariaControls: 'layout-panel' })
  toolbar.append(button)
  const panel = el('section', { id: 'layout-panel', hidden: true, ariaLabelledby: 'layout-heading' })
  button.after(panel)

  // Listeners on the open editor only, rebound when Reopen opens another; the shape last picked, as `{ group, choice }`,
  // for that group only, while it still applies there (a nested group never inherits it: maintainer review).
  let bound, offs = [], prefer
  const bind = () => {
    const ed = editor()
    if (ed === bound) return
    for (const off of offs) off()
    bound = ed
    prefer = undefined
    offs = ['change', 'selection', 'render'].map(event => ed.on(event, () => { if (!panel.hidden) render() }))
  }
  const open = () => { bind(); panel.hidden = false; button.setAttribute('aria-expanded', 'true'); render(true) }
  const close = () => { panel.hidden = true; button.setAttribute('aria-expanded', 'false'); button.focus() }
  button.addEventListener('click', () => (panel.hidden ? open() : close()))
  // Escape closes the panel from inside it, or from the Layout button that opened it.
  for (const target of [panel, button]) target.addEventListener('keydown', event => { if (event.key === 'Escape' && !panel.hidden) { event.preventDefault(); close() } })

  // What the panel was last drawn from. A redraw of the same recipe (a margin or legend correction) keeps the controls,
  // so a click never lands on a button being replaced.
  let shown
  const render = (force = false) => {
    bind()
    const ed = editor()
    const state = { ed, recipe: ed.recipe, selection: ed.selection.join(' '), prefer: JSON.stringify(prefer) }
    if (!force && shown && Object.keys(state).every(k => state[k] === shown[k])) return
    shown = state
    const focused = panel.contains(document.activeElement) ? document.activeElement.dataset.key : undefined
    let target = ed.layoutTarget()
    // The chosen shape stays while its family still describes its own group, at whatever ratio it now has (spec §2).
    if (prefer !== undefined && prefer.group === target.group) {
      const kept = ed.layoutTarget(prefer.choice)
      if (sameFamily(kept.current, prefer.choice)) { target = kept; prefer = { group: target.group, choice: kept.current } }
      else prefer = undefined
    }
    const n = target.cells, current = target.current
    const name = group => (group === ed.recipe.root.id ? 'the whole figure' : `group ${group}`)
    // What every control below was drawn for: a click checks it is still so before applying anything.
    const drawn = { group: target.group, cells: n, recipe: ed.recipe }
    const tryFor = choice => { try { return api.layoutFor(choice, n).choice } catch (error) { return error } }
    const apply = choice => {
      const now = editor().layoutTarget()
      if (now.group !== drawn.group || now.cells !== drawn.cells || editor().recipe !== drawn.recipe) {
        render(true)
        show(`The ${now.group !== drawn.group ? 'selection' : 'figure'} changed; pick again for ${name(now.group)}.`)
        return
      }
      const result = editor().arrange(choice)
      report(result)
      if (result.ok) prefer = { group: drawn.group, choice: api.layoutFor(choice, n).choice }
      render()
    }

    panel.replaceChildren(
      el('h2', { id: 'layout-heading', tabIndex: -1, dataset: { key: 'heading' } }, `Layout of ${name(target.group)}`),
      el('p', { className: 'layout-current' }, current ? `Current: ${describe(current)}` : 'Custom layout'),
    )
    if (target.blanks > 0) panel.append(el('p', {}, `This group has ${plural(target.blanks, 'empty slot')}.`))
    // Focus returns to the control it was on, or to the heading when a redraw removed that control.
    const restoreFocus = () => {
      if (!focused) return
      panel.querySelector(`[data-key="${CSS.escape(focused)}"]`)?.focus()
      // A control that is gone or now disabled cannot hold focus: the heading keeps it in the panel.
      if (!panel.contains(document.activeElement)) panel.querySelector('#layout-heading').focus()
    }
    if (n === 0 || n > 26) {
      panel.append(el('p', { className: 'layout-reason' }, n === 0 ? 'There are no plots to lay out here.' : `This group has ${n} plots; a layout holds at most 26.`))
      restoreFocus()
      return
    }

    // Shapes: the active one keeps its alignment and ratio; another starts Left and Equal, or Right where Left needs more
    // than 26 slots. Each previews exactly what it applies.
    const shapes = el('div', { className: 'layout-shapes', role: 'group', ariaLabel: 'Shapes' })
    for (const family of api.layoutChoices(n)) {
      const active = sameFamily(family, current)
      const left = family.kind === 'grid' ? tryFor({ ...family, lastRow: 'left', proportion: 'equal' }) : tryFor({ ...family, proportion: 'equal' })
      const start = left instanceof Error && family.kind === 'grid' ? tryFor({ ...family, lastRow: 'right', proportion: 'equal' }) : left
      const choice = active ? current : start
      const key = `shape:${familyKey(family)}`, noteId = `layout-note-${familyKey(family)}`
      const shape = el('button', { type: 'button', dataset: { key }, ariaPressed: String(active), ariaDescribedby: noteId })
      const item = el('div', { className: 'layout-shape' }, shape)
      if (choice instanceof Error) {
        shape.disabled = true
        shape.append(el('span', {}, familyLabel(family)))
        item.append(el('p', { className: 'layout-reason', id: noteId }, choice.message))
      } else {
        const preset = api.layoutFor(choice, n), blanks = preset.slots - n
        shape.append(thumbnail(preset.design, n, preset.widths, preset.heights), el('span', {}, familyLabel(family)))
        item.append(el('p', { className: 'layout-note', id: noteId }, `${plural(blanks, 'empty slot')} after this; ${target.blanks} now.`))
        shape.addEventListener('click', () => apply(choice))
      }
      shapes.append(item)
    }
    panel.append(shapes)

    const options = (label, entries, key, want, isPressed) => {
      const group = el('div', { role: 'group', ariaLabel: label }, el('p', { className: 'layout-label' }, label))
      for (const [value, text] of entries) {
        const choice = want(value), valid = tryFor(choice)
        const option = el('button', { type: 'button', textContent: text, dataset: { key: `${key}:${value}` }, ariaPressed: String(isPressed(value)) })
        if (valid instanceof Error) {
          const reasonId = `layout-reason-${key}-${value.replace(/\W/g, '')}`
          option.disabled = true
          option.setAttribute('aria-describedby', reasonId)
          group.append(option, el('p', { className: 'layout-reason', id: reasonId }, `${text}: ${valid.message}`))
        } else {
          option.addEventListener('click', () => apply(choice))
          group.append(option)
        }
      }
      panel.append(group)
    }
    // The short row's place, only when the active grid leaves one; Centre also returns the ratio to Equal.
    if (current?.kind === 'grid' && n % current.columns !== 0) {
      options('Last row', ROWS, 'row', lastRow => (lastRow === 'center' ? { ...current, lastRow, proportion: 'equal' } : { ...current, lastRow }), v => current.lastRow === v)
    }
    // The ratio, named for the split it changes.
    if (current !== undefined && n > 1) {
      const label = current.kind === 'featured'
        ? (current.side === 'left' || current.side === 'right' ? 'Featured column : other column' : 'Featured row : other row')
        : current.columns > 1 ? 'First column : other columns' : 'First row : other rows'
      options(label, RATIOS, 'ratio', proportion => ({ ...current, proportion }), v => current.proportion === v)
    }
    restoreFocus()
  }

  return { refresh: () => { if (!panel.hidden) render(true) } }
}
