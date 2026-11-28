// Layout picker, Task 2: every variant the picker can generate, composed (spec acceptance gate 1).
import { expect, it } from 'vitest'
import { compose } from '../../src/compose'
import { parseDesign } from '../../src/design'
import { layoutFor, type LastRow, type LayoutChoice, type LayoutPreset, type Proportion } from '../../src/recipe/layouts'
import { wrap } from '../../src/tree'
import type { Area, PanelMeta } from '../../src/types'
import { fig } from '../helpers'

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const PROPORTIONS: Proportion[] = ['equal', '2:1', '1:2']
const SIDES = ['left', 'right', 'top', 'bottom'] as const
const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b))

/** Every variant: Left only for complete rows, all four alignments otherwise, the ratios each allows; featured for 3–6. */
function variants(n: number): LayoutChoice[] {
  const out: LayoutChoice[] = []
  for (let columns = 1; columns <= n; columns++) {
    const k = n - (Math.ceil(n / columns) - 1) * columns
    const rows: LastRow[] = k === columns ? ['left'] : ['left', 'center', 'right', 'full']
    for (const lastRow of rows) {
      for (const proportion of n === 1 || lastRow === 'center' ? (['equal'] as Proportion[]) : PROPORTIONS) out.push({ kind: 'grid', columns, lastRow, proportion })
    }
  }
  if (n >= 3 && n <= 6) for (const side of SIDES) for (const proportion of PROPORTIONS) out.push({ kind: 'featured', side, proportion })
  return out
}

/**
 * Where cell i should be, derived from the choice by arithmetic rather than from the design string: 1-based track
 * ranges, rows top-down.
 */
function expectedArea(choice: LayoutChoice, n: number, i: number): Area {
  if (choice.kind === 'featured') {
    const m = n - 1
    if (choice.side === 'left') return i === 0 ? { t: 1, l: 1, b: m, r: 1 } : { t: i, l: 2, b: i, r: 2 }
    if (choice.side === 'right') return i === m ? { t: 1, l: 2, b: m, r: 2 } : { t: i + 1, l: 1, b: i + 1, r: 1 }
    if (choice.side === 'top') return i === 0 ? { t: 1, l: 1, b: 1, r: m } : { t: 2, l: i, b: 2, r: i }
    return i === m ? { t: 2, l: 1, b: 2, r: m } : { t: 1, l: i + 1, b: 1, r: i + 1 }
  }
  const c = choice.columns, r = Math.ceil(n / c), k = n - (r - 1) * c
  const lastRow = k === c ? 'left' : choice.lastRow!
  const odd = (c - k) % 2 === 1
  const tracks = lastRow === 'full' ? (c * k) / gcd(c, k) : lastRow === 'center' && odd ? 2 * c : c
  const per = tracks / c
  if (i < (r - 1) * c) { const row = Math.floor(i / c) + 1, j = i % c; return { t: row, l: j * per + 1, b: row, r: (j + 1) * per } }
  const j = i - (r - 1) * c
  const span = lastRow === 'full' ? tracks / k : lastRow === 'center' && odd ? 2 : 1
  const offset = lastRow === 'left' || lastRow === 'full' ? 0 : lastRow === 'right' ? c - k : odd ? c - k : (c - k) / 2
  return { t: r, l: offset + j * span + 1, b: r, r: offset + (j + 1) * span }
}

/**
 * The §2 rules read back from the parsed areas and weights, without the generator's track arithmetic: where the short
 * row sits, which track carries the weight and in which direction, and which slots are isolated.
 */
