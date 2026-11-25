/**
 * Scene -> CreaturePose and CameraDirection -> transform. Everything is a closed-form function of absolute
 * reel time (tMs) so preview scrubbing and frame-by-frame export agree exactly.
 */
import type { Emotion } from '@shared/schemas'
import type { CreaturePose } from '../contracts'
import { sampleTimeline } from '../voice/visemes'
import {
  clamp,
  clamp01,
  easeInOutCubic,
  easeOutCubic,
  easeOutExpo,
  hash01,
  smoothstep,
  springOut,
  valueNoise,
} from './math'
import type { CameraDirection, ReelPlan, TimelineScene } from './types'
import { speakerSlot } from './plan'

/** How a creature that is NOT speaking reacts to the speaker's emotion. */
export const LISTENER_EMOTION: Readonly<Record<Emotion, Emotion>> = {
  idle: 'idle',
  happy: 'happy',
  laugh: 'happy',
  anger: 'fear',
  surprise: 'surprise',
  shock: 'surprise',
  sadness: 'idle',
  smug: 'anger',
  fear: 'surprise',
  recoil: 'smug',
}

const blinkAt = (tSec: number, slot: number): number => {
  const period = 3.1 + slot * 0.83
  const phase = (tSec + slot * 1.37) % period
  const d = 0.16
  return phase < d ? Math.sin((phase / d) * Math.PI) : 0
}

export interface PoseInput {
  plan: ReelPlan
  scene: TimelineScene
  slot: number
  tMs: number
}

export const poseFor = ({ plan, scene, slot, tMs }: PoseInput): CreaturePose => {
  const speakerIdx = speakerSlot(plan, scene.speaker)
  const isSpeaker = slot === speakerIdx
  const local = (tMs - scene.startMs) / 1000
  const tSec = tMs / 1000
  const emotion: Emotion = isSpeaker ? scene.emotion : LISTENER_EMOTION[scene.emotion]

  const sample = isSpeaker && scene.visemes.length > 0 ? sampleTimeline(scene.visemes, tMs) : null
  const speaking = sample !== null && sample.viseme !== 'rest'

  // entrance pop (spring, squash) when a scene begins; listeners get a delayed, smaller one
  const delay = isSpeaker ? 0 : 0.12
  const pop = springOut(Math.max(0, local - delay), 13, 8) - 1 // overshoot term, decays to 0
  let squash = clamp(pop * (isSpeaker ? 1.4 : 0.8), -1, 1)
  let lean = 0
  const e = Math.max(0, local - delay)
  switch (emotion) {
    case 'laugh':
      squash += Math.sin(tSec * 2 * Math.PI * 6.5) * 0.28 * smoothstep(0, 0.25, e)
      break
    case 'anger':
      lean += valueNoise(tSec * 11, slot + 3) * 0.35
      squash += 0.1
      break
    case 'shock':
      squash += -0.5 * Math.exp(-e * 7) + 0.2 * Math.exp(-e * 3) * Math.cos(e * 16)
      break
    case 'surprise':
      squash += 0.55 * Math.exp(-e * 8) * Math.cos(e * 7)
      break
    case 'recoil':
      lean += -0.9 * Math.exp(-e * 5) * (slot % 2 === 0 ? 1 : -1)
      squash += -0.25 * Math.exp(-e * 8)
      break
    case 'sadness':
      squash += -0.18
      lean += 0.15 * Math.sin(tSec * 0.8 + slot)
      break
    case 'fear':
      lean += valueNoise(tSec * 16, slot + 9) * 0.28
      break
    case 'smug':
      lean += 0.25 * (slot % 2 === 0 ? 1 : -1) * smoothstep(0, 0.4, e)
      break
    case 'happy':
      squash += 0.12 * Math.sin(tSec * 2 * Math.PI * 1.6 + slot)
      break
    default:
      break
  }
  // speaking bounce on word stress
  if (speaking && sample) squash += (sample.mouthOpen - 0.35) * 0.12

  // gaze: speakers glance toward the partner (or the lens when alone); listeners watch the speaker
  const n = plan.creatures.length
  const side = n > 1 ? (slot < speakerIdx ? 1 : slot > speakerIdx ? -1 : slot % 2 === 0 ? 1 : -1) : 0
  const lookAt = {
    x: clamp(side * (isSpeaker ? 0.35 : 0.8) + valueNoise(tSec * 0.7, slot + 1) * 0.25, -1, 1),
    y: clamp(valueNoise(tSec * 0.5, slot + 21) * 0.2 - 0.05, -1, 1),
  }
  const partnerSign = n > 1 ? (slot % 2 === 0 ? 1 : -1) : 0
  lean += partnerSign * (isSpeaker ? 0.12 : -0.06)

  // the very first moments of the reel: the creature wakes up
  const awake = slot === 0 && tMs < 900 ? 0.35 + 0.65 * easeOutCubic(tMs / 700) : 1

  return {
    tMs,
    emotion,
    viseme: sample?.viseme ?? 'rest',
    mouthOpen: sample?.mouthOpen ?? 0,
    lookAt,
    blink: blinkAt(tSec, slot),
    squash: clamp(squash, -1, 1),
    lean: clamp(lean, -1, 1),
    breath: 0.5 + 0.5 * Math.sin(tSec * 2 * Math.PI * 0.32 + slot * 1.1),
    awake,
    cursed: plan.cursed,
  }
}

