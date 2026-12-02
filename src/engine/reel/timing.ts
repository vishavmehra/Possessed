/**
 * Reel timeline builder. PURE and DOM-free (property-tested, CLAUDE.md §15.2: "reel frame count matches
 * duration and FPS"). Scenes are contiguous in absolute milliseconds, caption word timings always sit inside
 * their scene, and everything derives from (script, fps, options) only.
 */
import type { ReelScript } from '@shared/schemas'
import { buildTimeline, finalizeTimeline, planText } from '../voice/visemes'
import type { VisemeKey, VisemeTimeline } from '../contracts'
import type {
  CaptionGroup,
  CaptionWord,
  ReelTimeline,
  TimelineOptions,
  TimelineScene,
  TimelineTransition,
  TransitionKind,
} from './types'

/* ───────────────────────── constants ───────────────────────── */

/** Nominal transition length INTO a scene (ms). Capped to 40% of the shorter neighbouring scene. */
export const TRANSITION_BASE_MS: Readonly<Record<TransitionKind, number>> = {
  cut: 0,
  flash: 260,
  smoke: 560,
  glitch: 360,
  stitch: 640,
}
/** the stitch is the climax of a Fusion Birth: it gets a longer seam than the quick wipe other formats use */
export const FUSION_STITCH_MS = 1000
export const HOOK_MS = 2400
export const END_CARD_MS = 2600
/** silence before / after the line inside a scene so cuts and transitions land cleanly */
export const SPEECH_LEAD_MS = 260
export const SPEECH_TAIL_MS = 220
export const CAPTION_LINGER_MS = 240
export const MIN_REEL_SECONDS = 15
export const MAX_REEL_SECONDS = 30

/* ───────────────────────── frames ───────────────────────── */

/** Number of frames for a duration. Invariant: frames === round(durationSeconds × fps). */
export const frameCount = (durationMs: number, fps: number): number =>
  Math.max(0, Math.round((durationMs / 1000) * fps))

/** Timestamp (ms) of frame `frame`. Frames are sampled on a fixed grid, never wall-clock. */
export const frameTimeMs = (frame: number, fps: number): number => (frame * 1000) / fps

/* ───────────────────────── caption tokenisation ───────────────────────── */

export interface CaptionToken {
  text: string
  /** char offsets into the source dialogue, [start, end) */
  start: number
  end: number
}

