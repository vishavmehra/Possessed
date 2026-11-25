/**
 * Ambience manager: plays at most one scene at a time, crossfading between scenes, and stops entirely
 * while the tab is hidden (the engine also suspends the context).
 *
 * Screens request a scene with `acquire(scene)` (a request stack: the most recent live request wins,
 * releasing it falls back to the previous one). A short grace period after the last release means a route
 * change A -> A does not tear the scene down and rebuild it.
 *
 * Requests made before the audio context is unlocked are remembered and start the moment it unlocks.
 * While muted the scene keeps "playing" silently (the context is suspended, so it costs nothing) so
 * unmuting is instant and mid-scene.
 */
import { nextGapSeconds } from './dsp'
import type { AudioEngine } from './engine'
import { SCENES, type AmbientEvent, type SceneName } from './scenes'
import { Rig, smoothTo } from './synth'

export interface AmbienceRequest {
  id: number
  scene: SceneName
}

/** The scene that should be playing for a request stack: the most recent request, or none. Pure. */
export function resolveScene(stack: readonly AmbienceRequest[]): SceneName | null {
  return stack.length ? stack[stack.length - 1].scene : null
}

export interface AmbienceManager {
  /** Request a scene. Returns an idempotent release function. */
  acquire(scene: SceneName): () => void
  /** Imperative convenience: replaces the previous setScene() request. `null` clears it. */
  setScene(scene: SceneName | null): void
  /** scene the app wants (may not be audible yet) */
  getRequested(): SceneName | null
  /** scene whose audio graph is actually alive right now */
  getPlaying(): SceneName | null
  subscribe(listener: () => void): () => void
  dispose(): void
}

export interface AmbienceOptions {
  /** crossfade length in ms (default 1800) */
  fadeMs?: number
  /** wait this long after the last release before fading out (default 150) */
  graceMs?: number
}

interface ActiveScene {
  name: SceneName
  gain: GainNode
  rig: Rig
  timers: Set<ReturnType<typeof setTimeout>>
  disposed: boolean
}

export function createAmbience(engine: AudioEngine, options: AmbienceOptions = {}): AmbienceManager {
  const fadeMs = options.fadeMs ?? 1800
  const graceMs = options.graceMs ?? 150
  const stack: AmbienceRequest[] = []
  let nextId = 1
  let manualId: number | null = null
  let active: ActiveScene | null = null
  let graceTimer: ReturnType<typeof setTimeout> | null = null
  let disposed = false
  const listeners = new Set<() => void>()
  let lastNotified: [SceneName | null, SceneName | null] = [null, null]

  const notify = () => {
    const now: [SceneName | null, SceneName | null] = [resolveScene(stack), active?.name ?? null]
    if (now[0] === lastNotified[0] && now[1] === lastNotified[1]) return
    lastNotified = now
    listeners.forEach((l) => l())
  }

  const scheduleEvent = (scene: ActiveScene, def: AmbientEvent, first: boolean) => {
    const wait = nextGapSeconds(def.minGapSec * (first ? 0.3 : 1), first ? def.maxGapSec * 0.6 : def.maxGapSec, engine.rand)
    const timer = setTimeout(() => {
      scene.timers.delete(timer)
      if (scene.disposed) return
      const g = engine.graph()
      if (g && engine.canPlay()) {
        try {
          def.fire(
            new Rig({
              ctx: g.ctx,
              out: scene.gain,
              reverb: g.reverbIn,
              t0: g.ctx.currentTime + 0.01,
              intensity: 0.8,
              pitch: 1,
              rand: engine.rand,
            }),
          )
        } catch (err) {
          console.warn(`[audio] ambient event "${scene.name}/${def.id}" failed`, err)
        }
      }
      scheduleEvent(scene, def, false)
    }, wait * 1000)
    scene.timers.add(timer)
  }

  const start = (name: SceneName): ActiveScene | null => {
    const g = engine.graph()
    if (!g) return null
    const { ctx } = g
    const def = SCENES[name]
    const gain = ctx.createGain()
    const t = ctx.currentTime
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.linearRampToValueAtTime(1, t + Math.max(0.05, fadeMs / 1000))
    gain.connect(g.ambienceIn)
    const rig = new Rig({ ctx, out: gain, reverb: g.reverbIn, t0: t + 0.02, intensity: 0.8, pitch: 1, rand: engine.rand })
    const scene: ActiveScene = { name, gain, rig, timers: new Set(), disposed: false }
    try {
      def.build(rig)
    } catch (err) {
      console.warn(`[audio] ambience "${name}" failed to build`, err)
      rig.stopOwned(t)
      gain.disconnect()
      return null
    }
    for (const ev of def.events) scheduleEvent(scene, ev, true)
    return scene
  }

  const stop = (scene: ActiveScene, immediate: boolean) => {
    if (scene.disposed) return
    scene.disposed = true
    scene.timers.forEach((t) => clearTimeout(t))
    scene.timers.clear()
    const g = engine.graph()
    if (!g || immediate || fadeMs <= 0) {
      scene.rig.stopOwned(g ? g.ctx.currentTime : 0)
      scene.gain.disconnect()
      return
    }
    const now = g.ctx.currentTime
    smoothTo(scene.gain.gain, now, 0, fadeMs / 4000)
    scene.rig.stopOwned(now + (fadeMs * 1.25) / 1000)
    const t = setTimeout(() => scene.gain.disconnect(), fadeMs * 1.3 + 100)
    // do not keep Node test processes alive
    ;(t as unknown as { unref?: () => void }).unref?.()
  }

  const reconcile = () => {
    if (disposed) return
    const audible = engine.unlocked && !engine.hidden && Boolean(engine.graph())
    const want = audible ? resolveScene(stack) : null
    if (active?.name !== want) {
      if (active) stop(active, engine.hidden)
      active = want ? start(want) : null
    }
    notify()
  }

  const unsubscribeEngine = engine.subscribe(reconcile)

  const scheduleReconcile = () => {
    if (graceTimer) clearTimeout(graceTimer)
    graceTimer = setTimeout(() => {
      graceTimer = null
      reconcile()
    }, graceMs)
  }

  const release = (id: number) => {
    const i = stack.findIndex((r) => r.id === id)
    if (i < 0) return
    stack.splice(i, 1)
    if (stack.length === 0) scheduleReconcile()
    else reconcile()
  }

  const acquire = (scene: SceneName) => {
    const id = nextId++
    stack.push({ id, scene })
    if (graceTimer) {
      clearTimeout(graceTimer)
      graceTimer = null
    }
    reconcile()
    return () => release(id)
  }

  return {
    acquire,
    setScene(scene) {
      if (manualId !== null) release(manualId)
      manualId = null
      if (scene) {
        stack.push({ id: (manualId = nextId++), scene })
        if (graceTimer) {
          clearTimeout(graceTimer)
          graceTimer = null
        }
        reconcile()
      }
    },
    getRequested: () => resolveScene(stack),
    getPlaying: () => active?.name ?? null,
    subscribe(l) {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    dispose() {
      disposed = true
      unsubscribeEngine()
      if (graceTimer) clearTimeout(graceTimer)
      if (active) stop(active, true)
      active = null
      listeners.clear()
    },
  }
}
