/**
 * Audio engine: one lazily-created AudioContext, a small bus graph, instant mute, ducking.
 *
 *   sfxIn (voices + reverb return) -> sfxDuck --\
 *                                                +-> master (volume x mute) -> compressor -> destination
 *   ambienceIn (scene beds) -------> ambDuck ---/
 *
 * Rules (CLAUDE.md §5.6, §16, docs/02 §13):
 *  - nothing is created or played before a user gesture (browser autoplay policy) -> `unlock()` from a gesture handler;
 *  - mute is instant (8 ms time-constant) and then the context is suspended to save CPU;
 *  - volumes are conservative (master 0.6) and everything runs through a compressor;
 *  - a hidden tab suspends the context.
 *
 * The factory takes its collaborators (session, environment) as arguments so it is fully testable in Node.
 * The app-wide singleton is wired in runtime.ts.
 */
import { clamp, duckGainFor } from './dsp'
import { createReverb, smoothTo } from './synth'

export type AudioStatus =
  /** Web Audio is not available */
  | 'unsupported'
  /** sound is muted by the user */
  | 'muted'
  /** waiting for the first user gesture */
  | 'locked'
  /** context suspended (tab hidden, or interrupted by the OS) */
  | 'suspended'
  | 'running'

export interface AudioSession {
  getMuted(): boolean
  /** subscribe to mute changes; returns an unsubscribe */
  subscribeMuted(cb: (muted: boolean) => void): () => void
}

export interface EngineEnv {
  readonly supported: boolean
  createContext(): AudioContext | null
  isHidden(): boolean
  onVisibilityChange(cb: () => void): () => void
  loadVolume(): number | null
  saveVolume(volume: number): void
}

export interface AudioGraph {
  ctx: AudioContext
  /** sfx voices connect here */
  sfxIn: GainNode
  /** ambience scenes connect here */
  ambienceIn: GainNode
  /** music beds connect here (ducks with the ambience) */
  musicIn: GainNode
  /** reverb send input */
  reverbIn: GainNode
}

export interface DuckOptions {
  /** gain reduction 0..0.95 on ambience (sfx get half). Default 0.6. */
  depth?: number
  /** safety net: auto-release after this many ms so a forgotten release can never leave the app ducked. Default 20000. */
  maxMs?: number
}

export interface AudioEngine {
  /** current status; also what useAudioStatus() returns */
  getStatus(): AudioStatus
  subscribe(listener: () => void): () => void
  /** create/resume the context. MUST be called from inside a user-gesture handler. Resolves true when running. */
  unlock(): Promise<boolean>
  readonly unlocked: boolean
  readonly hidden: boolean
  readonly muted: boolean
  /** true when a sound started right now would actually be heard */
  canPlay(): boolean
  /** null until unlocked */
  graph(): AudioGraph | null
  getMasterVolume(): number
  setMasterVolume(volume: number): void
  /** notified when the master volume changes (mute is separate: it overrides volume, see `subscribe`). Returns an unsubscribe. */
  subscribeVolume(listener: () => void): () => void
  /** Lower ambience (and slightly sfx) while e.g. a creature speaks. Returns an idempotent release function. */
  duck(key: string, options?: DuckOptions): () => void
  unduck(key: string): void
  rand: () => number
  dispose(): void
}

export const DEFAULT_MASTER_VOLUME = 0.6
export const SFX_BUS = 0.9
export const AMBIENCE_BUS = 0.55
export const MUSIC_BUS = 0.7
const MUTE_TC = 0.008
const UNMUTE_TC = 0.03
const SUSPEND_AFTER_MUTE_MS = 160
const DUCK_ATTACK_TC = 0.05
const DUCK_RELEASE_TC = 0.3

