import { describe, expect, it, vi } from 'vitest'
import fc from 'fast-check'
import {
  DB_FLOOR,
  DEFAULT_SCREAM_CONFIG,
  clapThresholdDb,
  createScreamController,
  createScreamDetector,
  dbToMeter,
  linearToDb,
  mapMediaError,
  measureFrame,
  shoutThresholdDb,
  updateFloor,
  type AnalyserLike,
  type AudioContextLike,
  type ScreamDeps,
  type ScreamFrame,
  type ScreamTrigger,
  type StreamLike,
} from './scream'

const SR = 48_000
const WINDOW = 2048
const HOP_MS = 20
const cfg = DEFAULT_SCREAM_CONFIG

// ───────────── synthetic signals ─────────────
function lcg(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 0x100000000 - 0.5
  }
}
const samples = (ms: number) => Math.round((ms / 1000) * SR)
const noise = (ms: number, amp: number, seed = 1) => {
  const r = lcg(seed)
  return Float32Array.from({ length: samples(ms) }, () => r() * 2 * amp)
}
const sine = (ms: number, amp: number, hz = 440) =>
  Float32Array.from({ length: samples(ms) }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / SR))
/** Exponentially decaying click, like a hand clap. */
const clap = (amp: number, tauMs = 3, ms = 40) =>
  Float32Array.from({ length: samples(ms) }, (_, i) => amp * Math.exp(-i / SR / (tauMs / 1000)) * (i % 2 ? 1 : -0.8))
/** Linear fade-in over `ms` (a shout that builds up instead of a sharp onset). */
const ramp = (ms: number, amp: number, hz = 300) =>
  Float32Array.from({ length: samples(ms) }, (_, i) => amp * (i / samples(ms)) * Math.sin((2 * Math.PI * hz * i) / SR))
const concat = (...parts: Float32Array[]) => {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}
/** Slide an analyser-sized window across a signal exactly like the controller's poll loop does. */
function frames(signal: Float32Array, hopMs = HOP_MS): ScreamFrame[] {
  const out: ScreamFrame[] = []
  const hop = samples(hopMs)
  for (let end = WINDOW; end <= signal.length; end += hop) {
    const lv = measureFrame(signal.subarray(end - WINDOW, end))
    out.push({ t: (end / SR) * 1000, rmsDb: lv.rmsDb, peakDb: lv.peakDb })
  }
  return out
}
function run(signal: Float32Array, partial = {}) {
  const det = createScreamDetector(partial)
  const triggers: ScreamTrigger[] = []
  for (const f of frames(signal)) {
    const t = det.push(f)
    if (t) triggers.push(t)
  }
  return triggers
}
/** Direct frames: crest defaults to 3 dB (sine-like) so they are never mistaken for claps. */
const fr = (t: number, rmsDb: number, crest = 3): ScreamFrame => ({ t, rmsDb, peakDb: rmsDb + crest })

describe('measureFrame', () => {
  it('measures a sine in dBFS', () => {
    const lv = measureFrame(sine(100, 0.5))
    expect(lv.rms).toBeCloseTo(0.5 / Math.SQRT2, 3)
    expect(lv.rmsDb).toBeCloseTo(-9.03, 1)
    expect(lv.peakDb).toBeCloseTo(-6.02, 1)
    expect(measureFrame(sine(100, 1)).rmsDb).toBeCloseTo(-3.01, 1)
  })

  it('treats silence, empty buffers and non-finite samples as DB_FLOOR / ignored', () => {
    expect(measureFrame(new Float32Array(2048)).rmsDb).toBe(DB_FLOOR)
    expect(measureFrame([]).rmsDb).toBe(DB_FLOOR)
    const dirty = Float32Array.from([NaN, Infinity, -Infinity, 0.5, -0.5])
    const lv = measureFrame(dirty)
    expect(Number.isFinite(lv.rmsDb)).toBe(true)
    expect(lv.peak).toBe(0.5)
  })

  it('linearToDb anchors', () => {
    expect(linearToDb(1)).toBe(0)
    expect(linearToDb(0.1)).toBeCloseTo(-20, 5)
    expect(linearToDb(0)).toBe(DB_FLOOR)
    expect(linearToDb(NaN)).toBe(DB_FLOOR)
  })

  it('property: rms <= peak and rmsDb is linear in gain (+6.02 dB per doubling)', () => {
    fc.assert(
      fc.property(fc.array(fc.double({ min: -0.5, max: 0.5, noNaN: true }), { minLength: 8, maxLength: 256 }), (xs) => {
        const a = measureFrame(xs)
        const b = measureFrame(xs.map((x) => x * 2))
        expect(a.rms).toBeLessThanOrEqual(a.peak + 1e-12)
        if (a.rms > 1e-4) expect(b.rmsDb - a.rmsDb).toBeCloseTo(6.02, 1)
      }),
    )
  })
})