function checkRules(choice: LayoutChoice, n: number, preset: LayoutPreset, areas: Area[], nrow: number, ncol: number) {
  const label = `${JSON.stringify(choice)} for ${n}`
  const proportion = choice.proportion ?? 'equal'
  const [first, other] = proportion === '2:1' ? [2, 1] : proportion === '1:2' ? [1, 2] : [1, 1]
  /** The mean weight over an area's tracks along one direction. */
  const mean = (weights: number[] | undefined, from: number, to: number) => {
    if (weights === undefined) return 1
    let sum = 0
    for (let t = from; t <= to; t++) sum += weights[t - 1]!
    return sum / (to - from + 1)
  }
  for (const w of [...(preset.widths ?? []), ...(preset.heights ?? [])]) expect(Number.isFinite(w) && w > 0, `${label} weight ${w}`).toBe(true)
  if (proportion === 'equal') expect('widths' in preset || 'heights' in preset, `${label} equal weights`).toBe(false)
  if (choice.kind === 'grid') {
    const c = choice.columns, r = Math.ceil(n / c), k = n - (r - 1) * c, short = k < c
    expect(nrow, label).toBe(r)
    const last = areas.slice((r - 1) * c, n)
    const lastRow = short ? choice.lastRow : 'left'
    // Where the short row sits on the grid's own tracks.
    if (lastRow === 'left') expect(last[0]!.l, `${label} starts the row`).toBe(1)
    if (lastRow === 'right') expect(last.at(-1)!.r, `${label} ends the row`).toBe(ncol)
    if (lastRow === 'center') expect(last[0]!.l - 1, `${label} centred`).toBe(ncol - last.at(-1)!.r)
    if (lastRow === 'full') {
      expect([last[0]!.l, last.at(-1)!.r], `${label} spans the row`).toEqual([1, ncol])
      last.forEach((a, j) => { if (j > 0) expect(a.l, `${label} tiles the row`).toBe(last[j - 1]!.r + 1) })
      expect(new Set(last.map(a => a.r - a.l)).size, `${label} equal spans`).toBe(1)
    }
    // The first column (several columns) or first row (one column) carries the weight; every other one the other.
    if (proportion !== 'equal') {
      if (c > 1) {
        expect(preset.heights, label).toBeUndefined()
        for (let i = 0; i < (r - 1) * c; i++) expect(mean(preset.widths, areas[i]!.l, areas[i]!.r), `${label} column of ${i}`).toBe(i % c === 0 ? first : other)
      } else {
        expect(preset.widths, label).toBeUndefined()
        for (let i = 0; i < n; i++) expect(mean(preset.heights, areas[i]!.t, areas[i]!.b), `${label} row of ${i}`).toBe(i === 0 ? first : other)
      }
    }
    const isolated = short && (lastRow === 'center' || lastRow === 'full') ? last.map((_, j) => (r - 1) * c + j) : undefined
    expect(preset.free, `${label} free`).toEqual(isolated)
  } else {
    const big = choice.side === 'left' || choice.side === 'top' ? 0 : n - 1
    const across = choice.side === 'left' || choice.side === 'right'
    if (proportion !== 'equal') {
      const weights = across ? preset.widths : preset.heights
      expect(across ? preset.heights : preset.widths, `${label} other direction`).toBeUndefined()
      const a = areas[big]!, s = areas[big === 0 ? 1 : 0]!
      const [bigWeight, stripWeight] = across ? [mean(weights, a.l, a.r), mean(weights, s.l, s.r)] : [mean(weights, a.t, a.b), mean(weights, s.t, s.b)]
      expect(bigWeight / stripWeight, `${label} big to strip`).toBe(first / other)
    }
    expect(preset.free, `${label} free`).toEqual(choice.side === 'bottom' ? [n - 1] : undefined)
  }
  if (preset.free) {
    expect([...preset.free].sort((x, y) => x - y), `${label} ascending`).toEqual(preset.free)
    expect(new Set(preset.free).size, `${label} unique`).toBe(preset.free.length)
    for (const s of preset.free) expect(s < preset.slots && areas[s]!.b === nrow, `${label} free ${s} in the last row`).toBe(true)
  }
}

const meta = (r: ReturnType<typeof compose>) => (r.layout.meta as { compose: { panels: PanelMeta[] } }).compose.panels
const EPS = 1e-9

