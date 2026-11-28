// Fixtures for axis collection (axis-collection plan, Task 7): the bench's own plots, deep-frozen, and small helpers.
import { makePlots, type Mtcars } from '../../bench/plots'
import type { Figure, Layout } from '../../src/types'
import { deepFreeze } from '../helpers'

const m: Mtcars = {
  mpg: [21, 22.8, 18.7, 30.4, 15.2], cyl: [6, 4, 8, 4, 8], disp: [160, 108, 360, 75.7, 304],
  hp: [110, 93, 175, 52, 150], wt: [2.62, 2.32, 3.44, 1.62, 3.44], gear: [4, 4, 3, 4, 3],
  qsec: [16.46, 18.61, 17.02, 18.52, 17.3], vs: [0, 1, 0, 1, 0],
}
const plots = makePlots(m)
export const p1: Figure = deepFreeze(plots.p1)
export const p5l: Figure = deepFreeze(plots.p5l)
export const p6: Figure = deepFreeze(plots.p6)
export const size = { width: 960, height: 640 }

const withAxis = (figure: Figure, key: 'xaxis' | 'yaxis', extra: Layout): Figure =>
  deepFreeze({ ...figure, layout: { ...figure.layout, [key]: { ...(figure.layout?.[key] as Layout), ...extra } } })
export const logY = (figure: Figure) => withAxis(figure, 'yaxis', { type: 'log' })
export const categoryX = (figure: Figure) => withAxis(figure, 'xaxis', { type: 'category' })
export const fixedX = (figure: Figure, range: [number, number]) => withAxis(figure, 'xaxis', { type: 'linear', range })
export const formatted = (figure: Figure, tickformat: string) => withAxis(figure, 'yaxis', { tickformat })
export const xDomain = (figure: Figure, domain: [number, number]) => withAxis(figure, 'xaxis', { domain })
export const hiddenX = (figure: Figure) => withAxis(figure, 'xaxis', { showticklabels: false })
/** The same plot with other data, so its autorange differs. */
export const otherData = (figure: Figure): Figure => deepFreeze({ ...figure, data: figure.data.map(t => ({ ...t, x: [10, 20], y: [1, 2] })) })
export const shaped = (figure: Figure): Figure =>
  deepFreeze({ ...figure, layout: { ...figure.layout, shapes: [{ type: 'line', xref: 'x', yref: 'y', x0: 1, x1: 100, y0: 100, y1: 100 }] } })
