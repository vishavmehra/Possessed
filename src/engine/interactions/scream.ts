/**
 * Summon by Scream - engine. CLAUDE.md §4.11, docs/06 §10.8, docs/16 §9.
 *
 * Three layers, each testable without a browser:
 *   1. Pure math:      measureFrame / updateFloor / thresholds          (Float32Array -> dBFS)
 *   2. Pure detector:  createScreamDetector().push(frame)               (clap + shout, debounce, cooldown)
 *   3. Controller:     createScreamController(deps)                      (mic permission, Web Audio, lifecycle)
 *
 * Privacy contract (docs/16 §9) enforced by the controller:
 *   - the microphone is only requested inside start(), which the UI calls from a user gesture;
 *   - audio is analysed in memory by an AnalyserNode. It is never recorded, stored, uploaded or played back
 *     (the analyser is not connected to the destination);
 *   - listening auto-stops after `durationMs` (default 20 s), when the tab is hidden, on unmount and on stop();
 *   - stopping always stops every MediaStreamTrack (the browser's mic indicator turns off) and closes the context.
 *
 * Detection is heuristic and mic-dependent (gain, distance). It is tuned with sensible defaults and a
 * `sensitivityDb` offset, but the plain button must always remain available (ScreamButton guarantees it).
 */

// ─────────────────────────────── 1. pure math ───────────────────────────────

/** Digital silence. Also the floor for linearToDb. */
export const DB_FLOOR = -100

/** Linear amplitude (1.0 = full scale) -> dBFS, clamped to [DB_FLOOR, +inf). */
export function linearToDb(x: number): number {
  if (!Number.isFinite(x) || x <= 1e-5) return DB_FLOOR
  return Math.max(DB_FLOOR, 20 * Math.log10(x))
}

export interface FrameLevel {
  rms: number
  peak: number
  /** RMS in dBFS. A full-scale sine is about -3.01 dBFS. */
  rmsDb: number
  /** Sample peak in dBFS. A full-scale sine is 0 dBFS. */
  peakDb: number
}

/** Measure one analyser window (time-domain floats in -1..1). Non-finite samples count as silence. */
export function measureFrame(samples: ArrayLike<number>): FrameLevel {
  const n = samples.length
  let sum = 0
  let peak = 0
  for (let i = 0; i < n; i++) {
    let s = samples[i]
    if (!Number.isFinite(s)) s = 0
    const a = s < 0 ? -s : s
    if (a > peak) peak = a
    sum += s * s
  }
  const rms = n > 0 ? Math.sqrt(sum / n) : 0
  return { rms, peak, rmsDb: linearToDb(rms), peakDb: linearToDb(peak) }
}

export interface ScreamConfig {
  /** A shout must stay above its threshold for MORE than this (docs: > 120 ms). */
  holdMs: number
  /** Dropouts shorter than this do not restart the shout hold timer. */
  graceMs: number
  /** After any trigger, ignore everything for this long (docs: 2 s). */
  cooldownMs: number
  /** After the stream opens, only learn the noise floor (mic start-up thump, UI click). */
  warmupMs: number
  /** Shout threshold = max(floor + shoutMarginDb, shoutMinDb) + sensitivityDb, on RMS dBFS. */
  shoutMarginDb: number
  shoutMinDb: number
  /** Clap threshold = max(floor + clapMarginDb, clapMinPeakDb) + sensitivityDb, on PEAK dBFS. */
  clapMarginDb: number
  clapMinPeakDb: number
  /** A clap's peak must exceed the previous window's RMS by this much (sharp onset). */
  clapRiseDb: number
  /** ...and be impulsive: peak - window RMS >= this. */
  clapCrestDb: number
  /** ...and the previous window must be quiet: prevRms <= floor + this. Rejects plosives inside speech. */
  clapQuietMarginDb: number
  /** After a trigger, a shout must drop this far below its threshold before it can re-arm. */
  releaseHysteresisDb: number
  /** Noise floor rises at most this fast (dB/s) and falls quickly (time constant floorFallTauMs). */
  floorRiseDbPerSec: number
  floorFallTauMs: number
  floorMinDb: number
  floorMaxDb: number
  /** User sensitivity offset. Negative = more sensitive (lower thresholds). */
  sensitivityDb: number
}

