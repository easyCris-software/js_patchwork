import { describe, expect, it } from 'vitest'
import { EDITOR_CHECKS } from '../test-render/checks'
import { FEATURES } from './features'
import { feature, useHarness } from './harness'

useHarness()

const EDITOR = FEATURES.filter(f => f.area === 'editor')

it('has exactly one shared check per registered editor feature', () => {
  expect(Object.keys(EDITOR_CHECKS).sort()).toEqual(EDITOR.map(f => f.id).sort())
})

describe.each(['plotly2', 'plotly4'] as const)('editor walkthroughs with %s', bundle => {
  for (const { id } of EDITOR) {
    it(id, () => {
      const check = EDITOR_CHECKS[id]
      if (!check) throw new Error(`no shared check for ${id}`)
      return feature(id, bundle, 'editor', check.run, check.opts)
    })
  }
})
