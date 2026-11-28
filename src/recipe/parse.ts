import { COLLECTION_EXPECTED, isAxisCollection } from '../collect/options'
import { parseDesign } from '../design'
import { ComposeError } from '../errors'
import { checkFree, gridHints } from '../placement'
import type { LayoutSpec } from '../types'
import { RecipeError } from './errors'
import { idNumber, isAxisId } from './ids'
import { AXIS_STYLE_KEYS, RECIPE_FORMAT, type Recipe } from './types'

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isPositiveInteger = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0
const TAG_CODES = ['A', 'a', '1', 'I', 'i']
const AXIS_TYPES = ['linear', 'log', 'date', 'category', 'multicategory']
const NODE_PREFIX = { panel: 'p', spacer: 's', composition: 'g' } as const

const fail = (code: 'bad-format' | 'unknown-version' | 'bad-node' | 'bad-value' | 'duplicate-id' | 'unknown-id', path: string, why: string): never => {
  throw new RecipeError(code, why, path)
}
const join = (path: string, key: string | number) => (typeof key === 'number' ? `${path}[${key}]` : path ? `${path}.${key}` : key)

/** Rejects keys outside `allowed`; a key whose value is `undefined` counts as absent. */
function strictKeys(value: Obj, allowed: readonly string[], path: string) {
  for (const key of Object.keys(value)) {
    if (value[key] !== undefined && !allowed.includes(key)) fail('bad-value', join(path, key), `unknown key "${key}"`)
  }
}
function object(value: unknown, path: string, allowed: readonly string[]): Obj {
  if (!isObj(value)) fail('bad-value', path, 'expected an object')
  strictKeys(value as Obj, allowed, path)
  return value as Obj
}
function optional(value: Obj, key: string, path: string, check: (v: unknown, path: string) => void) {
  if (value[key] !== undefined) check(value[key], join(path, key))
}
const string = (v: unknown, path: string) => { if (typeof v !== 'string') fail('bad-value', path, 'expected a string') }
const stringOrNull = (v: unknown, path: string) => { if (v !== null && typeof v !== 'string') fail('bad-value', path, 'expected a string or null') }
const finite = (v: unknown, path: string) => { if (!isFiniteNumber(v)) fail('bad-value', path, 'expected a finite number') }
const nonNegative = (v: unknown, path: string) => { if (!isFiniteNumber(v) || v < 0) fail('bad-value', path, 'expected a finite number ≥ 0') }
const positive = (v: unknown, path: string) => { if (!isFiniteNumber(v) || v <= 0) fail('bad-value', path, 'expected a positive number') }
const boolean = (v: unknown, path: string) => { if (typeof v !== 'boolean') fail('bad-value', path, 'expected true or false') }
const plainObject = (v: unknown, path: string) => { if (!isObj(v)) fail('bad-value', path, 'expected an object') }
const objectOrNull = (v: unknown, path: string) => { if (v !== null && !isObj(v)) fail('bad-value', path, 'expected an object or null') }

function layoutSpec(v: unknown, path: string) {
  const layout = object(v, path, ['ncol', 'nrow', 'byrow', 'widths', 'heights', 'design', 'free', 'guides', 'mergeLegends', 'tagLevel', 'axes', 'axisTitles'])
  for (const key of ['axes', 'axisTitles']) optional(layout, key, path, (c, p) => { if (!isAxisCollection(c)) fail('bad-value', p, COLLECTION_EXPECTED) })
  for (const key of ['ncol', 'nrow']) optional(layout, key, path, (n, p) => { if (!isPositiveInteger(n)) fail('bad-value', p, 'expected a positive integer') })
  optional(layout, 'byrow', path, boolean)
  optional(layout, 'mergeLegends', path, boolean)
  for (const key of ['widths', 'heights']) {
    optional(layout, key, path, (sizes, p) => {
      if (!Array.isArray(sizes)) fail('bad-value', p, 'expected an array of track weights')
      ;(sizes as unknown[]).forEach((s, i) => { if (!isFiniteNumber(s) || s <= 0) fail('bad-value', join(p, i), 'expected a positive finite number') })
    })
  }
  optional(layout, 'design', path, (design, p) => {
    if (typeof design === 'string') {
      try { parseDesign(design) } catch (e) {
        if (e instanceof ComposeError) fail('bad-value', p, e.message)
        throw e
      }
      return
    }
    if (!Array.isArray(design)) fail('bad-value', p, 'expected a design string or an array of areas')
    ;(design as unknown[]).forEach((area, i) => {
      const a = object(area, join(p, i), ['t', 'l', 'b', 'r'])
      for (const side of ['t', 'l', 'b', 'r']) if (!isPositiveInteger(a[side])) fail('bad-value', join(join(p, i), side), 'expected a positive integer')
      if ((a.t as number) > (a.b as number) || (a.l as number) > (a.r as number)) fail('bad-value', join(p, i), 'an area needs t ≤ b and l ≤ r')
    })
  })
  // Isolated design slots (layout picker §7), checked once the design itself is known to be valid.
  const free = checkFree(layout as LayoutSpec)
  if (free) fail('bad-value', free.at === undefined ? join(path, 'free') : join(join(path, 'free'), free.at), free.why)
  optional(layout, 'guides', path, (g, p) => { if (!['auto', 'collect', 'keep'].includes(g as string)) fail('bad-value', p, 'expected auto, collect or keep') })
  optional(layout, 'tagLevel', path, (g, p) => { if (!['keep', 'new'].includes(g as string)) fail('bad-value', p, 'expected keep or new') })
}

