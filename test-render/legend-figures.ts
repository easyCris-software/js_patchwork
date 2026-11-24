// The guides plan's M2 legend figures (Task 8): the Plotly counterparts of bench/r/legend-boxes.R's plots,
// drawn from the first twelve rows of mtcars. Entry names carry their variable so each legend can be told apart.
import type { Figure, Trace } from '../src/index'

const MT = {
  mpg: [21, 21, 22.8, 21.4, 18.7, 18.1, 14.3, 24.4, 22.8, 19.2, 26, 30.4],
  cyl: [6, 6, 4, 6, 8, 6, 8, 4, 4, 6, 4, 4],
  disp: [160, 160, 108, 258, 360, 225, 360, 146.7, 140.8, 167.6, 120.3, 95.1],
  hp: [110, 110, 93, 110, 175, 105, 245, 62, 95, 123, 91, 113],
  wt: [2.62, 2.875, 2.32, 3.215, 3.44, 3.46, 3.57, 3.19, 3.15, 3.44, 2.14, 1.513],
  qsec: [16.46, 17.02, 18.61, 19.44, 17.02, 20.22, 15.84, 20, 22.9, 18.3, 16.7, 16.9],
  vs: [0, 0, 1, 1, 0, 1, 0, 1, 1, 1, 0, 1],
  am: [1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 1, 1],
  gear: [4, 4, 4, 3, 3, 3, 3, 4, 4, 4, 5, 5],
}
type Column = keyof typeof MT
const HUES = ['#F8766D', '#00BA38', '#619CFF']

/** One marker trace per level of `by`, named `<by> <level>`, in ggplot2's default hues. */
function byLevel(x: Column, y: Column, by: Column, extra: (level: number, k: number) => Partial<Trace> = () => ({})): Trace[] {
  const levels = [...new Set(MT[by])].sort((a, b) => a - b)
  return levels.map((level, k) => {
    const rows = MT[by].flatMap((v, i) => (v === level ? [i] : []))
    return {
      type: 'scatter', mode: 'markers', name: `${by} ${level}`,
      x: rows.map(i => MT[x][i]), y: rows.map(i => MT[y][i]),
      marker: { color: levels.length === 2 ? ['#F8766D', '#00BFC4'][k] : HUES[k] },
      ...extra(level, k),
    }
  })
}
const axes = (x: string, y: string) => ({ xaxis: { title: { text: x } }, yaxis: { title: { text: y } } })

/** cyl vs qsec by vs (two entries). */
export const pA = (legend: Record<string, unknown> = {}): Figure => ({ data: byLevel('cyl', 'qsec', 'vs'), layout: { ...axes('cyl', 'qsec'), legend: { title: { text: 'vs' }, ...legend } } })
/** wt vs mpg by gear (three entries). */
export const pB = (): Figure => ({ data: byLevel('wt', 'mpg', 'gear'), layout: { ...axes('wt', 'mpg'), legend: { title: { text: 'gear' } } } })
/** hp vs disp by am (two entries). */
export const pC = (): Figure => ({ data: byLevel('hp', 'disp', 'am'), layout: { ...axes('hp', 'disp'), legend: { title: { text: 'am' } } } })
/** wt vs mpg by cyl (a legend), coloured by hp (one colour bar, on the first trace). */
export const pLB = (): Figure => {
  const range = { cmin: Math.min(...MT.hp), cmax: Math.max(...MT.hp) }
  const data = byLevel('wt', 'mpg', 'cyl', (level, k) => {
    const rows = MT.cyl.flatMap((v, i) => (v === level ? [i] : []))
    return { marker: { color: rows.map(i => MT.hp[i]), ...range, ...(k === 0 ? { colorbar: { title: { text: 'hp' } } } : { showscale: false }) } }
  })
  return { data, layout: { ...axes('wt', 'mpg'), legend: { title: { text: 'cyl' } } } }
}
/** mpg vs disp, one trace: no legend. */
export const p1 = (): Figure => ({ data: [{ type: 'scatter', mode: 'markers', x: MT.mpg, y: MT.disp }], layout: axes('mpg', 'disp') })
/** Two traces with long, ordinary entry names. */
export const pLong = (): Figure => ({
  data: [
    { type: 'scatter', mode: 'markers', name: 'Treatment group, high dose', x: MT.wt, y: MT.mpg, marker: { color: '#F8766D' } },
    { type: 'scatter', mode: 'markers', name: 'Treatment group, low dose', x: MT.wt, y: MT.qsec, marker: { color: '#00BFC4' } },
  ],
  layout: axes('wt', 'value'),
})
/** A default heatmap: one colour bar, never listed in a legend. */
export const heat = (): Figure => ({ data: [{ type: 'heatmap', z: [[1, 2, 3], [4, 5, 6]] }] })
