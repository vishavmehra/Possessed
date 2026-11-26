import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { createMemoirController, captionPaceMs, type LineSpeech, type MemoirDeps, type MemoirSnapshot } from './memoirController'

const LINES = ['one', 'two', 'three', 'four']
const tick = () => new Promise<void>((r) => setTimeout(r, 0))
const micro = async () => {
  for (let i = 0; i < 40; i++) await Promise.resolve()
}
const flush = async () => {
  for (let i = 0; i < 12; i++) await tick()
}

class FakeSpeech implements LineSpeech {
  playing = false
  paused = false
  stopped = false
  disposed = 0
  muted = false
  private done: (() => void) | null = null
  constructor(
    readonly text: string,
    private readonly world: World,
    private readonly mode: 'manual' | 'auto' | 'reject',
  ) {}
  play(): Promise<void> {
    if (this.mode === 'reject') return Promise.reject(new Error('no voice'))
    this.playing = true
    this.world.active += 1
    this.world.maxActive = Math.max(this.world.maxActive, this.world.active)
    this.world.played.push(this.text)
    return new Promise<void>((resolve) => {
      this.done = () => {
        if (this.playing) {
          this.playing = false
          this.world.active -= 1
        }
        resolve()
      }
      if (this.mode === 'auto') this.done()
    })
  }
  finish() {
    this.done?.()
  }
  stop() {
    this.stopped = true
    this.done?.()
  }
  pause() {
    this.paused = true
  }
  resume() {
    this.paused = false
  }
  setMuted(m: boolean) {
    this.muted = m
  }
  dispose() {
    this.disposed += 1
  }
}

class World {
  active = 0
  maxActive = 0
  played: string[] = []
  made: FakeSpeech[] = []
  sleeps: number[] = []
  mode: 'manual' | 'auto' | 'reject' = 'auto'
  failSpeak = false
  /** when set, speak() waits for this promise (speech still "being prepared") */
  hold: Promise<void> | null = null
  snaps: MemoirSnapshot[] = []
  deps: MemoirDeps = {
    speak: async (text) => {
      if (this.hold) await this.hold
      if (this.failSpeak) throw new Error('unavailable')
      const s = new FakeSpeech(text, this, this.mode)
      this.made.push(s)
      return s
    },
    sleep: async (ms) => {
      this.sleeps.push(ms)
      await Promise.resolve()
    },
    paceMs: () => 300,
    gapMs: 10,
  }
  last() {
    return this.made[this.made.length - 1]
  }
}

const make = (w: World, lines: readonly string[] = LINES) => createMemoirController(lines, w.deps, (s) => w.snaps.push(s))