function annotationSpec(v: unknown, path: string) {
  const spec = object(v, path, ['title', 'subtitle', 'caption', 'tagLevels', 'tagPrefix', 'tagSuffix', 'tagSep'])
  for (const key of ['title', 'subtitle', 'caption', 'tagPrefix', 'tagSuffix', 'tagSep']) optional(spec, key, path, string)
  optional(spec, 'tagLevels', path, (levels, p) => {
    if (typeof levels === 'string') {
      if (!TAG_CODES.includes(levels)) fail('bad-value', p, 'expected a tag code')
      return
    }
    if (!Array.isArray(levels)) fail('bad-value', p, 'expected a tag code or an array of levels')
    ;(levels as unknown[]).forEach((level, i) => {
      if (typeof level === 'string' && TAG_CODES.includes(level)) return
      if (Array.isArray(level) && level.every(item => typeof item === 'string')) return
      fail('bad-value', join(p, i), 'expected a tag code or an array of strings')
    })
  })
}

/**
 * The field checks `parseRecipe` applies to a note (its id's uniqueness is
 * checked separately), a source-annotation patch and axis facts. Operations
 * use the same checks, so every recipe they return can be saved and reopened.
 */
export function checkNote(v: unknown, path: string): void {
  const note = object(v, path, ['id', 'text', 'x', 'y', 'xanchor', 'yanchor', 'font', 'bgcolor', 'bordercolor', 'borderwidth'])
  string(note.text, join(path, 'text'))
  finite(note.x, join(path, 'x'))
  finite(note.y, join(path, 'y'))
  for (const key of ['xanchor', 'yanchor', 'bgcolor', 'bordercolor']) optional(note, key, path, string)
  optional(note, 'font', path, plainObject)
  optional(note, 'borderwidth', path, finite)
}
export function checkAnnotationPatch(v: unknown, path: string): void {
  const patch = object(v, path, ['text', 'x', 'y', 'ax', 'ay'])
  optional(patch, 'text', path, string)
  optional(patch, 'ax', path, finite)
  optional(patch, 'ay', path, finite)
}
export { axisFacts as checkAxisFacts }

const X_ANCHORS = ['left', 'center', 'right'], Y_ANCHORS = ['top', 'middle', 'bottom']
/** A stored guide position (guides plan, M3): finite page fractions and named anchors, all four required. */
export function checkGuidePosition(v: unknown, path: string): void {
  const at = object(v, path, ['x', 'y', 'xanchor', 'yanchor'])
  finite(at.x, join(path, 'x'))
  finite(at.y, join(path, 'y'))
  if (!X_ANCHORS.includes(at.xanchor as string)) fail('bad-value', join(path, 'xanchor'), 'expected left, center or right')
  if (!Y_ANCHORS.includes(at.yanchor as string)) fail('bad-value', join(path, 'yanchor'), 'expected top, middle or bottom')
}

/** A panel title's stored anchor (editor usability §4): a finite x and y, nothing else. */
export function checkTitlePosition(v: unknown, path: string): void {
  const at = object(v, path, ['x', 'y'])
  finite(at.x, join(path, 'x'))
  finite(at.y, join(path, 'y'))
}

function axisFacts(v: unknown, path: string) {
  const facts = object(v, path, ['type', 'categories', 'title'])
  if (!AXIS_TYPES.includes(facts.type as string)) fail('bad-value', join(path, 'type'), `expected one of ${AXIS_TYPES.join(', ')}`)
  optional(facts, 'categories', path, (cats, p) => {
    if (!Array.isArray(cats)) fail('bad-value', p, 'expected an array of categories')
    const level = (c: unknown) => typeof c === 'string' || isFiniteNumber(c)
    ;(cats as unknown[]).forEach((c, i) => {
      if (!level(c) && !(Array.isArray(c) && c.every(level))) fail('bad-value', join(p, i), 'expected a category')
    })
  })
  optional(facts, 'title', path, string)
}

