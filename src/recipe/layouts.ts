import { RecipeError } from './errors'

/** Where a grid's short last row sits (layout picker §2). API values use Plotly's `center`. */
export type LastRow = 'left' | 'center' | 'right' | 'full'
/** One track to each other track along the main split: `equal`, twice (`2:1`) or half (`1:2`). */
export type Proportion = 'equal' | '2:1' | '1:2'
/** The side the big plot of a featured shape stands on. */
export type FeaturedSide = 'left' | 'right' | 'top' | 'bottom'
/** A layout the picker can apply to a group of cells. Omitted options are `lastRow: 'left'` and `proportion: 'equal'`. */
export type LayoutChoice =
  | { kind: 'grid'; columns: number; lastRow?: LastRow; proportion?: Proportion }
  | { kind: 'featured'; side: FeaturedSide; proportion?: Proportion }
/** One entry of the catalogue: a shape, before its last row and proportion are chosen. */
export type LayoutFamily = { kind: 'grid'; columns: number } | { kind: 'featured'; side: FeaturedSide }

/**
 * What a choice draws for a number of cells. `design`, `widths`, `heights` and `free` are layout keys; `slots` and
 * `choice` are metadata, to be removed before the rest is used as a layout (`const { slots, choice, ...layout } = preset`):
 * a recipe's strict parsing refuses them as unknown layout keys.
 */
export interface LayoutPreset {
  /** Rows joined by `\n`; letter i is cell i, letters from the cell count on are fillable blanks, `#` is whitespace. */
  design: string
  /** One weight per column track, full length; absent for equal columns. */
  widths?: number[]
  /** One weight per row track, full length; absent for equal rows. */
  heights?: number[]
  /** Ascending zero-based design slot indices whose guides stay in their own cell (§7); absent when none. */
  free?: number[]
  /** Lettered areas: the cells plus fillable blanks. */
  slots: number
  /** The choice this preset draws, normalised within its family: defaults filled, a complete last row as `left`. */
  choice: LayoutChoice
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const MAX_SLOTS = LETTERS.length
const LAST_ROWS: readonly LastRow[] = ['left', 'center', 'right', 'full']
const PROPORTIONS: readonly Proportion[] = ['equal', '2:1', '1:2']
const SIDES: readonly FeaturedSide[] = ['left', 'right', 'top', 'bottom']
const KEYS = { grid: ['kind', 'columns', 'lastRow', 'proportion'], featured: ['kind', 'side', 'proportion'] } as const

const bad = (message: string): never => { throw new RecipeError('bad-value', message) }
const isCount = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 1 && (n as number) <= MAX_SLOTS

/**
 * The shapes the picker offers for `n` cells, in order: grids of 1 to min(n, 4) columns, one row when n > 4, then the
 * four featured sides when 3 ≤ n ≤ 6. None for fewer than one or more than 26 cells. A family can still have a variant
 * `layoutFor` refuses (26 cells in four columns need 28 slots on the left, 26 on the right).
 */
export function layoutChoices(n: number): LayoutFamily[] {
  if (!isCount(n)) return []
  const out: LayoutFamily[] = []
  for (let columns = 1; columns <= Math.min(n, 4); columns++) out.push({ kind: 'grid', columns })
  if (n > 4) out.push({ kind: 'grid', columns: n })
  if (n >= 3 && n <= 6) for (const side of SIDES) out.push({ kind: 'featured', side })
  return out
}

/** The validated cell count: `need-cells` for none, `too-many-cells` past 26, `bad-value` for anything else not a count. */
function checkCount(n: unknown): number {
  if (n === 0) throw new RecipeError('need-cells', 'There are no plots to lay out here.')
  if (!Number.isSafeInteger(n) || (n as number) < 0) bad(`Expected a number of plots, got ${String(n)}.`)
  if ((n as number) > MAX_SLOTS) throw new RecipeError('too-many-cells', `This group has ${n as number} plots; a layout holds at most ${MAX_SLOTS}.`)
  return n as number
}

type Normalised =
  | { kind: 'grid'; columns: number; lastRow: LastRow; proportion: Proportion }
  | { kind: 'featured'; side: FeaturedSide; proportion: Proportion }

/** The choice with its defaults filled, or `bad-value`: an unknown kind or key, an option of the other kind, a bad value. */
function checkChoice(choice: unknown, n: number): Normalised {
  if (typeof choice !== 'object' || choice === null || Array.isArray(choice)) return bad('Expected a layout choice.')
  const c = choice as Record<string, unknown>
  if (c.kind !== 'grid' && c.kind !== 'featured') return bad(`Unknown layout kind "${String(c.kind)}".`)
  const kind = c.kind
  for (const key of Object.keys(c)) {
    if (c[key] !== undefined && !(KEYS[kind] as readonly string[]).includes(key)) bad(`A ${kind} layout has no "${key}" option.`)
  }
  const proportion = c.proportion === undefined ? 'equal' : c.proportion
  if (!PROPORTIONS.includes(proportion as Proportion)) bad(`Unknown proportion "${String(proportion)}"; expected equal, 2:1 or 1:2.`)
  if (kind === 'featured') {
    if (!SIDES.includes(c.side as FeaturedSide)) bad(`Unknown featured side "${String(c.side)}"; expected left, right, top or bottom.`)
    return { kind, side: c.side as FeaturedSide, proportion: proportion as Proportion }
  }
  if (!Number.isSafeInteger(c.columns) || (c.columns as number) < 1 || (c.columns as number) > n) bad(`Columns must be a whole number from 1 to ${n}.`)
  const lastRow = c.lastRow === undefined ? 'left' : c.lastRow
  if (!LAST_ROWS.includes(lastRow as LastRow)) bad(`Unknown last row "${String(lastRow)}"; expected left, center, right or full.`)
  return { kind, columns: c.columns as number, lastRow: lastRow as LastRow, proportion: proportion as Proportion }
}

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b))
/** The first track's weight and every other track's: twice (`2:1`) or half (`1:2`) the others. */
const WEIGHTS: Record<Exclude<Proportion, 'equal'>, [number, number]> = { '2:1': [2, 1], '1:2': [1, 2] }