describe('createMemoirController', () => {
  it('tells every line in order, one at a time, then reports done', async () => {
    const w = new World()
    const c = make(w)
    c.start()
    await flush()
    await flush()
    expect(w.played).toEqual(LINES)
    expect(w.maxActive).toBe(1)
    expect(c.snapshot()).toMatchObject({ status: 'done', index: 3, heard: 4 })
    expect(w.made.every((s) => s.disposed >= 1)).toBe(true)
  })

  it('pause freezes the line and resume lets it finish and move on', async () => {
    const w = new World()
    w.mode = 'manual'
    const c = make(w)
    c.start()
    await flush()
    const first = w.last()!
    c.pause()
    expect(c.snapshot().status).toBe('paused')
    expect(first.paused).toBe(true)
    c.resume()
    expect(first.paused).toBe(false)
    first.finish()
    await flush()
    expect(w.played).toEqual(['one', 'two'])
    expect(c.snapshot()).toMatchObject({ status: 'speaking', index: 1, heard: 1 })
    c.dispose()
  })

  it('stop interrupts the line, disposes it and never asks for another', async () => {
    const w = new World()
    w.mode = 'manual'
    const c = make(w)
    c.start()
    await flush()
    const first = w.last()!
    c.stop()
    await flush()
    expect(first.stopped).toBe(true)
    expect(first.disposed).toBeGreaterThanOrEqual(1)
    expect(w.made).toHaveLength(1)
    expect(c.snapshot()).toEqual({ status: 'idle', index: -1, heard: 0, captionsOnly: false })
  })

  it('seek restarts from the chosen line and drops the old one', async () => {
    const w = new World()
    w.mode = 'manual'
    const c = make(w)
    c.start()
    await flush()
    const first = w.last()!
    c.seek(2)
    await flush()
    expect(first.stopped).toBe(true)
    expect(w.last()!.text).toBe('three')
    expect(c.snapshot()).toMatchObject({ status: 'speaking', index: 2, heard: 2 })
    c.dispose()
  })

  it('seek clamps an out-of-range index to a real line', async () => {
    const w = new World()
    w.mode = 'manual'
    const c = make(w)
    c.seek(99)
    await flush()
    expect(c.snapshot().index).toBe(LINES.length - 1)
    c.seek(-5)
    await flush()
    expect(c.snapshot().index).toBe(0)
    c.dispose()
  })

  it('a speech that fails to start still shows its caption on a timer and flags captionsOnly', async () => {
    const w = new World()
    w.failSpeak = true
    const c = make(w, LINES.slice(0, 2))
    c.start()
    await flush()
    await flush()
    await flush()
    await flush()
    expect(c.snapshot()).toMatchObject({ status: 'done', heard: 2 })
    expect(w.snaps.some((s) => s.captionsOnly)).toBe(true)
    expect(w.sleeps.length).toBeGreaterThan(0)
  })

  it('a speech whose play() rejects falls back to the caption pace', async () => {
    const w = new World()
    w.mode = 'reject'
    const c = make(w, LINES.slice(0, 2))
    c.start()
    for (let i = 0; i < 8; i++) await flush()
    expect(c.snapshot().status).toBe('done')
    expect(w.snaps.some((s) => s.captionsOnly)).toBe(true)
    expect(w.made.every((s) => s.disposed >= 1)).toBe(true)
  })

  it('speech that finishes preparing after stop() is disposed and never played', async () => {
    const w = new World()
    let release!: () => void
    w.hold = new Promise<void>((r) => (release = r))
    const c = make(w)
    c.start()
    await flush()
    c.stop()
    release()
    await flush()
    expect(w.played).toEqual([])
    expect(w.made).toHaveLength(1)
    expect(w.made[0]!.disposed).toBeGreaterThanOrEqual(1)
  })

  it('pausing while speech is still being prepared holds the line until resume', async () => {
    const w = new World()
    let release!: () => void
    w.hold = new Promise<void>((r) => (release = r))
    const c = make(w, LINES.slice(0, 1))
    c.start()
    await flush()
    c.pause()
    release()
    await flush()
    expect(w.played).toEqual([])
    c.resume()
    await flush()
    await flush()
    expect(w.played).toEqual(['one'])
    expect(c.snapshot().status).toBe('done')
  })

  it('applies mute to the live handle and to handles made later', async () => {
    const w = new World()
    w.mode = 'manual'
    const c = make(w)
    c.start()
    await flush()
    c.setMuted(true)
    expect(w.last()!.muted).toBe(true)
    w.last()!.finish()
    await flush()
    expect(w.last()!.text).toBe('two')
    expect(w.last()!.muted).toBe(true)
    c.dispose()
  })

  it('dispose silences the controller: no more callbacks, handle stopped and disposed', async () => {
    const w = new World()
    w.mode = 'manual'
    const c = make(w)
    c.start()
    await flush()
    const seen = w.snaps.length
    c.dispose()
    await flush()
    expect(w.last()!.stopped).toBe(true)
    expect(w.last()!.disposed).toBeGreaterThanOrEqual(1)
    expect(w.snaps.length).toBe(seen)
    c.start()
    await flush()
    expect(w.made).toHaveLength(1)
  })

  it('an empty memoir never starts', async () => {
    const w = new World()
    const c = make(w, [])
    c.start()
    await flush()
    expect(c.snapshot().status).toBe('idle')
  })
})

describe('createMemoirController: invariants under random operation sequences', () => {
  const op = fc.oneof(
    fc.constant({ t: 'start' as const }),
    fc.constant({ t: 'pause' as const }),
    fc.constant({ t: 'resume' as const }),
    fc.constant({ t: 'stop' as const }),
    fc.constant({ t: 'finish' as const }),
    fc.constant({ t: 'mute' as const }),
    fc.record({ t: fc.constant('seek' as const), i: fc.integer({ min: -2, max: 8 }) }),
  )

  it('never plays two lines at once, keeps indices valid, and disposes everything it made', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(op, { minLength: 1, maxLength: 30 }), fc.integer({ min: 3, max: 5 }), async (ops, count) => {
        const w = new World()
        w.mode = 'manual'
        const lines = Array.from({ length: count }, (_, i) => `line ${i}`)
        const c = make(w, lines)
        let muted = false
        for (const o of ops) {
          if (o.t === 'start') c.start()
          else if (o.t === 'pause') c.pause()
          else if (o.t === 'resume') c.resume()
          else if (o.t === 'stop') c.stop()
          else if (o.t === 'seek') c.seek(o.i)
          else if (o.t === 'mute') c.setMuted((muted = !muted))
          else w.last()?.finish()
          await micro()
          const s = c.snapshot()
          expect(w.active).toBeLessThanOrEqual(1)
          expect(s.index).toBeGreaterThanOrEqual(-1)
          expect(s.index).toBeLessThan(count)
          expect(s.heard).toBeGreaterThanOrEqual(0)
          expect(s.heard).toBeLessThanOrEqual(count)
        }
        c.dispose()
        await flush()
        expect(w.maxActive).toBeLessThanOrEqual(1)
        expect(w.active).toBe(0)
        expect(w.made.every((s) => s.disposed >= 1)).toBe(true)
      }),
      { numRuns: 60 },
    )
  }, 30_000)
})

describe('captionPaceMs', () => {
  it('has a floor and grows with the line', () => {
    expect(captionPaceMs('Hi')).toBe(1600)
    expect(captionPaceMs('one two three four five six seven eight nine ten')).toBe(3400)
  })
})
