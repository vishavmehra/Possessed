/**
 * The fusion cinematic: ONE GSAP master timeline over the table rig (CLAUDE.md §3.3 "orchestrated, not unrelated
 * effects"). `pre` (lever -> power -> clamps -> converge -> hold) runs while runFusion works; the page pauses the
 * master at the `gate` label until the real result exists, then appends `post` (strike -> merge -> sew -> burst ->
 * wake) which nests the FX kit's createStitchSequence. Every tween is fromTo + immediateRender:false so seek/Skip
 * are idempotent. Missing rig parts are skipped; timing stays the same.
 */
import gsap from 'gsap'
import type { Object3D } from 'three'
import type { Emotion } from '@shared/schemas'
import type { FxHandle, PostFXHandle } from '@/components/fx3d'
import { createStitchSequence } from '@/components/fx3d/sequences'
import { stitchesVisible } from '@/engine/fusion/seams'
import { TABLE_NODES } from '@/engine/fusion/table'
import type { SfxName } from '@/engine/audio'
import type { Beat, SlotId } from './model'

export type V3 = [number, number, number]

export interface SlotRig {
  /** positioned + scaled group on the platform */
  group: Object3D | null
  /** inner group: scale 1 at rest, collapses during the merge */
  pop: Object3D | null
  base: V3
  emotion?: Emotion
}

export interface BodyRig {
  group: Object3D | null
  pop: Object3D | null
  clean: Object3D | null
  baked: Object3D | null
  seam: Object3D | null
  /** seam centroid on seam_focus (between the electrodes) */
  lift: V3
  /** standing on the slab after the wake */
  rest: V3
  /** read every frame by the body's animator */
  awake: number
  emotion?: Emotion
  stitchCount: number
  /** the burst has happened (a late-decoded baked cutout swaps in immediately) */
  swapped: boolean
}

export interface Rig {
  /** 0..1 of the LeverPull clip (the table applies it to the GLB action) */
  lever: { t: number }
  clampA: Object3D | null
  clampB: Object3D | null
  lamp: Object3D | null
  idle: Object3D | null
  live: Object3D | null
  lampLight: { intensity: number } | null
  slots: Record<SlotId, SlotRig>
  body: BodyRig
  fx: {
    arc: FxHandle | null
    boltA: FxHandle | null
    boltB: FxHandle | null
    seam: FxHandle | null
    puff: FxHandle | null
    ecto: FxHandle | null
    post: PostFXHandle | null
    /** machinery GLB: Tesla coil tip -> table electrode (Lightning arc), one per side */
    coilA: FxHandle | null
    coilB: FxHandle | null
    /** machinery GLB: the three overhead rods -> seam_focus (Lightning strike) */
    rods: Array<FxHandle | null>
  }
  /** machinery GLB charge 0..1: ring spin speed + ecto tip glow (read every frame by the machinery) */
  machine: { charge: number }
  /** true while Skip seeks: no sound bursts */
  quiet: boolean
}

const SLOT_Y = TABLE_NODES.slot_A[1]
/** how far each parent is dragged toward the seam on converge */
export const CONVERGE = 0.32
export const CLAMP_OPEN = 1.35
export const LAMP_ON = 26
/** the lamp at rest: a low candle, so the idle table is lit but not live */
export const LAMP_REST = LAMP_ON * 0.2
/** glow = live energy only: the ecto emissives idle at this fraction and follow rig.machine.charge up to full */
export const GLOW_REST = 0.04
export const glowFor = (charge: number) => GLOW_REST + (1 - GLOW_REST) * Math.min(1, Math.max(0, Number.isFinite(charge) ? charge : 0))
/**
 * Bloom per beat: quiet at idle so the burst and the CTA read, full only while lightning and the burst are live,
 * then eased down so the woken creature is the brightest thing on the stage.
 */
