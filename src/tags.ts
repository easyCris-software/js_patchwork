import { panelOccurrences } from './tree'
import type { AnnotationSpec, CompositionNode, TagLevel } from './types'

const ROMAN: ReadonlyArray<[number, string]> = [
  [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'],
  [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
]

export function toRoman(n: number): string {
  let rest = n
  let out = ''
  for (const [value, numeral] of ROMAN) {
    while (rest >= value) { out += numeral; rest -= value }
  }
  return out
}

/** The first `n` labels of a tag level; labels past the end of a finite sequence are ''. */
export function tagSequence(level: TagLevel, n: number): string[] {
  return Array.from({ length: n }, (_, i) => {
    if (typeof level !== 'string') return level[i] ?? ''
    switch (level) {
      case 'A': return i < 26 ? String.fromCharCode(65 + i) : ''
      case 'a': return i < 26 ? String.fromCharCode(97 + i) : ''
      case '1': return String(i + 1)
      case 'I': return toRoman(i + 1)
      case 'i': return toRoman(i + 1).toLowerCase()
    }
  })
}

/**
 * One tag per panel occurrence of `root` (in `panelOccurrences` order),
 * following patchwork's `recurse_tags`. All '' when no tag levels are set.
 */
export function assignTags(root: CompositionNode, annotation: AnnotationSpec | undefined): string[] {
  const count = panelOccurrences(root).length
  const levels: TagLevel[] | undefined =
    annotation?.tagLevels === undefined ? undefined
      : typeof annotation.tagLevels === 'string' ? [annotation.tagLevels] : [...annotation.tagLevels]
  if (!levels || levels.length === 0) return Array.from({ length: count }, () => '')
  const sep = annotation?.tagSep ?? ''
  const suffix = annotation?.tagSuffix ?? ''
  const label = (level: TagLevel, i: number) => tagSequence(level, i + 1)[i] ?? ''
  const out: string[] = []

  const walk = (node: CompositionNode, at: TagLevel[], prefix: string, start: number): number => {
    let i = start
    for (const child of node.children) {
      if (child.kind === 'spacer') continue
      if (child.kind === 'panel') {
        const own = label(at[0] as TagLevel, i)
        out.push(own === '' ? '' : prefix + own + suffix)
        i++
      } else if (child.layout.tagLevel === 'new' && at.length > 1) {
        walk(child, at.slice(1), prefix + label(at[0] as TagLevel, i) + sep, 0)
        i++
      } else {
        i = walk(child, at, prefix, i)
      }
    }
    return i
  }
  walk(root, levels, annotation?.tagPrefix ?? '', 0)
  return out
}