describe('noise floor', () => {
  it('follows quieter levels quickly and louder levels slowly', () => {
    const down = updateFloor(-40, -70, 1000, cfg)
    expect(down).toBeLessThan(-65)
    const up = updateFloor(-60, -10, 1000, cfg)
    expect(up).toBeCloseTo(-60 + cfg.floorRiseDbPerSec, 5)
  })

  it('never rises above the observed level, and stays clamped', () => {
    expect(updateFloor(-50, -50.2 + 0.0, 10_000, cfg)).toBeLessThanOrEqual(-50)
    expect(updateFloor(-36, 0, 600_000, cfg)).toBe(cfg.floorMaxDb)
    expect(updateFloor(-79, -100, 600_000, cfg)).toBe(cfg.floorMinDb)
  })

  it('property: result is always inside [floorMin, floorMax] and finite', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -100, max: 0, noNaN: true }),
        fc.double({ min: -100, max: 6, noNaN: true }),
        fc.integer({ min: 0, max: 5000 }),
        (floor, level, dt) => {
          const f = updateFloor(floor, level, dt, cfg)
          expect(Number.isFinite(f)).toBe(true)
          expect(f).toBeGreaterThanOrEqual(cfg.floorMinDb)
          expect(f).toBeLessThanOrEqual(cfg.floorMaxDb)
        },
      ),
    )
  })

  it('thresholds respect the floor, the absolute minimums and the sensitivity offset', () => {
    expect(shoutThresholdDb(-60, cfg)).toBe(cfg.shoutMinDb) // quiet room: absolute minimum wins
    expect(shoutThresholdDb(-35, cfg)).toBe(-35 + cfg.shoutMarginDb) // noisy room: margin wins
    expect(shoutThresholdDb(-60, { ...cfg, sensitivityDb: -10 })).toBe(cfg.shoutMinDb - 10)
    expect(clapThresholdDb(-60, cfg)).toBe(cfg.clapMinPeakDb)
    expect(clapThresholdDb(-35, cfg)).toBe(-35 + cfg.clapMarginDb)
  })

  it('dbToMeter clamps to 0..1', () => {
    expect(dbToMeter(-80)).toBe(0)
    expect(dbToMeter(0)).toBe(1)
    expect(dbToMeter(-30)).toBeCloseTo(0.5, 5)
    expect(dbToMeter(NaN)).toBe(0)
  })
})

