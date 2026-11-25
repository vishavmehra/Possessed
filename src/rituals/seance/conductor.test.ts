import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { SeanceController, USER_SPEAKER, visibleText } from '@/engine/seance'
import { makeSession, mockSpeak } from '@/engine/seance/testkit'
import { conduct, type ConductorUi, type PlayableVoice } from './conductor'

/** A voice that "plays" for `ms`, can be paused/resumed/stopped, and records concurrency. */
class FakeVoice implements PlayableVoice {
  state: 'ready' | 'playing' | 'paused' | 'ended' | 'stopped' = 'ready'
  private left: number
  private timer: ReturnType<typeof setTimeout> | undefined
  private resolve: (() => void) | undefined
  private started = 0
  constructor(
    readonly text: string,
    ms: number,
    private readonly world: World,
    private readonly rejects = false,
  ) {
    this.left = ms
  }
  play(): Promise<void> {
    this.world.playing.add(this)
    this.world.maxPlaying = Math.max(this.world.maxPlaying, this.world.playing.size)
    this.state = 'playing'
    return new Promise<void>((resolve, reject) => {
      this.resolve = resolve
      if (this.rejects) {
        this.state = 'stopped'
        this.world.playing.delete(this)
        reject(new Error('voice failed'))
        return
      }
      this.arm()
    })
  }
  private arm() {
    this.started = Date.now()
    this.timer = setTimeout(() => this.finish('ended'), this.left)
  }
  pause() {
    if (this.state !== 'playing') return
    clearTimeout(this.timer)
    this.left = Math.max(0, this.left - (Date.now() - this.started))
    this.state = 'paused'
  }
  resume() {
    if (this.state !== 'paused') return
    this.state = 'playing'
    this.arm()
  }
  stop() {
    this.finish('stopped')
  }
  private finish(s: 'ended' | 'stopped') {
    if (this.state === 'ended' || this.state === 'stopped') return
    clearTimeout(this.timer)
    this.state = s
    this.world.playing.delete(this)
    this.resolve?.()
  }
}

class World {
  playing = new Set<FakeVoice>()
  maxPlaying = 0
  playingWhenCreated: number[] = []
  spoken: string[] = []
  active: FakeVoice | null = null
  notes: string[] = []
  thinking = new Set<string>()
  speakingNow = new Set<string>()
  maxSpeakingSeats = 0
  pendingTimers = 0
  reactions = 0
}

function harness(opts: { ms?: number; rejects?: boolean; noVoice?: boolean } = {}) {
  const w = new World()
  const ui: ConductorUi<FakeVoice> = {
    thinking: (id) => w.thinking.add(id),
    cleared: (id) => w.thinking.delete(id),
    speaking: (id, _entry, handle) => {
      w.thinking.delete(id)
      w.speakingNow = new Set([id])
      w.maxSpeakingSeats = Math.max(w.maxSpeakingSeats, w.speakingNow.size)
      w.active = handle
    },
    spoke: () => {
      w.speakingNow.clear()
      w.active = null
    },
    reacted: () => {
      w.reactions++
    },
    note: (code) => w.notes.push(code),
  }
  const makeVoice = async (_c: unknown, text: string) => {
    w.playingWhenCreated.push(w.playing.size)
    w.spoken.push(text)
    if (opts.noVoice) throw new Error('no voice')
    return new FakeVoice(text, opts.ms ?? 4, w, opts.rejects)
  }
  const schedule = (fn: () => void, ms: number) => {
    w.pendingTimers++
    const t = setTimeout(() => {
      w.pendingTimers--
      fn()
    }, ms)
    return () => {
      if (t) {
        clearTimeout(t)
        w.pendingTimers--
      }
    }
  }
  return { w, ui, makeVoice, schedule }
}

const newCtrl = (n = 3, seed = 's1') => new SeanceController(makeSession(n, { seed }))

