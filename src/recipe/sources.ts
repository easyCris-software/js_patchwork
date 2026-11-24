import { isFigure } from '../tree'
import type { Figure } from '../types'
import type { AxisFacts, SourceMap } from './types'

export interface ResolvedSource { figure: Figure; revision: string; axisFacts: Record<string, AxisFacts> }

/** The source behind `key`: a bare figure's revision is its key. Undefined when missing or malformed. */
export function resolveSource(sources: SourceMap, key: string): ResolvedSource | undefined {
  if (!Object.prototype.hasOwnProperty.call(sources, key)) return undefined
  const entry = sources[key]
  if (isFigure(entry)) return { figure: entry, revision: key, axisFacts: {} }
  if (typeof entry !== 'object' || entry === null || !isFigure(entry.figure) || typeof entry.revision !== 'string') return undefined
  return { figure: entry.figure, revision: entry.revision, axisFacts: entry.axisFacts ?? {} }
}

export type OwnerKind = 'annotation' | 'shape' | 'trace'

const field = (kind: OwnerKind) => (kind === 'trace' ? 'uid' : 'name')
const label = (item: unknown, name: string): string | undefined => {
  const value = typeof item === 'object' && item !== null ? (item as Record<string, unknown>)[name] : undefined
  return typeof value === 'string' && value !== '' ? value : undefined
}
const matches = (items: readonly unknown[], name: string, value: string) =>
  items.reduce<number[]>((out, item, i) => (label(item, name) === value ? [...out, i] : out), [])

/**
 * The stable key of `items[index]`: `name:<name>` (annotations, shapes) or
 * `uid:<uid>` (traces) when unique and nonempty, else the revision-bound
 * `index:["<revision>",<index>]`.
 */
export function ownerKey(kind: OwnerKind, items: readonly unknown[], index: number, revision: string): string {
  const name = field(kind)
  const value = label(items[index], name)
  if (value !== undefined && matches(items, name, value).length === 1) return `${name}:${value}`
  return `index:${JSON.stringify([revision, index])}`
}

/** The current index of the owner `key` names, or undefined when it is missing, ambiguous or from another revision. */
export function resolveOwner(kind: OwnerKind, items: readonly unknown[], key: string, revision: string): number | undefined {
  const name = field(kind)
  if (key.startsWith(`${name}:`)) {
    const found = matches(items, name, key.slice(name.length + 1))
    return found.length === 1 ? found[0] : undefined
  }
  if (!key.startsWith('index:')) return undefined
  let parsed: unknown
  try { parsed = JSON.parse(key.slice('index:'.length)) } catch { return undefined }
  if (!Array.isArray(parsed) || parsed.length !== 2 || parsed[0] !== revision) return undefined
  const index = parsed[1]
  return Number.isSafeInteger(index) && index >= 0 && index < items.length ? index : undefined
}