export const DEFAULT_SCREAM_CONFIG: Readonly<ScreamConfig> = Object.freeze({
  holdMs: 120,
  graceMs: 40,
  cooldownMs: 2000,
  warmupMs: 500,
  shoutMarginDb: 22,
  shoutMinDb: -26,
  clapMarginDb: 30,
  clapMinPeakDb: -14,
  clapRiseDb: 18,
  clapCrestDb: 6,
  clapQuietMarginDb: 14,
  releaseHysteresisDb: 3,
  floorRiseDbPerSec: 1,
  floorFallTauMs: 300,
  floorMinDb: -80,
  floorMaxDb: -35,
  sensitivityDb: 0,
})

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)

/**
 * Adaptive noise floor ("minimum statistics"): follows quieter levels quickly, creeps up slowly, so a
 * sustained shout barely moves it but a permanently noisier room is eventually absorbed.
 */
export function updateFloor(
  floorDb: number,
  rmsDb: number,
  dtMs: number,
  cfg: Pick<ScreamConfig, 'floorRiseDbPerSec' | 'floorFallTauMs' | 'floorMinDb' | 'floorMaxDb'>,
): number {
  let next = floorDb
  if (dtMs > 0) {
    if (rmsDb < floorDb) {
      const a = 1 - Math.exp(-dtMs / Math.max(1, cfg.floorFallTauMs))
      next = floorDb + (rmsDb - floorDb) * a
    } else {
      next = Math.min(rmsDb, floorDb + (cfg.floorRiseDbPerSec * dtMs) / 1000)
    }
  }
  return clamp(next, cfg.floorMinDb, cfg.floorMaxDb)
}

export const shoutThresholdDb = (floorDb: number, cfg: ScreamConfig) =>
  Math.max(floorDb + cfg.shoutMarginDb, cfg.shoutMinDb) + cfg.sensitivityDb

export const clapThresholdDb = (floorDb: number, cfg: ScreamConfig) =>
  Math.max(floorDb + cfg.clapMarginDb, cfg.clapMinPeakDb) + cfg.sensitivityDb

/** Map dBFS onto a 0..1 meter position (-60 dBFS .. 0 dBFS). */
export function dbToMeter(db: number, minDb = -60, maxDb = 0): number {
  if (!Number.isFinite(db)) return 0
  return clamp((db - minDb) / (maxDb - minDb), 0, 1)
}

// ─────────────────────────────── 2. pure detector ───────────────────────────────

export interface ScreamFrame {
  /** Monotonic milliseconds (performance.now()). */
  t: number
  rmsDb: number
  peakDb: number
}

export type ScreamKind = 'clap' | 'shout'

export interface ScreamTrigger {
  kind: ScreamKind
  t: number
  rmsDb: number
  peakDb: number
  floorDb: number
}

export interface DetectorSnapshot {
  floorDb: number
  shoutThresholdDb: number
  clapThresholdDb: number
  warmingUp: boolean
  /** 0..1 progress of the current shout hold; 0 when not above threshold. */
  holdProgress: number
  cooldownLeftMs: number
}

export interface ScreamDetector {
  /** Feed one analysis frame. Returns a trigger at most once per cooldown, else null. */
  push(frame: ScreamFrame): ScreamTrigger | null
  snapshot(): DetectorSnapshot
  setConfig(patch: Partial<ScreamConfig>): void
  reset(): void
}