function axisStyle(v: unknown, path: string) {
  object(v, path, AXIS_STYLE_KEYS)
}

function range(v: unknown, path: string) {
  if (v === 'auto') return
  const end = (e: unknown) => isFiniteNumber(e) || typeof e === 'string'
  if (!Array.isArray(v) || v.length !== 2 || !v.every(end)) fail('bad-value', path, "expected 'auto' or a pair of finite numbers or strings")
}

const visibility = (v: unknown, path: string) => {
  const entry = object(v, path, ['visible'])
  if (entry.visible !== true && entry.visible !== 'legendonly') fail('bad-value', join(path, 'visible'), "expected true or 'legendonly'")
}

function record(v: unknown, path: string, each: (value: unknown, path: string, key: string) => void) {
  if (!isObj(v)) fail('bad-value', path, 'expected an object')
  for (const [key, value] of Object.entries(v as Obj)) if (value !== undefined) each(value, join(path, key), key)
}

class Walk {
  readonly ids = new Map<string, string>() // id → kind
  maxId = 0

  claim(id: unknown, prefix: string, path: string, kind: string) {
    const n = typeof id === 'string' && id[0] === prefix ? idNumber(id) : undefined
    if (n === undefined) fail('bad-value', path, `expected an id like ${prefix}1`)
    if (this.ids.has(id as string)) fail('duplicate-id', path, `id "${id}" is used twice`)
    this.ids.set(id as string, kind)
    this.maxId = Math.max(this.maxId, n as number)
  }

  note(v: unknown, path: string) {
    checkNote(v, path)
    this.claim((v as Obj).id, 'n', join(path, 'id'), 'note')
  }

  notes(v: unknown, path: string) {
    if (!Array.isArray(v)) fail('bad-value', path, 'expected an array of notes')
    ;(v as unknown[]).forEach((n, i) => this.note(n, join(path, i)))
  }

  node(v: unknown, path: string) {
    if (!isObj(v)) fail('bad-node', path, 'expected a panel, spacer or composition')
    const node = v as Obj
    const kind = node.kind
    if (kind !== 'panel' && kind !== 'spacer' && kind !== 'composition') fail('bad-node', join(path, 'kind'), 'expected panel, spacer or composition')
    const k = kind as keyof typeof NODE_PREFIX
    if (k === 'composition') {
      strictKeys(node, ['kind', 'id', 'layout', 'children', 'legend'], path)
      this.claim(node.id, NODE_PREFIX[k], join(path, 'id'), k)
      layoutSpec(node.layout, join(path, 'layout'))
      if (!Array.isArray(node.children)) fail('bad-node', join(path, 'children'), 'expected an array of children')
      const { nrow, ncol } = gridHints(node.layout as LayoutSpec)
      if ((node.layout as Obj).design === undefined && nrow !== undefined && ncol !== undefined && (node.children as unknown[]).length > nrow * ncol) {
        fail('bad-value', join(path, 'layout'), `${nrow} × ${ncol} cells cannot hold ${(node.children as unknown[]).length} children`)
      }
      ;(node.children as unknown[]).forEach((child, i) => this.node(child, join(join(path, 'children'), i)))
      optional(node, 'legend', path, checkGuidePosition)
    } else if (k === 'spacer') {
      strictKeys(node, ['kind', 'id'], path)
      this.claim(node.id, NODE_PREFIX[k], join(path, 'id'), k)
    } else {
      strictKeys(node, ['kind', 'id', 'source', 'title', 'titleFont', 'titlePosition', 'axisStyle', 'axes', 'annotations', 'traces', 'shapes', 'notes', 'legend', 'colorbars'], path)
      this.claim(node.id, NODE_PREFIX[k], join(path, 'id'), k)
      string(node.source, join(path, 'source'))
      optional(node, 'title', path, stringOrNull)
      optional(node, 'titleFont', path, objectOrNull)
      optional(node, 'titlePosition', path, checkTitlePosition)
      optional(node, 'axisStyle', path, (s, p) => {
        const style = object(s, p, ['x', 'y'])
        for (const letter of ['x', 'y']) optional(style, letter, p, axisStyle)
      })
      optional(node, 'axes', path, (axes, p) => record(axes, p, (override, q, key) => {
        if (!isAxisId(key)) fail('bad-value', q, `"${key}" is not a source axis id such as x, y2`)
        const o = object(override, q, ['title', 'range', 'rangeFacts', 'style'])
        optional(o, 'title', q, stringOrNull)
        optional(o, 'range', q, range)
        optional(o, 'rangeFacts', q, axisFacts)
        optional(o, 'style', q, axisStyle)
      }))
      optional(node, 'annotations', path, (a, p) => record(a, p, checkAnnotationPatch))
      optional(node, 'traces', path, (t, p) => record(t, p, visibility))
      optional(node, 'shapes', path, (s, p) => record(s, p, visibility))
      optional(node, 'notes', path, (n, p) => this.notes(n, p))
      optional(node, 'legend', path, checkGuidePosition)
      optional(node, 'colorbars', path, (c, p) => record(c, p, checkGuidePosition))
    }
  }

