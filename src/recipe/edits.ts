import { RecipeError } from './errors'
import { allocateId, isAxisId } from './ids'
import { checkAnnotationPatch, checkAxisFacts, checkGuidePosition, checkNote, checkTitlePosition } from './parse'
import { allPanels, findNode, updateOwner, updatePanel } from './tree'
import type { AnnotationPatch, AxisFacts, AxisMember, AxisOverride, GuidePosition, Note, NoteInput, Recipe, TitlePosition } from './types'

type Obj = Record<string, unknown>

/** A copy of `obj` with `key` set to `value`, or removed when `value` is undefined. */
function put<T extends object, K extends keyof T>(obj: T, key: K, value: T[K] | undefined): T {
  const out = { ...obj }
  if (value === undefined) delete out[key]
  else out[key] = value
  return out
}
/** `obj` itself, or undefined when it has no keys, so a reset leaves no empty container behind. */
const orNothing = <T extends object>(obj: T): T | undefined => (Object.keys(obj).length > 0 ? obj : undefined)

function checkAxis(axis: string) {
  if (!isAxisId(axis)) throw new RecipeError('bad-value', `"${String(axis)}" is not a source axis id such as x, y2 (never x1)`)
}

/** Applies `fn` to the override of `axis` on `panel`, removing it (and `axes`) when it ends up empty. */
function updateAxis(r: Recipe, panel: string, axis: string, fn: (o: AxisOverride) => AxisOverride): Recipe {
  checkAxis(axis)
  return updatePanel(r, panel, p => {
    const override = orNothing(fn(p.axes?.[axis] ?? {}))
    return put(p, 'axes', orNothing(put(p.axes ?? {}, axis, override)))
  })
}

/** Sets, hides (`null`) or reverts (`undefined`) a panel's title. */
export function setPanelTitle(r: Recipe, panel: string, text: string | null | undefined): Recipe {
  if (text !== undefined && text !== null && typeof text !== 'string') throw new RecipeError('bad-value', 'a title is a string or null')
  return updatePanel(r, panel, p => put(p, 'title', text))
}

/**
 * Stores where a panel's title was dragged: `at` is its left-bottom anchor relative to the panel's plotting rectangle
 * (see `TitlePosition`). `undefined` returns the title to its corner. Hiding or restoring the title text keeps it.
 */
export function setPanelTitlePosition(r: Recipe, panel: string, at: TitlePosition | undefined): Recipe {
  if (at !== undefined) checkTitlePosition(at, 'titlePosition')
  return updatePanel(r, panel, p => put(p, 'titlePosition', at === undefined ? undefined : { x: at.x, y: at.y }))
}

/** Sets, hides (`null`) or reverts (`undefined`) one source axis's title. */
export function setAxisTitle(r: Recipe, panel: string, axis: string, text: string | null | undefined): Recipe {
  if (text !== undefined && text !== null && typeof text !== 'string') throw new RecipeError('bad-value', 'an axis title is a string or null')
  return updateAxis(r, panel, axis, o => put(o, 'title', text))
}

/** Adds a note to a panel (panel-local coordinates) or, with `'page'`, to the page (paper coordinates). */
export function addNote(r: Recipe, owner: string, note: NoteInput): { recipe: Recipe; id: string } {
  if (owner !== 'page' && findNode(r, owner)?.node.kind !== 'panel') throw new RecipeError('unknown-id', `no panel "${owner}"`)
  const { id, recipe } = allocateId(r, 'n')
  const created: Note = { ...note, id } // the allocated id always wins over one the caller passes
  checkNote(created, 'note')
  if (owner === 'page') return { recipe: { ...recipe, pageNotes: [...(recipe.pageNotes ?? []), created] }, id }
  return { recipe: updatePanel(recipe, owner, p => ({ ...p, notes: [...(p.notes ?? []), created] })), id }
}

/** Where note `id` lives: the page or a panel. */
function noteOwner(r: Recipe, id: string): string {
  if (r.pageNotes?.some(n => n.id === id)) return 'page'
  const panel = allPanels(r).find(p => p.notes?.some(n => n.id === id))
  if (!panel) throw new RecipeError('unknown-id', `no note "${id}"`)
  return panel.id
}

function editNotes(r: Recipe, id: string, fn: (notes: Note[]) => Note[]): Recipe {
  const owner = noteOwner(r, id)
  const tidy = (notes: Note[]) => (notes.length > 0 ? notes : undefined)
  if (owner === 'page') return put(r, 'pageNotes', tidy(fn(r.pageNotes!)))
  return updatePanel(r, owner, p => put(p, 'notes', tidy(fn(p.notes!))))
}

/** Changes a note; an `undefined` value removes an optional field. */
export function updateNote(r: Recipe, id: string, patch: Partial<NoteInput>): Recipe {
  if ((patch as Obj).id !== undefined) throw new RecipeError('bad-value', 'a note keeps its id')
  return editNotes(r, id, notes => notes.map(n => {
    if (n.id !== id) return n
    let out: Note = n
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined && ['text', 'x', 'y'].includes(key)) continue
      out = put(out, key as keyof Note, value as never)
    }
    checkNote(out, 'note')
    return out
  }))
}

export function removeNote(r: Recipe, id: string): Recipe {
  return editNotes(r, id, notes => notes.filter(n => n.id !== id))
}

/** Merges `patch` into the panel's override for the source annotation `key`; `undefined` reverts it. */
export function setSourceAnnotation(r: Recipe, panel: string, key: string, patch: AnnotationPatch | undefined): Recipe {
  if (typeof key !== 'string' || key === '') throw new RecipeError('bad-value', 'expected an owner key')
  return updatePanel(r, panel, p => {
    let merged: AnnotationPatch | undefined
    if (patch !== undefined) {
      merged = { ...(p.annotations?.[key] ?? {}) }
      for (const [k, v] of Object.entries(patch)) if (v !== undefined) (merged as Obj)[k] = v
      checkAnnotationPatch(merged, 'patch')
    }
    return put(p, 'annotations', orNothing(put(p.annotations ?? {}, key, merged)))
  })
}

