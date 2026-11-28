// Source figures for the editor demo. Plain Plotly figure JSON.

/** The three acceptance sources: A a titled scatter, B bars with an overlaying y2, C two lines. */
export function sources() {
  return {
    a: {
      data: [{ type: 'scatter', mode: 'markers', name: 'T1', uid: 'u-t1', x: [1, 2, 3, 4], y: [2, 4, 3, 5] }],
      layout: { title: { text: 'Treatment response' } },
    },
    b: {
      data: [
        { type: 'bar', name: 'D1', x: ['lo', 'mid', 'hi'], y: [1, 3, 2], marker: { color: '#1f77b4' } },
        { type: 'scatter', mode: 'lines', name: 'D2', x: ['lo', 'mid', 'hi'], y: [10, 30, 20], yaxis: 'y2' },
      ],
      layout: { yaxis2: { overlaying: 'y', side: 'right' } },
    },
    c: {
      data: [
        { type: 'scatter', mode: 'lines', name: 'L1', uid: 'c1', x: [1, 2, 3, 4], y: [1, 3, 2, 4] },
        { type: 'scatter', mode: 'lines', name: 'L2', uid: 'c2', x: [1, 2, 3, 4], y: [4, 2, 3, 1] },
      ],
    },
  }
}

/**
 * One framed scatter with titled axes, for axis collection (axis-collection plan, Tasks 10-11): `f` three times and
 * `g`, an identical copy under its own key, so a source refresh can change one panel alone.
 */
export function collectSources() {
  const axis = title => ({ title: { text: title }, showgrid: false, zeroline: false, showline: true, mirror: true, linecolor: '#333333', ticks: 'outside' })
  const framed = () => ({
    data: [{ type: 'scatter', mode: 'markers', showlegend: false, x: [21, 22.8, 18.7, 30.4, 15.2], y: [160, 108, 360, 75.7, 304], marker: { color: 'black', size: 6 } }],
    layout: { title: { text: 'Plot 1' }, xaxis: axis('mpg'), yaxis: axis('disp') },
  })
  return { f: framed(), g: framed() }
}

/** One scatter whose x axis has a fixed range, for the range-ownership test. */
export function rangedSources() {
  return { r: { data: [{ type: 'scatter', mode: 'markers', x: [0, 5, 10], y: [1, 3, 2] }], layout: { xaxis: { range: [0, 10] } } } }
}

/** Two sources with the same single black bar, Ctl, for collected legends. */
export function collectedSources() {
  const bar = () => ({ data: [{ type: 'bar', name: 'Ctl', x: ['a'], y: [1], marker: { color: '#000' } }] })
  return { k: bar(), m: bar() }
}

/** A plot with its own legend (Low, High) beside a heatmap with its colour bar (Level), for guide drags. */
export function barSources() {
  return {
    l: {
      data: [
        { type: 'scatter', mode: 'markers', name: 'Low', x: [1, 2, 3], y: [1, 2, 1], marker: { color: '#1f77b4' } },
        { type: 'scatter', mode: 'markers', name: 'High', x: [1, 2, 3], y: [3, 2, 3], marker: { color: '#d62728' } },
      ],
    },
    // A bar shorter than its plot, so a drag can move it down without leaving the figure (auto-margin would then move the plot).
    h: { data: [{ type: 'heatmap', z: [[1, 2, 3], [3, 1, 2], [2, 3, 1]], showlegend: false, colorbar: { title: { text: 'Level' }, len: 0.6 } }] },
  }
}

/** A heatmap on a shared colour axis (with its bar) beside a plain scatter, for colour-axis bar drags. */
export function axisSources() {
  return {
    v: {
      data: [{ type: 'heatmap', z: [[1, 2, 3], [3, 1, 2], [2, 3, 1]], coloraxis: 'coloraxis' }],
      layout: { coloraxis: { colorscale: 'Viridis', colorbar: { title: { text: 'Shared' }, len: 0.6 } } },
    },
    w: { data: [{ type: 'scatter', mode: 'markers', x: [1, 2, 3], y: [2, 1, 3] }] },
  }
}

/** A heatmap whose long y-axis labels make Plotly widen the left margin (automargin), with its colour bar (review P2). */
export function marginSources() {
  const labels = ['A rather long category label, number one', 'A rather long category label, number two', 'A rather long category label, number three']
  return {
    m: {
      data: [{ type: 'heatmap', y: labels, z: [[1, 2, 3], [3, 1, 2], [2, 3, 1]], colorbar: { title: { text: 'Level' }, len: 0.5 } }],
      layout: { yaxis: { automargin: true } },
    },
  }
}

/**
 * The same long y labels without Plotly's automargin, so only js-patchwork's own margin sizing can make room for them
 * (auto-margins plan, Task 6); `short` swaps in short labels for the same plot.
 */
