/**
 * Ready-made GSAP ritual timelines over FX handles (CLAUDE.md §8 "orchestrated, not unrelated effects").
 * Each returns a PAUSED timeline with labels; pass whichever handles your screen mounted (missing ones are
 * skipped, timing stays the same). Play: tl.play(). Undo the exorcism: tl.reverse() (creature re-forms).
 * Reduced motion (`calm`): ~40 % shorter; effects already switch to their calm look by themselves.
 * Glitch pulses are always ≥ 0.4 s apart (PostFX rule).
 * createFxProxy / createPostProxy stand in for a handle that does not exist yet (a stage still compiling): build the timeline
 * on the proxies, attach the real handle when it arrives and it picks up at the timeline's current value (Exorcism rite).
 */
import gsap from 'gsap'
import type { FxHandle } from './handle'
import type { PostFXHandle } from './PostFX'
import { LEADER_END } from '@/engine/particles/bolt'

type H = FxHandle | null | undefined

export interface SequenceOptions {
  calm?: boolean
}

const GLITCH = 0.32
const has = (...xs: H[]) => xs.filter((x): x is FxHandle => !!x)

function glitch(tl: gsap.core.Timeline, post: PostFXHandle | null | undefined, at: number) {
  if (post) tl.fromTo(post, { glitch: 0 }, { glitch: 1, duration: GLITCH, ease: 'none', immediateRender: false }, Math.max(0, at))
}

/** strike lightning so its return stroke (LEADER_END of the strike) lands at `at`; returns that time */
function strike(tl: gsap.core.Timeline, bolt: H, start: number, duration: number) {
  if (bolt) tl.fromTo(bolt, { progress: 0 }, { progress: 1, duration, ease: 'none', immediateRender: false }, start)
  return start + LEADER_END * duration
}

export interface SummonHandles {
  circle?: H
  smoke?: H
  puff?: H
  ecto?: H
  bolt?: H
  post?: PostFXHandle | null
}

/** Summon (F07): circle draws → smoke rises → seal ignites → lift-off puff + ecto burst → strike + glitch. ≈ 4.9 s */
export function createSummonSequence(h: SummonHandles, { calm = false }: SequenceOptions = {}) {
  const k = calm ? 0.6 : 1
  const tl = gsap.timeline({ paused: true })
  const all = has(h.circle, h.smoke, h.puff, h.ecto, h.bolt)
  if (all.length) tl.set(all, { progress: 0 }, 0)
  tl.addLabel('ignite', 0)
  if (h.circle) tl.to(h.circle, { progress: 0.8, duration: 2.6 * k, ease: 'power1.inOut' }, 0)
  tl.addLabel('smoke', 0.9 * k)
  if (h.smoke) tl.to(h.smoke, { progress: 1, duration: 1.8 * k, ease: 'sine.out' }, 'smoke')
  tl.addLabel('seal', 2.7 * k)
  if (h.circle) tl.to(h.circle, { progress: 1, duration: 0.8 * k, ease: 'power2.in' }, 'seal')
  tl.addLabel('liftoff', 3.2 * k)
  if (h.puff) tl.to(h.puff, { progress: 1, duration: 2.4 * k, ease: 'none' }, 'liftoff')
  if (h.ecto) tl.to(h.ecto, { progress: 1, duration: 2 * k, ease: 'none' }, 'liftoff')
  tl.addLabel('strike', 3.3 * k)
  const hit = strike(tl, h.bolt, 3.3 * k, 1.6 * k)
  glitch(tl, h.post, hit - GLITCH / 2)
  tl.addLabel('end', Math.max(tl.duration(), 5.6 * k))
  return tl
}

export interface StitchHandles {
  /** steady crackle between the electrodes while charging (Lightning mode="arc") */
  arc?: H
  /** one or two strike bolts (Lightning mode="strike") */
  bolts?: H[]
  seam?: H
  puff?: H
  ecto?: H
  post?: PostFXHandle | null
}

