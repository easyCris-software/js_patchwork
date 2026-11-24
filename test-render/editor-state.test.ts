import { describe, expect, it } from 'vitest'
import { useBrowser, withEditor } from './serve'

useBrowser()

describe.each(['plotly2', 'plotly4'])('editor state boundaries on %s', bundle => {
  it('provides the changed canonical figure immediately to a change listener', () => withEditor(bundle, async page => {
    const seen = await page.evaluate(() => {
      const titles: string[] = []
      __editor.on('change', () => titles.push(__editor.figure.layout.title?.text ?? ''))
      __editor.apply((r: any) => __api.setFigureText(r, { title: 'Changed' }))
      __editor.undo()
      __editor.redo()
      return titles
    })
    expect(seen).toEqual(['Changed', '', 'Changed'])
  }))

  it('uses the actual container size when export precedes the resize notification', () => withEditor(bundle, async page => {
    const dimensions = await page.evaluate(async () => {
      Object.assign(document.querySelector<HTMLElement>('#editor')!.style, { width: '630px', height: '415px' })
      const data = await __editor.exportImage({ format: 'svg' })
      const svg = new DOMParser().parseFromString(decodeURIComponent(data.slice(data.indexOf(',') + 1)), 'image/svg+xml').documentElement
      return [svg.getAttribute('width'), svg.getAttribute('height')]
    })
    expect(dimensions).toEqual(['630', '415'])
  }))

  it('renders, zooms and exports immutable sample buffers on real traces', () => withEditor(bundle, async page => {
    const result = await page.evaluate(async () => {
      const z = Object.freeze([Object.freeze([1,2]), Object.freeze([3,4])])
      const text = Object.freeze(['low','high']), customdata = Object.freeze([Object.freeze([1]), Object.freeze([2])])
      const colors = ['red','blue']
      const scatter = { type:'scatter', mode:'markers', x:[0,1], y:[0,1], text, customdata, marker:{color: colors} }
      const source = { data: [{ type:'heatmap', z, showscale: false }, scatter, { ...scatter, type:'scattergl' }] }
      const next = () => new Promise<void>(done => { const off = __editor.on('render', () => { off(); done() }) })
      let rendered = next()
      __editor.setSources({ h: source }); __editor.setRecipe(__api.createRecipe(['h']))
      await rendered
      const gd = document.querySelector('.jsp-plot') as any
      const shared = gd.data[0].z === z && [1, 2].every(i => gd.data[i].text === text && gd.data[i].customdata === customdata)
      rendered = next()
      await Plotly.relayout(gd, { 'xaxis.range': [-1,2] }); await rendered
      await Plotly.restyle(gd, { 'marker.color[0]':'green' }, [1])
      const svg = await __editor.exportImage({format:'svg'})
      return { shared, colors, svg: svg.startsWith('data:image/svg') }
    })
    expect(result).toEqual({shared:true, colors:['red','blue'], svg:true})
  }))

  it('two rapid keyboard moves advance a card twice while the first render is held', () => withEditor(bundle, async page => {
    await page.evaluate(async () => {
      const next = new Promise<void>(done => { const off = __editor.on('render', () => { off(); done() }) })
      __editor.setRecipe(__api.createRecipe(['a','b','c'], { nrow: 1 }))
      await next
    })
    await page.evaluate(async () => {
      const gate = __armNextRender()
      const button = document.querySelector<HTMLElement>('.jsp-card[data-slot-id="p2"] .jsp-handle')!
      const right = () => button.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', altKey: true, bubbles: true }))
      right(); await gate.started; right()
      gate.release()
    })
    await expect.poll(() => page.evaluate(() => __api.allPanels(__editor.recipe).map((p: any) => p.id)), { timeout: 2000 })
      .toEqual(['p3','p4','p2'])
  }, { delay: true }))

  it('discards an unconfirmed drawing after a newer render fails and recovers on undo', () => withEditor(bundle, async page => {
    const result = await page.evaluate(async () => {
      const host = document.createElement('div')
      host.style.cssText = 'width:600px;height:400px'
      document.body.append(host)
      let release!: () => void
      const gate = new Promise<void>(done => { release = done })
      const adapter = {
        ...Plotly,
        async react(gd: HTMLElement, data: unknown[], layout: any, config: unknown) {
          if (layout.title?.text === 'intermediate') await gate
          if (layout.title?.text === 'broken') throw Error('draw failed')
          return Plotly.react(gd, data, layout, config)
        },
      }
      const editor = __createEditor(host, { plotly: adapter, recipe: __api.createRecipe(['a']), sources: __sources })
      const once = (event: string) => new Promise<void>(done => { const off = editor.on(event, () => { off(); done() }) })
      try {
        await once('render')
        editor.apply((r: any) => __api.setFigureText(r, { title: 'intermediate' }))
        editor.apply((r: any) => __api.setFigureText(r, { title: 'broken' }))
        const warned = once('warning')
        release(); await warned
        const staleCards = host.querySelectorAll('.jsp-handle').length
        const stalePlot = host.querySelector('.jsp-plot .gtitle')?.textContent
        let exportError = ''
        try { await editor.exportImage({ format: 'svg' }) } catch (e) { exportError = (e as { code: string }).code }
        const recovered = once('render')
        editor.undo(); await recovered
        return { staleCards, stalePlot, exportError, recovered: host.querySelector('.jsp-plot .gtitle')?.textContent }
      } finally { editor.destroy(); host.remove() }
    })
    expect(result.staleCards).toBe(0)
    expect(result.stalePlot).toBeFalsy()
    expect(result.exportError).toBe('render-failed')
    expect(result.recovered).toBe('intermediate')
  }))
})
