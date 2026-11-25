// v0.3 M2: when Plotly drops a trace for lack of data (its defaults set `visible: false`). Each `dropped` value was
// read from plotly.js 2.35.2 and 4.3.0 defaults, and test-render/drops.test.ts pins every row with Plotly.validate.
import type { Trace } from '../src/types'

const b64 = (a: ArrayBufferView) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64')
const spec = (dtype: string, a: ArrayBufferView, shape?: unknown) => ({ dtype, bdata: b64(a), ...(shape === undefined ? {} : { shape }) })

export const DROP_TABLE: ReadonlyArray<{ name: string; trace: Trace; dropped: boolean }> = [
  { name: 'heatmap 2-D f8 spec, all NaN', trace: { type: 'heatmap', z: spec('f8', new Float64Array([NaN, NaN, NaN, NaN]), '2,2') }, dropped: true },
  { name: 'heatmap 2-D f8 spec, one finite', trace: { type: 'heatmap', z: spec('f8', new Float64Array([NaN, NaN, NaN, 4]), '2,2') }, dropped: false },
  { name: 'heatmap 2-D i4 spec, 2x2', trace: { type: 'heatmap', z: spec('i4', new Int32Array([1, 2, 3, 4]), '2,2') }, dropped: false },
  { name: 'heatmap spec with an array shape', trace: { type: 'heatmap', z: spec('f8', new Float64Array([1, 2, 3, 4]), [2, 2]) }, dropped: true },
  { name: 'heatmap 3-D f8 spec', trace: { type: 'heatmap', z: spec('f8', new Float64Array([1, 2, 3, 4]), '1,2,2') }, dropped: true },
  { name: 'heatmap 1-D f8 spec with x and y', trace: { type: 'heatmap', x: [1, 2], y: [1, 2], z: spec('f8', new Float64Array([1, 2])) }, dropped: false },
  { name: 'heatmap 1-D f8 spec without x and y', trace: { type: 'heatmap', z: spec('f8', new Float64Array([1, 2])) }, dropped: true },
  { name: "heatmap spec with shape '0,3'", trace: { type: 'heatmap', z: spec('f8', new Float64Array([]), '0,3') }, dropped: true },
  { name: 'heatmap 2-D f4 spec, one finite', trace: { type: 'heatmap', z: spec('f4', new Float32Array([NaN, 1, NaN, NaN]), '2,2') }, dropped: false },
  { name: 'heatmap 2-D float32 spec, one finite', trace: { type: 'heatmap', z: spec('float32', new Float32Array([NaN, 1, NaN, NaN]), '2,2') }, dropped: false },
  { name: 'heatmap 2-D int16 spec', trace: { type: 'heatmap', z: spec('int16', new Int16Array([1, 2, 3, 4]), '2,2') }, dropped: false },
  // v0.3 Task 14: rows the mutation report showed no test held.
  { name: 'heatmap without z', trace: { type: 'heatmap', x: [1, 2], y: [1, 2] }, dropped: true },
  // M3 gate (reviewer A): a shape part that is not a number is a dimension of length 0 to Plotly, not "no shape".
  { name: "heatmap spec with shape '2,x' and x, y", trace: { type: 'heatmap', x: [1, 2], y: [1, 2], z: spec('f8', new Float64Array([1, 2, 3, 4]), '2,x') }, dropped: true },
  { name: "heatmap i4 spec with shape '0,3'", trace: { type: 'heatmap', z: spec('i4', new Int32Array([1, 2, 3]), '0,3') }, dropped: true },
  { name: "heatmap i4 spec with shape '2,0'", trace: { type: 'heatmap', z: spec('i4', new Int32Array([1, 2]), '2,0') }, dropped: true },
  { name: 'heatmap 1-D f8 spec with x only', trace: { type: 'heatmap', x: [1, 2], z: spec('f8', new Float64Array([1, 2])) }, dropped: true },
  { name: 'heatmap 1-D z with an empty x', trace: { type: 'heatmap', x: [], y: [1, 2], z: [1, 2] }, dropped: true },
  { name: "heatmap spec with shape '0,2' and data", trace: { type: 'heatmap', z: spec('f8', new Float64Array([1, 2, 3, 4]), '0,2') }, dropped: true },
  { name: 'heatmap 1x1 spec whose finite value lies past its cell', trace: { type: 'heatmap', z: spec('f8', new Float64Array([NaN, 5]), '1,1') }, dropped: true },
  { name: 'heatmap z with a row that is not an array', trace: { type: 'heatmap', z: [[1], 2] }, dropped: true },
  { name: 'untyped trace without data', trace: { x: [] }, dropped: true },
  { name: 'waterfall without data', trace: { type: 'waterfall', x: [], y: [] }, dropped: true },
  { name: 'funnel without data', trace: { type: 'funnel', y: [] }, dropped: true },
  { name: 'bar with x only', trace: { type: 'bar', x: [1, 2] }, dropped: false },
  { name: 'sunburst without labels', trace: { type: 'sunburst', parents: ['', 'A'], values: [1, 2] }, dropped: true },
  { name: 'sunburst with labels and parents', trace: { type: 'sunburst', labels: ['A', 'B'], parents: ['', 'A'] }, dropped: false },
  { name: 'treemap with empty parents', trace: { type: 'treemap', labels: ['A', 'B'], parents: [] }, dropped: true },
  { name: 'icicle with empty labels', trace: { type: 'icicle', labels: [], parents: ['', 'A'] }, dropped: true },
  { name: 'parcoords with no dimensions', trace: { type: 'parcoords', dimensions: [] }, dropped: true },
  { name: 'parcoords without dimensions', trace: { type: 'parcoords' }, dropped: true },
  { name: 'parcoords with one dimension', trace: { type: 'parcoords', dimensions: [{ label: 'a', values: [1, 2, 3] }] }, dropped: false },
  { name: 'histogram, only y, vertical', trace: { type: 'histogram', y: [2, 3, 4], orientation: 'v' }, dropped: true },
  { name: 'histogram, only x, horizontal', trace: { type: 'histogram', x: [2, 3, 4], orientation: 'h' }, dropped: true },
  { name: 'histogram, only y', trace: { type: 'histogram', y: [2, 3, 4] }, dropped: false },
  { name: 'histogram, empty x and y, horizontal', trace: { type: 'histogram', x: [], y: [2, 3, 4], orientation: 'h' }, dropped: true },
  { name: 'histogram, x omitted, y, horizontal', trace: { type: 'histogram', y: [2, 3, 4], orientation: 'h' }, dropped: false },
  { name: 'pie with only zero values', trace: { type: 'pie', labels: ['a', 'b'], values: [0, 0] }, dropped: true },
  { name: 'pie with a negative and a positive value', trace: { type: 'pie', labels: ['a', 'b'], values: [-1, 2] }, dropped: false },
  { name: 'pie with labels only', trace: { type: 'pie', labels: ['a', 'b'] }, dropped: false },
  { name: 'pie with base64 f8 values and no labels', trace: { type: 'pie', values: spec('f8', new Float64Array([1, 2, 3])) }, dropped: false },
  { name: 'funnelarea with only negative values', trace: { type: 'funnelarea', labels: ['a', 'b'], values: [-1, -2] }, dropped: true },
]