export function createScreamDetector(initial: Partial<ScreamConfig> = {}): ScreamDetector {
  let cfg: ScreamConfig = { ...DEFAULT_SCREAM_CONFIG, ...initial }
  let startT: number | null = null
  let lastT = 0
  let floor: number = cfg.floorMinDb
  let prevRmsDb = DB_FLOOR
  let aboveSince: number | null = null
  let belowSince: number | null = null
  let cooldownUntil = -Infinity
  let needsRelease = false
  let nowT = 0

  function reset() {
    startT = null
    lastT = 0
    floor = cfg.floorMinDb
    prevRmsDb = DB_FLOOR
    aboveSince = null
    belowSince = null
    cooldownUntil = -Infinity
    needsRelease = false
  }

  function push(frame: ScreamFrame): ScreamTrigger | null {
    const { t } = frame
    if (!Number.isFinite(t)) return null
    const rmsDb = Number.isFinite(frame.rmsDb) ? frame.rmsDb : DB_FLOOR
    const peakDb = Number.isFinite(frame.peakDb) ? frame.peakDb : DB_FLOOR
    nowT = t

    if (startT === null) {
      startT = t
      lastT = t
      floor = clamp(rmsDb, cfg.floorMinDb, cfg.floorMaxDb)
      prevRmsDb = rmsDb
      return null
    }

    const dt = Math.max(0, t - lastT)
    lastT = t
    const warming = t - startT < cfg.warmupMs
    floor = warming
      ? clamp(Math.min(floor, rmsDb), cfg.floorMinDb, cfg.floorMaxDb) // learn the quietest level first
      : updateFloor(floor, rmsDb, dt, cfg)

    const shoutThr = shoutThresholdDb(floor, cfg)
    const clapThr = clapThresholdDb(floor, cfg)
    let trigger: ScreamTrigger | null = null

    if (t >= cooldownUntil) {
      if (needsRelease && rmsDb < shoutThr - cfg.releaseHysteresisDb) needsRelease = false

      // Sustained loudness ("shout"): above threshold for > holdMs, tolerating short dropouts.
      if (!warming && rmsDb >= shoutThr) {
        belowSince = null
        if (aboveSince === null) aboveSince = t
      } else if (aboveSince !== null) {
        if (belowSince === null) belowSince = t
        if (t - belowSince > cfg.graceMs) {
          aboveSince = null
          belowSince = null
        }
      }
      // The CURRENT frame must be loud too: a grace-period dropout keeps the timer alive but never fires.
      const isShout = !needsRelease && !warming && rmsDb >= shoutThr && aboveSince !== null && t - aboveSince > cfg.holdMs

      // Transient ("clap"): sharp, impulsive onset out of a quiet window.
      const isClap =
        !warming &&
        peakDb >= clapThr &&
        peakDb - prevRmsDb >= cfg.clapRiseDb &&
        peakDb - rmsDb >= cfg.clapCrestDb &&
        prevRmsDb <= floor + cfg.clapQuietMarginDb

      if (isClap) trigger = { kind: 'clap', t, rmsDb, peakDb, floorDb: floor }
      else if (isShout) trigger = { kind: 'shout', t, rmsDb, peakDb, floorDb: floor }
    }

    prevRmsDb = rmsDb
    if (trigger) {
      cooldownUntil = t + cfg.cooldownMs
      needsRelease = true
      aboveSince = null
      belowSince = null
    }
    return trigger
  }

  return {
    push,
    reset,
    setConfig(patch) {
      cfg = { ...cfg, ...patch }
    },
    snapshot() {
      return {
        floorDb: floor,
        shoutThresholdDb: shoutThresholdDb(floor, cfg),
        clapThresholdDb: clapThresholdDb(floor, cfg),
        warmingUp: startT === null || nowT - startT < cfg.warmupMs,
        holdProgress: aboveSince === null ? 0 : clamp((nowT - aboveSince) / (cfg.holdMs + 1), 0, 1),
        cooldownLeftMs: Math.max(0, cooldownUntil - nowT),
      }
    },
  }
}

// ─────────────────────────────── 3. controller (Web Audio + lifecycle) ───────────────────────────────

export type ScreamState = 'idle' | 'requesting' | 'listening' | 'denied' | 'unsupported' | 'triggered'
export type ScreamErrorCode =
  | 'permission-denied'
  | 'no-api'
  | 'insecure-context'
  | 'no-device'
  | 'device-busy'
  | 'unknown'
export type ScreamStopReason = 'user' | 'timeout' | 'triggered' | 'hidden' | 'unmount' | 'error'

