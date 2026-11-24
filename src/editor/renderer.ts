import type { Recipe, SourceMap } from '../recipe/types'
import type { ComposeResult } from '../types'
import type { PlotlyLike } from './types'

/** One confirmed render: its generation and the canonical figure, recipe and sources it showed. */
export interface View { generation: number; figure: ComposeResult; recipe: Recipe; sources: SourceMap; document: string }

export interface RenderJob extends Omit<View, 'generation'> {
  data: unknown[]
  layout: unknown
  config: unknown
}

/**
 * Serializes `plotly.react` calls. Requests made while a render is in
 * flight coalesce: the job runs once, with the latest state, when the
 * current render finishes. If the latest render fails, the graph may already
 * have changed; discard both the drawing and its owners.
 */
export class Renderer {
  current: View | undefined
  transitioning = false
  private generation = 0
  private latest: (() => RenderJob) | undefined
  private waiters: Array<{ resolve(view: View): void; reject(error: unknown): void }> = []
  private running = false
  private disposed = false
  private idle: Array<() => void> = []

  constructor(private readonly plotly: PlotlyLike, private readonly gd: HTMLElement) {}

  request(job: () => RenderJob): Promise<View> {
    if (this.disposed) return Promise.reject(new Error('Renderer disposed'))
    this.latest = job
    const done = new Promise<View>((resolve, reject) => this.waiters.push({ resolve, reject }))
    if (!this.running) void this.pump()
    return done
  }

  /**
   * Runs jobs one at a time. A render is published (`current`, waiters
   * resolved) only when no newer job is waiting; a superseded render's
   * waiters move on to the newer one, so callers never see a figure paired
   * with a later state, and `transitioning` stays true until then.
   */
  private async pump() {
    this.running = true
    while (this.latest !== undefined && !this.disposed) {
      const job = this.latest
      this.latest = undefined
      const generation = ++this.generation
      this.transitioning = true
      try {
        const { data, layout, config, ...view } = job()
        await this.plotly.react(this.gd, data, layout, config)
        if (this.disposed) { this.plotly.purge(this.gd); break }
        if (this.latest !== undefined) continue // superseded: publish the newer render instead
        this.current = { generation, ...view }
        this.transitioning = false
        for (const w of this.waiters.splice(0)) w.resolve(this.current)
      } catch (error) {
        if (this.disposed) break
        if (this.latest !== undefined) continue
        this.current = undefined
        this.plotly.purge(this.gd)
        this.transitioning = false
        for (const w of this.waiters.splice(0)) w.reject(error)
      }
    }
    this.running = false
    for (const done of this.idle.splice(0)) done()
  }

  /** Resolves once no render is running or waiting. */
  settled(): Promise<void> {
    return this.running ? new Promise(done => this.idle.push(done)) : Promise.resolve()
  }

  dispose() {
    this.disposed = true
    this.latest = undefined
    for (const w of this.waiters.splice(0)) w.reject(new Error('Renderer disposed'))
    this.transitioning = false
    for (const done of this.idle.splice(0)) done()
  }
}