export function bloomFor(beat: Beat | null): number {
  switch (beat) {
    case 'strike':
    case 'merge':
    case 'sew':
    case 'burst':
      return 0.85
    case 'power':
    case 'clamp':
    case 'converge':
    case 'hold':
      return 0.6
    case 'wake':
      return 0.5
    default:
      return 0.4
  }
}

export function createRig(): Rig {
  const slot = (x: number): SlotRig => ({ group: null, pop: null, base: [x, SLOT_Y, 0] })
  return {
    lever: { t: 0 },
    clampA: null,
    clampB: null,
    lamp: null,
    idle: null,
    live: null,
    lampLight: null,
    slots: { A: slot(TABLE_NODES.slot_A[0]), B: slot(TABLE_NODES.slot_B[0]) },
    body: { group: null, pop: null, clean: null, baked: null, seam: null, lift: [0, 1.2, 0], rest: [0, 1.0, 0], awake: 0, stitchCount: 0, swapped: false },
    fx: { arc: null, boltA: null, boltB: null, seam: null, puff: null, ecto: null, post: null, coilA: null, coilB: null, rods: [null, null, null] },
    machine: { charge: 0 },
    quiet: false,
  }
}

/** 'hero' frames the woken creature at about 40-45% of the stage height */
export type CamPose = 'rest' | 'close' | 'punch' | 'hero'

export interface Cues {
  beat: (b: Beat) => void
  sound: (name: SfxName, o?: { pitch?: number; intensity?: number; delaySec?: number }) => void
  camera: (pose: CamPose) => void
  /** fires just before the burst: the page pauses here until the fusion is saved */
  gate: () => void
  wake: () => void
}

const set3 = (o: Object3D | null, v: number) => o?.scale.setScalar(v)

/** Rest pose of the table (instant, or eased when `ease` seconds > 0). Kills nothing: kill the master first. */
export function restTable(rig: Rig, ease = 0) {
  const to = (target: object, vars: gsap.TweenVars) => (ease > 0 ? gsap.to(target, { ...vars, duration: ease, ease: 'power2.inOut', overwrite: true }) : gsap.set(target, vars))
  to(rig.lever, { t: 0 })
  for (const c of [rig.clampA, rig.clampB]) if (c) to(c.scale, { x: CLAMP_OPEN, y: CLAMP_OPEN, z: CLAMP_OPEN })
  if (rig.lamp) to(rig.lamp.rotation, { z: 0 })
  if (rig.lampLight) to(rig.lampLight, { intensity: LAMP_REST })
  if (rig.idle) rig.idle.visible = true
  if (rig.live) rig.live.visible = false
  for (const s of Object.values(rig.slots)) {
    s.emotion = undefined
    if (s.group) to(s.group.position, { x: s.base[0], y: s.base[1], z: s.base[2] })
    if (s.group) to(s.group.rotation, { z: 0 })
    if (s.pop) to(s.pop.scale, { x: 1, y: 1, z: 1 })
    if (s.pop) to(s.pop.position, { x: 0 })
  }
  const b = rig.body
  b.awake = 0
  b.emotion = undefined
  b.swapped = false
  set3(b.pop, 0.0001)
  for (const h of [rig.fx.arc, rig.fx.boltA, rig.fx.boltB, rig.fx.seam, rig.fx.puff, rig.fx.ecto, rig.fx.coilA, rig.fx.coilB, ...rig.fx.rods]) if (h) h.progress = 0
  to(rig.machine, { charge: 0 })
  if (rig.fx.post) rig.fx.post.glitch = 0
}