export interface ScreamSnapshot {
  state: ScreamState
  /** False when this browser cannot listen at all (the plain button still works). */
  supported: boolean
  rmsDb: number
  peakDb: number
  floorDb: number
  thresholdDb: number
  /** Time left before auto-stop while listening, else 0. */
  remainingMs: number
  errorCode: ScreamErrorCode | null
  stopReason: ScreamStopReason | null
  lastTrigger: ScreamTrigger | null
}

// Structural types so tests can inject fakes and so the real DOM objects are assignable.
export interface TrackLike {
  stop(): void
  addEventListener?(type: 'ended', listener: () => void): void
  removeEventListener?(type: 'ended', listener: () => void): void
}
export interface StreamLike {
  getTracks(): TrackLike[]
}
export interface AnalyserLike {
  fftSize: number
  readonly frequencyBinCount: number
  getFloatTimeDomainData(array: Float32Array<ArrayBuffer>): void
  disconnect(): void
}
export interface SourceLike {
  connect(node: AnalyserLike): unknown
  disconnect(): void
}
export interface AudioContextLike {
  resume?(): Promise<void>
  close(): Promise<void>
  createMediaStreamSource(stream: StreamLike): SourceLike
  createAnalyser(): AnalyserLike
}

export interface ScreamDeps {
  support(): { ok: true } | { ok: false; code: ScreamErrorCode }
  getUserMedia(constraints: MediaStreamConstraints): Promise<StreamLike>
  createContext(): AudioContextLike
  now(): number
  setInterval(fn: () => void, ms: number): unknown
  clearInterval(handle: unknown): void
  /** Subscribe to "page hidden / being left". Returns an unsubscribe. */
  onHidden(cb: () => void): () => void
}

export interface ScreamControllerOptions {
  /** Auto-stop after this long. Default 20 000 ms. Never listen indefinitely. */
  durationMs?: number
  /** Stop the microphone as soon as it triggers (default true: most private). */
  stopOnTrigger?: boolean
  config?: Partial<ScreamConfig>
  onTrigger?: (trigger: ScreamTrigger) => void
  deps?: Partial<ScreamDeps>
}

export interface ScreamController {
  /** MUST be called from a user gesture (click / key). Requests the mic and starts listening. */
  start(): Promise<void>
  stop(reason?: ScreamStopReason): void
  /** Stop and clear a triggered/denied/unsupported state back to idle. */
  reset(): void
  configure(opts: Pick<ScreamControllerOptions, 'durationMs' | 'stopOnTrigger' | 'config'>): void
  subscribe(listener: () => void): () => void
  getSnapshot(): ScreamSnapshot
  /** Idempotent: stops listening. The controller stays reusable (React StrictMode remounts). */
  dispose(): void
}

export const DEFAULT_LISTEN_MS = 20_000
const POLL_MS = 20
const LEVEL_PUBLISH_MS = 80
const FFT_SIZE = 2048 // ~43 ms @ 48 kHz: longer than the poll gap so a 5 ms clap can never fall between windows

/** Map a getUserMedia rejection to a code. Pure. */
export function mapMediaError(e: unknown): ScreamErrorCode {
  const name = typeof e === 'object' && e !== null ? (e as { name?: unknown }).name : undefined
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
    case 'PermissionDeniedError':
      return 'permission-denied'
    case 'NotFoundError':
    case 'DevicesNotFoundError':
    case 'OverconstrainedError':
      return 'no-device'
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
      return 'device-busy'
    default:
      return 'unknown'
  }
}

type AudioCtor = new (opts?: AudioContextOptions) => AudioContext

