// The colour-bar truth table (guides plan, Design): which traces Plotly actually draws a colour bar for, and
// from which container. Measured by rendering on plotly.js 2.35.2 and 4.3.0 (2026-11-24); test-render/guides
// re-checks every row against the drawn `g.colorbar` count on both bundles.
import type { BarHost } from '../src/guides'
import type { Trace } from '../src/types'

const n = [1, 2, 3, 4]
const z = [[1, 2], [3, 4]]
const tree = { labels: ['r', 'a', 'b', 'c'], parents: ['', 'r', 'r', 'r'], values: [0, 1, 2, 3] }
const points = (count: number) => Array.from({ length: count }, (_, i) => i)
/** Plotly's base64 typed-array spec, as plotly.py 6 writes numpy data. */
const f8 = (...values: number[]) => ({ dtype: 'f8', bdata: btoa(String.fromCharCode(...new Uint8Array(new Float64Array(values).buffer))) })
const noMode = (count: number): Trace => ({ type: 'scatter', x: points(count), y: points(count), marker: { color: points(count), colorbar: {} } })

/** The console errors Plotly itself logs while drawing a row, by bundle (v0.3 Task 11, T25). */
export type PlotlyLogs = { plotly2?: RegExp; plotly4?: RegExp }
/** Plotly logs this, twice, while drawing a degenerate bar of NaN height; the bar is still drawn. */
const NAN_HEIGHT = /^Error: <rect> attribute height: Expected length, "NaN"\.$/
/** Measured 2026-11-25 on both bundles (probe ledgered under Task 11). */
const BOTH: PlotlyLogs = { plotly2: NAN_HEIGHT, plotly4: NAN_HEIGHT }
/** A histogram's degenerate bar: fixed in plotly.js 3.1.1 (#7534), so 4.3.0 logs nothing. */
const PLOTLY2: PlotlyLogs = { plotly2: NAN_HEIGHT }

/**
 * `plotlyLogs`: the errors Plotly logs drawing this degenerate bar, per bundle. The render tests require exactly
 * these: a tagged bundle must log at least one, each matching; every other row and bundle must log none.
 */