describe('detector: shout (sustained loudness)', () => {
  /** 700 ms of quiet room (-60 dB), learns the floor and clears the 500 ms warm-up. */
  const quiet = (det: ReturnType<typeof createScreamDetector>) => {
    for (let t = 0; t <= 700; t += HOP_MS) det.push(fr(t, -60))
  }

  it('fires only after the level is held for MORE than 120 ms (boundary)', () => {
    const det = createScreamDetector()
    quiet(det)
    const t0 = 720
    expect(det.push(fr(t0, -20))).toBeNull()
    expect(det.push(fr(t0 + 100, -20))).toBeNull()
    expect(det.push(fr(t0 + 120, -20))).toBeNull() // exactly 120 ms is NOT greater than 120 ms
    const hit = det.push(fr(t0 + 121, -20))
    expect(hit?.kind).toBe('shout')
  })

  it('ignores a loud burst shorter than the hold, then re-arms', () => {
    const det = createScreamDetector()
    quiet(det)
    for (let t = 720; t <= 820; t += HOP_MS) expect(det.push(fr(t, -20))).toBeNull() // 100 ms loud
    for (let t = 840; t <= 1000; t += HOP_MS) expect(det.push(fr(t, -60))).toBeNull()
    expect(det.snapshot().holdProgress).toBe(0)
  })

  it('tolerates a dropout shorter than the grace window but not a longer one', () => {
    const short = createScreamDetector()
    quiet(short)
    const hits: (string | undefined)[] = []
    const seq = [720, 740, 760, 780, 800] // loud
    seq.forEach((t) => hits.push(short.push(fr(t, -20))?.kind))
    hits.push(short.push(fr(820, -60))?.kind) // one 20 ms dropout (grace 40)
    for (let t = 840; t <= 900; t += HOP_MS) hits.push(short.push(fr(t, -20))?.kind)
    expect(hits).toContain('shout')

    const long = createScreamDetector()
    quiet(long)
    const hits2: (string | undefined)[] = []
    for (let t = 720; t <= 800; t += HOP_MS) hits2.push(long.push(fr(t, -20))?.kind)
    for (let t = 820; t <= 900; t += HOP_MS) hits2.push(long.push(fr(t, -60))?.kind) // 80 ms dropout
    for (let t = 920; t <= 1000; t += HOP_MS) hits2.push(long.push(fr(t, -20))?.kind) // only 80 ms loud again
    expect(hits2.filter(Boolean)).toHaveLength(0)
  })

  it('a synthetic shout that builds up is classified as a shout, exactly once', () => {
    const signal = concat(noise(1000, 0.001), ramp(150, 0.3), sine(900, 0.3, 300), noise(2500, 0.001, 2))
    const hits = run(signal)
    expect(hits).toHaveLength(1)
    expect(hits[0].kind).toBe('shout')
    expect(hits[0].t).toBeGreaterThan(1000 + 120)
  })

  it('does not re-fire when the shout keeps going past the cooldown (needs release)', () => {
    const signal = concat(noise(1000, 0.001), ramp(150, 0.3), sine(6000, 0.3, 300))
    expect(run(signal)).toHaveLength(1)
  })

  it('normal speaking level never triggers', () => {
    const signal = concat(noise(1000, 0.001), ramp(200, 0.05), sine(3000, 0.05, 220), noise(500, 0.001, 3))
    expect(run(signal)).toHaveLength(0)
  })

  it('sensitivity offset makes a quieter shout trigger', () => {
    const quietShout = concat(noise(1000, 0.001), ramp(150, 0.06), sine(1000, 0.06, 300)) // ~ -27 dBFS rms
    expect(run(quietShout)).toHaveLength(0)
    expect(run(quietShout, { sensitivityDb: -10 })).toHaveLength(1)
  })

  it('adapts to a noisy room: the floor is learned during warm-up and raises the bar', () => {
    const det = createScreamDetector()
    for (let t = 0; t <= 700; t += HOP_MS) det.push(fr(t, -38)) // loud room
    expect(det.snapshot().floorDb).toBeCloseTo(-38, 0)
    expect(det.snapshot().shoutThresholdDb).toBeGreaterThan(-26)
    let fired = false
    for (let t = 720; t <= 1500; t += HOP_MS) if (det.push(fr(t, -22))) fired = true // would trigger in a quiet room
    expect(fired).toBe(false)
  })

  it('never triggers during warm-up, however loud', () => {
    const det = createScreamDetector()
    for (let t = 0; t < cfg.warmupMs; t += HOP_MS) expect(det.push(fr(t, -3))).toBeNull()
  })
})

