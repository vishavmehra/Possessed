/**
 * Possession Studio hooks: the creature draft + autosave, the single voice channel,
 * the conversation with the Spirit Router, and one-shot speech input. Plan: docs/_screens/possess.md §3-4.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { BrandProfile, Creature, type Emotion, type Language, type Product } from '@shared/schemas'
import { useDuck } from '@/engine/audio'
import {
  createListener,
  createSpeech,
  getLanguageSupport,
  queryMicPermission,
  stopAllSpeech,
  voiceFor,
  type LanguageSupport,
  type Listener,
  type ListenState,
  type MicPermission,
  type VoiceHandle,
  type VoiceState,
} from '@/engine/voice'
import type { SpeechSample } from '@/engine/contracts'
import type { PermissionStatus } from '@/components/ui/PermissionState'
import { db } from '@/services/db'
import { spirit, SpiritError } from '@/services/spirit'
import { selectCreatedCreatureCount, useCrypt } from '@/state/crypt'
import { bumpPossession } from '@/state/possession'
import { useMidnight, useSession } from '@/state/session'
import { buildSpeakRequest, stopAction, type Turn } from './logic'

/* ───────────── draft + autosave ───────────── */

export type SaveState = 'saved' | 'saving' | 'error'
const SAVE_DEBOUNCE_MS = 400

/** Local draft the stage reads instantly; the Crypt write is debounced and flushed on unmount / pagehide. */
export function useDraft(initial: Creature) {
  const [draft, setDraft] = useState(initial)
  const [save, setSave] = useState<SaveState>('saved')
  const latest = useRef(initial)
  const dirty = useRef(false)
  const timer = useRef(0)

  const flush = useCallback(async () => {
    window.clearTimeout(timer.current)
    if (!dirty.current) return
    dirty.current = false
    const parsed = Creature.safeParse(latest.current) // never write an invalid record to IndexedDB
    if (!parsed.success) return setSave('error')
    try {
      await useCrypt.getState().upsertCreature(parsed.data)
      if (!dirty.current) setSave('saved')
    } catch {
      dirty.current = true
      setSave('error')
    }
  }, [])

  const patch = useCallback(
    (fn: (c: Creature) => Creature) => {
      const next = fn(latest.current)
      if (next === latest.current) return
      latest.current = next
      setDraft(next)
      dirty.current = true
      setSave('saving')
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => void flush(), SAVE_DEBOUNCE_MS)
    },
    [flush],
  )

  const retry = useCallback(() => {
    dirty.current = true
    setSave('saving')
    void flush()
  }, [flush])

  const get = useCallback(() => latest.current, [])

  useEffect(() => {
    const onHide = () => void flush()
    window.addEventListener('pagehide', onHide)
    return () => {
      window.removeEventListener('pagehide', onHide)
      void flush()
    }
  }, [flush])

  return { draft, get, patch, save, retry, flush }
}

/* ───────────── cursed unlock ───────────── */

/** Creatures ever created, from the Crypt's persisted counter (demo creatures never count). null until the Crypt loads. */
export function useCreatedCount(): number | null {
  const ready = useCrypt((s) => s.ready)
  const count = useCrypt(selectCreatedCreatureCount)
  return ready ? count : null
}

/* ───────────── voice: ONE speaker for the studio ───────────── */

export interface SpokenLine {
  text: string
  language: Language
  emotion?: Emotion
}

