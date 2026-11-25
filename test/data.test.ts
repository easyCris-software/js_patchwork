// v0.3 M2: Plotly's data rules, read from plotly.js 2.35.2 and 4.3.0 (identical on both).
import { describe, expect, it } from 'vitest'
import { dataLength, dataValues, decodeTypedArraySpec, dropsForNoData, isNumeric } from '../src/data'
import { DROP_TABLE } from './drops.cases'

const b64 = (a: ArrayBufferView) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64')
const f8 = (values: number[], shape?: unknown) => ({ dtype: 'f8', bdata: b64(new Float64Array(values)), ...(shape === undefined ? {} : { shape }) })
const six = [1, 2, 3, 4, 5, 6]

describe('typed-array specs', () => {
  it('accepts typed-array specs exactly as Plotly does', () => {
    // An array shape is not a spec: Plotly reads the object as no data, and drops a heatmap whose z it is.
    expect(dataLength(f8(six, [2, 3]))).toBeUndefined()
    expect(dropsForNoData({ type: 'heatmap', z: f8(six, [2, 3]) })).toBe(true)
    // Plotly reads a text or number shape as String(shape).split(','), in numpy order (rows first).
    expect(dataLength(f8(six, '2, 3'))).toBe(2)
    expect(dropsForNoData({ type: 'heatmap', z: f8(six, '2, 3') })).toBe(false)
    expect(dataLength(f8(Array(24).fill(1), '2,3,4'))).toBe(2)
    expect(dataLength(f8(six, 6))).toBe(6)
    // One dimension: Plotly reads the whole buffer, whatever the shape says.
    expect(dataLength(f8([1, 2, 3], '6'))).toBe(3)
    expect(dataLength(f8([1, 2, 3], 6))).toBe(3)
    // Plotly's long dtype names are aliases of the short ones.
    expect(Array.from(decodeTypedArraySpec({ dtype: 'float64', bdata: b64(new Float64Array([1.5, -2])) })!)).toEqual([1.5, -2])
    expect(Array.from(decodeTypedArraySpec({ dtype: 'int32', bdata: b64(new Int32Array([7, -8])) })!)).toEqual([7, -8])
    expect(dataLength({ dtype: 'int32', bdata: b64(new Int32Array([7, -8])) })).toBe(2)
    expect(Array.from(decodeTypedArraySpec({ dtype: 'uint8c', bdata: b64(new Uint8ClampedArray([3, 255])) })!)).toEqual([3, 255])
    const aliases: Array<[string, ArrayBufferView & ArrayLike<number>]> = [
      ['uint8c', new Uint8ClampedArray([1, 2])], ['uint8', new Uint8Array([1, 2])], ['int8', new Int8Array([-1, 2])],
      ['uint16', new Uint16Array([1, 2])], ['int16', new Int16Array([-1, 2])], ['uint32', new Uint32Array([1, 2])],
      ['int32', new Int32Array([-1, 2])], ['float32', new Float32Array([0.5, 2])], ['float64', new Float64Array([0.25, 2])],
    ]
    for (const [dtype, values] of aliases) {
      expect(Array.from(decodeTypedArraySpec({ dtype, bdata: b64(values) })!), dtype).toEqual(Array.from(values))
      expect(dataLength({ dtype, bdata: b64(values) }), dtype).toBe(2)
    }
    // An unknown dtype is not decoded.
    expect(decodeTypedArraySpec({ dtype: 'f16', bdata: b64(new Float64Array([1])) })).toBeUndefined()
    // bdata may be an ArrayBuffer.
    expect(Array.from(decodeTypedArraySpec({ dtype: 'f8', bdata: new Float64Array([4, 5]).buffer })!)).toEqual([4, 5])
  })
})

// v0.3 Task 14: the mutation report's surviving mutants in src/data.ts.
describe('data edges the mutation report found untested', () => {
  it('reads only plain specs and real arrays as data', () => {
    for (const value of [null, undefined, 3, 'abc', { dtype: 'f8' }, { bdata: 'AAAA' }, { dtype: 8, bdata: 'AAAA' }, new DataView(new ArrayBuffer(8))]) {
      expect(dataLength(value), String(value)).toBeUndefined()
      expect(dataValues(value), String(value)).toBeUndefined()
    }
    expect(dataLength(new Float64Array(3))).toBe(3)
    expect(Array.from(dataValues(new Int8Array([1, -1]))!)).toEqual([1, -1])
  })

  it('counts a base64 spec by its bytes, padding and all', () => {
    expect(dataLength({ dtype: 'u1', bdata: b64(new Uint8Array([7])) })).toBe(1) // "Bw==": two padding characters
    expect(dataLength({ dtype: 'u1', bdata: b64(new Uint8Array([7, 8])) })).toBe(2) // "Bwg=": one
    // Plotly reads each shape part with +part: one that is not a number is a dimension of length 0 (M3 gate).
    expect(dataLength(f8([1, 2, 3, 4, 5], '2,x'))).toBe(2)
    expect(dataLength(f8([1, 2, 3, 4, 5], 'x,2'))).toBe(0)
  })

  it('decodes nothing from a buffer that is not a whole number of items', () => {
    expect(decodeTypedArraySpec({ dtype: 'f8', bdata: b64(new Uint8Array([1, 2, 3])) })).toBeUndefined()
    expect(decodeTypedArraySpec({ dtype: 'i2', bdata: new Uint8Array([1, 2, 3]).buffer })).toBeUndefined()
  })

  it("reads numbers as Plotly's fast-isnumeric does", () => {
    for (const yes of [0, -1.5, '3', ' 4 ', '1e3']) expect(isNumeric(yes), JSON.stringify(yes)).toBe(true)
    for (const no of [Number.NaN, Infinity, '', '   ', 'x', null, undefined, true, [1]]) expect(isNumeric(no), String(no)).toBe(false)
  })
})

describe('drops for lack of data', () => {
  it("implements Plotly's drop rules for every case in DROP_TABLE", () => {
    const wrong = DROP_TABLE.filter(row => dropsForNoData(row.trace) !== row.dropped).map(row => `${row.name}: expected dropped ${row.dropped}`)
    expect(wrong).toEqual([])
  })
})