export const TRUTH_TABLE: ReadonlyArray<{ name: string; trace: Trace; hosts: BarHost[]; plotlyLogs?: PlotlyLogs }> = [
  { name: 'heatmap default', trace: { type: 'heatmap', z }, hosts: [''] },
  { name: 'heatmap legendonly', trace: { type: 'heatmap', z, visible: 'legendonly' }, hosts: [] },
  { name: 'heatmap visible:false', trace: { type: 'heatmap', z, visible: false }, hosts: [] },
  { name: 'heatmap showscale:false', trace: { type: 'heatmap', z, showscale: false }, hosts: [] },
  { name: 'contour default', trace: { type: 'contour', z }, hosts: [''] },
  { name: 'contour coloring:none', trace: { type: 'contour', z, contours: { coloring: 'none' } }, hosts: [] },
  { name: 'contour coloring:lines', trace: { type: 'contour', z, contours: { coloring: 'lines' } }, hosts: [''] },
  { name: 'histogram2d default', trace: { type: 'histogram2d', x: n, y: n }, hosts: [''] },
  { name: 'histogram2dcontour default', trace: { type: 'histogram2dcontour', x: n, y: n }, hosts: [''] },
  { name: 'histogram2dcontour coloring:none', trace: { type: 'histogram2dcontour', x: n, y: n, contours: { coloring: 'none' } }, hosts: [] },
  { name: 'scatter markers + colorbar{}', trace: { type: 'scatter', mode: 'markers', x: n, y: n, marker: { color: n, colorbar: {} } }, hosts: ['marker'] },
  { name: 'scatter lines + marker colorbar{}', trace: { type: 'scatter', mode: 'lines', x: n, y: n, marker: { color: n, colorbar: {} } }, hosts: [] },
  { name: 'scatter lines+markers + colorbar{}', trace: { type: 'scatter', mode: 'lines+markers', x: n, y: n, marker: { color: n, colorbar: {} } }, hosts: ['marker'] },
  { name: 'scatter text + colorbar{}', trace: { type: 'scatter', mode: 'text', text: 'a', x: n, y: n, marker: { color: n, colorbar: {} } }, hosts: [] },
  { name: 'scatter none + colorbar{}', trace: { type: 'scatter', mode: 'none', x: n, y: n, marker: { color: n, colorbar: {} } }, hosts: [] },
  { name: 'scatter no mode, 19 points', trace: noMode(19), hosts: ['marker'] },
  { name: 'scatter no mode, 20 points', trace: noMode(20), hosts: [] },
  { name: 'scatter no mode, 50 points', trace: noMode(50), hosts: [] },
  { name: 'scatter markers showscale:true', trace: { type: 'scatter', mode: 'markers', x: n, y: n, marker: { color: n, showscale: true } }, hosts: ['marker'] },
  { name: 'scatter markers showscale:true, no colours', trace: { type: 'scatter', mode: 'markers', x: n, y: n, marker: { showscale: true } }, hosts: ['marker'] },
  { name: 'scatter markers numeric only', trace: { type: 'scatter', mode: 'markers', x: n, y: n, marker: { color: n } }, hosts: [] },
  { name: 'scatter markers color:red + colorbar{}', trace: { type: 'scatter', mode: 'markers', x: n, y: n, marker: { color: 'red', colorbar: {} } }, hosts: ['marker'], plotlyLogs: BOTH },
  { name: 'scatter markers colorbar{} + showscale:false', trace: { type: 'scatter', mode: 'markers', x: n, y: n, marker: { color: n, colorbar: {}, showscale: false } }, hosts: [] },
  { name: 'scatter legendonly + colorbar{}', trace: { type: 'scatter', mode: 'markers', x: n, y: n, visible: 'legendonly', marker: { color: n, colorbar: {} } }, hosts: [] },
  { name: 'scatter opacity:0 helper (ggplotly)', trace: { type: 'scatter', mode: 'markers', x: [1], y: [1], opacity: 0, marker: { color: [0, 1], colorscale: 'Viridis', colorbar: {} } }, hosts: ['marker'] },
  { name: 'scattergl markers + colorbar{}', trace: { type: 'scattergl', mode: 'markers', x: n, y: n, marker: { color: n, colorbar: {} } }, hosts: ['marker'] },
  { name: 'bar marker + colorbar{}', trace: { type: 'bar', x: n, y: n, marker: { color: n, colorbar: {} } }, hosts: ['marker'] },
  { name: 'histogram marker + colorbar{}', trace: { type: 'histogram', x: n, marker: { color: n, colorbar: {} } }, hosts: ['marker'], plotlyLogs: PLOTLY2 },
  { name: 'funnel marker + colorbar{}', trace: { type: 'funnel', x: n, y: ['a', 'b', 'c', 'd'], marker: { color: n, colorbar: {} } }, hosts: [] },
  { name: 'treemap colors + colorscale', trace: { type: 'treemap', ...tree, marker: { colors: n, colorscale: 'Viridis' } }, hosts: [] },
  { name: 'treemap colors + colorbar{}', trace: { type: 'treemap', ...tree, marker: { colors: n, colorbar: {} } }, hosts: ['marker'] },
  { name: 'treemap colors + showscale:true', trace: { type: 'treemap', ...tree, marker: { colors: n, showscale: true } }, hosts: ['marker'] },
  { name: 'sunburst colors + colorbar{}', trace: { type: 'sunburst', ...tree, marker: { colors: n, colorbar: {} } }, hosts: ['marker'] },
  { name: 'icicle colors + showscale:true', trace: { type: 'icicle', ...tree, marker: { colors: n, showscale: true } }, hosts: ['marker'] },
  { name: 'parcoords line showscale:true', trace: { type: 'parcoords', dimensions: [{ values: n }, { values: n }], line: { color: n, showscale: true } }, hosts: ['line'] },
  { name: 'parcoords line colorbar{}', trace: { type: 'parcoords', dimensions: [{ values: n }, { values: n }], line: { color: n, colorbar: {} } }, hosts: ['line'] },
  { name: 'parcats line showscale:true', trace: { type: 'parcats', dimensions: [{ values: ['a', 'b', 'a', 'b'] }, { values: ['c', 'd', 'd', 'c'] }], line: { color: n, showscale: true } }, hosts: ['line'] },
  { name: 'box', trace: { type: 'box', y: n }, hosts: [] },
  { name: 'pie', trace: { type: 'pie', values: n }, hosts: [] },
  // A trace with no data is dropped by Plotly and draws no bar (M2 review L2, measured on both bundles).
  { name: 'heatmap z:[]', trace: { type: 'heatmap', z: [] }, hosts: [] },
  { name: 'heatmap z:[[]]', trace: { type: 'heatmap', z: [[]] }, hosts: [] },
  { name: 'heatmap all nulls', trace: { type: 'heatmap', z: [[null], [null]] }, hosts: [] },
  { name: 'heatmap one number among nulls', trace: { type: 'heatmap', z: [[null, 1]] }, hosts: [''] },
  { name: 'heatmap 1-D z with x and y', trace: { type: 'heatmap', z: [1, 2], x: [1, 2], y: [1, 1] }, hosts: [''] },
  { name: 'heatmap 1-D z without y', trace: { type: 'heatmap', z: [1, 2], x: [1, 2] }, hosts: [] },
  { name: 'contour z:[]', trace: { type: 'contour', z: [] }, hosts: [] },
  { name: 'histogram2d without y', trace: { type: 'histogram2d', x: n }, hosts: [] },
  { name: 'scatter markers + colorbar{}, no points', trace: { type: 'scatter', mode: 'markers', x: [], y: [], marker: { color: [], colorbar: {} } }, hosts: [] },
  // Plotly counts base64 points too: 30 of them without a mode draw lines only, so no marker bar (review P2).
  { name: 'scatter no mode, 30 base64 points', trace: { type: 'scatter', x: f8(...points(30)), y: f8(...points(30)), marker: { color: points(30), colorbar: {} } }, hosts: [] },
  { name: 'heatmap base64 z with shape', trace: { type: 'heatmap', z: { ...f8(1, 2, 3, 4), shape: '2,2' } }, hosts: [''] },
  { name: 'heatmap base64 1-D z with x and y', trace: { type: 'heatmap', z: f8(1, 2), x: [1, 2], y: [1, 1] }, hosts: [''] },
  { name: 'heatmap empty base64 z', trace: { type: 'heatmap', z: { dtype: 'f8', bdata: '', shape: '0,0' } }, hosts: [] },
  { name: 'histogram2d base64 x and y', trace: { type: 'histogram2d', x: f8(1, 2), y: f8(1, 2) }, hosts: [''] },
  // Every other trace type compose places draws no colour bar (v0.3 Task 13, schema completeness).
  { name: 'violin default', trace: { type: 'violin', y: [1, 2, 3] }, hosts: [] },
  { name: 'waterfall default', trace: { type: 'waterfall', x: [1, 2], y: [1, 2] }, hosts: [] },
  { name: 'candlestick default', trace: { type: 'candlestick', x: [1, 2], open: [1, 2], high: [2, 3], low: [0, 1], close: [2, 1] }, hosts: [] },
  { name: 'ohlc default', trace: { type: 'ohlc', x: [1, 2], open: [1, 2], high: [2, 3], low: [0, 1], close: [2, 1] }, hosts: [] },
  { name: 'image default', trace: { type: 'image', z: [[[255, 0, 0], [0, 255, 0]]] }, hosts: [] },
  { name: 'funnelarea default', trace: { type: 'funnelarea', labels: ['a', 'b'], values: [2, 1] }, hosts: [] },
  { name: 'sankey default', trace: { type: 'sankey', node: { label: ['a', 'b'] }, link: { source: [0], target: [1], value: [1] } }, hosts: [] },
  { name: 'table default', trace: { type: 'table', header: { values: ['a'] }, cells: { values: [[1]] } }, hosts: [] },
  { name: 'indicator default', trace: { type: 'indicator', mode: 'number', value: 3 }, hosts: [] },
]