  links(v: unknown, path: string) {
    if (!Array.isArray(v)) fail('bad-value', path, 'expected an array of links')
    const seen = new Set<string>()
    ;(v as unknown[]).forEach((raw, i) => {
      const lp = join(path, i)
      const link = object(raw, lp, ['id', 'members'])
      this.claim(link.id, 'l', join(lp, 'id'), 'link')
      const mp = join(lp, 'members')
      if (!Array.isArray(link.members) || link.members.length < 2) fail('bad-value', mp, 'a link needs at least two members')
      let letter: string | undefined
      ;(link.members as unknown[]).forEach((rawMember, j) => {
        const p = join(mp, j)
        const member = object(rawMember, p, ['panel', 'axis', 'revision', 'facts'])
        string(member.panel, join(p, 'panel'))
        string(member.revision, join(p, 'revision'))
        axisFacts(member.facts, join(p, 'facts'))
        const axis = member.axis as string
        if (!isAxisId(axis)) fail('bad-value', join(p, 'axis'), `"${String(axis)}" is not a source axis id such as x, y2`)
        if (this.ids.get(member.panel as string) !== 'panel') fail('unknown-id', join(p, 'panel'), `no panel "${String(member.panel)}"`)
        letter ??= axis[0]
        if (axis[0] !== letter) fail('bad-value', join(p, 'axis'), 'every member of a link must be the same axis letter')
        const key = `${member.panel as string}|${axis}`
        if (seen.has(key)) fail('bad-value', join(p, 'axis'), `${member.panel as string} ${axis} is already a link member`)
        seen.add(key)
      })
    })
  }
}

/** Validates a recipe strictly and returns the input itself, typed. Never copies or mutates it. */
export function parseRecipe(json: unknown): Recipe {
  if (!isObj(json)) fail('bad-format', '', 'expected a js-patchwork recipe object')
  const recipe = json as Obj
  if (recipe.format !== RECIPE_FORMAT) fail('bad-format', 'format', `expected "${RECIPE_FORMAT}"`)
  if (recipe.version !== 1) fail('unknown-version', 'version', `version ${String(recipe.version)} is not supported`)
  strictKeys(recipe, ['format', 'version', 'nextId', 'root', 'annotation', 'pageNotes', 'sliceVisibility', 'links', 'options'], '')
  if (!isPositiveInteger(recipe.nextId)) fail('bad-value', 'nextId', 'expected a positive integer')
  const walk = new Walk()
  if (!isObj(recipe.root) || recipe.root.kind !== 'composition') fail('bad-node', 'root', 'the root must be a composition')
  walk.node(recipe.root, 'root')
  optional(recipe, 'annotation', '', annotationSpec)
  optional(recipe, 'pageNotes', '', (n, p) => walk.notes(n, p))
  optional(recipe, 'sliceVisibility', '', (s, p) => record(s, p, boolean))
  optional(recipe, 'links', '', (l, p) => walk.links(l, p))
  optional(recipe, 'options', '', (o, p) => {
    const options = object(o, p, ['gap', 'margin', 'width', 'height'])
    optional(options, 'gap', p, (g, q) => {
      const gap = object(g, q, ['x', 'y'])
      for (const k of ['x', 'y']) optional(gap, k, q, (v, path) => {
        if (!isFiniteNumber(v) || v < 0 || v >= 1) fail('bad-value', path, 'expected a fraction from 0 up to (excluding) 1')
      })
    })
    optional(options, 'margin', p, (m, q) => { const margin = object(m, q, ['t', 'r', 'b', 'l']); for (const k of ['t', 'r', 'b', 'l']) optional(margin, k, q, nonNegative) })
    optional(options, 'width', p, positive)
    optional(options, 'height', p, positive)
  })
  if ((recipe.nextId as number) <= walk.maxId) fail('bad-value', 'nextId', `must be greater than every id number (${walk.maxId})`)
  return json as Recipe
}
