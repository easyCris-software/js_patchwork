import type { AxisCollection, LayoutSpec } from '../types'

/** The values `LayoutSpec.axes` and `LayoutSpec.axisTitles` take. */
export const AXIS_COLLECTIONS: readonly AxisCollection[] = ['keep', 'collect', 'collect_x', 'collect_y']

export const isAxisCollection = (v: unknown): v is AxisCollection => (AXIS_COLLECTIONS as readonly unknown[]).includes(v)

/** Whether `setting` collects axes (or titles) of `letter`. */
export const collects = (setting: AxisCollection | undefined, letter: 'x' | 'y') =>
  setting === 'collect' || setting === `collect_${letter}`

/** A group's settings with their defaults: axes keep; titles follow axes unless set (spec §5). */
export function effectiveCollection(layout: LayoutSpec): { axes: AxisCollection; titles: AxisCollection } {
  const axes = layout.axes ?? 'keep'
  return { axes, titles: layout.axisTitles ?? axes }
}

/** The message for a value that is not one of the four (raw layouts and recipes share it). */
export const COLLECTION_EXPECTED = 'expected keep, collect, collect_x or collect_y'