/** A grid of `columns` for `n` cells: complete rows, then the last row placed as `lastRow` (§2). */
function gridPreset(n: number, choice: Extract<Normalised, { kind: 'grid' }>): LayoutPreset {
  const c = choice.columns, r = Math.ceil(n / c), k = n - (r - 1) * c
  const lastRow: LastRow = k === c ? 'left' : choice.lastRow
  const { proportion } = choice
  if (lastRow === 'center' && proportion !== 'equal') bad('A centred last row needs equal columns.')
  if (n === 1 && proportion !== 'equal') bad('One plot has no proportions to set.')
  const slots = lastRow === 'left' ? r * c : n
  if (slots > MAX_SLOTS) throw new RecipeError('too-many-cells', `This layout needs ${slots} slots; a layout holds at most ${MAX_SLOTS}.`)
  const odd = (c - k) % 2 === 1
  const tracks = lastRow === 'full' ? (c * k) / gcd(c, k) : lastRow === 'center' && odd ? 2 * c : c
  const per = tracks / c
  const rows: string[] = []
  for (let i = 0; i < r - 1; i++) rows.push(Array.from({ length: c }, (_, j) => LETTERS[i * c + j]!.repeat(per)).join(''))
  const first = (r - 1) * c
  const letters = (count: number, span: number) => Array.from({ length: count }, (_, j) => LETTERS[first + j]!.repeat(span)).join('')
  const spare = c - k
  rows.push(
    lastRow === 'left' ? letters(c, 1)
      : lastRow === 'right' ? '#'.repeat(spare) + letters(k, 1)
        : lastRow === 'full' ? letters(k, tracks / k)
          : odd ? '#'.repeat(spare) + letters(k, 2) + '#'.repeat(spare)
            : '#'.repeat(spare / 2) + letters(k, 1) + '#'.repeat(spare / 2),
  )
  const preset: LayoutPreset = { design: rows.join('\n'), slots, choice: { kind: 'grid', columns: c, lastRow, proportion } }
  if (proportion !== 'equal') {
    const [first, other] = WEIGHTS[proportion]
    // Several columns: the first column against each other, each column's tracks carrying its weight. One column: rows.
    if (c > 1) preset.widths = Array.from({ length: tracks }, (_, t) => (Math.floor(t / per) === 0 ? first : other))
    else preset.heights = Array.from({ length: r }, (_, t) => (t === 0 ? first : other))
  }
  // A short centred or full-width row keeps its own guide space, so it never widens the plots above it (§7).
  if ((lastRow === 'center' || lastRow === 'full') && k < c) preset.free = Array.from({ length: k }, (_, j) => first + j)
  return preset
}

/** One big plot (the first cell, or the last for right and bottom) beside or above the other n − 1 in one line (§2). */
function featuredPreset(n: number, choice: Extract<Normalised, { kind: 'featured' }>): LayoutPreset {
  if (n < 3 || n > 6) bad('A featured layout needs 3 to 6 plots.')
  const m = n - 1, { side, proportion } = choice
  const others = (from: number) => LETTERS.slice(from, from + m)
  const design =
    side === 'left' ? Array.from({ length: m }, (_, i) => `A${LETTERS[i + 1]}`).join('\n')
      : side === 'right' ? Array.from({ length: m }, (_, i) => `${LETTERS[i]}${LETTERS[m]}`).join('\n')
        : side === 'top' ? `${'A'.repeat(m)}\n${others(1)}`
          : `${others(0)}\n${LETTERS[m]!.repeat(m)}`
  const preset: LayoutPreset = { design, slots: n, choice: { kind: 'featured', side, proportion } }
  if (proportion !== 'equal') {
    // The big plot's track against the strip's: first for left and top, last for right and bottom.
    const [big, strip] = WEIGHTS[proportion]
    const weights = side === 'left' || side === 'top' ? [big, strip] : [strip, big]
    if (side === 'left' || side === 'right') preset.widths = weights
    else preset.heights = weights
  }
  // Featured bottom draws what a full last row draws at equal weights, so it isolates its spanning slot the same way.
  if (side === 'bottom') preset.free = [m]
  return preset
}

/**
 * The design, weights and isolated slots `choice` draws for `n` cells (spec §2). Validates first: `need-cells` for no
 * cells, `too-many-cells` past 26 cells or when the variant needs more than 26 slots, `bad-value` for an invalid count
 * or choice. Pure: the same choice and count always give the same preset.
 */
export function layoutFor(choice: LayoutChoice, n: number): LayoutPreset {
  const count = checkCount(n)
  const normalised = checkChoice(choice, count)
  return normalised.kind === 'featured' ? featuredPreset(count, normalised) : gridPreset(count, normalised)
}
