import type { Figure } from '../src/index'

/** mtcars as columns, written by bench/r/common.R. */
export type Mtcars = Record<'mpg' | 'cyl' | 'disp' | 'hp' | 'wt' | 'gear' | 'qsec' | 'vs', number[]>
export type PlotKey = 'p1' | 'p2' | 'p3' | 'p4' | 'p5l' | 'p6' | 'p3_bar' | 'p_guides' | 'p_guides_another' | 'p_l1' | 'p_l2'
export type Plots = Record<PlotKey, Figure>

type Obj = Record<string, unknown>

/** Baseline treatment on every axis: no grid, a #333333 frame, ticks outside. Mirrors theme_test() with panel.grid blank. */
const axis = (title: string, extra: Obj = {}): Obj => ({
  title: { text: title }, showgrid: false, zeroline: false, showline: true, mirror: true, linecolor: '#333333', ticks: 'outside', ...extra,
})
const figure = (title: string, data: Obj[], layout: Obj = {}): Figure => ({
  data: data.map(trace => ({ showlegend: false, ...trace })),
  layout: { title: { text: title }, plot_bgcolor: 'white', paper_bgcolor: 'white', ...layout },
})
const points = (x: number[], y: number[], marker: Obj = {}): Obj => ({ type: 'scatter', mode: 'markers', x, y, marker: { color: 'black', size: 6, ...marker } })

/** The bw treatment: applied with setAxisStyle to both axes of each treated panel. */
export const BW = { showgrid: true, gridcolor: '#ebebeb' } as const

/**
 * Plotly versions of patchwork's test plots (helper-setup.R and test-collect.R). p3 hides its colour bar, as
 * the layout fixtures do on both engines. p3_bar draws it (titled `mpg`); p_guides is p3_bar with a full-height
 * bar (R's null-unit key height); p_guides_another is p_guides titled `another`, as R's
 * `p_guides + labs(color = "another")`.
 */
export function makePlots(m: Mtcars): Plots {
  const p1 = figure('Plot 1', [points(m.mpg, m.disp)], { xaxis: axis('mpg'), yaxis: axis('disp') })
  const p2 = figure('Plot 2', [{ type: 'box', x: m.gear, y: m.disp, fillcolor: 'white', line: { color: '#333333', width: 1 }, marker: { color: 'black' } }],
    { xaxis: axis('gear'), yaxis: axis('disp') })
  const p3 = figure('Plot 3', [points(m.hp, m.wt, { color: m.mpg, colorscale: [[0, '#132B43'], [1, '#56B1F7']], showscale: false })],
    { xaxis: axis('hp'), yaxis: axis('wt') })

  // Plot 4: bars counting gear, faceted by cyl into three domain-split x axes sharing one y axis.
  const facets = [4, 6, 8]
  const gears = [...new Set(m.gear)].sort((a, b) => a - b)
  const top = Math.max(...facets.flatMap(c => gears.map(g => m.gear.filter((v, i) => v === g && m.cyl[i] === c).length)))
  const domains = [[0, 0.32], [0.34, 0.66], [0.68, 1]]
  const p4layout: Obj = { yaxis: axis('count', { range: [0, top * 1.05], anchor: 'x' }) }
  const p4data: Obj[] = facets.map((c, k) => {
    const id = k === 0 ? 'x' : `x${k + 1}`
    p4layout[k === 0 ? 'xaxis' : `xaxis${k + 1}`] = axis(k === 1 ? 'gear' : '', { domain: domains[k], anchor: 'y', range: [2.4, 5.6], ...(k > 0 && { matches: 'x' }) })
    const counts = gears.map(g => m.gear.filter((v, i) => v === g && m.cyl[i] === c).length)
    return { type: 'bar', x: gears.filter((_, i) => counts[i]! > 0), y: counts.filter(n => n > 0), xaxis: id, yaxis: 'y', marker: { color: '#595959' } }
  })
  p4layout.annotations = facets.map((c, k) => ({
    xref: `${k === 0 ? 'x' : `x${k + 1}`} domain`, yref: 'paper', x: 0.5, y: 1, yanchor: 'bottom', text: String(c), showarrow: false, font: { size: 11 },
  }))
  const p4 = figure('Plot 4', p4data, p4layout)

  const ticks = [100, 200, 300, 400]
  const p5l = figure('Plot 1', [points(m.mpg, m.disp)], {
    xaxis: axis('mpg'), yaxis: axis('disp', { tickvals: ticks, ticktext: ticks.map(v => `a long axis label signifying ${v}`) }),
  })
  const red = { tickfont: { color: 'red' } }
  const p6 = figure('Interrupting plot', [points(m.mpg, m.disp)], { xaxis: axis('mpg', red), yaxis: axis('disp', red) })
  const withBar = (colorbar: Obj): Figure => figure('Plot 3', [points(m.hp, m.wt, {
    color: m.mpg, colorscale: [[0, '#132B43'], [1, '#56B1F7']], showscale: true, colorbar,
  })], { xaxis: axis('hp'), yaxis: axis('wt') })
  const p3_bar = withBar({ title: { text: 'mpg' } })
  const p_guides = withBar({ title: { text: 'mpg' }, len: 1 })
  const p_guides_another = withBar({ title: { text: 'another' }, len: 1 })
  // R's p_l1 and p_l2 (common.R): cyl vs qsec coloured by as.factor(vs), untitled, with a two-entry legend.
  const byVs = (legendTitle: string): Figure => ({
    data: [0, 1].map((v, k) => points(m.cyl.filter((_, i) => m.vs[i] === v), m.qsec.filter((_, i) => m.vs[i] === v), { color: ['#F8766D', '#00BFC4'][k] }))
      .map((trace, k) => ({ ...trace, name: String(k), showlegend: true })),
    layout: { plot_bgcolor: 'white', paper_bgcolor: 'white', xaxis: axis('cyl'), yaxis: axis('qsec'), legend: { title: { text: legendTitle } } },
  })
  const p_l1 = byVs('as.factor(vs)')
  const p_l2 = byVs('a very looooooong legend title')
  return { p1, p2, p3, p4, p5l, p6, p3_bar, p_guides, p_guides_another, p_l1, p_l2 }
}