describe('detector: clap (transient)', () => {
  it('a synthetic clap in a quiet room triggers once', () => {
    const signal = concat(noise(1000, 0.001), clap(0.6), noise(2000, 0.001, 2))
    const hits = run(signal)
    expect(hits).toHaveLength(1)
    expect(hits[0].kind).toBe('clap')
    expect(hits[0].peakDb).toBeGreaterThan(-14)
  })

  it('two claps 1 s apart are one summon (cooldown 2 s); 2.5 s apart are two', () => {
    const q = (ms: number, s: number) => noise(ms, 0.001, s)
    const close = concat(q(1000, 1), clap(0.6), q(960, 2), clap(0.6), q(2500, 3))
    expect(run(close)).toHaveLength(1)
    const far = concat(q(1000, 1), clap(0.6), q(2460, 2), clap(0.6), q(1500, 3))
    expect(run(far)).toHaveLength(2)
  })

  it('a faint tap and a plosive inside speech do not count', () => {
    expect(run(concat(noise(1000, 0.001), clap(0.05), noise(1500, 0.001, 2)))).toHaveLength(0) // peak ~ -26 dB
    // steady speech at ~ -30 dB rms with one loud transient inside it
    const speech = sine(1500, 0.045, 200)
    const withPlosive = Float32Array.from(speech)
    withPlosive.set(clap(0.5, 2, 10), samples(900))
    expect(run(concat(noise(1000, 0.001), withPlosive, noise(800, 0.001, 2)))).toHaveLength(0)
  })

  it('constant background noise never triggers', () => {
    expect(run(noise(15_000, 0.004, 9))).toHaveLength(0)
  })
})

describe('detector invariants (property tests)', () => {
  const frameSeq = fc.array(
    fc.record({
      dt: fc.integer({ min: 0, max: 120 }),
      rmsDb: fc.double({ min: -100, max: 0, noNaN: true }),
      crest: fc.double({ min: 0, max: 30, noNaN: true }),
    }),
    { minLength: 1, maxLength: 400 },
  )

  it('triggers are never closer together than the cooldown and never inside warm-up', () => {
    fc.assert(
      fc.property(frameSeq, (seq) => {
        const det = createScreamDetector()
        let t = 0
        const hits: ScreamTrigger[] = []
        for (const s of seq) {
          t += s.dt
          const h = det.push({ t, rmsDb: s.rmsDb, peakDb: s.rmsDb + s.crest })
          if (h) hits.push(h)
        }
        for (let i = 0; i < hits.length; i++) {
          expect(hits[i].t).toBeGreaterThanOrEqual(cfg.warmupMs)
          if (i > 0) expect(hits[i].t - hits[i - 1].t).toBeGreaterThanOrEqual(cfg.cooldownMs)
        }
      }),
      { numRuns: 200 },
    )
  })

  it('a constant level at or below -30 dBFS never triggers (any floor is learned)', () => {
    fc.assert(
      fc.property(fc.double({ min: -100, max: -30, noNaN: true }), fc.integer({ min: 2, max: 8 }), (level, crest) => {
        const det = createScreamDetector()
        for (let t = 0; t <= 20_000; t += HOP_MS) expect(det.push({ t, rmsDb: level, peakDb: level + crest })).toBeNull()
      }),
      { numRuns: 60 },
    )
  })

  it('survives non-finite input and keeps the snapshot finite', () => {
    const det = createScreamDetector()
    const junk = [NaN, Infinity, -Infinity, 12, -500]
    let t = 0
    for (const v of junk) {
      t += 20
      det.push({ t, rmsDb: v, peakDb: v })
      det.push({ t: NaN, rmsDb: v, peakDb: v })
    }
    const s = det.snapshot()
    expect(Number.isFinite(s.floorDb)).toBe(true)
    expect(Number.isFinite(s.shoutThresholdDb)).toBe(true)
  })

  it('reset() forgets the floor, the hold and the cooldown', () => {
    const det = createScreamDetector()
    for (let t = 0; t <= 700; t += HOP_MS) det.push(fr(t, -60))
    for (let t = 720; t <= 900; t += HOP_MS) det.push(fr(t, -20))
    det.reset()
    expect(det.snapshot().cooldownLeftMs).toBe(0)
    expect(det.snapshot().holdProgress).toBe(0)
  })
})