const HAS_CONTENT = /[\p{L}\p{N}]/u
const SENTENCE_END = /[.!?…।]["'”’)]*$/u

/**
 * Whitespace tokens. Punctuation-only tokens ("—", "...", "!") are merged into the previous token (or the next
 * one when they come first) so every caption word carries at least one speakable character.
 */
export const tokenizeCaption = (text: string): CaptionToken[] => {
  const out: CaptionToken[] = []
  let prefix: CaptionToken | null = null
  for (const m of text.matchAll(/\S+/gu)) {
    const tok: CaptionToken = { text: m[0], start: m.index ?? 0, end: (m.index ?? 0) + m[0].length }
    if (!HAS_CONTENT.test(tok.text)) {
      const prev = out[out.length - 1]
      if (prev) {
        prev.text = `${prev.text} ${tok.text}`
        prev.end = tok.end
      } else {
        prefix = prefix ? { text: `${prefix.text} ${tok.text}`, start: prefix.start, end: tok.end } : tok
      }
      continue
    }
    if (prefix) {
      out.push({ text: `${prefix.text} ${tok.text}`, start: prefix.start, end: tok.end })
      prefix = null
    } else out.push(tok)
  }
  return out
}

/**
 * Caption word times inside [speechStartMs, speechEndMs]. Weights come from the SAME nominal phoneme/pause model
 * the mouth uses (voice/visemes planText), so a highlighted word and the lip shape stay in step.
 * Returned words are contiguous, monotonic and clamped to the speech window.
 */
export const captionWordTimes = (
  dialogue: string,
  language: ReelScript['language'],
  speechStartMs: number,
  speechEndMs: number,
  measured?: ReadonlyArray<{ startMs: number; endMs: number }> | null,
): { words: CaptionWord[]; source: 'audio-words' | 'estimated' } => {
  const tokens = tokenizeCaption(dialogue)
  const span = speechEndMs - speechStartMs
  if (tokens.length === 0 || !(span > 0)) return { words: [], source: 'estimated' }

  if (measured && measured.length === tokens.length) {
    let prevEnd = speechStartMs
    const words = tokens.map((t, i): CaptionWord => {
      const m = measured[i] as { startMs: number; endMs: number }
      const start = Math.min(speechEndMs, Math.max(prevEnd, Math.round(speechStartMs + m.startMs)))
      const end = Math.min(speechEndMs, Math.max(start, Math.round(speechStartMs + m.endMs)))
      prevEnd = end
      return { index: i, text: t.text, startMs: start, endMs: end }
    })
    return { words, source: 'audio-words' }
  }

  const plan = planText(dialogue, language)
  const weights = tokens.map(() => 0)
  for (const w of plan.words) {
    let ti = tokens.findIndex((t) => w.start >= t.start && w.start < t.end)
    if (ti < 0) ti = Math.max(0, tokens.findIndex((t) => t.start >= w.start) - 1)
    weights[ti] = (weights[ti] as number) + w.units.reduce((s, u) => s + u.ms, 0) + w.pauseMs
  }
  // never let a token have zero weight (would collapse to zero duration)
  for (let i = 0; i < weights.length; i++) weights[i] = Math.max(weights[i] as number, 40)
  const lead = plan.leadPauseMs
  const total = lead + weights.reduce((s, w) => s + w, 0)

  let cum = lead
  const words: CaptionWord[] = []
  let prev = speechStartMs
  tokens.forEach((t, i) => {
    cum += weights[i] as number
    const start = i === 0 ? Math.max(prev, Math.round(speechStartMs + (lead / total) * span)) : prev
    const end = i === tokens.length - 1 ? speechEndMs : Math.min(speechEndMs, Math.max(start, Math.round(speechStartMs + (cum / total) * span)))
    words.push({ index: i, text: t.text, startMs: start, endMs: end })
    prev = end
  })
  return { words, source: 'estimated' }
}

/**
 * Greedy caption pages: at most `maxWords` words / `maxChars` characters, and a page ends after a sentence end.
 * Page windows are contiguous: each page stays up until the next begins (last page lingers briefly).
 */
export const groupCaptionWords = (
  words: CaptionWord[],
  sceneEndMs: number,
  maxWords = 3,
  maxChars = 22,
): CaptionGroup[] => {
  const groups: CaptionGroup[] = []
  let cur: CaptionWord[] = []
  let chars = 0
  const flush = () => {
    if (cur.length === 0) return
    groups.push({ index: groups.length, startMs: (cur[0] as CaptionWord).startMs, endMs: 0, words: cur })
    cur = []
    chars = 0
  }
  for (const w of words) {
    const add = w.text.length + (cur.length ? 1 : 0)
    if (cur.length > 0 && (cur.length >= maxWords || chars + add > maxChars)) flush()
    cur.push(w)
    chars += w.text.length + (cur.length > 1 ? 1 : 0)
    if (SENTENCE_END.test(w.text)) flush()
  }
  flush()
  groups.forEach((g, i) => {
    const next = groups[i + 1]
    const lastEnd = (g.words[g.words.length - 1] as CaptionWord).endMs
    g.endMs = next ? next.startMs : Math.min(sceneEndMs, lastEnd + CAPTION_LINGER_MS)
  })
  return groups
}

/* ───────────────────────── timeline ───────────────────────── */

const shiftTimeline = (tl: VisemeTimeline, offsetMs: number): VisemeTimeline =>
  tl.map((k) => ({ ...k, startMs: k.startMs + offsetMs, endMs: k.endMs + offsetMs }))

/**
 * Recorded viseme timeline cut to [0, durMs] (the clip may be trimmed at the scene end). Keeps it ordered,
 * gap-free and ending exactly at durMs. Returns null when the input does not cover the window from 0.
 */
export const clipVisemes = (tl: VisemeTimeline, durMs: number): VisemeTimeline | null => {
  if (!(durMs > 0) || tl.length === 0 || (tl[0] as VisemeKey).startMs !== 0) return null
  const out: VisemeKey[] = []
  for (const k of tl) {
    if (k.startMs >= durMs) break
    out.push({ ...k, endMs: Math.min(k.endMs, durMs) })
  }
  const last = out[out.length - 1] as VisemeKey
  if (last.endMs < durMs) {
    if (last.viseme === 'rest') last.endMs = durMs
    else out.push({ viseme: 'rest', startMs: last.endMs, endMs: durMs, wordIndex: -1 })
  }
  return finalizeTimeline(out)
}

const sceneVisemes = (
  dialogue: string,
  durMs: number,
  language: ReelScript['language'],
  measured: number | null,
  recorded: VisemeTimeline | null | undefined,
): VisemeTimeline => {
  const fromAudio = measured && measured > 0 && recorded ? clipVisemes(recorded, durMs) : null
  return fromAudio ?? buildTimeline(dialogue, durMs, language)
}

export const buildReelTimeline = (script: ReelScript, fps: number, opts: TimelineOptions = {}): ReelTimeline => {
  const warnings: string[] = []
  const endCardMs = Math.max(1200, Math.round(opts.endCardMs ?? END_CARD_MS))
  const scenes: TimelineScene[] = []
  let cursor = 0

  script.scenes.forEach((s, i) => {
    const durationMs = Math.max(500, Math.round(s.durationSeconds * 1000))
    const startMs = cursor
    const endMs = startMs + durationMs
    cursor = endMs

    const available = Math.max(300, durationMs - SPEECH_LEAD_MS - SPEECH_TAIL_MS)
    const dialogue = s.dialogue.trim()
    const hasSpeech = tokenizeCaption(dialogue).length > 0
    const measured = opts.dialogueDurationsMs?.[i] ?? null
    const nominal = hasSpeech ? planText(dialogue, script.language).nominalMs : 0
    const wanted = measured && measured > 0 ? measured : nominal
    const speechDur = hasSpeech ? Math.round(Math.min(wanted, available)) : 0
    if (hasSpeech && wanted > available * 1.03) {
      warnings.push(
        `Scene ${s.sceneNumber}: dialogue needs ~${(wanted / 1000).toFixed(1)}s but only ${(available / 1000).toFixed(1)}s fit; ` +
          (measured ? 'the voice clip is trimmed at the scene end' : 'captions and mouth are sped up to fit'),
      )
    }
    const speechStartMs = startMs + Math.min(SPEECH_LEAD_MS, Math.round(durationMs * 0.3))
    const speechEndMs = speechStartMs + speechDur

    const { words, source } = hasSpeech
      ? captionWordTimes(dialogue, script.language, speechStartMs, speechEndMs, opts.dialogueWordTimings?.[i])
      : { words: [] as CaptionWord[], source: 'estimated' as const }
    const speechTimeSource: TimelineScene['speechTimeSource'] =
      source === 'audio-words' ? 'audio-words' : measured && measured > 0 ? 'audio' : 'estimated'

    const prev = scenes[i - 1]
    const transitionMs =
      i === 0 || !prev
        ? 0
        : Math.round(Math.min(s.transition === 'stitch' && script.format === 'fusion_birth' ? FUSION_STITCH_MS : TRANSITION_BASE_MS[s.transition], 0.4 * Math.min(prev.durationMs, durationMs)))

    scenes.push({
      index: i,
      sceneNumber: s.sceneNumber,
      startMs,
      endMs,
      durationMs,
      speaker: s.speaker ?? 0,
      emotion: s.emotion,
      camera: s.cameraDirection,
      transition: i === 0 ? 'cut' : s.transition,
      transitionMs,
      dialogue,
      onScreenText: s.onScreenText?.trim() || undefined,
      visualDescription: s.visualDescription,
      speechStartMs,
      speechEndMs,
      speechTimeSource,
      words,
      groups: groupCaptionWords(words, endMs),
      visemes: speechDur > 0 ? shiftTimeline(sceneVisemes(dialogue, speechDur, script.language, measured, opts.dialogueVisemes?.[i]), speechStartMs) : [],
    })
  })

  const sceneEnd = cursor
  const hookEnd = Math.min(opts.hookMs ?? HOOK_MS, (scenes[0] as TimelineScene).endMs)
  const endCardTransitionMs = Math.round(Math.min(TRANSITION_BASE_MS.smoke, 0.4 * Math.min((scenes[scenes.length - 1] as TimelineScene).durationMs, endCardMs)))
  const totalMs = sceneEnd + endCardMs

  const transitions: TimelineTransition[] = scenes
    .filter((s) => s.index > 0)
    .map((s) => ({
      toIndex: s.index,
      kind: s.transition,
      atMs: s.startMs,
      ms: s.transitionMs,
      startMs: s.startMs - s.transitionMs / 2,
      endMs: s.startMs + s.transitionMs / 2,
    }))
  transitions.push({
    toIndex: scenes.length,
    kind: 'smoke',
    atMs: sceneEnd,
    ms: endCardTransitionMs,
    startMs: sceneEnd - endCardTransitionMs / 2,
    endMs: sceneEnd + endCardTransitionMs / 2,
  })

  const totalSec = totalMs / 1000
  if (totalSec < MIN_REEL_SECONDS) warnings.push(`Reel is ${totalSec.toFixed(1)}s, under the ${MIN_REEL_SECONDS}s minimum.`)
  if (totalSec > MAX_REEL_SECONDS) warnings.push(`Reel is ${totalSec.toFixed(1)}s, over the ${MAX_REEL_SECONDS}s maximum.`)

  return {
    fps,
    language: script.language,
    scenes,
    transitions,
    hook: { startMs: 0, endMs: hookEnd },
    endCard: { startMs: sceneEnd, endMs: totalMs },
    totalMs,
    frames: frameCount(totalMs, fps),
    warnings,
  }
}

/* ───────────────────────── lookups (used per frame) ───────────────────────── */

/** Index of the scene showing at tMs; === scenes.length for the end card. Clamped to the reel. */
export const sceneIndexAt = (tl: ReelTimeline, tMs: number): number => {
  if (tMs >= tl.endCard.startMs) return tl.scenes.length
  const scenes = tl.scenes
  let lo = 0
  let hi = scenes.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if ((scenes[mid] as TimelineScene).startMs <= tMs) lo = mid
    else hi = mid - 1
  }
  return lo
}

/** Active transition window at tMs with progress p in [0,1], or null. */
export const transitionAt = (tl: ReelTimeline, tMs: number): { transition: TimelineTransition; p: number } | null => {
  for (const tr of tl.transitions) {
    if (tr.ms <= 0) continue
    if (tMs >= tr.startMs && tMs < tr.endMs) return { transition: tr, p: (tMs - tr.startMs) / tr.ms }
    if (tMs < tr.startMs) break
  }
  return null
}