export function useVoiceChannel(getDraft: () => Creature) {
  const muted = useSession((s) => s.muted)
  const midnight = useMidnight()
  const [handle, setHandle] = useState<VoiceHandle | null>(null)
  const [state, setState] = useState<VoiceState>('idle')
  const [error, setError] = useState<string | null>(null)
  const [line, setLine] = useState<SpokenLine | null>(null)
  const run = useRef(0)
  const current = useRef<VoiceHandle | null>(null)
  const env = useRef({ muted, midnight })
  useEffect(() => {
    env.current = { muted, midnight }
    current.current?.setMuted(muted)
  }, [muted, midnight])

  /** Speak `text` in the creature's current voice; cuts whatever is playing. */
  const say = useCallback(
    async (text: string, emotion?: Emotion, as?: Creature) => {
      const my = ++run.current
      current.current?.dispose()
      current.current = null
      // s: speak in another look's voice without touching the draft (the Cursed preview)
      const c = as ?? getDraft()
      setHandle(null)
      setError(null)
      setLine({ text, language: c.voiceConfig.language, emotion })
      setState('generating')
      try {
        // the Midnight / Cursed shift is applied by the engine from `options`, never baked into the stored voice
        const { config, options } = voiceFor(c.personalityCardId, c.voiceConfig.language, { sliders: c.sliders, midnight: env.current.midnight || c.cursedVariant })
        const h = await createSpeech(text, { ...config, rate: c.voiceConfig.rate, pitch: c.voiceConfig.pitch }, { ...options, muted: env.current.muted })
        if (my !== run.current) return h.dispose()
        current.current = h
        setHandle(h)
        setState(h.state)
        h.onStateChange((s) => my === run.current && setState(s))
        await h.play()
      } catch (e) {
        if (my !== run.current) return
        setError(e instanceof Error ? e.message : String(e))
        setState('error')
      }
    },
    [getDraft],
  )

  const stop = useCallback(() => {
    const h = current.current
    const action = stopAction(h ? h.state : null)
    if (action === 'stop') return h!.stop() // listener reports 'stopped'
    if (action === 'none') return
    // cancel: bump the run token so a createSpeech() still preparing (or a handle still generating) never plays
    run.current++
    if (h) {
      h.dispose()
      current.current = null
      setHandle(null)
    }
    setState((s) => (s === 'generating' || s === 'ready' ? 'stopped' : s))
  }, [])
  const pause = useCallback(() => current.current?.pause(), [])
  const resume = useCallback(() => current.current?.resume(), [])

  useDuck(state === 'playing')
  useEffect(
    () => () => {
      run.current++
      current.current?.dispose()
      stopAllSpeech()
    },
    [],
  )

  return { handle, state, error, line, say, stop, pause, resume }
}

export type VoiceChannel = ReturnType<typeof useVoiceChannel>

/** Per-frame speech sample while `active`; reports rest the moment it stops (mouth closes with the audio). */
export function useSpeechFrame(handle: VoiceHandle | null, active: boolean, onFrame: (s: SpeechSample) => void) {
  const cb = useRef(onFrame)
  useEffect(() => {
    cb.current = onFrame
  })
  useEffect(() => {
    const rest: SpeechSample = { viseme: 'rest', mouthOpen: 0, wordIndex: -1 }
    if (!handle || !active) return cb.current(rest)
    let raf = 0
    const tick = () => {
      cb.current(handle.sampleNow())
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      cb.current(rest)
    }
  }, [handle, active])
}

/** Can this device actually speak the language? Answered before anyone presses play. */
export function useLanguageSupport(language: Language, preferGender: string): LanguageSupport | null {
  const [s, setS] = useState<{ key: string; v: LanguageSupport } | null>(null)
  const key = `${language}|${preferGender}`
  useEffect(() => {
    let live = true
    void getLanguageSupport(language, { preferGender }).then((v) => live && setS({ key, v }))
    return () => {
      live = false
    }
  }, [language, preferGender, key])
  return s?.key === key ? s.v : null
}

/* ───────────── conversation ───────────── */

