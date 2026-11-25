// v0.3 Task 13 (K15–17): the colour-bar truth table covers every trace type Plotly knows, or names why a type is
// excluded, so a Plotly upgrade that adds a trace type fails here until it gets a row.
import { describe, expect, it } from 'vitest'
import { compose } from '../src/index'
import { TRUTH_TABLE } from '../test/guides.cases'
import { openPage, useBrowser } from './serve'

useBrowser()

const subplot = (kind: string) => `draws on a ${kind} subplot, which compose refuses`
/** Trace types compose refuses (README, current limits), each with its reason. */
const EXCLUDED: Record<string, string> = {
  scatterpolar: subplot('polar'), scatterpolargl: subplot('polar'), barpolar: subplot('polar'),
  scatterternary: subplot('ternary'),
  scattersmith: subplot('smith'),
  scattergeo: subplot('geo'), choropleth: subplot('geo'),
  scattermap: subplot('map'), choroplethmap: subplot('map'), densitymap: subplot('map'),
  scattermapbox: subplot('mapbox'), choroplethmapbox: subplot('mapbox'), densitymapbox: subplot('mapbox'),
  scatter3d: subplot('3D'), surface: subplot('3D'), mesh3d: subplot('3D'), cone: subplot('3D'), streamtube: subplot('3D'), volume: subplot('3D'), isosurface: subplot('3D'),
  carpet: subplot('carpet'), scattercarpet: subplot('carpet'), contourcarpet: subplot('carpet'),
  splom: subplot('splom'),
  quiver: 'an arrow-field type added in plotly.js 4 (absent from 2.35.2); compose does not place it yet and refuses it',
  pointcloud: 'a WebGL type of plotly.js 2 only, removed in 3.0; compose refuses it',
  heatmapgl: 'a WebGL type of plotly.js 2 only, removed in 3.0; compose refuses it',
}

describe('the exclusion list', () => {
  it('names only trace types compose refuses', () => {
    for (const type of Object.keys(EXCLUDED)) {
      expect(() => compose([{ data: [{ type }] }]), type).toThrow(expect.objectContaining({ code: 'unsupported-subplot' }))
    }
  })
})

describe.each(['plotly2', 'plotly4'])('trace types with %s', bundle => {
  it('covers every Plotly trace type or excludes it by name', () =>
    openPage(`examples/browser/index.html?plotly=${bundle}`, () => (window as any).__composeReady || (window as any).__composeError, async page => {
      const types = await page.evaluate(() => Object.keys((window as any).Plotly.PlotSchema.get().traces) as string[])
      expect(types.length, 'Plotly lists its trace types').toBeGreaterThan(30)
      const covered = new Set(TRUTH_TABLE.map(row => (typeof row.trace.type === 'string' ? row.trace.type : 'scatter')))
      expect(types.filter(type => !covered.has(type) && !(type in EXCLUDED)), bundle).toEqual([])
    }))
})