export function createAudioEngine(session: AudioSession, env: EngineEnv, rand: () => number = Math.random): AudioEngine {
  let ctx: AudioContext | null = null
  let graph: AudioGraph | null = null
  let master: GainNode | null = null
  let sfxDuck: GainNode | null = null
  let ambDuck: GainNode | null = null
  let unlocked = false
  let muted = session.getMuted()
  let hidden = env.isHidden()
  let volume = clamp(env.loadVolume() ?? DEFAULT_MASTER_VOLUME, 0, 1)
  let disposed = false
  let suspendTimer: ReturnType<typeof setTimeout> | null = null
  const ducks = new Map<string, { depth: number; timer: ReturnType<typeof setTimeout> | null }>()
  const listeners = new Set<() => void>()
  const volumeListeners = new Set<() => void>()
  let lastStatus: AudioStatus = 'locked'

  const computeStatus = (): AudioStatus => {
    if (!env.supported) return 'unsupported'
    if (muted) return 'muted'
    if (!unlocked) return 'locked'
    if (hidden || !ctx || ctx.state !== 'running') return 'suspended'
    return 'running'
  }
  lastStatus = computeStatus()

  const notify = () => {
    const next = computeStatus()
    if (next === lastStatus) return
    lastStatus = next
    listeners.forEach((l) => l())
  }

  const clearSuspendTimer = () => {
    if (suspendTimer) clearTimeout(suspendTimer)
    suspendTimer = null
  }

  const suspend = () => {
    if (ctx && ctx.state === 'running') void ctx.suspend().catch(() => undefined)
  }
  const resume = () => {
    if (ctx && unlocked && !hidden && !muted && ctx.state !== 'running') void ctx.resume().catch(() => undefined)
  }

  const applyDucks = () => {
    if (!ctx || !ambDuck || !sfxDuck) return
    const target = duckGainFor([...ducks.values()].map((d) => d.depth))
    const tc = target < 1 ? DUCK_ATTACK_TC : DUCK_RELEASE_TC
    const now = ctx.currentTime
    smoothTo(ambDuck.gain, now, target, tc)
    smoothTo(sfxDuck.gain, now, 1 - (1 - target) * 0.5, tc)
  }

  const applyMaster = () => {
    if (!ctx || !master) return
    smoothTo(master.gain, ctx.currentTime, muted ? 0 : volume, muted ? MUTE_TC : UNMUTE_TC)
  }

  const ensureGraph = (): AudioContext | null => {
    if (ctx) return ctx
    if (!env.supported || disposed) return null
    const created = env.createContext()
    if (!created) return null
    ctx = created
    master = ctx.createGain()
    master.gain.value = muted ? 0 : volume
    const compressor = ctx.createDynamicsCompressor()
    compressor.threshold.value = -16
    compressor.knee.value = 14
    compressor.ratio.value = 5
    compressor.attack.value = 0.004
    compressor.release.value = 0.22
    master.connect(compressor)
    compressor.connect(ctx.destination)

    const sfxIn = ctx.createGain()
    sfxIn.gain.value = SFX_BUS
    sfxDuck = ctx.createGain()
    sfxIn.connect(sfxDuck)
    sfxDuck.connect(master)

    const ambienceIn = ctx.createGain()
    ambienceIn.gain.value = AMBIENCE_BUS
    ambDuck = ctx.createGain()
    ambienceIn.connect(ambDuck)
    ambDuck.connect(master)

    const musicIn = ctx.createGain()
    musicIn.gain.value = MUSIC_BUS
    musicIn.connect(ambDuck)

    const reverb = createReverb(ctx)
    reverb.output.connect(sfxIn) // wet return rides the sfx bus (and its ducking)

    graph = { ctx, sfxIn, ambienceIn, musicIn, reverbIn: reverb.input }
    ctx.onstatechange = () => notify()
    applyDucks()
    return ctx
  }

  const unsubscribeMute = session.subscribeMuted((m) => {
    if (m === muted) return
    muted = m
    if (muted) {
      applyMaster()
      clearSuspendTimer()
      suspendTimer = setTimeout(() => {
        suspendTimer = null
        if (muted) suspend()
      }, SUSPEND_AFTER_MUTE_MS)
    } else {
      clearSuspendTimer()
      resume()
      applyMaster()
    }
    notify()
  })

  const unsubscribeVisibility = env.onVisibilityChange(() => {
    hidden = env.isHidden()
    if (hidden) suspend()
    else resume()
    notify()
  })

  const unlock = async (): Promise<boolean> => {
    const c = ensureGraph()
    if (!c) return false
    try {
      if (c.state !== 'running') await c.resume()
    } catch {
      /* resume outside a gesture rejects/stays suspended; status stays 'locked' */
    }
    if (c.state === 'running') {
      unlocked = true
      try {
        // iOS Safari: play a 1-sample silent buffer inside the gesture to fully open the output.
        const b = c.createBuffer(1, 1, 22050)
        const s = c.createBufferSource()
        s.buffer = b
        s.connect(c.destination)
        s.start(0)
        s.stop(c.currentTime + 0.01)
      } catch {
        /* non-fatal */
      }
      applyMaster()
      if (muted) {
        clearSuspendTimer()
        suspendTimer = setTimeout(() => {
          suspendTimer = null
          if (muted) suspend()
        }, SUSPEND_AFTER_MUTE_MS)
      }
    }
    notify()
    return unlocked
  }

  const unduck = (key: string) => {
    const d = ducks.get(key)
    if (!d) return
    if (d.timer) clearTimeout(d.timer)
    ducks.delete(key)
    applyDucks()
  }

  return {
    getStatus: () => lastStatus,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    unlock,
    get unlocked() {
      return unlocked
    },
    get hidden() {
      return hidden
    },
    get muted() {
      return muted
    },
    canPlay: () => Boolean(graph && unlocked && !muted && !hidden && ctx && ctx.state === 'running'),
    graph: () => graph,
    getMasterVolume: () => volume,
    setMasterVolume(v) {
      const next = clamp(Number.isFinite(v) ? v : DEFAULT_MASTER_VOLUME, 0, 1)
      const changed = next !== volume
      volume = next
      env.saveVolume(volume)
      applyMaster()
      if (changed) volumeListeners.forEach((l) => l())
    },
    subscribeVolume(listener) {
      volumeListeners.add(listener)
      return () => volumeListeners.delete(listener)
    },
    duck(key, options = {}) {
      unduck(key)
      const depth = clamp(options.depth ?? 0.6, 0, 0.95)
      const maxMs = options.maxMs ?? 20_000
      const entry = { depth, timer: setTimeout(() => unduck(key), maxMs) as ReturnType<typeof setTimeout> | null }
      ducks.set(key, entry)
      applyDucks()
      // idempotent, and must not release a *newer* duck registered under the same key
      return () => {
        if (ducks.get(key) === entry) unduck(key)
      }
    },
    unduck,
    rand,
    dispose() {
      disposed = true
      clearSuspendTimer()
      ducks.forEach((d) => d.timer && clearTimeout(d.timer))
      ducks.clear()
      unsubscribeMute()
      unsubscribeVisibility()
      listeners.clear()
      volumeListeners.clear()
      if (ctx) {
        ctx.onstatechange = null
        void ctx.close().catch(() => undefined)
      }
      ctx = null
      graph = null
    },
  }
}

