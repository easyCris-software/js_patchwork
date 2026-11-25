import { TEXT_WIDTHS } from './text-widths'

/**
 * Text's drawn width in px at `size` px (T1): the sum of each character's advance width measured in the browser
 * (src/text-widths.ts); a character outside that table takes 0.7 em.
 */
export function textWidth(text: string, size: number): number {
  let em = 0
  for (const ch of text) em += TEXT_WIDTHS[ch] ?? 0.7
  return em * size
}