/** Edits the figure title, subtitle or caption; `null` removes a part, `undefined` leaves it. */
export function setFigureText(r: Recipe, text: { title?: string | null; subtitle?: string | null; caption?: string | null }): Recipe {
  let annotation = { ...(r.annotation ?? {}) }
  for (const key of ['title', 'subtitle', 'caption'] as const) {
    const value = text[key]
    if (value === undefined) continue
    if (value !== null && typeof value !== 'string') throw new RecipeError('bad-value', `${key} must be a string or null`)
    annotation = put(annotation, key, value ?? undefined)
  }
  return put(r, 'annotation', orNothing(annotation))
}

const isEnd = (v: unknown) => typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v))

/**
 * Fixes a range (with the facts it was set against), forces autorange
 * (`'auto'`), or reverts to the source range (`undefined`).
 */
export function setAxisRange(
  r: Recipe,
  panel: string,
  axis: string,
  range: [number | string, number | string] | 'auto' | undefined,
  facts?: AxisFacts,
): Recipe {
  checkAxis(axis)
  if (range !== undefined && range !== 'auto' && !(Array.isArray(range) && range.length === 2 && range.every(isEnd))) {
    throw new RecipeError('bad-value', "a range is 'auto' or a pair of finite numbers or strings")
  }
  return updateAxis(r, panel, axis, o => {
    const out = put(put(o, 'range', Array.isArray(range) ? [range[0], range[1]] as [number | string, number | string] : range), 'rangeFacts', undefined)
    if (!Array.isArray(range) || facts === undefined) return out
    const rangeFacts: AxisFacts = facts.categories === undefined ? { type: facts.type } : { type: facts.type, categories: facts.categories }
    checkAxisFacts(rangeFacts, 'facts')
    return { ...out, rangeFacts }
  })
}

/** Sets one range on several members, each with its own facts. */
export function copyRange(
  r: Recipe,
  { to, range }: { to: Array<AxisMember & { facts?: AxisFacts }>; range: [number | string, number | string] },
): Recipe {
  return to.reduce((out, member) => setAxisRange(out, member.panel, member.axis, range, member.facts), r)
}

function checkVisible(visible: unknown) {
  if (visible !== undefined && visible !== true && visible !== 'legendonly') throw new RecipeError('bad-value', "visible is true or 'legendonly'")
}

/** Records a legend click on a trace; `undefined` reverts to the source. */
export function setTraceVisibility(r: Recipe, panel: string, key: string, visible: true | 'legendonly' | undefined): Recipe {
  checkVisible(visible)
  return updatePanel(r, panel, p => put(p, 'traces', orNothing(put(p.traces ?? {}, key, visible === undefined ? undefined : { visible }))))
}

/** Records a legend click on a shape; `undefined` reverts to the source. */
export function setShapeVisibility(r: Recipe, panel: string, key: string, visible: true | 'legendonly' | undefined): Recipe {
  checkVisible(visible)
  return updatePanel(r, panel, p => put(p, 'shapes', orNothing(put(p.shapes ?? {}, key, visible === undefined ? undefined : { visible }))))
}

/** Shows or hides a pie label figure-wide; `undefined` reverts. */
export function setSliceVisibility(r: Recipe, label: string, visible: boolean | undefined): Recipe {
  if (visible !== undefined && typeof visible !== 'boolean') throw new RecipeError('bad-value', 'slice visibility is true or false')
  return put(r, 'sliceVisibility', orNothing(put(r.sliceVisibility ?? {}, label, visible)))
}

/** A stored position's own copy, checked, keeping only its four fields. */
function guidePosition(at: GuidePosition): GuidePosition {
  checkGuidePosition(at, 'position')
  return { x: at.x, y: at.y, xanchor: at.xanchor, yanchor: at.yanchor }
}

/**
 * Stores where a legend was dragged (guides plan, M3): a panel's own legend, or, for a composition, the legend of
 * the collect scope it starts. `undefined` returns it to its automatic place.
 */
export function setLegendPosition(r: Recipe, owner: string, at: GuidePosition | undefined): Recipe {
  const position = at === undefined ? undefined : guidePosition(at)
  return updateOwner(r, owner, n => put(n, 'legend', position))
}

/** Stores where a panel's colour bar was dragged, keyed by its trace's owner key; `undefined` returns it to its strip. */
export function setColourBarPosition(r: Recipe, panel: string, key: string, at: GuidePosition | undefined): Recipe {
  if (typeof key !== 'string' || key === '') throw new RecipeError('bad-value', 'expected an owner key')
  const position = at === undefined ? undefined : guidePosition(at)
  return updatePanel(r, panel, p => put(p, 'colorbars', orNothing(put(p.colorbars ?? {}, key, position))))
}

/** Fixes the exported pixel size; `null` clears a dimension, `undefined` leaves it. */
export function setFigureSize(r: Recipe, size: { width?: number | null; height?: number | null }): Recipe {
  let options = { ...(r.options ?? {}) }
  for (const key of ['width', 'height'] as const) {
    const value = size[key]
    if (value === undefined) continue
    if (value !== null && (typeof value !== 'number' || !Number.isFinite(value) || value <= 0)) throw new RecipeError('bad-value', `${key} must be a positive number`)
    options = put(options, key, value ?? undefined)
  }
  return put(r, 'options', orNothing(options))
}