function browserDeps(): ScreamDeps {
  const audioCtor = (): AudioCtor | undefined =>
    typeof window === 'undefined'
      ? undefined
      : (window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioCtor }).webkitAudioContext)
  return {
    support() {
      if (typeof window === 'undefined' || typeof navigator === 'undefined') return { ok: false, code: 'no-api' }
      if (window.isSecureContext === false) return { ok: false, code: 'insecure-context' }
      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        return { ok: false, code: 'no-api' }
      }
      if (!audioCtor()) return { ok: false, code: 'no-api' }
      return { ok: true }
    },
    getUserMedia: (c) => navigator.mediaDevices.getUserMedia(c) as Promise<StreamLike>,
    createContext() {
      const Ctor = audioCtor()
      if (!Ctor) throw new Error('Web Audio unavailable')
      return new Ctor({ latencyHint: 'interactive' }) as unknown as AudioContextLike
    },
    now: () => performance.now(),
    setInterval: (fn, ms) => window.setInterval(fn, ms),
    clearInterval: (h) => window.clearInterval(h as number),
    onHidden(cb) {
      const onVis = () => {
        if (document.hidden) cb()
      }
      document.addEventListener('visibilitychange', onVis)
      window.addEventListener('pagehide', cb)
      return () => {
        document.removeEventListener('visibilitychange', onVis)
        window.removeEventListener('pagehide', cb)
      }
    },
  }
}

interface Runtime {
  stream: StreamLike
  ctx: AudioContextLike | null
  source: SourceLike | null
  analyser: AnalyserLike | null
  buf: Float32Array<ArrayBuffer> | null
  timer: unknown
  offHidden: (() => void) | null
  trackEnded: (() => void) | null
  deadline: number
  triggeredUntil: number
  lastPublish: number
}

