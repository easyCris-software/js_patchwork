import type { Figure, Layout, Trace } from '../src/types'

/** One scatter trace with x [1, 2] and y [3, 4], merged with `trace`. */
export const fig = (trace: Partial<Trace> = {}, layout?: Layout): Figure => ({
  data: [{ type: 'scatter', x: [1, 2], y: [3, 4], ...trace }],
  ...(layout === undefined ? {} : { layout }),
})

/** Freezes `value` and everything reachable from it. Typed-array views cannot be frozen, so they are skipped; snapshot their values to detect writes. */
export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !ArrayBuffer.isView(value) && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const key of Object.keys(value)) deepFreeze((value as Record<string, unknown>)[key])
  }
  return value
}
