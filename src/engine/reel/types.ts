/**
 * Reel engine types. The ReelTimeline is DATA ONLY (JSON-serialisable, deterministic): same script + options
 * in => deep-equal timeline out. The ReelPlan adds the non-serialisable runtime bits (creature renderers, audio).
 */
import type { Emotion, HookStyle, Language, PersonalityId, ReelFormat, ReelScene, ReelScript } from '@shared/schemas'
import type { CreatureFrameRenderer, VisemeTimeline } from '../contracts'

/** Logical (export) resolution. Everything is drawn in this space and scaled for previews. */
export const REEL_W = 1080
export const REEL_H = 1920
export const REEL_FPS = 30

export type CameraDirection = ReelScene['cameraDirection']
export type TransitionKind = ReelScene['transition']

/** Absolute reel milliseconds. */
export interface CaptionWord {
  index: number
  text: string
  startMs: number
  endMs: number
}

/** A caption "page": up to three words shown together; the active word pops. */
export interface CaptionGroup {
  index: number
  startMs: number
  /** display window end (next group start, or last word end + linger) */
  endMs: number
  words: CaptionWord[]
}

export interface TimelineScene {
  index: number
  sceneNumber: number
  startMs: number
  endMs: number
  durationMs: number
  speaker: number
  emotion: Emotion
  camera: CameraDirection
  /** how this scene is entered (the first scene is always an effective cut) */
  transition: TransitionKind
  transitionMs: number
  dialogue: string
  onScreenText?: string
  visualDescription: string
  speechStartMs: number
  speechEndMs: number
  /** 'audio' = measured clip duration / word timings supplied by a voice engine; 'estimated' = text model only */
  speechTimeSource: 'audio' | 'audio-words' | 'estimated'
  words: CaptionWord[]
  groups: CaptionGroup[]
  /** absolute-ms viseme timeline for the speaker's mouth (empty when there is no dialogue) */
  visemes: VisemeTimeline
}

export interface TimelineTransition {
  /** index of the scene being entered; === scenes.length for the end card */
  toIndex: number
  kind: TransitionKind
  atMs: number
  ms: number
  startMs: number
  endMs: number
}

export interface ReelTimeline {
  fps: number
  language: Language
  scenes: TimelineScene[]
  transitions: TimelineTransition[]
  hook: { startMs: number; endMs: number }
  endCard: { startMs: number; endMs: number }
  /** scenes + end card */
  totalMs: number
  frames: number
  warnings: string[]
}

export interface TimelineOptions {
  endCardMs?: number
  hookMs?: number
  /** measured dialogue duration per scene (index-aligned), e.g. from a Kokoro AudioBuffer */
  dialogueDurationsMs?: (number | null | undefined)[]
  /** per-scene word timings relative to speech start, one entry per whitespace caption token */
  dialogueWordTimings?: (ReadonlyArray<{ startMs: number; endMs: number }> | null | undefined)[]
  /** per-scene audio-aligned viseme timeline relative to speech start (from the recorded clip); trimmed to the scene */
  dialogueVisemes?: (VisemeTimeline | null | undefined)[]
}

/* ───────────────────────── plan ───────────────────────── */

export interface ReelCreatureSlot {
  id: string
  name: string
  /** hex accent used for active-word colour, glow and speaker tag */
  accent: string
  personality?: PersonalityId
  renderer: CreatureFrameRenderer
}

/**
 * A decoded brand logo the renderer draws deterministically. Load it ONCE before building the plan
 * (`loadReelLogo` in ./brandKit); the renderer never fetches or decodes anything.
 */
export interface ReelLogo {
  image: CanvasImageSource
  /** natural pixel size of `image` (aspect fit) */
  width: number
  height: number
  /** sticker plate behind the logo: light logos on transparency get a Void plate, everything else Bone */
  plate: 'bone' | 'void'
}

export interface ReelBrand {
  name: string
  tagline?: string
  /** overrides script.callToAction on the end card */
  cta?: string
  /** brand primary, hex. Invalid or too dark values are corrected by `endCardColours` before drawing */
  accent?: string
  /** brand secondary, hex: CTA shadow, sunburst rays, rule, logo plate shadow. Same guard as `accent` */
  secondary?: string
  /** drawn on the end card and as a small corner bug; absent (or failed to load) = the wordmark only */
  logo?: ReelLogo
}

/** One dialogue clip supplied by a voice engine. Web Speech cannot be captured -> pass null. */
export interface ReelDialogueClip {
  buffer: AudioBuffer | null
  /** override when the buffer is absent but a duration is known */
  durationMs?: number | null
  wordTimings?: ReadonlyArray<{ startMs: number; endMs: number }> | null
  /** audio-aligned mouth timeline over the clip (ms from clip start); the reel mouth follows it instead of the text estimate */
  visemes?: VisemeTimeline | null
  /** e.g. 'Kokoro af_bella' (for UI/debug) */
  voiceLabel?: string
}

export type ReelDialogueMode = 'recorded' | 'partial' | 'none'

export interface ReelAudioInfo {
  dialogueMode: ReelDialogueMode
  scenesWithDialogueAudio: number
  scenesWithDialogue: number
  /** honest, UI-ready sentence describing what the exported file will contain */
  note: string
  /** why lines have no recorded voice, when known (e.g. HD voice off, language not supported) */
  reason?: string
}

export interface FormatTheme {
  format: ReelFormat
  label: string
  /** primary / secondary accent (brand tokens) */
  primary: string
  secondary: string
  backdrop: 'arena' | 'lab' | 'booth' | 'stage' | 'wall'
  bpm: number
  /** screen-space y of the creature floor */
  floorY: number
}

export interface ReelPlan {
  script: ReelScript
  timeline: ReelTimeline
  creatures: ReelCreatureSlot[]
  brand: ReelBrand
  theme: FormatTheme
  seed: number
  /** Midnight Mode look */
  cursed: boolean
  /** per-scene dialogue AudioBuffers (null = silent / not capturable) */
  dialogueBuffers: (AudioBuffer | null)[]
  audio: ReelAudioInfo
}

export type { Emotion, HookStyle, ReelFormat, ReelScene, ReelScript }
