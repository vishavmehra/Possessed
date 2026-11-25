/**
 * ReelPlan = timeline (pure data) + runtime bits (creature renderers, dialogue buffers, brand).
 * The plan is the ONE scene description consumed by both the preview and the MP4 exporter.
 */
import type { ReelScript } from '@shared/schemas'
import { hashString } from './math'
import { REEL_FPS } from './types'
import type {
  ReelAudioInfo,
  ReelBrand,
  ReelCreatureSlot,
  ReelDialogueClip,
  ReelPlan,
  TimelineOptions,
} from './types'
import { themeFor } from './themes'
import { buildReelTimeline } from './timing'

export interface BuildReelPlanOptions {
  fps?: number
  brand: ReelBrand
  /** index-aligned with script.scenes; null/undefined = no captured dialogue audio for that scene */
  dialogue?: (ReelDialogueClip | null | undefined)[]
  /** why some or all lines have no recorded voice (e.g. renderReelDialogue's eason); shown in plan.audio.note */
  dialogueUnavailableReason?: string | null
  endCardMs?: number
  /** Midnight Mode look */
  cursed?: boolean
  seed?: number
}

export const describeAudio = (
  scenesWithDialogue: number,
  scenesWithDialogueAudio: number,
  reason?: string | null,
): ReelAudioInfo => {
  const dialogueMode = scenesWithDialogue === 0 || scenesWithDialogueAudio === 0 ? 'none' : scenesWithDialogueAudio >= scenesWithDialogue ? 'recorded' : 'partial'
  const why = reason?.trim().replace(/[.\s]+$/, '')
  const note =
    dialogueMode === 'recorded'
      ? 'Voice track included: every line comes from a recorded voice clip, mixed over an original music bed.'
      : dialogueMode === 'partial'
        ? `Voice track covers ${scenesWithDialogueAudio} of ${scenesWithDialogue} lines. The rest play as captions only${why ? ` (${why})` : ''}.`
        : scenesWithDialogue === 0
          ? 'No spoken lines in this script: the export has music, effects and on-screen text.'
          : why
            ? `No voice audio: ${why}. The export has captions, music and effects but no spoken dialogue.`
            : 'No voice audio: the browser speech engine cannot be captured, so the export has captions, music and effects but no spoken dialogue. Use the Kokoro voice to export a spoken reel.'
  return { dialogueMode, scenesWithDialogueAudio, scenesWithDialogue, note, ...(why && dialogueMode !== 'recorded' ? { reason: why } : {}) }
}

export const buildReelPlan = (script: ReelScript, creatures: ReelCreatureSlot[], options: BuildReelPlanOptions): ReelPlan => {
  if (creatures.length === 0) throw new Error('A reel needs at least one creature.')
  const fps = options.fps ?? REEL_FPS
  const clips = script.scenes.map((_, i) => options.dialogue?.[i] ?? null)
  const dialogueBuffers = clips.map((c) => c?.buffer ?? null)

  const tOpts: TimelineOptions = {
    endCardMs: options.endCardMs,
    dialogueDurationsMs: clips.map((c) => (c?.buffer ? c.buffer.duration * 1000 : (c?.durationMs ?? null))),
    dialogueWordTimings: clips.map((c) => c?.wordTimings ?? null),
    dialogueVisemes: clips.map((c) => (c?.buffer ? (c.visemes ?? null) : null)),
  }
  const timeline = buildReelTimeline(script, fps, tOpts)

  const withDialogue = timeline.scenes.filter((s) => s.speechEndMs > s.speechStartMs)
  const withAudio = withDialogue.filter((s) => dialogueBuffers[s.index] != null)
  if (timeline.scenes.some((s) => s.speaker >= creatures.length)) {
    timeline.warnings.push('A scene names a speaker with no creature assigned; it falls back to the first creature.')
  }

  return {
    script,
    timeline,
    creatures,
    brand: options.brand,
    theme: themeFor(script.format),
    seed: options.seed ?? hashString(`${script.title}|${script.format}|${script.hookStyle}`),
    cursed: options.cursed ?? false,
    dialogueBuffers,
    audio: describeAudio(withDialogue.length, withAudio.length, options.dialogueUnavailableReason),
  }
}

/** Speaker index actually used for a scene (falls back to creature 0). */
export const speakerSlot = (plan: ReelPlan, sceneSpeaker: number): number =>
  sceneSpeaker >= 0 && sceneSpeaker < plan.creatures.length ? sceneSpeaker : 0
