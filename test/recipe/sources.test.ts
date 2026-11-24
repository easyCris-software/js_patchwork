import { expect, it } from 'vitest'
import { ownerKey, resolveOwner, resolveSource } from '../../src/recipe/sources'
import { fig } from '../helpers'

const lin = { type: 'linear' } as const

it('resolves a bare figure to its key as revision, and an entry to its own', () => {
  const f = fig()
  expect(resolveSource({ a: f }, 'a')).toEqual({ figure: f, revision: 'a', axisFacts: {} })
  expect(resolveSource({ a: { figure: f, revision: 'r2', axisFacts: { x: lin } } }, 'a')?.revision).toBe('r2')
  expect(resolveSource({}, 'a')).toBeUndefined()
  expect(resolveSource({}, 'constructor')).toBeUndefined()
})

it('keys owners by unique name or uid, else by revision and index', () => {
  const notes = [{ name: 'k' }, { name: 'd' }, { name: 'd' }, {}]
  expect([0, 1, 3].map(i => ownerKey('annotation', notes, i, 'r1'))).toEqual(['name:k', 'index:["r1",1]', 'index:["r1",3]'])
  expect(ownerKey('trace', [{ uid: 'u1' }], 0, 'r1')).toBe('uid:u1')
  expect(ownerKey('trace', [{ name: 'n' }], 0, 'r1')).toBe('index:["r1",0]')
  expect(ownerKey('shape', [{ name: '' }], 0, 'r1')).toBe('index:["r1",0]')
})

it('follows a uid through a reorder and refuses stale keys', () => {
  expect(resolveOwner('trace', [{ uid: 'u2' }, { uid: 'u1' }], 'uid:u1', 'r2')).toBe(1)
  expect(resolveOwner('trace', [{ uid: 'u1' }, { uid: 'u1' }], 'uid:u1', 'r2')).toBeUndefined()
  expect(resolveOwner('annotation', [{}, {}], 'index:["r1",1]', 'r2')).toBeUndefined()
  expect(resolveOwner('annotation', [{}], 'index:["r1",1]', 'r1')).toBeUndefined()
  expect(resolveOwner('annotation', [{}, { name: 'k' }], 'index:["r1",1]', 'r1')).toBe(1)
  expect(resolveOwner('shape', [{ name: 'k' }], 'name:k', 'r9')).toBe(0)
  expect(resolveOwner('annotation', [{}], 'index:not-json', 'r1')).toBeUndefined()
})
