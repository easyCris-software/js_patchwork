// v0.3 Task 15 (T1): text widths from advance widths measured in the browser, not an average letter.
import { describe, expect, it } from 'vitest'
import { textWidth } from '../src/text'
import { TEXT_WIDTHS } from '../src/text-widths'

describe('textWidth', () => {
  it('measures text from per-character widths', () => {
    expect(textWidth('WWWW', 12)).toBeGreaterThan(textWidth('iiii', 12))
    expect(textWidth('', 12)).toBe(0)
    expect(textWidth('€', 10)).toBeCloseTo(7, 9) // a character outside the table takes 0.7 em
    expect(textWidth('ab', 20)).toBeCloseTo((TEXT_WIDTHS.a! + TEXT_WIDTHS.b!) * 20, 9)
  })

  it('measures the text Plotly draws, not its markup (M4 gate)', () => {
    expect(textWidth('<b>ab</b>', 10)).toBeCloseTo(textWidth('ab', 10), 9)
    expect(textWidth('<span style="color:red">a</span><sup>2</sup>', 10)).toBeCloseTo(textWidth('a2', 10), 9)
    expect(textWidth('a&amp;b', 10)).toBeCloseTo(textWidth('a&b', 10), 9)
    expect(textWidth('&lt;&gt;&#38;&#x26;', 10)).toBeCloseTo((TEXT_WIDTHS['<']! + TEXT_WIDTHS['>']! + 2 * TEXT_WIDTHS['&']!) * 10, 9)
    // A line break draws a second line: the widest line counts.
    expect(textWidth('ab<br>abcd', 10)).toBeCloseTo(textWidth('abcd', 10), 9)
    expect(textWidth('abcd<BR >ab', 10)).toBeCloseTo(textWidth('abcd', 10), 9)
    // Plotly draws only its own tags; any other angle-bracket text, <br/> included, is drawn as it is (final review).
    const literal = (s: string) => [...s].reduce((sum, ch) => sum + TEXT_WIDTHS[ch]! * 10, 0)
    expect(textWidth('Age <18 or >65', 10)).toBeCloseTo(literal('Age <18 or >65'), 9)
    expect(textWidth('a<br/>bcd', 10)).toBeCloseTo(literal('a<br/>bcd'), 9)
    expect(textWidth('<i>a</i><em>b</em><s>c</s><u>d</u><sub>e</sub><a href="x">f</a>', 10)).toBeCloseTo(literal('abcdef'), 9)
  })

  it('uses the same case-sensitive entities and closing line break as the renderer', () => {
    for (const [entity, glyph] of [['&mu;', 'μ'], ['&deg;', '°'], ['&times;', '×'], ['&plusmn;', '±'], ['&nbsp;', ' ']] as const)
      expect(textWidth(entity, 12)).toBe(textWidth(glyph, 12))
    for (const entity of ['&quot;', '&apos;', '&LT;', '&#X26;'])
      expect(textWidth(entity, 12)).toBeCloseTo([...entity].reduce((sum, ch) => sum + TEXT_WIDTHS[ch]! * 12, 0), 8)
    expect(textWidth('Longer</br>line', 12)).toBe(textWidth('Longer', 12))
  })

  it('takes wide East Asian characters at 1 em and zero-width marks at none (M4 gate)', () => {
    expect(textWidth('漢字', 10)).toBeCloseTo(20, 9)
    expect(textWidth('한국', 10)).toBeCloseTo(20, 9)
    expect(textWidth('ＡＢ', 10)).toBeCloseTo(20, 9) // full-width Latin
    expect(textWidth('é', 10)).toBeCloseTo(textWidth('e', 10), 9) // a combining accent
    expect(textWidth('é', 10)).toBeCloseTo(textWidth('e', 10), 9) // its precomposed form
    expect(textWidth('a‍b️', 10)).toBeCloseTo(textWidth('ab', 10), 9) // a joiner and a variation selector
  })

  it('holds every printable ASCII character', () => {
    for (let code = 32; code <= 126; code++) expect(TEXT_WIDTHS[String.fromCharCode(code)], String(code)).toBeGreaterThan(0)
  })
})
