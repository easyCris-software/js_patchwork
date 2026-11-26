// How many layout passes compose takes for its automatic side margins (auto-margins plan, Task 4; M2 gate, reviewer A 2).
// Each pass merges the panels' figure settings once, so counting that call counts the passes.
import { describe, expect, it, vi } from 'vitest'
import * as merge from '../../src/merge'
import { ComposeError } from '../../src/errors'

vi.mock('../../src/merge', async original => {
  const actual = await original<typeof import('../../src/merge')>()
  return { ...actual, mergeFigureSettings: vi.fn(actual.mergeFigureSettings) }
})
const { compose, wrap } = await import('../../src/index')
const { p1, p5l, size } = await import('./fixtures')

const passes = (run: () => unknown) => {
  const spy = vi.mocked(merge.mergeFigureSettings)
  spy.mockClear()
  run()
  return spy.mock.calls.length
}

describe('automatic margins and layout passes', () => {
  it('a figure whose labels fit, or whose margins the caller set, is laid out once', () => {
    expect(passes(() => compose(wrap([p1, p1, p1, p1], { ncol: 2, axes: 'collect' }), size))).toBe(1)
    expect(passes(() => compose(p5l, { ...size, margin: { l: 60, r: 20 } }))).toBe(1)
  })
  it('propagates a non-track invalid-size error in a growth pass', () => {
    const original = vi.mocked(merge.mergeFigureSettings).getMockImplementation()!
    const unrelated = new ComposeError('invalid-size', 'unrelated invalid size')
    vi.mocked(merge.mergeFigureSettings).mockImplementationOnce(original).mockImplementationOnce(() => { throw unrelated })
    expect(() => compose(p5l, size)).toThrow(unrelated)
  })
  it('a figure whose margin grows is laid out again at the sized margin', () => {
    expect(passes(() => compose(p5l, size))).toBe(2)
  })
})
