// v0.3 M2: Plotly's data rules, read from plotly.js 2.35.2 and 4.3.0 (identical on both).
import { describe, expect, it } from 'vitest'
import { dataLength, decodeTypedArraySpec, dropsForNoData } from '../src/data'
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

describe('drops for lack of data', () => {
  it("implements Plotly's drop rules for every case in DROP_TABLE", () => {
    const wrong = DROP_TABLE.filter(row => dropsForNoData(row.trace) !== row.dropped).map(row => `${row.name}: expected dropped ${row.dropped}`)
    expect(wrong).toEqual([])
  })
})
