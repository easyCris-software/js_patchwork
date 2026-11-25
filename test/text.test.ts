// v0.3 Task 15 (T1): text widths from advance widths measured in the browser, not an average letter.
import { describe, expect, it } from 'vitest'
import { textWidth } from '../src/text'
import { TEXT_WIDTHS } from '../src/text-widths'

describe('textWidth', () => {
  it('measures text from per-character widths', () => {
    expect(textWidth('WWWW', 12)).toBeGreaterThan(textWidth('iiii', 12))
    expect(textWidth('', 12)).toBe(0)
    expect(textWidth('é', 10)).toBeCloseTo(7, 9) // a character outside the table takes 0.7 em
    expect(textWidth('ab', 20)).toBeCloseTo((TEXT_WIDTHS.a! + TEXT_WIDTHS.b!) * 20, 9)
  })

  it('holds every printable ASCII character', () => {
    for (let code = 32; code <= 126; code++) expect(TEXT_WIDTHS[String.fromCharCode(code)], String(code)).toBeGreaterThan(0)
  })
})
