import type { Figure, Layout, Trace } from '../src/types'

/** One scatter trace with x [1, 2] and y [3, 4], merged with `trace`. */
export const fig = (trace: Partial<Trace> = {}, layout?: Layout): Figure => ({
  data: [{ type: 'scatter', x: [1, 2], y: [3, 4], ...trace }],
  ...(layout === undefined ? {} : { layout }),
})

/** True when every number reachable from `value` (typed-array elements included) is finite: JSON would write NaN as null. */
export function allFinite(value: unknown): boolean {
  if (typeof value === 'number') return Number.isFinite(value)
  if (ArrayBuffer.isView(value)) return !(value instanceof DataView) && Array.from(value as unknown as ArrayLike<number>).every(n => Number.isFinite(Number(n)))
  if (Array.isArray(value)) return value.every(allFinite)
  if (value !== null && typeof value === 'object') return Object.values(value).every(allFinite)
  return true
}

/** Freezes `value` and everything reachable from it. Typed-array views cannot be frozen, so they are skipped; snapshot their values to detect writes. */
export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !ArrayBuffer.isView(value) && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const key of Object.keys(value)) deepFreeze((value as Record<string, unknown>)[key])
  }
  return value
}
