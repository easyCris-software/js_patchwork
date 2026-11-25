// The legend truth table (guides plan, M2): whether Plotly draws a legend for a figure drawn alone, and what it
// lists. Measured by rendering on plotly.js 2.35.2 and 4.3.0 (2026-11-24, identical on both); test-render/legends
// re-checks every row against the drawn legend on both bundles.
import type { Figure, Trace } from '../src/types'

const x = [1, 2], y = [1, 2], z = [[1, 2], [3, 4]]
const S = (extra: Partial<Trace> = {}): Trace => ({ type: 'scatter', x, y, ...extra })
const heat = (extra: Partial<Trace> = {}): Trace => ({ type: 'heatmap', z, ...extra })
const pie = (extra: Partial<Trace> = {}): Trace => ({ type: 'pie', labels: ['a', 'b'], values: [1, 2], ...extra })
const tree = (type: string): Trace => ({ type, labels: ['r', 'a'], parents: ['', 'r'] })
const box = (extra: Record<string, unknown> = {}) => ({ type: 'rect', x0: 1, x1: 2, y0: 1, y1: 2, name: 'box', showlegend: true, ...extra })
const ohlc = (type: string, name: string): Trace => ({ type, x, open: [1, 2], high: [2, 3], low: [0, 1], close: [2, 1], name })
/** Plotly's base64 typed-array spec, as plotly.py 6 writes numpy data. */
const f8 = (...values: number[]) => ({ dtype: 'f8', bdata: btoa(String.fromCharCode(...new Uint8Array(new Float64Array(values).buffer))) })