export function coreMarginSources(short = false) {
  const labels = short ? ['one', 'two', 'three'] : ['A rather long category label, number one', 'A rather long category label, number two', 'A rather long category label, number three']
  return {
    m: {
      data: [{ type: 'heatmap', y: labels, z: [[1, 2, 3], [3, 1, 2], [2, 3, 1]], colorbar: { title: { text: 'Level' }, len: 0.5 } }],
      layout: { yaxis: { automargin: false } },
    },
  }
}

/** Two pies sharing the label Control, and a scatter panel with a shape and a trace in one legend group. */
export function pieSources() {
  const pie = () => ({ data: [{ type: 'pie', labels: ['Control', 'Dose'], values: [1, 2] }] })
  return {
    p: pie(),
    q: pie(),
    g: {
      data: [{ type: 'scatter', mode: 'markers', name: 'Points', legendgroup: 'g', x: [1, 2, 3], y: [1, 3, 2] }],
      layout: { shapes: [{ type: 'line', name: 'Limit', legendgroup: 'g', showlegend: true, xref: 'x', yref: 'y', x0: 1, x1: 3, y0: 2, y1: 2 }] },
    },
  }
}

/**
 * A WebGL scatter beside a sankey (editor usability, Task 5): the scatter drags by its body in Arrange; the sankey
 * keeps its own node drag, and its grip moves it.
 */
export function nativeSources() {
  const x = Array.from({ length: 50 }, (_, i) => i)
  return {
    w: { data: [{ type: 'scattergl', mode: 'markers', x, y: x.map(i => Math.sin(i / 6)) }], layout: { title: { text: 'WebGL' } } },
    s: {
      data: [{ type: 'sankey', node: { label: ['Source', 'Left', 'Right'], pad: 20 }, link: { source: [0, 0], target: [1, 2], value: [3, 2] } }],
      layout: { title: { text: 'Flows' } },
    },
    u: {
      data: [{ type: 'sunburst', labels: ['All', 'A', 'B', 'A1', 'A2'], parents: ['', 'All', 'All', 'A', 'A'], values: [10, 6, 4, 3, 3], branchvalues: 'total' }],
      layout: { title: { text: 'Parts' } },
    },
  }
}

/**
 * A horizontal legend of twelve short names and one long one, beside a plain plot (final review I2): Plotly lays a
 * wrapped horizontal legend out in columns as wide as its widest item, so it draws taller than estimated.
 */
export function wrappedLegendSources() {
  const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'a much longer series name here']
  return {
    w: { data: names.map((name, k) => ({ type: 'scatter', mode: 'markers', x: [1, 2], y: [k, k + 1], name })), layout: { legend: { orientation: 'h' } } },
    o: { data: [{ type: 'scatter', x: [1, 2], y: [1, 2] }] },
  }
}

/**
 * A vertical legend of 60 entries, which scrolls, beside a plot with y tick labels (agent B): Plotly's laid-out width
 * leaves out the scrollbar the drawn box includes.
 */
export function scrollingLegendSources() {
  return {
    n: { data: Array.from({ length: 60 }, (_, k) => ({ type: 'scatter', mode: 'markers', x: [1, 2], y: [k, k + 1], name: `entry ${k}` })) },
    o: { data: [{ type: 'scatter', x: [1, 2], y: [1000000, 2000000] }] },
  }
}

/**
 * A legend of 14 bold wide glyphs per label, which the estimate measures at the regular weight, beside a plot whose
 * y tick labels it would cover (v0.3 Task 18: the editor measures the drawn legend and gives it its room).
 * `longer` gives labels of 22 glyphs, for a source refresh after the legend was measured (M4 gate).
 */
export function wideLegendSources(longer = false) {
  const glyphs = longer ? 'WMWMWMWMWMWMWMWMWMWMWM' : 'WMWMWMWMWMWMWM'
  const labels = [`<b>${glyphs}</b>`, `<b>${[...glyphs].reverse().join('')}</b>`]
  return {
    n: { data: labels.map((name, k) => ({ type: 'scatter', mode: 'markers', x: [1, 2], y: [k, k + 1], name })) },
    o: { data: [{ type: 'scatter', x: [1, 2], y: [1000000, 2000000] }] },
  }
}

/**
 * For the Layout panel (layout picker, Task 12): `a` and `b` plain scatters, `c` two lines with a two-entry legend
 * ("one", "two"), `h` a heatmap with a colour bar.
 */
export function pickerSources() {
  const scatter = (title, y) => ({ data: [{ type: 'scatter', mode: 'markers', x: [1, 2, 3, 4], y }], layout: { title: { text: title } } })
  return {
    a: scatter('First', [2, 4, 3, 5]),
    b: scatter('Second', [5, 3, 4, 2]),
    c: {
      data: [
        { type: 'scatter', mode: 'lines', name: 'one', x: [1, 2, 3, 4], y: [1, 3, 2, 4] },
        { type: 'scatter', mode: 'lines', name: 'two', x: [1, 2, 3, 4], y: [4, 2, 3, 1] },
      ],
      layout: { title: { text: 'Third' } },
    },
    h: { data: [{ type: 'heatmap', z: [[1, 2, 3], [4, 5, 6]] }], layout: { title: { text: 'Heat' } } },
  }
}
