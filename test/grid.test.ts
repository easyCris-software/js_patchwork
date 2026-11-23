import { describe, expect, it } from 'vitest'
import { wrapDims } from '../src/grid'
import { ComposeError } from '../src/errors'

describe('wrapDims', () => {
  it.each([
    [1, 1, 1], [2, 1, 2], [3, 1, 3], [4, 2, 2], [5, 2, 3], [6, 2, 3], [7, 3, 3], [9, 3, 3],
    [10, 3, 4], [12, 3, 4], [13, 4, 4], [16, 4, 4], [17, 4, 5], [20, 4, 5], [25, 5, 5], [30, 5, 6],
  ])('matches ggplot2::wrap_dims for %i plots', (n, nrow, ncol) => {
    expect(wrapDims(n)).toEqual({ nrow, ncol })
  })
  it('derives the missing dimension', () => {
    expect(wrapDims(5, 5)).toEqual({ nrow: 5, ncol: 1 })
    expect(wrapDims(5, undefined, 2)).toEqual({ nrow: 3, ncol: 2 })
    expect(wrapDims(5, 2)).toEqual({ nrow: 2, ncol: 3 })
  })
  it('refuses a grid too small for the plots, or nothing to place', () => {
    expect(() => wrapDims(5, 2, 2)).toThrow(expect.objectContaining({ code: 'grid-too-small' }))
    expect(() => wrapDims(0)).toThrow(ComposeError)
  })
  it('refuses counts and dimensions that are not positive safe integers', () => {
    for (const n of [NaN, Infinity, 2.5, -1]) {
      expect(() => wrapDims(n)).toThrow(expect.objectContaining({ code: 'grid-too-small' }))
    }
    for (const dim of [NaN, Infinity, 1.5, 0]) {
      expect(() => wrapDims(4, dim)).toThrow(expect.objectContaining({ code: 'invalid-size' }))
      expect(() => wrapDims(4, undefined, dim)).toThrow(expect.objectContaining({ code: 'invalid-size' }))
    }
  })
})