/** `lists`: the entries Plotly draws when it draws a legend (pie labels in any order), else []. */
export const LEGEND_TABLE: ReadonlyArray<{ name: string; figure: Figure; lists: string[] }> = [
  { name: 'single scatter', figure: { data: [S({ name: 'one' })] }, lists: [] },
  { name: 'two scatters', figure: { data: [S({ name: 'a' }), S({ name: 'b' })] }, lists: ['a', 'b'] },
  { name: 'a hidden-entry trace still counts', figure: { data: [S({ name: 'h', showlegend: false }), S({ name: 's' })] }, lists: ['s'] },
  { name: 'two showlegend:false', figure: { data: [S({ showlegend: false }), S({ showlegend: false })] }, lists: [] },
  { name: 'scatter + shape showlegend:true', figure: { data: [S({ name: 'one' })], layout: { shapes: [box()] } }, lists: ['one', 'box'] },
  { name: 'shape showlegend:true beside a heatmap', figure: { data: [heat()], layout: { shapes: [box()] } }, lists: ['box'] },
  { name: 'scatter + shape without showlegend', figure: { data: [S({ name: 'one' })], layout: { shapes: [box({ showlegend: undefined })] } }, lists: [] },
  { name: 'scatter + hidden shape', figure: { data: [S({ name: 'one' })], layout: { shapes: [box({ visible: false })] } }, lists: [] },
  { name: 'scatter + legendonly shape', figure: { data: [S({ name: 'one' })], layout: { shapes: [box({ visible: 'legendonly' })] } }, lists: ['one', 'box'] },
  { name: 'single scatter showlegend:true', figure: { data: [S({ name: 'one', showlegend: true })] }, lists: ['one'] },
  { name: 'single legendonly scatter showlegend:true', figure: { data: [S({ name: 'one', showlegend: true, visible: 'legendonly' })] }, lists: ['one'] },
  { name: 'heatmap alone', figure: { data: [heat()] }, lists: [] },
  { name: 'heatmap + scatter', figure: { data: [heat(), S({ name: 's' })] }, lists: [] },
  { name: 'two heatmaps', figure: { data: [heat(), heat()] }, lists: [] },
  { name: 'heatmap showlegend:true alone', figure: { data: [heat({ name: 'hm', showlegend: true })] }, lists: ['hm'] },
  { name: 'heatmap showlegend:true + scatter', figure: { data: [heat({ name: 'hm', showlegend: true }), S({ name: 's' })] }, lists: ['hm', 's'] },
  { name: 'contour + scatter', figure: { data: [{ type: 'contour', z }, S({ name: 's' })] }, lists: [] },
  { name: 'contour showlegend:true + scatter', figure: { data: [{ type: 'contour', z, name: 'c', showlegend: true }, S({ name: 's' })] }, lists: ['c', 's'] },
  { name: 'histogram2d showlegend:true', figure: { data: [{ type: 'histogram2d', x, y, name: 'h2', showlegend: true }] }, lists: ['h2'] },
  { name: 'histogram2dcontour showlegend:true', figure: { data: [{ type: 'histogram2dcontour', x: [1, 2, 2], y: [1, 2, 1], name: 'hc', showlegend: true }] }, lists: ['hc'] },
  { name: 'pie alone', figure: { data: [pie()] }, lists: ['a', 'b'] },
  { name: 'pie showlegend:false', figure: { data: [pie({ showlegend: false })] }, lists: [] },
  { name: 'funnelarea alone', figure: { data: [{ type: 'funnelarea', labels: ['a', 'b'], values: [2, 1] }] }, lists: ['a', 'b'] },
  { name: 'two treemaps', figure: { data: [tree('treemap'), tree('treemap')] }, lists: [] },
  { name: 'treemap showlegend:true + scatter', figure: { data: [{ ...tree('treemap'), showlegend: true }, S({ name: 's' })] }, lists: [] },
  { name: 'two sunbursts', figure: { data: [tree('sunburst'), tree('sunburst')] }, lists: [] },
  { name: 'two icicles', figure: { data: [tree('icicle'), tree('icicle')] }, lists: [] },
  { name: 'image showlegend:true + scatter', figure: { data: [{ type: 'image', z: [[[255, 0, 0]]], showlegend: true }, S({ name: 's' })] }, lists: [] },
  { name: 'parcoords showlegend:true + scatter', figure: { data: [{ type: 'parcoords', dimensions: [{ values: [1, 2] }], showlegend: true }, S({ name: 's' })] }, lists: [] },
  { name: 'table + scatter', figure: { data: [{ type: 'table', cells: { values: [[1]] } }, S({ name: 's' })] }, lists: [] },
  { name: 'indicator + scatter', figure: { data: [{ type: 'indicator', value: 1 }, S({ name: 's' })] }, lists: [] },
  { name: 'sankey + scatter', figure: { data: [{ type: 'sankey', node: { label: ['a', 'b'] }, link: { source: [0], target: [1], value: [1] } }, S({ name: 's' })] }, lists: [] },
  { name: 'layout.showlegend:false', figure: { data: [S({ name: 'a' }), S({ name: 'b' })], layout: { showlegend: false } }, lists: [] },
  { name: 'layout.showlegend:true single', figure: { data: [S({ name: 'one' })], layout: { showlegend: true } }, lists: ['one'] },
  { name: 'layout.showlegend:true with nothing listable', figure: { data: [heat()], layout: { showlegend: true } }, lists: [] },
  { name: 'legend.visible:false', figure: { data: [S({ name: 'a' }), S({ name: 'b' })], layout: { legend: { visible: false } } }, lists: [] },
  { name: 'visible:false does not count', figure: { data: [S({ name: 'h', visible: false }), S({ name: 's' })] }, lists: [] },
  { name: 'legendonly counts', figure: { data: [S({ name: 'h', visible: 'legendonly' }), S({ name: 's' })] }, lists: ['h', 's'] },
  { name: 'two bars', figure: { data: [{ type: 'bar', x, y, name: 'a' }, { type: 'bar', x, y, name: 'b' }] }, lists: ['a', 'b'] },
  { name: 'two boxes', figure: { data: [{ type: 'box', y, name: 'a' }, { type: 'box', y, name: 'b' }] }, lists: ['a', 'b'] },
  { name: 'two violins', figure: { data: [{ type: 'violin', y, name: 'a' }, { type: 'violin', y, name: 'b' }] }, lists: ['a', 'b'] },
  { name: 'two funnels', figure: { data: [{ type: 'funnel', x, y, name: 'a' }, { type: 'funnel', x, y, name: 'b' }] }, lists: ['a', 'b'] },
  { name: 'two waterfalls', figure: { data: [{ type: 'waterfall', x, y, name: 'a' }, { type: 'waterfall', x, y, name: 'b' }] }, lists: ['a', 'b'] },
  { name: 'two candlesticks', figure: { data: [ohlc('candlestick', 'c1'), ohlc('candlestick', 'c2')] }, lists: ['c1', 'c2'] },
  { name: 'two ohlc', figure: { data: [ohlc('ohlc', 'o1'), ohlc('ohlc', 'o2')] }, lists: ['o1', 'o2'] },
  { name: 'two histograms', figure: { data: [{ type: 'histogram', x, name: 'a' }, { type: 'histogram', x, name: 'b' }] }, lists: ['a', 'b'] },
  { name: 'two scattergl', figure: { data: [{ type: 'scattergl', x, y, name: 'a' }, { type: 'scattergl', x, y, name: 'b' }] }, lists: ['a', 'b'] },
  { name: 'one trace in a legend group', figure: { data: [S({ name: 'g', legendgroup: 'g' })] }, lists: [] },
  { name: 'two traces in one legend group', figure: { data: [S({ name: 'a', legendgroup: 'g' }), S({ name: 'b', legendgroup: 'g' })] }, lists: ['a', 'b'] },
  // A trace with no data is dropped by Plotly (its defaults set visible:false), so it neither counts nor lists
  // (M2 review L2, measured on both bundles); arrays holding only nulls still count.
  { name: 'scatter + empty scatter', figure: { data: [S({ name: 'one' }), { type: 'scatter', x: [], y: [], name: 'e' }] }, lists: [] },
  { name: 'scatter + scatter without data', figure: { data: [S({ name: 'one' }), { type: 'scatter', name: 'e' }] }, lists: [] },
  { name: 'scatter + scatter with x but an empty y', figure: { data: [S({ name: 'one' }), S({ name: 'two' }), { type: 'scatter', x, y: [], name: 'e' }] }, lists: ['one', 'two'] },
  { name: 'scatter + empty scatter showlegend:true', figure: { data: [S({ name: 'one' }), { type: 'scatter', x: [], y: [], name: 'e', showlegend: true }] }, lists: [] },
  { name: 'scatter + scatter of nulls', figure: { data: [S({ name: 'one' }), { type: 'scatter', x: [null], y: [null], name: 'n' }] }, lists: ['one', 'n'] },
  { name: 'scatter + scatter with y only', figure: { data: [S({ name: 'one' }), { type: 'scatter', y, name: 'y' }] }, lists: ['one', 'y'] },
  { name: 'bar + empty bar', figure: { data: [{ type: 'bar', x, y, name: 'a' }, { type: 'bar', x: [], y: [], name: 'e' }] }, lists: [] },
  { name: 'histogram + empty histogram', figure: { data: [{ type: 'histogram', x, name: 'a' }, { type: 'histogram', x: [], name: 'e' }] }, lists: [] },
  { name: 'box + empty box', figure: { data: [{ type: 'box', y, name: 'a' }, { type: 'box', y: [], name: 'e' }] }, lists: [] },
  { name: 'box + box with x only', figure: { data: [{ type: 'box', y, name: 'a' }, { type: 'box', x: [1], y: [], name: 'b' }] }, lists: ['a', 'b'] },
  { name: 'box + box from quartiles', figure: { data: [{ type: 'box', y, name: 'a' }, { type: 'box', q1: [1], median: [2], q3: [3], name: 'q' }] }, lists: ['a', 'q'] },
  { name: 'violin + empty violin', figure: { data: [{ type: 'violin', y, name: 'a' }, { type: 'violin', y: [], name: 'e' }] }, lists: [] },
  { name: 'candlestick + one without a close', figure: { data: [ohlc('candlestick', 'c1'), { ...ohlc('candlestick', 'c2'), close: [] }] }, lists: [] },
  { name: 'empty pie', figure: { data: [pie({ labels: [], values: [] })] }, lists: [] },
  { name: 'pie with labels but no values', figure: { data: [pie({ values: [] })] }, lists: [] },
  { name: 'pie with more labels than values', figure: { data: [pie({ labels: ['a', 'b'], values: [1] })] }, lists: ['a'] },
  // Pie slices as Plotly's calc draws them (v0.3 Task 8, K5, K6).
  { name: 'pie base64 values, no labels', figure: { data: [{ type: 'pie', values: f8(1, 2, 3) }] }, lists: ['0', '1', '2'] },
  { name: 'pie values with a negative and a non-number', figure: { data: [pie({ labels: ['a', 'b', 'c', 'd'], values: [1, -1, 'x', 2] })] }, lists: ['a', 'd'] },
  { name: 'pie values with a NaN', figure: { data: [pie({ labels: ['a', 'b', 'c'], values: [1, NaN, 2] })] }, lists: ['a', 'c'] },
  { name: 'pie label0 5 dlabel 2', figure: { data: [{ type: 'pie', values: [1, 1, 1], label0: 5, dlabel: 2 }] }, lists: ['5', '7', '9'] },
  { name: 'pie duplicate labels', figure: { data: [pie({ labels: ['A', 'A', 'B'], values: [1, 2, 3] })] }, lists: ['A', 'B'] },
  { name: 'pie duplicate labels summing below zero', figure: { data: [pie({ labels: ['A', 'A', 'B'], values: [1, -3, 3] })] }, lists: ['B'] },
  { name: 'pie empty label takes its index', figure: { data: [pie({ labels: ['', 'b'], values: [1, 2] })] }, lists: ['0', 'b'] },
  { name: 'two pies, same label, different groups', figure: { data: [pie({ labels: ['A'], values: [1], legendgroup: 'g1' }), pie({ labels: ['A'], values: [1], legendgroup: 'g2' })] }, lists: ['A', 'A'] },
  { name: 'empty heatmap showlegend:true + scatter', figure: { data: [{ type: 'heatmap', z: [], name: 'hm', showlegend: true }, S({ name: 's' })] }, lists: [] },
  { name: 'all-null heatmap showlegend:true + scatter', figure: { data: [{ type: 'heatmap', z: [[null]], name: 'hm', showlegend: true }, S({ name: 's' })] }, lists: [] },
  { name: 'histogram2d showlegend:true without y', figure: { data: [{ type: 'histogram2d', x, name: 'h2', showlegend: true }] }, lists: [] },
  // Base64 typed-array specs are data (M2 review fixes, reviewer A I1); an empty one is not.
  { name: 'scatter + scatter of base64 data', figure: { data: [S({ name: 'one' }), { type: 'scatter', x: f8(1, 2), y: f8(1, 2), name: 'b' }] }, lists: ['one', 'b'] },
  { name: 'scatter + scatter of base64 y only', figure: { data: [S({ name: 'one' }), { type: 'scatter', y: f8(1, 2), name: 'b' }] }, lists: ['one', 'b'] },
  { name: 'scatter + scatter of empty base64 data', figure: { data: [S({ name: 'one' }), { type: 'scatter', x: { dtype: 'f8', bdata: '' }, y: { dtype: 'f8', bdata: '' }, name: 'e' }] }, lists: [] },
  { name: 'box + box of base64 data', figure: { data: [{ type: 'box', y, name: 'a' }, { type: 'box', y: f8(1, 2, 3), name: 'b' }] }, lists: ['a', 'b'] },
]