/* ───────────────────────── camera ───────────────────────── */

export interface CameraXform {
  scale: number
  tx: number
  ty: number
  rot: number
}

/** Base over-scan so pans/shakes never reveal the canvas edge. */
export const CAMERA_BASE_SCALE = 1.06

export const cameraFor = (dir: CameraDirection, localMs: number, durationMs: number, seed: number): CameraXform => {
  const u = clamp01(localMs / Math.max(1, durationMs))
  const t = localMs / 1000
  switch (dir) {
    case 'push_in':
      return { scale: CAMERA_BASE_SCALE + 0.12 * easeInOutCubic(u), tx: 0, ty: -18 * u, rot: 0 }
    case 'pull_out':
      return { scale: CAMERA_BASE_SCALE + 0.12 * (1 - easeInOutCubic(u)), tx: 0, ty: 0, rot: 0 }
    case 'shake': {
      const decay = 0.55 + 0.45 * (1 - u)
      // ≤ ~9 Hz smooth noise, ~12px peak: motion, never a strobe
      return {
        scale: CAMERA_BASE_SCALE + 0.02,
        tx: valueNoise(t * 9, seed) * 14 * decay,
        ty: valueNoise(t * 9, seed + 7) * 12 * decay,
        rot: valueNoise(t * 7, seed + 13) * 0.012 * decay,
      }
    }
    case 'pan_left':
      return { scale: CAMERA_BASE_SCALE + 0.03, tx: 55 * (1 - 2 * easeInOutCubic(u)), ty: 0, rot: 0 }
    case 'pan_right':
      return { scale: CAMERA_BASE_SCALE + 0.03, tx: -55 * (1 - 2 * easeInOutCubic(u)), ty: 0, rot: 0 }
    case 'whip': {
      const k = easeOutExpo(clamp01(localMs / 340))
      const dir2 = hash01(seed, Math.floor(durationMs)) < 0.5 ? -1 : 1
      return { scale: CAMERA_BASE_SCALE + 0.05 * (1 - k), tx: dir2 * 420 * (1 - k), ty: 0, rot: dir2 * 0.035 * (1 - k) }
    }
    default:
      return { scale: CAMERA_BASE_SCALE, tx: 0, ty: 0, rot: 0 }
  }
}

/** 0..1 amount of whip speed-lines to draw (only the first ~340 ms of a whip scene). */
export const whipStrength = (dir: CameraDirection, localMs: number): number =>
  dir === 'whip' ? 1 - easeOutExpo(clamp01(localMs / 340)) : 0
