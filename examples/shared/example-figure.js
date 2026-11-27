// The example figure the reader page shows and its "Edit this figure" link opens in the editor (editor usability §6).
// One call builds one set of figures, the builder tree over them and the source map holding those same objects, so
// `toRecipe(tree, sources)` finds each figure by identity. Everything is frozen: neither page can change what the
// other draws.

const deepFreeze = value => {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const key of Object.keys(value)) deepFreeze(value[key])
  }
  return value
}

/**
 * Growth and Decline stacked beside a tall Counts, tagged A, B, C. With `legend`, Counts draws its single-trace legend
 * (the guide acceptance variant, `?example=counts-legend`): `showlegend` on its layout and its trace.
 * @returns {{ tree: object, sources: { growth: object, decline: object, counts: object } }}
 */
export function makeExample(api, { legend = false } = {}) {
  const growth = {
    data: [{ type: 'scatter', mode: 'markers', name: 'A', x: [1, 2, 3, 4], y: [2, 4, 3, 5], marker: { color: 'rgb(220,0,0)', size: 10 } }],
    layout: { title: { text: 'Growth' } },
  }
  const decline = {
    data: [{ type: 'scatter', mode: 'markers', name: 'B', x: [1, 2, 3, 4], y: [5, 3, 4, 2], marker: { color: 'rgb(0,0,220)', size: 10 } }],
    layout: {
      title: { text: 'Decline' },
      xaxis: { range: [0, 5] }, yaxis: { range: [0, 6] },
      // A significance bracket in data coordinates.
      shapes: [{ type: 'path', xref: 'x', yref: 'y', path: 'M 1 5.3 L 1 5.6 L 3 5.6 L 3 5.3', line: { color: 'black', width: 2 }, name: 'sig_bracket_0' }],
    },
  }
  const counts = {
    data: [{ type: 'bar', name: 'C', x: ['p', 'q', 'r'], y: [3, 5, 4], marker: { color: 'rgb(0,170,0)' }, ...(legend && { showlegend: true }) }],
    layout: { title: { text: 'Counts' }, ...(legend && { showlegend: true }) },
  }
  const sources = { growth, decline, counts }
  const tree = api.annotate(api.row(api.column(growth, decline), counts), {
    tagLevels: 'A', title: 'Example', subtitle: 'Three panels', caption: 'Source: example data',
  })
  return deepFreeze({ tree, sources })
}

/** The example variant a page's query asks for: only `example=counts-legend` is known. */
export const exampleVariant = params => ({ legend: params.get('example') === 'counts-legend' })