describe('conduct', () => {
  it('speaks one line at a time and creates line N+1 only after line N settled', async () => {
    const ctrl = newCtrl()
    const h = harness()
    const ac = new AbortController()
    const reason = await conduct({ ctrl, speak: mockSpeak().speak, makeVoice: h.makeVoice, ui: h.ui, signal: ac.signal, maxTurns: 5, breathMs: 1, thinkMs: 0, schedule: h.schedule })
    expect(reason).toBe('max-turns')
    expect(h.w.maxPlaying).toBe(1)
    expect(h.w.maxSpeakingSeats).toBe(1)
    expect(h.w.playingWhenCreated.every((n) => n === 0)).toBe(true)
    expect(h.w.spoken).toHaveLength(5)
    expect(h.w.pendingTimers).toBe(0)
  })

  it('voices exactly what the audience sees, including cut-off lines (visibleText)', async () => {
    const ctrl = newCtrl(4, 'cut-me')
    const h = harness()
    await conduct({ ctrl, speak: mockSpeak().speak, makeVoice: h.makeVoice, ui: h.ui, signal: new AbortController().signal, maxTurns: 8, breathMs: 0, thinkMs: 0, schedule: h.schedule })
    const entries = ctrl.getSnapshot().transcript.filter((e) => e.speaker !== USER_SPEAKER)
    expect(h.w.spoken).toEqual(entries.map((e) => visibleText(e)))
  })

  it('a rejecting play() still paces, notes it once and carries on', async () => {
    const ctrl = newCtrl()
    const h = harness({ rejects: true })
    const reason = await conduct({ ctrl, speak: mockSpeak().speak, makeVoice: h.makeVoice, ui: h.ui, signal: new AbortController().signal, maxTurns: 3, breathMs: 1, thinkMs: 0, dwellMs: () => 2, schedule: h.schedule })
    expect(reason).toBe('max-turns')
    expect(h.w.spoken).toHaveLength(3)
    expect(h.w.notes.filter((c) => c === 'voice-failed')).toHaveLength(1)
  })

  it('runs as captions when no voice can be made', async () => {
    const ctrl = newCtrl()
    const h = harness({ noVoice: true })
    const reason = await conduct({ ctrl, speak: mockSpeak().speak, makeVoice: h.makeVoice, ui: h.ui, signal: new AbortController().signal, maxTurns: 2, breathMs: 1, thinkMs: 0, dwellMs: () => 2, schedule: h.schedule })
    expect(reason).toBe('max-turns')
    expect(h.w.notes).toContain('no-voice')
    expect(ctrl.getSnapshot().transcript.length).toBe(2)
  })

  it('end() stops the playing voice and resolves in under 500 ms', async () => {
    const ctrl = newCtrl()
    const h = harness({ ms: 5_000 })
    const ac = new AbortController()
    const run = conduct({ ctrl, speak: mockSpeak().speak, makeVoice: h.makeVoice, ui: h.ui, signal: ac.signal, breathMs: 1, thinkMs: 0, schedule: h.schedule })
    while (!h.w.active) await new Promise((r) => setTimeout(r, 2))
    const live = h.w.active
    const t0 = Date.now()
    ac.abort()
    ctrl.end()
    const reason = await run
    expect(Date.now() - t0).toBeLessThan(500)
    expect(reason).toBe('ended')
    expect(live?.state).toBe('stopped')
    expect(h.w.playing.size).toBe(0)
    expect(h.w.pendingTimers).toBe(0)
  })

  it('holds the first round for openingMs: nothing is thinking or speaking until the opening sleep resolved', async () => {
    const ctrl = newCtrl()
    const h = harness()
    const events: string[] = []
    const ui = { ...h.ui, thinking: (id: string, ev: Parameters<ConductorUi<FakeVoice>['thinking']>[1]) => (events.push('thinking'), h.ui.thinking(id, ev)) }
    let release: () => void = () => {}
    const gate = new Promise<void>((r) => (release = r))
    const sleeps: number[] = []
    const sleep = (ms: number) => {
      sleeps.push(ms)
      if (sleeps.length === 1) {
        events.push('opening')
        return gate.then(() => void events.push('opened'))
      }
      return Promise.resolve()
    }
    const run = conduct({ ctrl, speak: mockSpeak().speak, makeVoice: h.makeVoice, ui, signal: new AbortController().signal, maxTurns: 2, breathMs: 0, thinkMs: 0, openingMs: 1300, schedule: h.schedule, sleep })
    await new Promise((r) => setTimeout(r, 30))
    expect(sleeps).toEqual([1300])
    expect(events).toEqual(['opening'])
    expect(h.w.thinking.size).toBe(0)
    expect(h.w.spoken).toHaveLength(0)
    release()
    await run
    expect(events.slice(0, 3)).toEqual(['opening', 'opened', 'thinking'])
    expect(sleeps.filter((ms) => ms === 1300)).toHaveLength(1)
    expect(h.w.spoken).toHaveLength(2)
  })

  it('without openingMs (or 0) there is no opening sleep', async () => {
    for (const openingMs of [undefined, 0]) {
      const h = harness()
      const sleeps: number[] = []
      const sleep = (ms: number) => (sleeps.push(ms), Promise.resolve())
      await conduct({ ctrl: newCtrl(), speak: mockSpeak().speak, makeVoice: h.makeVoice, ui: h.ui, signal: new AbortController().signal, maxTurns: 1, breathMs: 0, thinkMs: 0, ...(openingMs !== undefined ? { openingMs } : {}), schedule: h.schedule, sleep })
      expect(sleeps).not.toContain(1300)
      expect(h.w.spoken).toHaveLength(1)
    }
  })

  it('an abort during the opening ends cleanly: nobody thinks or speaks, no timers are left', async () => {
    const ctrl = newCtrl()
    const h = harness()
    const ac = new AbortController()
    const run = conduct({ ctrl, speak: mockSpeak().speak, makeVoice: h.makeVoice, ui: h.ui, signal: ac.signal, breathMs: 0, thinkMs: 0, openingMs: 5_000, schedule: h.schedule })
    await new Promise((r) => setTimeout(r, 20))
    const t0 = Date.now()
    ac.abort()
    ctrl.end()
    const reason = await run
    expect(Date.now() - t0).toBeLessThan(500)
    expect(reason).toBe('ended')
    expect(h.w.spoken).toHaveLength(0)
    expect(h.w.thinking.size).toBe(0)
    expect(h.w.playing.size).toBe(0)
    expect(h.w.pendingTimers).toBe(0)
  })

  it('holds every invariant under random pause / resume / interject / remove / end timings', async () => {
    const action = fc.record({ at: fc.integer({ min: 0, max: 60 }), kind: fc.constantFrom('pause', 'resume', 'interject', 'remove', 'cue', 'end') })
    await fc.assert(
      fc.asyncProperty(fc.array(action, { maxLength: 6 }), fc.integer({ min: 1, max: 6 }), async (actions, seed) => {
        const ctrl = newCtrl(4, `p${seed}`)
        const h = harness({ ms: 6 })
        const ac = new AbortController()
        const run = conduct({ ctrl, speak: mockSpeak({ delayMs: 1 }).speak, makeVoice: h.makeVoice, ui: h.ui, signal: ac.signal, maxTurns: 6, breathMs: 1, thinkMs: 0, dwellMs: () => 3, schedule: h.schedule })
        const t0 = Date.now()
        let endedAt: number | undefined
        for (const a of [...actions].sort((x, y) => x.at - y.at)) {
          await new Promise((r) => setTimeout(r, Math.max(0, a.at - (Date.now() - t0))))
          if (a.kind === 'pause') {
            ctrl.pause()
            h.w.active?.pause()
          } else if (a.kind === 'resume') {
            ctrl.resume()
            h.w.active?.resume()
          } else if (a.kind === 'interject') {
            ctrl.interject('Who started this?')
            h.w.active?.stop()
          } else if (a.kind === 'remove') {
            const gone = ctrl.getSnapshot().creatures[1]
            if (ctrl.getSnapshot().creatures.length > 2 && gone) ctrl.removeCreature(gone.id)
          } else if (a.kind === 'cue') ctrl.cue(ctrl.getSnapshot().creatures[0]?.id)
          else {
            endedAt = Date.now()
            ac.abort()
            ctrl.end()
            h.w.active?.stop()
          }
        }
        // a pause with no resume would wait forever: let the table breathe again
        ctrl.resume()
        h.w.active?.resume()
        const reason = await Promise.race([run, new Promise<string>((r) => setTimeout(() => r('hung'), 4_000))])
        expect(reason).not.toBe('hung')
        if (endedAt !== undefined) expect(Date.now() - endedAt).toBeLessThan(500)
        expect(h.w.maxPlaying).toBeLessThanOrEqual(1)
        expect(h.w.maxSpeakingSeats).toBeLessThanOrEqual(1)
        expect(h.w.playingWhenCreated.every((n) => n === 0)).toBe(true)
        expect(h.w.playing.size).toBe(0)
        expect(h.w.pendingTimers).toBe(0)
      }),
      { numRuns: 12 },
    )
  }, 60_000)
})
