import { TEXT_WIDTHS } from './text-widths'

/** East Asian wide and full-width characters, which draw about 1 em wide. */
const WIDE = /[ᄀ-ᅟ⺀-〾ぁ-㏿㐀-䶿一-鿿ꀀ-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]|[\u{20000}-\u{3FFFD}]/u
/** Characters that draw no width of their own: joiners, variation selectors, emoji skin tones. */
const ZERO = /[​-‍⁠︀-️]|[\u{E0100}-\u{E01EF}]|[\u{1F3FB}-\u{1F3FF}]/u
const NAMED: Record<string, string> = { mu: 'μ', amp: '&', lt: '<', gt: '>', nbsp: ' ', times: '×', plusmn: '±', deg: '°' }

/** Plotly's text tags (svg_text_utils); any other angle-bracket text is drawn as it is. */
const TAGS = /<\/?(?:b|i|em|s|u|sup|sub|a|span)(?:\s[^<>]*)?>/gi
/** Plotly's line break: `<br>` with optional attributes, never `<br/>`, whose tag name Plotly reads as `br/`. */
const BREAK = /<\/?br(?:\s[^<>]*)?>/i

/** One line of Plotly text as drawn: its tags removed, entities decoded, combining marks folded into their letters. */
function drawn(line: string): string {
  return line
    .replace(TAGS, '')
    .replace(/&(#x[\da-fA-F]+|#\d+|[a-z]+);/g, (entity: string, name: string) => {
      if (name[0] !== '#') return Object.hasOwn(NAMED, name) ? NAMED[name]! : entity
      const code = name[1] === 'x' ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1))
      return Number.isInteger(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity
    })
    .normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC')
}

/**
 * Text's drawn width in px at `size` px (T1): the sum of each character's advance width measured in the browser
 * (src/text-widths.ts). Plotly's markup is measured as it draws (M4 gate): tags and entities as their text, and the
 * widest line of a `<br>`. A wide East Asian character takes 1 em, a combining mark, joiner or variation selector
 * none, and any other character outside the table 0.7 em.
 */
export function textWidth(text: string, size: number): number {
  let widest = 0
  for (const line of text.split(BREAK)) {
    let em = 0
    for (const ch of drawn(line)) em += ZERO.test(ch) ? 0 : WIDE.test(ch) ? 1 : TEXT_WIDTHS[ch] ?? 0.7
    widest = Math.max(widest, em)
  }
  return widest * size
}