export function useConversation(getDraft: () => Creature, product: Product, voice: Pick<VoiceChannel, 'say'>) {
  const [turns, setTurns] = useState<Turn[]>([])
  const [thinking, setThinking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [brand, setBrand] = useState<BrandProfile | undefined>(undefined)
  const list = useRef<Turn[]>([])
  const seq = useRef(0)
  const abort = useRef<AbortController | null>(null)
  const { say } = voice

  useEffect(() => {
    if (!product.brandId) return
    let live = true
    void db.brands
      .get(product.brandId)
      .then((b) => {
        const ok = b ? BrandProfile.safeParse(b) : null
        if (live && ok?.success) setBrand(ok.data)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [product.brandId])

  const add = useCallback((t: Omit<Turn, 'id'>) => {
    list.current = [...list.current, { ...t, id: ++seq.current }]
    setTurns(list.current)
  }, [])

  /** A creature line that is not a reply (catchphrase, test line, meter interruption): logged + spoken. */
  const speakLine = useCallback(
    (text: string, opts: { emotion?: Emotion; interrupt?: boolean; as?: Creature } = {}) => {
      add({ role: 'creature', text, language: getDraft().voiceConfig.language, interrupt: opts.interrupt })
      void say(text, opts.emotion, opts.as)
    },
    [add, getDraft, say],
  )

  const send = useCallback(
    async (raw: string): Promise<boolean> => {
      const message = raw.trim()
      if (!message) return false
      const c = getDraft()
      const req = buildSpeakRequest(c, product, list.current, message, brand)
      add({ role: 'user', text: message, language: c.voiceConfig.language })
      bumpPossession('chat')
      setError(null)
      setThinking(true)
      abort.current?.abort()
      const ac = new AbortController()
      abort.current = ac
      try {
        const r = await spirit.speak(req, { signal: ac.signal })
        if (ac.signal.aborted) return true
        const g = r.guardrail
        add({
          role: 'creature',
          text: r.data.text,
          language: r.data.language,
          mode: r.mode,
          fallbackReason: r.fallbackReason,
          guardrail: Boolean(g && (g.blocked || g.reasons.length > 0)),
        })
        bumpPossession('voiceReply')
        void say(r.data.text, r.data.emotion)
      } catch (e) {
        if (!(e instanceof SpiritError && e.code === 'ABORTED')) setError('That message cannot be sent.')
      } finally {
        if (abort.current === ac) setThinking(false)
      }
      return true
    },
    [add, brand, getDraft, product, say],
  )

  /** New conversation (language switch): abort the pending reply, clear history, leave a notice. */
  const reset = useCallback(
    (notice: string) => {
      abort.current?.abort()
      abort.current = null
      setThinking(false)
      setError(null)
      list.current = []
      add({ role: 'notice', text: notice, language: getDraft().voiceConfig.language })
    },
    [add, getDraft],
  )

  useEffect(() => () => abort.current?.abort(), [])

  const hasHistory = turns.some((t) => t.role !== 'notice')
  return { turns, thinking, error, hasHistory, send, speakLine, reset }
}

/* ───────────── speech input ───────────── */

const BLOCKED: Partial<Record<ListenState, PermissionStatus>> = { denied: 'denied', unsupported: 'unavailable', 'no-mic': 'unavailable' }

/** One-shot recognition started only by the button; the final transcript is handed back for review, never auto-sent. */
export function useListen(language: Language, onFinal: (text: string) => void) {
  const [state, setState] = useState<ListenState>('idle')
  const [interim, setInterim] = useState('')
  const [perm, setPerm] = useState<MicPermission>('prompt')
  const listener = useRef<Listener | null>(null)
  const final = useRef(onFinal)
  useEffect(() => {
    final.current = onFinal
  })
  useEffect(() => {
    void queryMicPermission().then(setPerm)
  }, [])
  useEffect(() => () => listener.current?.dispose(), [])

  const start = useCallback(() => {
    listener.current?.dispose()
    setInterim('')
    const l = createListener({
      language,
      onState: setState,
      onInterim: setInterim,
      onFinal: (text) => {
        setInterim('')
        final.current(text)
      },
    })
    listener.current = l
    l.start()
  }, [language])
  const stop = useCallback(() => listener.current?.stop(), [])

  const insecure = typeof window !== 'undefined' && !window.isSecureContext
  const blocked: PermissionStatus | undefined = insecure
    ? 'insecure'
    : (BLOCKED[state] ?? (perm === 'unsupported' ? 'unavailable' : perm === 'denied' ? 'denied' : undefined))
  const active = state === 'requesting' || state === 'listening' || state === 'processing'
  const retry = useCallback(() => {
    setState('idle')
    void queryMicPermission().then(setPerm)
  }, [])
  return { state, interim, active, blocked, start, stop, retry }
}