describe('mapMediaError', () => {
  it('maps the standard getUserMedia failures', () => {
    expect(mapMediaError({ name: 'NotAllowedError' })).toBe('permission-denied')
    expect(mapMediaError({ name: 'SecurityError' })).toBe('permission-denied')
    expect(mapMediaError({ name: 'NotFoundError' })).toBe('no-device')
    expect(mapMediaError({ name: 'NotReadableError' })).toBe('device-busy')
    expect(mapMediaError(new Error('boom'))).toBe('unknown')
    expect(mapMediaError(null)).toBe('unknown')
  })
})

// ───────────── controller (fake Web Audio, manual clock) ─────────────
function makeEnv(over: Partial<ScreamDeps> = {}) {
  let nowMs = 1000
  let timer: { fn: () => void; id: number } | null = null
  let nextId = 1
  let hidden: (() => void) | null = null
  let win: Float32Array = new Float32Array(WINDOW)
  const trackListeners: (() => void)[] = []
  const track = {
    stop: vi.fn(),
    addEventListener: vi.fn((_: 'ended', l: () => void) => void trackListeners.push(l)),
    removeEventListener: vi.fn(),
  }
  const stream: StreamLike = { getTracks: () => [track] }
  const analyser: AnalyserLike = {
    fftSize: 0,
    frequencyBinCount: WINDOW / 2,
    getFloatTimeDomainData: (buf) => buf.set(win.subarray(0, buf.length)),
    disconnect: vi.fn(),
  }
  const source = { connect: vi.fn(), disconnect: vi.fn() }
  const ctx: AudioContextLike = {
    resume: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined),
    createMediaStreamSource: vi.fn(() => source),
    createAnalyser: vi.fn(() => analyser),
  }
  const clearInterval = vi.fn((h: unknown) => {
    if (timer && timer.id === h) timer = null
  })
  const deps: ScreamDeps = {
    support: () => ({ ok: true }),
    getUserMedia: vi.fn(async () => stream),
    createContext: vi.fn(() => ctx),
    now: () => nowMs,
    setInterval: (fn) => {
      timer = { fn, id: nextId++ }
      return timer.id
    },
    clearInterval,
    onHidden: (cb) => {
      hidden = cb
      return () => {
        hidden = null
      }
    },
    ...over,
  }
  return {
    deps,
    track,
    ctx,
    source,
    analyser,
    clearInterval,
    setWindow: (w: Float32Array) => {
      win = w
    },
    advance(ms: number) {
      for (let t = 0; t < ms; t += HOP_MS) {
        nowMs += HOP_MS
        timer?.fn()
      }
    },
    fireHidden: () => hidden?.(),
    fireTrackEnded: () => trackListeners.forEach((l) => l()),
    hasTimer: () => timer !== null,
  }
}
const win = (arr: Float32Array) => arr.subarray(0, WINDOW) as Float32Array

