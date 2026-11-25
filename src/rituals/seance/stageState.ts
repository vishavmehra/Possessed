/**
 * The seat view model: who is thinking, who is speaking, the one live bubble, reaction pops and face overrides.
 * A pure reducer, so "at most one speaker at any instant" is a property of the reducer, not of the UI.
 */
import type { Emotion, Language } from '@shared/schemas'
import type { ReactionKind, TurnIntent } from '@/engine/seance'

export type SyncQuality = 'audio-aligned' | 'boundary-anchored' | 'estimated'

export interface BubbleView {
  entryId: string
  speakerId: string
  text: string
  cut: boolean
  lang?: Language
}

export interface PopView {
  id: string
  entryId: string
  creatureId: string
  creatureName: string
  kind: ReactionKind
  label: string
  emotion: Emotion
}

export interface VoiceMeta {
  engineId: 'webspeech' | 'kokoro' | 'silent' | 'none'
  sync: SyncQuality
  voiceLabel: string
  /** the audience hears nothing: muted, no voice installed, or the engine failed */
  captionsOnly: boolean
  note?: string
}

export interface ThinkingView {
  intent?: TurnIntent
  interrupts: boolean
}

export interface StageState {
  speakingId: string | null
  thinking: Record<string, ThinkingView>
  bubble: BubbleView | null
  pops: PopView[]
  /** face override per creature: from the line being spoken, or a reaction */
  emotions: Record<string, { emotion: Emotion; kind: 'line' | 'reaction'; popId?: string }>
  /** the most recent speech of each creature (nameplate readout) */
  voice: Record<string, VoiceMeta>
  /** per entry, for transcript tooltips */
  entryVoice: Record<string, VoiceMeta>
}

export const initialStage = (): StageState => ({ speakingId: null, thinking: {}, bubble: null, pops: [], emotions: {}, voice: {}, entryVoice: {} })

export type StageAction =
  | { type: 'thinking'; id: string; intent?: TurnIntent; interrupts?: boolean }
  | { type: 'cleared'; id: string }
  | { type: 'speaking'; id: string; bubble: BubbleView; emotion: Emotion; meta: VoiceMeta }
  | { type: 'spoke'; id: string; entryId: string }
  | { type: 'react'; pop: PopView }
  | { type: 'expire'; id: string }
  | { type: 'seats'; ids: readonly string[] }
  | { type: 'reset' }

const omit = <T>(rec: Record<string, T>, key: string): Record<string, T> => {
  if (!(key in rec)) return rec
  const { [key]: _gone, ...rest } = rec
  void _gone
  return rest
}

const MAX_POPS = 4

export function stageReducer(s: StageState, a: StageAction): StageState {
  switch (a.type) {
    case 'thinking':
      return { ...s, thinking: { ...s.thinking, [a.id]: { intent: a.intent, interrupts: a.interrupts === true } } }
    case 'cleared':
      return s.thinking[a.id] ? { ...s, thinking: omit(s.thinking, a.id) } : s
    case 'speaking':
      // one speaker: the previous one is replaced, never joined
      return {
        ...s,
        speakingId: a.id,
        thinking: omit(s.thinking, a.id),
        bubble: a.bubble,
        emotions: { ...s.emotions, [a.id]: { emotion: a.emotion, kind: 'line' } },
        voice: { ...s.voice, [a.id]: a.meta },
        entryVoice: { ...s.entryVoice, [a.bubble.entryId]: a.meta },
      }
    case 'spoke': {
      if (s.speakingId !== a.id) return s
      const e = s.emotions[a.id]
      return { ...s, speakingId: null, emotions: e && e.kind === 'line' ? omit(s.emotions, a.id) : s.emotions }
    }
    case 'react': {
      const pops = [...s.pops.filter((p) => p.id !== a.pop.id), a.pop].slice(-MAX_POPS)
      // a creature mid-sentence keeps its line face; the pop still shows
      const emotions = s.speakingId === a.pop.creatureId ? s.emotions : { ...s.emotions, [a.pop.creatureId]: { emotion: a.pop.emotion, kind: 'reaction' as const, popId: a.pop.id } }
      return { ...s, pops, emotions }
    }
    case 'expire': {
      const pop = s.pops.find((p) => p.id === a.id)
      if (!pop) return s
      const e = s.emotions[pop.creatureId]
      return { ...s, pops: s.pops.filter((p) => p.id !== a.id), emotions: e && e.kind === 'reaction' && e.popId === a.id ? omit(s.emotions, pop.creatureId) : s.emotions }
    }
    case 'seats': {
      const keep = new Set(a.ids)
      const pick = <T,>(rec: Record<string, T>): Record<string, T> => Object.fromEntries(Object.entries(rec).filter(([k]) => keep.has(k)))
      return {
        ...s,
        speakingId: s.speakingId && keep.has(s.speakingId) ? s.speakingId : null,
        thinking: pick(s.thinking),
        bubble: s.bubble && keep.has(s.bubble.speakerId) ? s.bubble : null,
        pops: s.pops.filter((p) => keep.has(p.creatureId)),
        emotions: pick(s.emotions),
        voice: pick(s.voice),
      }
    }
    case 'reset':
      return initialStage()
  }
}
