/**
 * Engine contracts shared by the creature renderer, voice engine, reel renderer and AR renderer.
 * docs/06 §5 (viseme ids), docs/04 (character animation), CLAUDE.md §3.2 / §15.2.
 *
 * Rules: additive changes only. Every renderer must be TIME-DRIVEN (pure function of tMs + pose),
 * never frame-count driven, so preview and MP4 export stay identical.
 */
import type { Emotion } from '@shared/schemas'

export const VISEME_IDS = ['rest', 'closed', 'open', 'wide', 'round', 'narrow', 'teeth', 'smile', 'frown'] as const
export type VisemeId = (typeof VISEME_IDS)[number]

/** One segment of a viseme timeline. Timelines are ordered, gap-free and cover [0, durationMs]. */
export interface VisemeKey {
  viseme: VisemeId
  startMs: number
  endMs: number
  /** index of the source word in the spoken text, -1 for pauses */
  wordIndex: number
}
export type VisemeTimeline = VisemeKey[]

/** Per-frame animation input for any creature renderer (studio, crypt, reel, AR). */
export interface CreaturePose {
  tMs: number
  emotion: Emotion
  viseme: VisemeId
  /** 0..1 jaw/mouth opening amplitude (from timeline weight or audio RMS) */
  mouthOpen: number
  /** gaze target, -1..1 in creature space (x right, y down) */
  lookAt: { x: number; y: number }
  /** 0 = eyes open, 1 = closed */
  blink: number
  /** -1 squash .. +1 stretch */
  squash: number
  /** -1 left .. +1 right */
  lean: number
  /** 0..1 breathing phase amplitude */
  breath: number
  /** 0 = asleep (eyes closed, face dim) .. 1 = fully possessed */
  awake: number
  /** midnight / cursed look */
  cursed: boolean
}

export interface SpeechSample {
  viseme: VisemeId
  mouthOpen: number
  wordIndex: number
}

/** A playing (or ready-to-play) utterance. */
export interface SpeechHandle {
  readonly text: string
  /** null while unknown (e.g. Web Speech before completion) */
  readonly durationMs: number | null
  readonly timeline: VisemeTimeline | null
  /** sample the mouth at ms since play() started */
  sample(elapsedMs: number): SpeechSample
  play(): Promise<void>
  stop(): void
  readonly playing: boolean
}

export interface VoiceEngine {
  readonly id: 'webspeech' | 'kokoro' | 'silent'
  isAvailable(): Promise<boolean>
  prepare(text: string, config: import('@shared/schemas').VoiceConfig): Promise<SpeechHandle>
}

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/** Used by the reel renderer and calling-card generator to draw a creature into any 2D canvas. */
export interface CreatureFrameRenderer {
  draw(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, rect: Rect, pose: CreaturePose): void
  dispose(): void
}