/** Stitch (F20): charge arc → bolts strike (glitch on each return stroke) → seam sews itself shut → reveal. ≈ 6.6 s */
export function createStitchSequence(h: StitchHandles, { calm = false }: SequenceOptions = {}) {
  const k = calm ? 0.6 : 1
  const bolts = has(...(h.bolts ?? []))
  const tl = gsap.timeline({ paused: true })
  const all = has(h.arc, h.seam, h.puff, h.ecto, ...bolts)
  if (all.length) tl.set(all, { progress: 0 }, 0)
  tl.addLabel('charge', 0)
  if (h.arc) tl.to(h.arc, { progress: 1, duration: 0.9 * k, ease: 'power2.in' }, 0)
  tl.addLabel('strike', 0.9 * k)
  const gap = Math.max(0.45, 0.5 * k) // ≥ 0.4 s between glitch pulses
  bolts.forEach((b, i) => {
    const hit = strike(tl, b, 0.9 * k + i * gap, 1.5 * k)
    glitch(tl, h.post, hit - GLITCH / 2)
  })
  if (h.arc) tl.to(h.arc, { progress: 0, duration: 0.5 * k, ease: 'power1.out' }, 0.9 * k + 0.3)
  tl.addLabel('sew', 1.5 * k)
  if (h.seam) tl.to(h.seam, { progress: 1, duration: 3.8 * k, ease: 'power1.inOut' }, 'sew')
  tl.addLabel('reveal', 5.1 * k)
  if (h.puff) tl.to(h.puff, { progress: 1, duration: 2.2 * k, ease: 'none' }, 'reveal')
  if (h.ecto) tl.to(h.ecto, { progress: 1, duration: 1.8 * k, ease: 'none' }, 'reveal')
  tl.addLabel('end', Math.max(tl.duration(), 7.3 * k))
  return tl
}

export interface ExorcismHandles {
  salt?: H
  dissolve?: H
  /** EctoParticles mode="burst" around the creature */
  ecto?: H
  post?: PostFXHandle | null
}

export interface ExorcismOptions extends SequenceOptions {
  /** seconds held between pouring and sealing, for the creature's plea + shake (default 1.6) */
  plea?: number
  /** seconds the salt takes to pour, before calm scaling (default 1.8) */
  pour?: number
}

/**
 * Exorcise (F43, docs/06 §10.4): salt poured → (plea: screen shows the line, shakes the creature) → seal flares
 * + glitch → creature vaporises. Labels: salt, plea, seal, vaporise, gone. Start the 5 s resurrection window at
 * 'gone' (tl.eventCallback('onComplete')); undo = tl.reverse(). ≈ 5.8 s with the default plea.
 */
export function createExorcismSequence(h: ExorcismHandles, { calm = false, plea = 1.6, pour = 1.8 }: ExorcismOptions = {}) {
  const k = calm ? 0.6 : 1
  const tl = gsap.timeline({ paused: true })
  const all = has(h.salt, h.dissolve, h.ecto)
  if (all.length) tl.set(all, { progress: 0 }, 0)
  const pourT = Math.max(0.1, pour) * k
  tl.addLabel('salt', 0)
  if (h.salt) tl.to(h.salt, { progress: 0.85, duration: pourT, ease: 'power1.inOut' }, 0)
  tl.addLabel('plea', pourT)
  const sealAt = pourT + Math.max(0, plea)
  tl.addLabel('seal', sealAt)
  if (h.salt) tl.to(h.salt, { progress: 1, duration: 0.45 * k, ease: 'power2.out' }, 'seal')
  glitch(tl, h.post, sealAt + 0.1)
  tl.addLabel('vaporise', sealAt + 0.35 * k)
  if (h.dissolve) tl.to(h.dissolve, { progress: 1, duration: 1.9 * k, ease: 'power1.in' }, 'vaporise')
  if (h.ecto) tl.to(h.ecto, { progress: 1, duration: 2.1 * k, ease: 'none' }, 'vaporise')
  tl.addLabel('gone', Math.max(tl.duration(), sealAt + 2.4 * k))
  return tl
}

/** An FX handle that may not exist yet: it remembers what the timeline wrote and replays it onto the real handle on attach. */
export interface FxProxy extends FxHandle {
  attach(target: FxHandle | null): void
}

/**
 * Lets ONE timeline be built before the 3D stage is ready (the stage compiles shaders and may arrive late): tween the
 * proxy, attach the real handle when it exists, and the effect picks up at the timeline's current value, no restart.
 */
export function createFxProxy(): FxProxy {
  let target: FxHandle | null = null
  let progress = 0
  let intensity = 1
  return {
    get progress() {
      return progress
    },
    set progress(v: number) {
      progress = v
      if (target) target.progress = v
    },
    get intensity() {
      return intensity
    },
    set intensity(v: number) {
      intensity = v
      if (target) target.intensity = v
    },
    attach(t) {
      target = t
      if (t) {
        t.progress = progress
        t.intensity = intensity
      }
    },
  }
}

export interface PostProxy extends PostFXHandle {
  attach(target: PostFXHandle | null): void
}

/** createFxProxy for the PostFX glitch pulse. */
export function createPostProxy(): PostProxy {
  let target: PostFXHandle | null = null
  let glitch = 0
  return {
    get glitch() {
      return glitch
    },
    set glitch(v: number) {
      glitch = v
      if (target) target.glitch = v
    },
    attach(t) {
      target = t
      if (t) t.glitch = glitch
    },
  }
}