function checkPreset(choice: LayoutChoice, n: number, preset: LayoutPreset) {
  const label = `${JSON.stringify(choice)} for ${n}`
  const areas = parseDesign(preset.design)
  expect(areas.length, label).toBe(preset.slots)
  expect(preset.slots, label).toBeLessThanOrEqual(26)
  const labels = [...new Set(preset.design.replace(/[#\n]/g, ''))].sort().join('')
  expect(labels, label).toBe(LETTERS.slice(0, preset.slots))
  const rows = preset.design.split('\n'), cols = rows[0]!.length
  if (preset.widths) expect(preset.widths.length, label).toBe(cols)
  if (preset.heights) expect(preset.heights.length, label).toBe(rows.length)
  for (let i = 0; i < n; i++) expect(areas[i], `${label} cell ${i}`).toEqual(expectedArea(choice, n, i))
  checkRules(choice, n, preset, areas, rows.length, cols)
  const { slots: _s, choice: _c, ...layout } = preset
  const out = compose(wrap(Array.from({ length: n }, () => fig()), layout))
  expect(out.warnings.filter(w => w.code === 'dropped-panels'), label).toEqual([])
  const placed = meta(out)
  expect(placed.length, label).toBe(n)
  for (const p of placed) {
    const q = p.rect
    expect(q.x0 >= -EPS && q.x1 <= 1 + EPS && q.y0 >= -EPS && q.y1 <= 1 + EPS && q.x1 - q.x0 > 0 && q.y1 - q.y0 > 0, `${label} ${p.id} rect`).toBe(true)
  }
  // Panel order and placement follow the areas: a cell left of (or above) another draws left of (or above) it, and no two overlap.
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (i === j) continue
      const a = areas[i]!, b = areas[j]!, p = placed[i]!.rect, q = placed[j]!.rect
      if (a.r < b.l) expect(p.x1, `${label} ${i} left of ${j}`).toBeLessThan(q.x0 + EPS)
      if (a.b < b.t) expect(p.y0, `${label} ${i} above ${j}`).toBeGreaterThan(q.y1 - EPS)
      const overlap = Math.min(p.x1, q.x1) - Math.max(p.x0, q.x0) > EPS && Math.min(p.y1, q.y1) - Math.max(p.y0, q.y0) > EPS
      expect(overlap, `${label} ${i} overlaps ${j}`).toBe(false)
    }
  }
}

it('generates and composes every variant, refusing only Left grids past 26 slots', () => {
  const tally = { equal: { ok: 0, refused: 0 }, all: { ok: 0, refused: 0 } }
  for (let n = 1; n <= 26; n++) {
    for (const choice of variants(n)) {
      const equal = choice.proportion === 'equal'
      let preset: LayoutPreset
      try { preset = layoutFor(choice, n) } catch (e) {
        expect((e as { code?: string }).code, `${JSON.stringify(choice)} for ${n}`).toBe('too-many-cells')
        expect(choice.kind === 'grid' && choice.lastRow === 'left', `${JSON.stringify(choice)} for ${n} refused`).toBe(true)
        const c = (choice as { columns: number }).columns
        expect(Math.ceil(n / c) * c, `${JSON.stringify(choice)} for ${n} capacity`).toBeGreaterThan(26)
        tally.all.refused++; if (equal) tally.equal.refused++
        continue
      }
      checkPreset(choice, n, preset)
      tally.all.ok++; if (equal) tally.equal.ok++
    }
  }
  expect(tally).toEqual({ equal: { ok: 1035, refused: 112 }, all: { ok: 2583, refused: 336 } })
}, 120_000)

it('caps the default gutter of a many-track Full exactly as raw compose does', () => {
  const { slots: _s, choice: _c, ...layout } = layoutFor({ kind: 'grid', columns: 4, lastRow: 'full' }, 7)
  const [a, b] = meta(compose(wrap(Array.from({ length: 7 }, () => fig()), layout)))
  expect(b!.rect.x0 - a!.rect.x1).toBeCloseTo(0.5 / 11, 12) // the default-gap cap over 12 tracks
})