/** lever -> power -> clamp -> converge -> hold. ≈ 2.6 s (calm ≈ 0.9 s, no camera, lamp or slide). */
export function buildPre(rig: Rig, cues: Cues, { calm = false } = {}) {
  const k = calm ? 0.35 : 1
  const say = (b: Beat) => () => cues.beat(b)
  const snd = (n: SfxName, o?: Parameters<Cues['sound']>[1]) => () => !rig.quiet && cues.sound(n, o)
  const tl = gsap.timeline()
  const IR = { immediateRender: false }

  tl.call(say('lever'), [], 0)
  tl.call(snd('leverClunk'), [], 0)
  tl.fromTo(rig.lever, { t: 0 }, { t: 1, duration: 0.8 * k, ease: 'none', ...IR }, 0)

  tl.call(
    () => {
      cues.beat('power')
      if (rig.idle) rig.idle.visible = false
      if (rig.live) rig.live.visible = true
    },
    [],
    0.3 * k,
  )
  tl.call(snd('machinePowerUp'), [], 0.3 * k)
  // the machinery wakes: rings spin up, ecto tips brighten, the coils start feeding the table's electrodes
  tl.fromTo(rig.machine, { charge: 0 }, { charge: 0.6, duration: 1.6 * k, ease: calm ? 'none' : 'power1.in', ...IR }, 0.3 * k)
  for (const h of [rig.fx.coilA, rig.fx.coilB]) if (h) tl.fromTo(h, { progress: 0 }, { progress: 0.7, duration: 0.6 * k, ease: 'power1.out', ...IR }, 0.5 * k)
  if (rig.lampLight) tl.fromTo(rig.lampLight, { intensity: LAMP_REST }, { intensity: LAMP_ON, duration: 0.5 * k, ease: calm ? 'none' : 'power2.out', ...IR }, 0.3 * k)
  if (rig.lamp && !calm) tl.fromTo(rig.lamp.rotation, { z: 0 }, { z: 0.09, duration: 0.32, ease: 'sine.inOut', yoyo: true, repeat: 3, ...IR }, 0.35)

  tl.call(say('clamp'), [], 0.6 * k)
  for (const c of [rig.clampA, rig.clampB])
    if (c) tl.fromTo(c.scale, { x: CLAMP_OPEN, y: CLAMP_OPEN, z: CLAMP_OPEN }, { x: 1, y: 1, z: 1, duration: calm ? 0.2 : 0.45, ease: calm ? 'none' : 'back.out(2.2)', ...IR }, 0.6 * k)

  tl.call(
    () => {
      cues.beat('converge')
      rig.slots.A.emotion = 'fear'
      rig.slots.B.emotion = 'surprise'
      if (!calm) cues.camera('close')
    },
    [],
    1.2 * k,
  )
  if (!calm)
    for (const id of ['A', 'B'] as const) {
      const s = rig.slots[id]
      const dir = id === 'A' ? 1 : -1
      if (s.group) {
        tl.fromTo(s.group.position, { x: s.base[0], y: s.base[1] }, { x: s.base[0] + dir * CONVERGE, y: s.base[1] + 0.08, duration: 1.3, ease: 'power2.inOut', ...IR }, 1.2)
        // a lean toward the seam (about 4 degrees): they are dragged, not slid
        tl.fromTo(s.group.rotation, { z: 0 }, { z: -dir * 0.07, duration: 1.1, ease: 'power2.out', ...IR }, 1.25)
      }
      // a small tremble while they hang there (inner group, so it never fights the slide)
      if (s.pop) tl.fromTo(s.pop.position, { x: 0 }, { x: 0.014 * dir, duration: 0.06, ease: 'sine.inOut', yoyo: true, repeat: 9, ...IR }, 1.9)
    }

  tl.call(say('hold'), [], 2.6 * k)
  if (rig.fx.arc) tl.fromTo(rig.fx.arc, { progress: 0 }, { progress: 0.6, duration: 0.6 * k, ease: 'power1.out', ...IR }, 2.0 * k)
  return tl
}