export function createScreamController(options: ScreamControllerOptions = {}): ScreamController {
  const deps: ScreamDeps = { ...browserDeps(), ...options.deps }
  let durationMs = options.durationMs ?? DEFAULT_LISTEN_MS
  let stopOnTrigger = options.stopOnTrigger ?? true
  const detector = createScreamDetector(options.config)
  const listeners = new Set<() => void>()

  const support = deps.support()
  let snap: ScreamSnapshot = {
    state: support.ok ? 'idle' : 'unsupported',
    supported: support.ok,
    rmsDb: DB_FLOOR,
    peakDb: DB_FLOOR,
    floorDb: DB_FLOOR,
    thresholdDb: shoutThresholdDb(DEFAULT_SCREAM_CONFIG.floorMinDb, { ...DEFAULT_SCREAM_CONFIG, ...options.config }),
    remainingMs: 0,
    errorCode: support.ok ? null : support.code,
    stopReason: null,
    lastTrigger: null,
  }
  let rt: Runtime | null = null
  /** Bumped by every stop(); an in-flight start() whose token no longer matches abandons itself. */
  let token = 0

  const publish = (patch: Partial<ScreamSnapshot>) => {
    snap = { ...snap, ...patch }
    for (const l of [...listeners]) l()
  }

  function teardown() {
    const r = rt
    rt = null
    if (!r) return
    if (r.timer !== null) deps.clearInterval(r.timer)
    r.offHidden?.()
    for (const track of r.stream.getTracks()) {
      if (r.trackEnded) track.removeEventListener?.('ended', r.trackEnded)
      try {
        track.stop()
      } catch {
        /* a track that is already ended cannot throw anything we can act on */
      }
    }
    try {
      r.source?.disconnect()
      r.analyser?.disconnect()
    } catch {
      /* nodes may already be disconnected */
    }
    void r.ctx?.close().catch(() => undefined)
  }

  function stop(reason: ScreamStopReason = 'user') {
    token++
    const wasActive = rt !== null || snap.state === 'requesting'
    teardown()
    if (!wasActive) return
    publish({
      state: reason === 'triggered' ? 'triggered' : 'idle',
      stopReason: reason,
      remainingMs: 0,
      rmsDb: DB_FLOOR,
      peakDb: DB_FLOOR,
    })
  }

  function poll() {
    const r = rt
    if (!r || !r.analyser || !r.buf) return
    r.analyser.getFloatTimeDomainData(r.buf)
    const t = deps.now()
    const level = measureFrame(r.buf)
    const trig = detector.push({ t, rmsDb: level.rmsDb, peakDb: level.peakDb })
    const det = detector.snapshot()
    const remainingMs = Math.max(0, r.deadline - t)

    if (trig) {
      if (stopOnTrigger) {
        snap = { ...snap, lastTrigger: trig, floorDb: det.floorDb, thresholdDb: det.shoutThresholdDb }
        stop('triggered')
        options.onTrigger?.(trig)
        return
      }
      r.triggeredUntil = t + det.cooldownLeftMs
      publish({ state: 'triggered', lastTrigger: trig })
      options.onTrigger?.(trig)
    } else if (snap.state === 'triggered' && t >= r.triggeredUntil) {
      publish({ state: 'listening' })
    }

    if (remainingMs <= 0) {
      stop('timeout')
      return
    }
    if (t - r.lastPublish >= LEVEL_PUBLISH_MS) {
      r.lastPublish = t
      publish({
        rmsDb: level.rmsDb,
        peakDb: level.peakDb,
        floorDb: det.floorDb,
        thresholdDb: det.shoutThresholdDb,
        remainingMs,
      })
    }
  }

  async function start(): Promise<void> {
    if (snap.state === 'requesting' || snap.state === 'listening') return
    const sup = deps.support()
    if (!sup.ok) {
      publish({ state: 'unsupported', supported: false, errorCode: sup.code, stopReason: 'error' })
      return
    }
    const my = ++token
    publish({
      state: 'requesting',
      supported: true,
      errorCode: null,
      stopReason: null,
      remainingMs: durationMs,
      rmsDb: DB_FLOOR,
      peakDb: DB_FLOOR,
    })

    // Raw, unprocessed audio: echo cancellation / noise suppression / AGC would flatten claps and shouts.
    let stream: StreamLike
    try {
      stream = await deps.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        video: false,
      })
    } catch (e) {
      if (my !== token) return
      const code = mapMediaError(e)
      publish({
        state: code === 'permission-denied' ? 'denied' : 'unsupported',
        errorCode: code,
        stopReason: 'error',
        remainingMs: 0,
      })
      return
    }
    if (my !== token) {
      // stop() / unmount happened while the permission prompt was open: release the mic immediately.
      for (const t of stream.getTracks()) t.stop()
      return
    }

    const r: Runtime = {
      stream,
      ctx: null,
      source: null,
      analyser: null,
      buf: null,
      timer: null,
      offHidden: null,
      trackEnded: null,
      deadline: 0,
      triggeredUntil: 0,
      lastPublish: -Infinity,
    }
    rt = r
    try {
      const ctx = deps.createContext()
      r.ctx = ctx
      await ctx.resume?.()
      if (my !== token || rt !== r) return // stop() already tore everything down
      const source = ctx.createMediaStreamSource(stream)
      const analyser = ctx.createAnalyser()
      analyser.fftSize = FFT_SIZE
      source.connect(analyser) // NOT connected to ctx.destination: nothing is ever played back
      r.source = source
      r.analyser = analyser
      r.buf = new Float32Array(analyser.fftSize) as Float32Array<ArrayBuffer>
    } catch {
      if (my !== token) return
      stop('error')
      publish({ state: 'unsupported', errorCode: 'unknown' })
      return
    }

    detector.reset()
    r.deadline = deps.now() + durationMs
    r.trackEnded = () => {
      if (rt === r) {
        stop('error')
        publish({ errorCode: 'no-device' })
      }
    }
    for (const track of stream.getTracks()) track.addEventListener?.('ended', r.trackEnded)
    r.offHidden = deps.onHidden(() => stop('hidden'))
    r.timer = deps.setInterval(poll, POLL_MS)
    publish({ state: 'listening', remainingMs: durationMs })
  }

  return {
    start,
    stop,
    reset() {
      stop('user')
      if (snap.supported) publish({ state: 'idle', errorCode: null, stopReason: null, remainingMs: 0 })
    },
    configure(opts) {
      if (opts.durationMs !== undefined) durationMs = opts.durationMs
      if (opts.stopOnTrigger !== undefined) stopOnTrigger = opts.stopOnTrigger
      if (opts.config) detector.setConfig(opts.config)
    },
    subscribe(l) {
      listeners.add(l)
      return () => {
        listeners.delete(l)
      }
    },
    getSnapshot: () => snap,
    dispose() {
      stop('unmount')
    },
  }
}
