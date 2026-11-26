import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { GhostProduct } from '@shared/graveyard'
import { memoirFor } from '@shared/graveyard'
import { getPersonality } from '@shared/personalities'
import { getLanguageSupport, speakAs, stopAllSpeech, type LanguageSupport, type SyncQuality, type VoiceHandle, type EngineId } from '@/engine/voice'
import { useMidnight, useSession } from '@/state/session'
import { IDLE_MEMOIR, captionPaceMs, createMemoirController, type MemoirController, type MemoirSnapshot } from './memoirController'

export type MemoirLanguage = 'en' | 'hinglish'

export interface VoiceInfo {
  engineId: EngineId
  syncQuality: SyncQuality
  label: string
  note: string | null
}

export interface MemoirApi {
  /** the language the lines are actually in (a ghost without a Hinglish memoir answers 'en') */
  language: MemoirLanguage
  lines: readonly string[]
  snap: MemoirSnapshot
  /** the engine that spoke the latest line; null before the first play */
  voice: VoiceInfo | null
  /** can this device speak the chosen language? null until checked or for English */
  support: LanguageSupport | null
  /** the live handle, for the mouth driver (read `sampleNow()` once per frame) */
  handleRef: { readonly current: VoiceHandle | null }
  play(from?: number): void
  pause(): void
  resume(): void
  stop(): void
  seek(index: number): void
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) return resolve()
    const t = setTimeout(resolve, ms)
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(t)
        resolve()
      },
      { once: true },
    )
  })

/**
 * Wires one ghost's memoir to the voice engine. A fresh controller is made per (ghost, language); the previous one
 * is stopped, disposed and `stopAllSpeech()` is called, so nothing keeps talking after a route or grave change.
 * Mute is live: the app's mute switch reaches the line that is speaking right now.
 */
export function useMemoir(ghost: GhostProduct | null, requested: MemoirLanguage): MemoirApi {
  const muted = useSession((s) => s.muted)
  const midnight = useMidnight()
  const mutedRef = useRef(muted)
  const midnightRef = useRef(midnight)
  const ctrl = useRef<MemoirController | null>(null)
  const handleRef = useRef<VoiceHandle | null>(null)
  const [snap, setSnap] = useState<MemoirSnapshot>(IDLE_MEMOIR)
  const [voice, setVoice] = useState<VoiceInfo | null>(null)
  const [support, setSupport] = useState<LanguageSupport | null>(null)

  const memoir = useMemo(() => (ghost ? memoirFor(ghost, requested) : { language: 'en' as const, lines: [] as readonly string[] }), [ghost, requested])
  const language = memoir.language

  useEffect(() => {
    mutedRef.current = muted
    ctrl.current?.setMuted(muted)
  }, [muted])
  useEffect(() => {
    midnightRef.current = midnight
  }, [midnight])

  useEffect(() => {
    if (!ghost) return
    const c = createMemoirController(
      memoir.lines,
      {
        speak: async (text) => {
          const h = await speakAs(ghost.personality, text, { language, muted: mutedRef.current, midnight: midnightRef.current })
          handleRef.current = h
          setVoice({ engineId: h.engineId, syncQuality: h.syncQuality, label: h.voiceLabel, note: h.note ?? null })
          return h
        },
        sleep,
        paceMs: captionPaceMs,
      },
      setSnap,
    )
    c.setMuted(mutedRef.current)
    ctrl.current = c
    setSnap(IDLE_MEMOIR)
    setVoice(null)
    return () => {
      c.dispose()
      if (ctrl.current === c) ctrl.current = null
      handleRef.current = null
      stopAllSpeech()
    }
  }, [ghost, memoir, language])

  // Hinglish is read by Web Speech only: say up front whether this device can speak it.
  useEffect(() => {
    setSupport(null)
    if (!ghost || language !== 'hinglish') return
    let alive = true
    void getLanguageSupport('hinglish', { preferGender: getPersonality(ghost.personality).voice.webSpeech.preferGender }).then(
      (s) => alive && setSupport(s),
      () => undefined,
    )
    return () => {
      alive = false
    }
  }, [ghost, language])

  useEffect(() => () => stopAllSpeech(), [])

  return {
    language,
    lines: memoir.lines,
    snap,
    voice,
    support,
    handleRef,
    play: useCallback((from = 0) => ctrl.current?.start(from), []),
    pause: useCallback(() => ctrl.current?.pause(), []),
    resume: useCallback(() => ctrl.current?.resume(), []),
    stop: useCallback(() => ctrl.current?.stop(), []),
    seek: useCallback((i: number) => ctrl.current?.seek(i), []),
  }
}