/** strike -> merge -> sew -> burst -> wake (relative to the gate). ≈ 7.3 s; calm is played ~1.8x faster by the caller. */
/** the sew beat length (the FX seam is sewn inside createStitchSequence; this drives the ticks) */
export const SEW = 3.8
export const POST_BURST = 5.1
export function buildPost(rig: Rig, cues: Cues, { calm = false } = {}) {
  const k = calm ? 0.6 : 1
  const say = (b: Beat) => () => cues.beat(b)
  const snd = (n: SfxName, o?: Parameters<Cues['sound']>[1]) => () => !rig.quiet && cues.sound(n, o)
  const IR = { immediateRender: false }
  const tl = gsap.timeline()
  const { fx, body } = rig

  // the puff is driven here, not by the sequence: Smoke puff computes pow(sin(PI * p), 0.7), which is NaN at exactly
  // p = 1 (float sin(PI) is a hair below zero) and paints solid billboards over the creature (reported to FX)
  // calm: ONE bolt, not two flashes (a single cue instead of repeated flicker under reduced motion)
  const seq = createStitchSequence({ bolts: calm ? [fx.boltA] : [fx.boltA, fx.boltB], seam: fx.seam, ecto: fx.ecto, post: fx.post }, { calm })
  seq.paused(false)
  tl.add(seq, 0)

  // the charge the screen owns: crackle swells, then dies as the bolts land
  if (fx.arc) {
    tl.fromTo(fx.arc, { progress: 0.6 }, { progress: 1, duration: 0.9 * k, ease: 'power2.in', ...IR }, 0)
    tl.fromTo(fx.arc, { progress: 1 }, { progress: 0, duration: 0.5 * k, ease: 'power1.out', ...IR }, 0.9 * k + 0.3)
  }

  // the coils give everything they have, then die with the main arc
  for (const h of [fx.coilA, fx.coilB])
    if (h) {
      tl.fromTo(h, { progress: 0.7 }, { progress: 1, duration: 0.9 * k, ease: 'power2.in', ...IR }, 0)
      tl.fromTo(h, { progress: 1 }, { progress: 0, duration: 0.5 * k, ease: 'power1.out', ...IR }, 0.9 * k + 0.3)
    }
  tl.fromTo(rig.machine, { charge: 0.6 }, { charge: 1, duration: 0.9 * k, ease: 'power2.in', ...IR }, 0)

  const strikeAt = 0.9 * k
  const gap = Math.max(0.45, 0.5 * k)
  tl.call(say('strike'), [], strikeAt)
  for (const at of calm ? [strikeAt] : [strikeAt, strikeAt + gap]) {
    tl.call(snd('lightningCrack'), [], at)
    tl.call(snd('thunderRumble', { delaySec: 0.1 }), [], at)
  }
  tl.call(snd('possessionGlitch'), [], strikeAt + 0.1)

  // merge: both parents are pulled into the arc and collapse; the fused body pops out of the light
  const mergeAt = strikeAt + 0.15
  tl.call(say('merge'), [], mergeAt)
  for (const id of ['A', 'B'] as const) {
    const s = rig.slots[id]
    const dir = id === 'A' ? -1 : 1
    if (s.group) tl.fromTo(s.group.position, { x: s.base[0] + (calm ? 0 : -dir * CONVERGE) }, { x: dir * 0.06, y: 1.32, duration: calm ? 0.01 : 0.45, ease: 'power3.in', ...IR }, mergeAt)
    if (s.pop) tl.fromTo(s.pop.scale, { x: 1, y: 1, z: 1 }, { x: 0.0001, y: 0.0001, z: 0.0001, duration: calm ? 0.01 : 0.45, ease: 'power3.in', ...IR }, mergeAt)
  }
  if (body.group) tl.fromTo(body.group.position, { x: body.lift[0], y: body.lift[1], z: body.lift[2] }, { x: body.lift[0], y: body.lift[1], z: body.lift[2], duration: 0.01, ...IR }, mergeAt)
  if (body.pop)
    tl.fromTo(body.pop.scale, { x: 0.0001, y: 0.0001, z: 0.0001 }, { x: 1, y: 1, z: 1, duration: calm ? 0.01 : 0.55, ease: 'back.out(1.7)', ...IR }, mergeAt + (calm ? 0.1 : 0.35))
  tl.call(
    () => {
      body.swapped = false
      if (body.clean) body.clean.visible = true
      if (body.baked) body.baked.visible = false
      if (body.seam) body.seam.visible = true
    },
    [],
    mergeAt,
  )

  // the overhead rods flash down onto the seam while the halves meet (full motion only: calm keeps two bolts)
  if (!calm)
    fx.rods.forEach((h, i) => {
      if (h) tl.fromTo(h, { progress: 0 }, { progress: 1, duration: 1.1, ease: 'none', ...IR }, mergeAt + 0.05 + (i === 1 ? 0 : i === 0 ? 0.12 : 0.2))
    })
  tl.fromTo(rig.machine, { charge: 1 }, { charge: 0.06, duration: 2.4 * k, ease: 'power1.out', ...IR }, mergeAt + 0.6)

  // sew: the FX seam progresses inside `seq`; one tick per newly visible stitch, rising in pitch
  const sewAt = 1.5 * k
  tl.call(say('sew'), [], sewAt)
  const count = Math.max(1, body.stitchCount)
  let shown = 0
  tl.fromTo(
    { p: 0 },
    { p: 0 },
    {
      p: 1,
      duration: SEW * k,
      ease: 'none',
      ...IR,
      onStart: () => {
        shown = 0
      },
      onUpdate: function (this: gsap.core.Tween) {
        const n = stitchesVisible(fx.seam ? fx.seam.progress : this.progress(), count)
        if (n > shown && !rig.quiet && !calm) cues.sound('stitchTick', { pitch: 1 + (0.5 * n) / count })
        shown = n
      },
    },
    sewAt,
  )
  if (calm) tl.call(snd('stitchTick'), [], sewAt + 0.5)

  // burst: the seam is baked into the creature's own cutout; swap under the smoke
  const burstAt = POST_BURST * k
  tl.addLabel('preburst', burstAt - 0.12)
  tl.call(() => cues.gate(), [], burstAt - 0.04)
  tl.call(
    () => {
      cues.beat('burst')
      body.swapped = true
      if (body.baked) {
        body.baked.visible = true
        if (body.clean) body.clean.visible = false
        if (body.seam) body.seam.visible = false
      }
      if (!calm) cues.camera('punch')
    },
    [],
    burstAt,
  )
  tl.call(snd('successChime'), [], burstAt)
  if (fx.puff) {
    tl.fromTo(fx.puff, { progress: 0 }, { progress: 0.9995, duration: 2.2 * k, ease: 'none', ...IR }, burstAt)
    tl.set(fx.puff, { progress: 0 }, burstAt + 2.2 * k + 0.01)
  }

  // wake: eyes open, it looks around, settles onto the slab
  const wakeAt = burstAt + 0.2 * k
  tl.call(
    () => {
      cues.beat('wake')
      body.emotion = 'surprise'
    },
    [],
    wakeAt,
  )
  tl.call(snd('eyeOpen'), [], wakeAt)
  tl.fromTo(body, { awake: 0 }, { awake: 1, duration: 0.6 * k, ease: 'power2.out', ...IR }, wakeAt)
  if (body.group)
    tl.fromTo(
      body.group.position,
      { x: body.lift[0], y: body.lift[1], z: body.lift[2] },
      { x: body.rest[0], y: body.rest[1], z: body.rest[2], duration: calm ? 0.01 : 0.9, ease: 'power2.inOut', ...IR },
      wakeAt + 0.3 * k,
    )
  tl.call(
    () => {
      body.emotion = 'smug'
      if (!calm) cues.camera('hero')
    },
    [],
    wakeAt + 0.9 * k,
  )
  tl.call(() => cues.wake(), [], wakeAt + 0.5 * k)
  tl.addLabel('end', Math.max(tl.duration(), 7.3 * k))
  return tl
}