describe('controller: lifecycle and privacy', () => {
  it('asks for RAW audio (no AGC / noise suppression), never video, and listens locally only', async () => {
    const env = makeEnv()
    const c = createScreamController({ deps: env.deps })
    await c.start()
    expect(c.getSnapshot().state).toBe('listening')
    expect(env.deps.getUserMedia).toHaveBeenCalledWith({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      video: false,
    })
    expect(env.source.connect).toHaveBeenCalledWith(env.analyser) // analyser only: nothing routed to a destination
    expect(env.analyser.fftSize).toBe(WINDOW)
    c.dispose()
  })

  it('does not touch the microphone until start() is called', () => {
    const env = makeEnv()
    createScreamController({ deps: env.deps })
    expect(env.deps.getUserMedia).not.toHaveBeenCalled()
    expect(env.deps.createContext).not.toHaveBeenCalled()
  })

  it('permission denied -> denied state, no audio context, can retry', async () => {
    const env = makeEnv({ getUserMedia: vi.fn(async () => Promise.reject({ name: 'NotAllowedError' })) })
    const c = createScreamController({ deps: env.deps })
    await c.start()
    expect(c.getSnapshot()).toMatchObject({ state: 'denied', errorCode: 'permission-denied' })
    expect(env.deps.createContext).not.toHaveBeenCalled()
    await c.start()
    expect(env.deps.getUserMedia).toHaveBeenCalledTimes(2)
  })

  it('no microphone -> unsupported with no-device', async () => {
    const env = makeEnv({ getUserMedia: vi.fn(async () => Promise.reject({ name: 'NotFoundError' })) })
    const c = createScreamController({ deps: env.deps })
    await c.start()
    expect(c.getSnapshot()).toMatchObject({ state: 'unsupported', errorCode: 'no-device', supported: true })
  })

  it('unsupported browser -> unsupported at creation, start() never requests the mic', async () => {
    const env = makeEnv({ support: () => ({ ok: false, code: 'insecure-context' }) })
    const c = createScreamController({ deps: env.deps })
    expect(c.getSnapshot()).toMatchObject({ state: 'unsupported', supported: false, errorCode: 'insecure-context' })
    await c.start()
    expect(env.deps.getUserMedia).not.toHaveBeenCalled()
  })

  it('stop() stops every track, closes the context, clears the timer and returns to idle', async () => {
    const env = makeEnv()
    const c = createScreamController({ deps: env.deps })
    await c.start()
    c.stop()
    expect(env.track.stop).toHaveBeenCalledTimes(1)
    expect(env.ctx.close).toHaveBeenCalledTimes(1)
    expect(env.hasTimer()).toBe(false)
    expect(c.getSnapshot()).toMatchObject({ state: 'idle', stopReason: 'user' })
  })

  it('auto-stops after durationMs: it never listens forever', async () => {
    const env = makeEnv()
    const c = createScreamController({ deps: env.deps, durationMs: 1000 })
    await c.start()
    env.setWindow(win(noise(50, 0.001)))
    env.advance(600)
    expect(c.getSnapshot().state).toBe('listening')
    expect(c.getSnapshot().remainingMs).toBeGreaterThan(0)
    env.advance(500)
    expect(c.getSnapshot()).toMatchObject({ state: 'idle', stopReason: 'timeout' })
    expect(env.track.stop).toHaveBeenCalled()
    expect(env.hasTimer()).toBe(false)
  })

  it('stops when the tab is hidden', async () => {
    const env = makeEnv()
    const c = createScreamController({ deps: env.deps })
    await c.start()
    env.fireHidden()
    expect(c.getSnapshot()).toMatchObject({ state: 'idle', stopReason: 'hidden' })
    expect(env.track.stop).toHaveBeenCalled()
  })

  it('stops when the microphone track ends (unplugged / permission revoked)', async () => {
    const env = makeEnv()
    const c = createScreamController({ deps: env.deps })
    await c.start()
    env.fireTrackEnded()
    expect(c.getSnapshot()).toMatchObject({ state: 'idle', stopReason: 'error', errorCode: 'no-device' })
  })

  it('stop() while the permission prompt is open releases the mic as soon as it resolves', async () => {
    let resolve!: (s: StreamLike) => void
    const env = makeEnv({ getUserMedia: vi.fn(() => new Promise<StreamLike>((r) => (resolve = r))) })
    const c = createScreamController({ deps: env.deps })
    const started = c.start()
    expect(c.getSnapshot().state).toBe('requesting')
    c.stop()
    expect(c.getSnapshot().state).toBe('idle')
    resolve({ getTracks: () => [env.track] })
    await started
    expect(env.track.stop).toHaveBeenCalled()
    expect(env.deps.createContext).not.toHaveBeenCalled()
    expect(c.getSnapshot().state).toBe('idle')
  })

  it('start() while already listening is a no-op; dispose() is idempotent and the controller stays reusable', async () => {
    const env = makeEnv()
    const c = createScreamController({ deps: env.deps })
    await c.start()
    await c.start()
    expect(env.deps.getUserMedia).toHaveBeenCalledTimes(1)
    c.dispose()
    c.dispose()
    expect(env.track.stop).toHaveBeenCalledTimes(1)
    await c.start() // StrictMode-style remount
    expect(c.getSnapshot().state).toBe('listening')
    c.dispose()
  })

  it('notifies subscribers and stops notifying after unsubscribe', async () => {
    const env = makeEnv()
    const c = createScreamController({ deps: env.deps })
    const spy = vi.fn()
    const off = c.subscribe(spy)
    await c.start()
    expect(spy).toHaveBeenCalled()
    spy.mockClear()
    off()
    c.stop()
    expect(spy).not.toHaveBeenCalled()
  })
})

