/**
 * Recording fake of CanvasRenderingContext2D for Node tests. Every method call and property write is appended to
 * `log` (numbers rounded), so two renders can be compared call-for-call. Not a rasteriser.
 */
import type { Ctx2D } from '../draw'

export interface FakeCtx {
  ctx: Ctx2D
  log: string[]
}

const fmt = (v: unknown): string => {
  if (typeof v === 'number') return Number.isFinite(v) ? String(Math.round(v * 1e4) / 1e4) : `NaN(${v})`
  if (typeof v === 'string') return v
  if (v && typeof v === 'object') return '[obj]'
  return String(v)
}

export const makeFakeCtx = (width = 1080, height = 1920): FakeCtx => {
  const log: string[] = []
  const store: Record<string, unknown> = { font: '10px sans-serif' }
  const canvas = { width, height }
  const proxy = new Proxy(
    {},
    {
      get(_t, prop: string) {
        if (prop === 'canvas') return canvas
        if (prop in store) return store[prop]
        if (prop === 'measureText') {
          return (text: string) => {
            const size = Number(/(\d+(?:\.\d+)?)px/.exec(String(store.font))?.[1] ?? 10)
            return { width: text.length * size * 0.62 }
          }
        }
        return (...args: unknown[]) => {
          log.push(`${prop}(${args.map(fmt).join(',')})`)
          if (prop.startsWith('create')) return { addColorStop: (o: number, c: string) => log.push(`stop(${o},${c})`) }
          return undefined
        }
      },
      set(_t, prop: string, value) {
        store[prop] = value
        log.push(`${prop}=${fmt(value)}`)
        return true
      },
    },
  )
  return { ctx: proxy as unknown as Ctx2D, log }
}