/**
 * Shared colour axes (guides plan, M4; probes/probe-coloraxis*.mjs, identical on 2.35.2 and 4.3.0): `bars` is how
 * many colour bars Plotly draws for the figure, its traces' own and its colour axes' together. test-render/guides
 * re-checks every row on both bundles.
 */
const onAxis = (extra: Trace = {}): Trace => ({ type: 'heatmap', z, coloraxis: 'coloraxis', ...extra })
const axisLayout = { coloraxis: { colorscale: 'Viridis' } }
const fig4 = (data: Trace[], layout: Record<string, unknown> = axisLayout) => ({ data, layout })
const markersOn = (marker: Record<string, unknown>, extra: Trace = {}): Trace => ({ type: 'scatter', mode: 'markers', x: n, y: n, marker: { coloraxis: 'coloraxis', ...marker }, ...extra })
const tree4 = (type: string): Trace => ({ type, labels: ['r', 'a', 'b'], parents: ['', 'r', 'r'], values: [0, 1, 2], marker: { colors: [1, 2, 3], coloraxis: 'coloraxis' } })
/** `plotlyLogs`: as in TRUTH_TABLE. */
export const COLOUR_AXIS_TABLE: ReadonlyArray<{ name: string; figure: { data: Trace[]; layout: Record<string, unknown> }; bars: number; plotlyLogs?: PlotlyLogs }> = [
  // Only a scale Plotly accepts makes a scalar-coloured marker use its axis (v0.3 Task 9, T16).
  { name: 'scalar red marker, invalid scale name, axis ref', figure: fig4([markersOn({ color: 'red', colorscale: 'NotAScale' })]), bars: 0 },
  { name: "scalar red marker, 'viridis' lowercase, axis ref", figure: fig4([markersOn({ color: 'red', colorscale: 'viridis' })]), bars: 0 },
  { name: "scalar red marker, 'Viridis', axis ref", figure: fig4([markersOn({ color: 'red', colorscale: 'Viridis' })]), bars: 1, plotlyLogs: BOTH },
  { name: 'one heatmap on an axis', figure: fig4([onAxis()]), bars: 1 },
  { name: 'axis showscale:false', figure: fig4([onAxis()], { coloraxis: { colorscale: 'Viridis', showscale: false } }), bars: 0 },
  { name: 'two heatmaps share one axis', figure: fig4([onAxis(), onAxis({ z: [[5, 10]] })]), bars: 1 },
  { name: 'one of two legendonly', figure: fig4([onAxis({ visible: 'legendonly' }), onAxis({ z: [[5, 10]] })]), bars: 1 },
  { name: 'both legendonly', figure: fig4([onAxis({ visible: 'legendonly' }), onAxis({ visible: 'legendonly' })]), bars: 1, plotlyLogs: BOTH },
  { name: 'lone visible:false', figure: fig4([onAxis({ visible: false }), { type: 'scatter', x: n, y: n }]), bars: 0 },
  { name: 'lone legendonly', figure: fig4([onAxis({ visible: 'legendonly' }), { type: 'scatter', x: n, y: n }]), bars: 1, plotlyLogs: BOTH },
  { name: 'empty heatmap on an axis', figure: fig4([onAxis({ z: [] })]), bars: 0 },
  { name: 'axis no trace uses', figure: fig4([{ type: 'heatmap', z, showscale: false }], { coloraxis2: { colorscale: 'Viridis' } }), bars: 0 },
  { name: 'two axes', figure: fig4([onAxis(), onAxis({ z: [[5, 10]], coloraxis: 'coloraxis2' })], { coloraxis: {}, coloraxis2: { colorscale: 'Reds' } }), bars: 2 },
  { name: 'own showscale:false ignored on an axis', figure: fig4([onAxis({ showscale: false })]), bars: 1 },
  { name: 'own colorbar ignored on an axis', figure: fig4([onAxis({ colorbar: { title: { text: 'own' } } })]), bars: 1 },
  { name: 'an axis beside an own bar', figure: fig4([onAxis(), { type: 'heatmap', z }]), bars: 2 },
  { name: 'contour on an axis', figure: fig4([{ type: 'contour', z, coloraxis: 'coloraxis' }]), bars: 1 },
  { name: 'contour coloring:none on an axis', figure: fig4([{ type: 'contour', z, contours: { coloring: 'none' }, coloraxis: 'coloraxis' }]), bars: 0 },
  { name: 'histogram2d on an axis', figure: fig4([{ type: 'histogram2d', x: [1, 1, 2], y: [1, 2, 2], coloraxis: 'coloraxis' }]), bars: 1 },
  { name: 'invalid axis id coloraxis1', figure: fig4([{ type: 'heatmap', z, coloraxis: 'coloraxis1' }]), bars: 1 },
  { name: 'scatter marker colours on an axis', figure: fig4([markersOn({ color: n })]), bars: 1 },
  { name: 'scatter scalar colour on an axis', figure: fig4([markersOn({ color: 'red' })]), bars: 0 },
  { name: 'scatter scalar colour + colorbar on an axis', figure: fig4([markersOn({ color: 'red', colorbar: {} })]), bars: 1, plotlyLogs: BOTH },
  { name: 'scatter scalar colour + colorscale on an axis', figure: fig4([markersOn({ color: 'red', colorscale: 'Reds' })]), bars: 1, plotlyLogs: BOTH },
  { name: 'scatter scalar colour + cmin, cmax on an axis', figure: fig4([markersOn({ color: 'red', cmin: 0, cmax: 1 })]), bars: 1, plotlyLogs: BOTH },
  { name: 'lines-only scatter on an axis', figure: fig4([markersOn({ color: n }, { mode: 'lines' })]), bars: 0 },
  { name: 'scatter without mode, 25 points, on an axis', figure: fig4([{ type: 'scatter', x: points(25), y: points(25), marker: { color: points(25), coloraxis: 'coloraxis' } }]), bars: 0 },
  { name: 'scatter marker.line colours on an axis', figure: fig4([{ type: 'scatter', mode: 'markers', x: n, y: n, marker: { line: { color: n, coloraxis: 'coloraxis', width: 2 } } }]), bars: 1 },
  { name: 'scattergl on an axis', figure: fig4([markersOn({ color: n }, { type: 'scattergl' })]), bars: 1 },
  { name: 'bar on an axis', figure: fig4([{ type: 'bar', x: n, y: n, marker: { color: n, coloraxis: 'coloraxis' } }]), bars: 1 },
  { name: 'bar marker.line on an axis', figure: fig4([{ type: 'bar', x: n, y: n, marker: { line: { color: n, coloraxis: 'coloraxis', width: 2 } } }]), bars: 1 },
  { name: 'histogram on an axis', figure: fig4([{ type: 'histogram', x: n, marker: { color: n, coloraxis: 'coloraxis' } }]), bars: 1, plotlyLogs: PLOTLY2 },
  { name: 'funnel on an axis', figure: fig4([{ type: 'funnel', x: n, y: ['a', 'b', 'c', 'd'], marker: { color: n, coloraxis: 'coloraxis' } }]), bars: 0 },
  { name: 'treemap on an axis', figure: fig4([tree4('treemap')]), bars: 1 },
  { name: 'sunburst on an axis', figure: fig4([tree4('sunburst')]), bars: 1 },
  { name: 'parcoords line on an axis', figure: fig4([{ type: 'parcoords', dimensions: [{ values: n }, { values: n }], line: { color: n, coloraxis: 'coloraxis' } }]), bars: 1 },
  // plotly.py 6 writes numpy colours as base64 specs; Plotly uses the axis for them (M4 gate, reviewer A, measured).
  { name: 'plotly.py-style scatter, base64 colours on an axis', figure: fig4([{ type: 'scatter', mode: 'markers', x: f8(1, 2, 3), y: f8(1, 2, 3), marker: { color: f8(1, 2, 3), coloraxis: 'coloraxis' } }]), bars: 1 },
]