const VOLUME_KEY = 'possessed.audio.volume'

/** Browser environment. Safe to construct during SSR/tests (everything is guarded). */
export function browserEnv(): EngineEnv {
  const w = typeof window === 'undefined' ? null : window
  const Ctor: typeof AudioContext | undefined =
    w?.AudioContext ?? (w as unknown as { webkitAudioContext?: typeof AudioContext } | null)?.webkitAudioContext
  return {
    supported: Boolean(Ctor),
    createContext() {
      if (!Ctor) return null
      try {
        return new Ctor({ latencyHint: 'interactive' })
      } catch {
        return null
      }
    },
    isHidden: () => (typeof document === 'undefined' ? false : document.visibilityState === 'hidden'),
    onVisibilityChange(cb) {
      if (typeof document === 'undefined') return () => undefined
      document.addEventListener('visibilitychange', cb)
      return () => document.removeEventListener('visibilitychange', cb)
    },
    loadVolume() {
      try {
        const raw = localStorage.getItem(VOLUME_KEY)
        const v = raw === null ? NaN : Number(raw)
        return Number.isFinite(v) ? v : null
      } catch {
        return null
      }
    },
    saveVolume(v) {
      try {
        localStorage.setItem(VOLUME_KEY, String(v))
      } catch {
        /* private mode etc. */
      }
    },
  }
}
