/**
 * Dialogue track for a reel: record every script line through the Kokoro HD voice (voice/renderToBuffer) and turn
 * each recording into a ReelDialogueClip that buildReelPlan places at the scene's speech start. The same plan then
 * drives the preview and the MP4 (one scene description), and mixReelAudio ducks the music under every clip.
 *
 * Honesty: when Kokoro cannot record (HD voice off, non-English script) NO audio is substituted. All clips are null,
 * `reason` explains why, and passing it as `dialogueUnavailableReason` makes plan.audio.note say so.
 * A single failed line is left silent (captions only) and counted as a failure; the plan reports 'partial'.
 */
import type { ReelScene, ReelScript, VoiceConfig } from '@shared/schemas'
import {
  renderToBuffer,
  voiceRecordingAvailability,
  type RecordingAvailability,
  type RenderedSpeech,
  type RenderToBufferOptions,
} from '../voice/renderToBuffer'
import { tokenizeCaption } from './timing'
import type { ReelDialogueClip } from './types'

/** Voice for one scene: usually `voiceFor(personalityOfSpeaker, script.language, { midnight })` from @/engine/voice. */
export interface SceneVoice {
  config: VoiceConfig
  options?: Pick<RenderToBufferOptions, 'kokoroVoice' | 'preferGender' | 'midnight' | 'midnightShift'>
}

export interface ReelDialogueDeps {
  availability: (language: ReelScript['language']) => Promise<RecordingAvailability>
  render: (text: string, config: VoiceConfig, opts: RenderToBufferOptions) => Promise<RenderedSpeech>
}

export interface RenderReelDialogueOptions {
  signal?: AbortSignal
  /** called before each line (done = lines finished so far) and once at the end (done === total) */
  onProgress?: (p: { done: number; total: number; sceneIndex: number | null }) => void
  deps?: Partial<ReelDialogueDeps>
}

export interface ReelDialogueResult {
  /** index-aligned with script.scenes: pass as `buildReelPlan(..., { dialogue: clips })` */
  clips: (ReelDialogueClip | null)[]
  /** lines with speakable text */
  total: number
  /** lines that got a recorded clip */
  recorded: number
  /** pass as `dialogueUnavailableReason`; null when every line was recorded */
  reason: string | null
  failures: { sceneIndex: number; message: string }[]
}

const FAILED_LINE_COPY = 'a line could not be recorded'

/**
 * Map the rendered word times onto the reel's caption tokens (tokenizeCaption of the SAME text). Returns null when a
 * token has no rendered word: the timeline then spreads the captions over the measured clip length instead.
 */
export const captionTimingsFromSpeech = (
  dialogue: string,
  speech: Pick<RenderedSpeech, 'words' | 'durationMs'>,
): { startMs: number; endMs: number }[] | null => {
  const tokens = tokenizeCaption(dialogue)
  if (tokens.length === 0) return null
  const out: { startMs: number; endMs: number }[] = []
  let prev = 0
  for (const t of tokens) {
    const ws = speech.words.filter((w) => w.start >= t.start && w.start < t.end)
    if (ws.length === 0) return null
    const startMs = Math.min(speech.durationMs, Math.max(prev, Math.min(...ws.map((w) => w.startMs))))
    const endMs = Math.min(speech.durationMs, Math.max(startMs, ...ws.map((w) => w.endMs)))
    out.push({ startMs, endMs })
    prev = endMs
  }
  return out
}

export const clipFromSpeech = (dialogue: string, speech: RenderedSpeech): ReelDialogueClip => ({
  buffer: speech.buffer,
  durationMs: speech.durationMs,
  wordTimings: captionTimingsFromSpeech(dialogue, speech),
  visemes: speech.visemes,
  voiceLabel: speech.voiceLabel,
})

const isAbort = (e: unknown): boolean => e instanceof Error && e.name === 'AbortError'

export const renderReelDialogue = async (
  script: ReelScript,
  voiceForScene: (scene: ReelScene, index: number) => SceneVoice,
  opts: RenderReelDialogueOptions = {},
): Promise<ReelDialogueResult> => {
  const deps: ReelDialogueDeps = {
    availability: opts.deps?.availability ?? ((l) => voiceRecordingAvailability(l)),
    render: opts.deps?.render ?? ((text, config, o) => renderToBuffer(text, config, o)),
  }
  // the timeline speaks the TRIMMED dialogue; record exactly that so caption offsets line up
  const lines = script.scenes.map((s) => s.dialogue.trim())
  const speakable = lines.map((l, i) => (tokenizeCaption(l).length > 0 ? i : -1)).filter((i) => i >= 0)
  const clips: (ReelDialogueClip | null)[] = script.scenes.map(() => null)
  const total = speakable.length
  const failures: ReelDialogueResult['failures'] = []
  if (total === 0) return { clips, total, recorded: 0, reason: null, failures }

  const avail = await deps.availability(script.language)
  if (opts.signal?.aborted) throw abortError()
  if (!avail.ok) return { clips, total, recorded: 0, reason: avail.message, failures }

  let done = 0
  for (const i of speakable) {
    opts.onProgress?.({ done, total, sceneIndex: i })
    const scene = script.scenes[i] as ReelScene
    const text = lines[i] as string
    const voice = voiceForScene(scene, i)
    try {
      const speech = await deps.render(text, voice.config, { ...voice.options, signal: opts.signal })
      clips[i] = clipFromSpeech(text, speech)
    } catch (e) {
      if (isAbort(e) || opts.signal?.aborted) throw abortError()
      failures.push({ sceneIndex: i, message: e instanceof Error ? e.message : String(e) })
    }
    done++
  }
  opts.onProgress?.({ done, total, sceneIndex: null })
  const recorded = total - failures.length
  const reason = recorded === total ? null : recorded === 0 && failures.length > 0 ? 'the HD voice failed to record the lines' : FAILED_LINE_COPY
  return { clips, total, recorded, reason, failures }
}

const abortError = (): Error => {
  const e = new Error('Voice recording was cancelled')
  e.name = 'AbortError'
  return e
}