describe('controller: detection end to end (fake analyser)', () => {
  const shoutWindow = win(sine(60, 0.3, 300))
  const quietWindow = win(noise(60, 0.001))

  it('a shout triggers once, reports it, and (default) turns the mic off', async () => {
    const env = makeEnv()
    const onTrigger = vi.fn()
    const c = createScreamController({ deps: env.deps, onTrigger })
    await c.start()
    env.setWindow(quietWindow)
    env.advance(800)
    env.setWindow(shoutWindow)
    env.advance(400)
    expect(onTrigger).toHaveBeenCalledTimes(1)
    expect(onTrigger.mock.calls[0][0].kind).toBe('shout')
    expect(c.getSnapshot()).toMatchObject({ state: 'triggered', stopReason: 'triggered' })
    expect(c.getSnapshot().lastTrigger?.kind).toBe('shout')
    expect(env.track.stop).toHaveBeenCalled()
    expect(env.hasTimer()).toBe(false)
  })

  it('stopOnTrigger:false keeps listening, shows triggered during the cooldown, then returns to listening', async () => {
    const env = makeEnv()
    const onTrigger = vi.fn()
    const c = createScreamController({ deps: env.deps, onTrigger, stopOnTrigger: false })
    await c.start()
    env.setWindow(quietWindow)
    env.advance(800)
    env.setWindow(shoutWindow)
    env.advance(300)
    expect(onTrigger).toHaveBeenCalledTimes(1)
    expect(c.getSnapshot().state).toBe('triggered')
    env.setWindow(quietWindow)
    env.advance(2200)
    expect(c.getSnapshot().state).toBe('listening')
    expect(onTrigger).toHaveBeenCalledTimes(1)
    c.dispose()
  })

  it('quiet room never triggers', async () => {
    const env = makeEnv()
    const onTrigger = vi.fn()
    const c = createScreamController({ deps: env.deps, onTrigger, durationMs: 60_000 })
    await c.start()
    env.setWindow(quietWindow)
    env.advance(10_000)
    expect(onTrigger).not.toHaveBeenCalled()
    expect(c.getSnapshot().state).toBe('listening')
    c.dispose()
  })

  it('reset() after a trigger returns to idle so the next scream can be armed', async () => {
    const env = makeEnv()
    const c = createScreamController({ deps: env.deps })
    await c.start()
    env.setWindow(quietWindow)
    env.advance(800)
    env.setWindow(shoutWindow)
    env.advance(400)
    expect(c.getSnapshot().state).toBe('triggered')
    c.reset()
    expect(c.getSnapshot().state).toBe('idle')
  })
})
