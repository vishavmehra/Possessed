import fc from 'fast-check'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

class FakeStorage {
  data = new Map<string, string>()
  getItem = (k: string) => this.data.get(k) ?? null
  setItem = (k: string, v: string) => void this.data.set(k, v)
}

async function freshStore() {
  vi.resetModules()
  return import('./possession')
}

describe('usePossession store', () => {
  let storage: FakeStorage
  beforeEach(() => {
    storage = new FakeStorage()
    vi.stubGlobal('sessionStorage', storage)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('bump raises the value and emits each threshold exactly once', async () => {
    const { usePossession, possessionEvents, bumpPossession } = await freshStore()
    const seen: number[] = []
    possessionEvents.on('threshold', (t) => seen.push(t))
    for (let i = 0; i < 40; i++) bumpPossession('fusion') // 12 each: far past 100
    expect(usePossession.getState().value).toBe(100)
    expect(seen).toEqual([50, 80, 100])
  })

  it('persists to sessionStorage and a reload keeps value and does not re-fire', async () => {
    const first = await freshStore()
    first.bumpPossession('fusion')
    first.bumpPossession('fusion')
    first.bumpPossession('fusion')
    first.bumpPossession('fusion')
    first.bumpPossession('fusion') // 60 -> fired 50
    expect(first.usePossession.getState().value).toBe(60)

    const second = await freshStore() // simulated page reload, same sessionStorage
    expect(second.usePossession.getState().value).toBe(60)
    const seen: number[] = []
    second.possessionEvents.on('threshold', (t) => seen.push(t))
    second.bumpPossession('poke') // 61: 50 must NOT fire again
    expect(seen).toEqual([])
    expect(second.usePossession.getState().fired).toEqual([50])
  })

  it('reset is explicit and lets thresholds fire again', async () => {
    const { usePossession, possessionEvents, bumpPossession } = await freshStore()
    const seen: number[] = []
    possessionEvents.on('threshold', (t) => seen.push(t))
    for (let i = 0; i < 5; i++) bumpPossession('fusion')
    usePossession.getState().reset()
    expect(usePossession.getState().value).toBe(0)
    for (let i = 0; i < 5; i++) bumpPossession('fusion')
    expect(seen).toEqual([50, 50])
  })

  it('survives corrupt / unavailable storage', async () => {
    storage.data.set('possessed.possession', '{not json')
    expect((await freshStore()).usePossession.getState().value).toBe(0)
    vi.stubGlobal('sessionStorage', {
      getItem: () => {
        throw new Error('denied')
      },
      setItem: () => {
        throw new Error('denied')
      },
    })
    const { usePossession, bumpPossession } = await freshStore()
    bumpPossession('summon')
    expect(usePossession.getState().value).toBe(10)
  })

  it('for any interaction sequence: value never decreases and each threshold is emitted once', async () => {
    const { usePossession, possessionEvents, bumpPossession } = await freshStore()
    const { POSSESSION_EVENTS } = await import('@/engine/possession/meter')
    const seen: number[] = []
    possessionEvents.on('threshold', (t) => seen.push(t))
    fc.assert(
      fc.property(fc.array(fc.constantFrom(...POSSESSION_EVENTS), { maxLength: 120 }), (events) => {
        usePossession.getState().reset()
        seen.length = 0
        let prev = usePossession.getState().value
        for (const e of events) {
          bumpPossession(e)
          const v = usePossession.getState().value
          expect(v).toBeGreaterThanOrEqual(prev)
          prev = v
        }
        expect(seen).toEqual([50, 80, 100].filter((t) => prev >= t))
      }),
    )
  })

  it('emits one event per bump, even at 100, with the creature id only when given', async () => {
    const { usePossession, possessionEvents, bumpPossession } = await freshStore()
    const seen: unknown[] = []
    possessionEvents.on('event', (p) => seen.push(p))
    for (let i = 0; i < 9; i++) bumpPossession('fusion') // 108 -> capped at 100
    expect(usePossession.getState().value).toBe(100)
    bumpPossession('poke') // meter unchanged, event still fires
    bumpPossession('summon', { creatureId: 'cr-1' })
    bumpPossession('chat', { creatureId: '' })
    expect(seen).toHaveLength(12)
    expect(seen.slice(-3)).toEqual([{ kind: 'poke' }, { kind: 'summon', creatureId: 'cr-1' }, { kind: 'chat' }])
    expect(usePossession.getState().value).toBe(100)
  })

  it('for any sequence: exactly one event per bump, in order', async () => {
    const { usePossession, possessionEvents, bumpPossession } = await freshStore()
    const { POSSESSION_EVENTS } = await import('@/engine/possession/meter')
    const kinds: string[] = []
    possessionEvents.on('event', (p) => kinds.push(p.kind))
    fc.assert(
      fc.property(fc.array(fc.constantFrom(...POSSESSION_EVENTS), { maxLength: 80 }), (events) => {
        usePossession.getState().reset()
        kinds.length = 0
        for (const e of events) bumpPossession(e)
        expect(kinds).toEqual(events)
      }),
    )
  })

  it('a throwing listener does not block others; unsubscribe works', async () => {
    const { possessionEvents, bumpPossession } = await freshStore()
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const ok = vi.fn()
    possessionEvents.on('threshold', () => {
      throw new Error('boom')
    })
    const off = possessionEvents.on('threshold', ok)
    for (let i = 0; i < 5; i++) bumpPossession('fusion')
    expect(ok).toHaveBeenCalledWith(50)
    off()
    for (let i = 0; i < 5; i++) bumpPossession('fusion')
    expect(ok).toHaveBeenCalledTimes(1) // 80 fired after unsubscribe
    err.mockRestore()
  })
})
