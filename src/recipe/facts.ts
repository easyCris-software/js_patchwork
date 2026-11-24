import { layoutKeyFor } from '../axes'
import type { Figure } from '../types'
import type { ResolvedSource } from './sources'
import type { AxisFacts } from './types'

export type ProblemCode = 'type-differs' | 'categories-differ' | 'titles-differ'
export interface Problem { code: ProblemCode; blocking: boolean; message: string }

/** Categories compared as Plotly sees them: `1` and `'1'` are one category; multicategory level by level. */
const normalised = (categories: AxisFacts['categories']) =>
  categories === undefined ? undefined : JSON.stringify(categories.map(c => (Array.isArray(c) ? c.map(String) : String(c))))

/** Only category axes have an order that can change; other types ignore any category list (Plotly reports `[]`). */
const categorical = (facts: AxisFacts) => facts.type === 'category' || facts.type === 'multicategory'

/**
 * False only when the facts are known to differ: another type, or two
 * category lists that disagree. An unknown order is not a known change, so
 * a saved zoom survives it (titles are ignored).
 */
export function sameFacts(a: AxisFacts, b: AxisFacts): boolean {
  if (a.type !== b.type) return false
  if (!categorical(a) || a.categories === undefined || b.categories === undefined) return true
  return normalised(a.categories) === normalised(b.categories)
}

/**
 * What blocks copying a range or linking `target` to `reference`, and what
 * only deserves a warning. Stricter than `sameFacts`: a category axis whose
 * order cannot be compared blocks the command.
 */
export function checkAxisCompatibility(reference: AxisFacts, target: AxisFacts): Problem[] {
  const problems: Problem[] = []
  if (reference.type !== target.type) {
    problems.push({ code: 'type-differs', blocking: true, message: `A ${target.type} axis cannot follow a ${reference.type} axis.` })
  } else if (categorical(reference) && (reference.categories === undefined || target.categories === undefined
    || normalised(reference.categories) !== normalised(target.categories))) {
    problems.push({ code: 'categories-differ', blocking: true, message: 'The categories or their order differ from the reference.' })
  }
  const ref = reference.title?.trim() ?? '', own = target.title?.trim() ?? ''
  if (ref !== '' && own !== '' && ref !== own) {
    problems.push({ code: 'titles-differ', blocking: false, message: `Titled '${own}'; the reference is titled '${ref}'. Check the units.` })
  }
  return problems
}

/** Facts the core can prove from the figure alone: only an explicit linear, log or date type. */
export function provableFacts(figure: Figure, axis: string): AxisFacts | undefined {
  const definition = figure.layout?.[layoutKeyFor(figure.layout, axis)]
  const type = typeof definition === 'object' && definition !== null ? (definition as { type?: unknown }).type : undefined
  return type === 'linear' || type === 'log' || type === 'date' ? { type } : undefined
}

/** Source-supplied facts for `axis`, else provable ones. */
export function currentFacts(source: ResolvedSource, axis: string): AxisFacts | undefined {
  return source.axisFacts[axis] ?? provableFacts(source.figure, axis)
}
