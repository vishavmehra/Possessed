/**
 * useSeanceTable: the one hook behind /seance. Owns the controller lifecycle (created and ended INSIDE an effect so React 19
 * StrictMode's second mount never receives an ended controller), the conductor run, the voice handle, and every moderator action.
 */
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from 'react'
import type { Creature, Emotion, Product } from '@shared/schemas'
import { getPersonality } from '@shared/personalities'
import {
  MAX_SEANCE_CREATURES,
  SeanceController,
  canAddCreature,
  createSeance,
  toSeanceCreature,
  type OrderMode,
  type RoundEndReason,
  type SeanceCreature,
  type SeanceMode,
  type SeanceSession,
  type TranscriptEntry,
} from '@/engine/seance'
import { speakAs, stopAllSpeech, type VoiceHandle } from '@/engine/voice'
import { sfx } from '@/engine/audio'
import { spirit } from '@/services/spirit'
import { db } from '@/services/db'
import { useCrypt } from '@/state/crypt'
import { bumpPossession } from '@/state/possession'
import { useMidnight, useReducedMotion, useSession } from '@/state/session'
import { toastUndo } from '@/components/ui/Toaster'
import { COPY, beginDisabledReason, roundEndCopy, type SeatState } from './copy'
import { conduct, RITUAL_MS } from './conductor'
import { initialStage, stageReducer, type SyncQuality, type VoiceMeta } from './stageState'
import { saveRemembered } from './tableMemory'
import type { RememberedTable } from './resolveTable'

export interface TableOptions {
  ids: string[]
  topic: string
  mode: SeanceMode
  orderMode: OrderMode
  seed?: string
  turns?: number
}

export interface SeatView {
  id: string
  creature: Creature
  product: Product
  name: string
  personalityId: SeanceCreature['personality']
  personalityName: string
  glyph: string
  language: SeanceCreature['language']
  hushed: boolean
  voiceMuted: boolean
  sleeping: boolean
  state: SeatState
  speaking: boolean
  thinking: boolean
  interrupting: boolean
  emotion?: Emotion
  sync?: SyncQuality
  captionsOnly: boolean
  isDemo: boolean
}

export interface NoteRow {
  id: string
  /** shown after transcript entries with index < afterIndex */
  afterIndex: number
  text: string
  tone: 'info' | 'warn'
}

export type ActionResult = { ok: true } | { ok: false; message: string }
const OK: ActionResult = { ok: true }

const EMPTY_SESSION: SeanceSession = createSeance({ creatures: [] })
const noop = () => {}
const NO_SUB = () => noop
const uid = (() => {
  let n = 0
  return (p: string) => `${p}-${++n}`
})()

export function useSeanceTable(opts: TableOptions) {
  const cryptCreatures = useCrypt((s) => s.creatures)
  const cryptProducts = useCrypt((s) => s.products)
  const midnight = useMidnight()
  const globalMuted = useSession((s) => s.muted)

  const [ctrl, setCtrl] = useState<SeanceController | null>(null)
  const [stage, dispatch] = useReducer(stageReducer, undefined, initialStage)
  const [awake, setAwake] = useState<ReadonlySet<string>>(() => new Set())
  const [voiceMuted, setVoiceMuted] = useState<ReadonlySet<string>>(() => new Set())
  const [speech, setSpeech] = useState<{ id: string; handle: VoiceHandle } | null>(null)
  const [roundEnd, setRoundEnd] = useState<{ reason: RoundEndReason; turns: number } | null>(null)
  const [notes, setNotes] = useState<NoteRow[]>([])
  const [srLog, setSrLog] = useState<Array<{ id: string; text: string }>>([])
  const [ritualKey, setRitualKey] = useState(0)
  const [exported, setExported] = useState(false)

  const ctrlRef = useRef<SeanceController | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const handleRef = useRef<VoiceHandle | null>(null)
  const runningRef = useRef(false)
  const begunRef = useRef(false)
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>())
  const thinkTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const voiceMutedRef = useRef(voiceMuted)
  voiceMutedRef.current = voiceMuted
  const midnightRef = useRef(midnight)
  midnightRef.current = midnight
  const reduced = useReducedMotion()
  const reducedRef = useRef(reduced)
  reducedRef.current = reduced
  const optsRef = useRef(opts)
  optsRef.current = opts

  const later = useCallback((fn: () => void, ms: number) => {
    const t = setTimeout(() => {
      timers.current.delete(t)
      fn()
    }, ms)
    timers.current.add(t)
  }, [])

  const announce = useCallback((text: string) => setSrLog((l) => [...l.slice(-39), { id: uid('sr'), text }]), [])
  const addNote = useCallback((text: string, tone: NoteRow['tone'] = 'warn') => {
    const afterIndex = ctrlRef.current?.getSnapshot().transcript.length ?? 0
    setNotes((n) => [...n.slice(-9), { id: uid('note'), afterIndex, text, tone }])
  }, [])

  /* ───────────── controller lifecycle ───────────── */
  useEffect(() => {
    let cancelled = false
    let made: SeanceController | null = null
    ;(async () => {
      const { getCreature } = useCrypt.getState()
      const inits = []
      for (const id of optsRef.current.ids) {
        const rec = getCreature(id)
        if (!rec) continue
        const brand = rec.product.brandId ? await db.brands.get(rec.product.brandId).catch(() => undefined) : undefined
        inits.push(toSeanceCreature(rec.creature, rec.product, brand))
      }
      if (cancelled) return
      const o = optsRef.current
      made = new SeanceController(
        createSeance({ creatures: inits, topic: o.topic, seed: o.seed ?? crypto.randomUUID(), config: { mode: o.mode, orderMode: o.orderMode } }),
      )
      ctrlRef.current = made
      setCtrl(made)
    })()
    return () => {
      cancelled = true
      abortRef.current?.abort()
      made?.end()
      stopAllSpeech()
      handleRef.current = null
      ctrlRef.current = null
      timers.current.forEach(clearTimeout)
      timers.current.clear()
      clearTimeout(thinkTimer.current)
      runningRef.current = false
    }
    // the controller is built exactly once per mount; a new séance remounts the room (key)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const subscribe = useCallback((l: () => void) => (ctrl ? ctrl.subscribe(l) : NO_SUB()), [ctrl])
  const getSnapshot = useCallback(() => (ctrl ? ctrl.getSnapshot() : EMPTY_SESSION), [ctrl])
  const session = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)

  // keep view state in step with who is seated
  const seatIds = useMemo(() => session.creatures.map((c) => c.id).join('|'), [session.creatures])
  useEffect(() => {
    dispatch({ type: 'seats', ids: session.creatures.map((c) => c.id) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seatIds])

  /* ───────────── voice ───────────── */
  const makeVoice = useCallback(async (c: SeanceCreature, text: string, entry: TranscriptEntry) => {
    const muted = useSession.getState().muted || voiceMutedRef.current.has(c.id)
    return speakAs(c.personality, text, { language: entry.language ?? c.language, sliders: c.sliders, midnight: midnightRef.current, muted })
  }, [])

  // global mute applies to the line already playing
  useEffect(() => {
    const h = handleRef.current
    if (h && speech) h.setMuted(globalMuted || voiceMuted.has(speech.id))
  }, [globalMuted, voiceMuted, speech])

  /* ───────────── transport ───────────── */
  const wake = useCallback(
    (ids: string[]) => {
      // the eyes open one seat at a time while the ritual plays; reduced motion opens them together
      ids.forEach((id, i) => later(() => setAwake((a) => new Set(a).add(id)), reducedRef.current ? 0 : 350 + i * 260))
    },
    [later],
  )

  const begin = useCallback(() => {
    const c = ctrlRef.current
    if (!c || runningRef.current) return
    const s = c.getSnapshot()
    if (beginDisabledReason({ seated: s.creatures.length, unhushed: s.creatures.filter((x) => !x.muted).length, status: s.status })) return
    // the first begin of a table plays the ritual: the conductor holds the first speaker back until it is over
    let openingMs = 0
    if (!begunRef.current) {
      begunRef.current = true
      if (!reducedRef.current) openingMs = RITUAL_MS
      bumpPossession('seance')
      sfx.play('summonWhoosh', { intensity: 0.5 })
      setRitualKey((k) => k + 1)
      wake(s.creatures.map((x) => x.id))
    } else sfx.play('uiPress')
    const ac = new AbortController()
    abortRef.current = ac
    runningRef.current = true
    setRoundEnd(null)
    const seenNotes = new Set<string>()
    const noteOnce = (code: string, text: string) => {
      if (seenNotes.has(code)) return
      seenNotes.add(code)
      addNote(text)
    }
    conduct<VoiceHandle>({
      ctrl: c,
      speak: (req, o) => spirit.speak(req, o),
      makeVoice,
      signal: ac.signal,
      ...(openingMs > 0 ? { openingMs } : {}),
      ...(optsRef.current.turns ? { maxTurns: optsRef.current.turns } : {}),
      ui: {
        started: (round) => {
          if (round > 1) announce(`Round ${round} begins.`)
        },
        userLine: (e) => announce(`You: ${e.text}`),
        thinking: (id, ev) => {
          dispatch({ type: 'thinking', id, intent: ev.intent, interrupts: ev.interrupts !== undefined })
          if (ev.interrupts !== undefined) sfx.play('poke', { pitch: 0.6 })
          clearTimeout(thinkTimer.current)
          const name = c.getSnapshot().creatures.find((x) => x.id === id)?.name ?? 'Someone'
          thinkTimer.current = setTimeout(() => announce(COPY.seat.isThinking(name)), 700)
        },
        cleared: (id) => dispatch({ type: 'cleared', id }),
        speaking: (id, entry, handle, text) => {
          clearTimeout(thinkTimer.current)
          handleRef.current = handle
          const muted = useSession.getState().muted || voiceMutedRef.current.has(id)
          const meta: VoiceMeta = handle
            ? { engineId: handle.engineId, sync: handle.syncQuality, voiceLabel: handle.voiceLabel, captionsOnly: muted || handle.engineId === 'silent', ...(handle.note ? { note: handle.note } : {}) }
            : { engineId: 'none', sync: 'estimated', voiceLabel: 'No voice', captionsOnly: true }
          if (handle && !muted && handle.engineId === 'silent') noteOnce('no-voice', COPY.voice.noVoice)
          if (handle) setSpeech({ id, handle })
          dispatch({
            type: 'speaking',
            id,
            emotion: entry.emotion,
            meta,
            bubble: { entryId: entry.id, speakerId: id, text, cut: entry.cutAt !== undefined, ...(entry.language ? { lang: entry.language } : {}) },
          })
          announce(`${entry.speakerName}: ${text}`)
        },
        spoke: (id, entryId) => {
          handleRef.current = null
          setSpeech(null)
          dispatch({ type: 'spoke', id, entryId })
        },
        reacted: (r) => {
          dispatch({ type: 'react', pop: { id: r.id, entryId: r.entryId, creatureId: r.creatureId, creatureName: r.creatureName, kind: r.kind, label: r.label, emotion: r.emotion } })
          announce(`${r.creatureName} ${r.label}`)
          later(() => dispatch({ type: 'expire', id: r.id }), 1200)
        },
        moderated: (_entryId, action) => {
          if (action === 'replaced') sfx.play('uiError')
        },
        note: (code, message, speakerId) => {
          if (code === 'no-voice' || code === 'voice-failed') return noteOnce(code, message)
          const name = c.getSnapshot().creatures.find((x) => x.id === speakerId)?.name
          noteOnce(code, name ? COPY.notes.lostThread(name) : message)
        },
        paused: () => announce('Séance paused.'),
        resumed: () => announce('Séance resumed.'),
      },
    })
      .then((reason) => {
        const turns = c.getSnapshot().turnsInRound
        setRoundEnd({ reason, turns })
        if (reason !== 'ended' && reason !== 'cancelled') addNote(roundEndCopy(reason, turns), reason === 'max-turns' ? 'info' : 'warn')
      })
      .catch((err: unknown) => {
        console.error('[seance] conductor failed', err)
        setRoundEnd({ reason: 'errors', turns: c.getSnapshot().turnsInRound })
      })
      .finally(() => {
        runningRef.current = false
        handleRef.current = null
        setSpeech(null)
      })
  }, [addNote, announce, later, makeVoice, wake])

  const pause = useCallback(() => {
    const c = ctrlRef.current
    if (!c) return
    c.pause()
    handleRef.current?.pause()
    sfx.play('uiPress')
  }, [])

  const resume = useCallback(() => {
    const c = ctrlRef.current
    if (!c) return
    c.resume()
    handleRef.current?.resume()
    sfx.play('uiPress')
  }, [])

  const end = useCallback(() => {
    const c = ctrlRef.current
    if (!c || c.getSnapshot().status === 'ended') return
    abortRef.current?.abort()
    c.end()
    stopAllSpeech()
    handleRef.current?.stop()
    handleRef.current = null
    setSpeech(null)
    timers.current.forEach(clearTimeout)
    timers.current.clear()
    clearTimeout(thinkTimer.current)
    dispatch({ type: 'reset' })
    setRoundEnd({ reason: 'ended', turns: c.getSnapshot().turnsInRound })
    announce('Séance ended.')
    sfx.play('uiPress')
  }, [announce])

  /* ───────────── moderator actions ───────────── */
  const interject = useCallback(
    (text: string, to?: string): ActionResult => {
      const c = ctrlRef.current
      if (!c) return { ok: false, message: COPY.seating }
      const r = c.interject(text, to ? { to } : {})
      if (!r.ok) {
        sfx.play('uiError')
        return { ok: false, message: r.message ?? (r.reason === 'ended' ? COPY.moderator.ended : COPY.notes.topicRejected) }
      }
      // the moderator has the floor: the line that was playing stops now
      handleRef.current?.stop()
      sfx.play('uiPress')
      return OK
    },
    [],
  )

  const setTopic = useCallback(
    (text: string): ActionResult => {
      const c = ctrlRef.current
      if (!c) return { ok: false, message: COPY.seating }
      const had = c.getSnapshot().topic
      const r = c.setTopic(text)
      if (!r.ok) {
        sfx.play('uiError')
        return { ok: false, message: r.message ?? COPY.notes.topicRejected }
      }
      if (r.topic !== had && c.getSnapshot().status !== 'idle') announce(COPY.moderator.topicChanged)
      return OK
    },
    [announce],
  )

  const setConfig = useCallback((patch: { mode?: SeanceMode; orderMode?: OrderMode }) => ctrlRef.current?.setConfig(patch), [])

  const cue = useCallback((id: string): ActionResult => {
    const c = ctrlRef.current
    if (!c) return OK
    const r = c.cue(id)
    if (r.ok) return OK
    const name = c.getSnapshot().creatures.find((x) => x.id === id)?.name ?? 'That creature'
    return { ok: false, message: r.reason === 'streak' ? COPY.seat.streak(name) : COPY.seat.cueFailed(name) }
  }, [])

  const hush = useCallback((id: string, on: boolean) => {
    ctrlRef.current?.setMuted(id, on)
  }, [])

  const muteVoice = useCallback((id: string, on: boolean) => {
    setVoiceMuted((s) => {
      const next = new Set(s)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  }, [])

  const move = useCallback((id: string, dir: -1 | 1) => {
    const c = ctrlRef.current
    if (!c) return
    const ids = c.getSnapshot().creatures.map((x) => x.id)
    const i = ids.indexOf(id)
    const j = i + dir
    if (i < 0 || j < 0 || j >= ids.length) return
    const next = ids.slice()
    ;[next[i], next[j]] = [next[j]!, next[i]!]
    c.reorder(next)
  }, [])

  const add = useCallback(
    async (creatureId: string): Promise<ActionResult> => {
      const c = ctrlRef.current
      const rec = useCrypt.getState().getCreature(creatureId)
      if (!c || !rec) return { ok: false, message: COPY.pickerEmpty }
      if (!canAddCreature(c.getSnapshot())) return { ok: false, message: COPY.tableFull }
      const brand = rec.product.brandId ? await db.brands.get(rec.product.brandId).catch(() => undefined) : undefined
      const r = c.addCreature(toSeanceCreature(rec.creature, rec.product, brand))
      if (!r.ok) return { ok: false, message: r.reason === 'full' ? COPY.tableFull : COPY.atTheTable }
      if (begunRef.current) setAwake((a) => new Set(a).add(creatureId))
      sfx.play('eyeOpen', { pan: 0 })
      return OK
    },
    [],
  )

  const remove = useCallback(
    (id: string) => {
      const c = ctrlRef.current
      if (!c) return
      const before = c.getSnapshot()
      const index = before.creatures.findIndex((x) => x.id === id)
      const seat = before.creatures[index]
      if (!seat) return
      if (speech?.id === id) handleRef.current?.stop()
      if (!c.removeCreature(id).ok) return
      sfx.play('dissolve')
      toastUndo(COPY.seat.removed(seat.name), () => {
        const now = ctrlRef.current
        if (!now || now !== c || c.getSnapshot().status === 'ended') return
        if (!c.addCreature(seat).ok) return
        const ids = c.getSnapshot().creatures.map((x) => x.id)
        ids.splice(ids.indexOf(id), 1)
        ids.splice(Math.min(index, ids.length), 0, id)
        c.reorder(ids)
      })
    },
    [speech],
  )

  /* ───────────── remembered table (debounced) ───────────── */
  const mode = session.config.mode
  const orderMode = session.config.orderMode
  const topic = session.topic
  useEffect(() => {
    if (!ctrl) return
    const t = setTimeout(() => {
      const rec: RememberedTable = { ids: seatIds ? seatIds.split('|') : [], topic, mode, orderMode }
      void saveRemembered(rec)
    }, 400)
    return () => clearTimeout(t)
  }, [ctrl, seatIds, topic, mode, orderMode])

  /* ───────────── derived view ───────────── */
  const seats: SeatView[] = useMemo(() => {
    const out: SeatView[] = []
    for (const c of session.creatures) {
      const creature = cryptCreatures.find((x) => x.id === c.id)
      const product = creature ? cryptProducts[creature.productId] : undefined
      if (!creature || !product) continue
      const preset = getPersonality(c.personality)
      const speaking = stage.speakingId === c.id
      const thinking = !!stage.thinking[c.id]
      const asleep = session.status === 'ended' || !awake.has(c.id)
      const vm = stage.voice[c.id]
      const state: SeatState = c.muted ? 'hushed' : speaking ? 'speaking' : thinking ? 'thinking' : asleep ? 'asleep' : 'listening'
      out.push({
        id: c.id,
        creature,
        product,
        name: c.name,
        personalityId: c.personality,
        personalityName: preset.name,
        glyph: preset.archetypeGlyph,
        language: c.language,
        hushed: c.muted,
        voiceMuted: voiceMuted.has(c.id),
        sleeping: asleep,
        state,
        speaking,
        thinking,
        interrupting: !!stage.thinking[c.id]?.interrupts,
        emotion: stage.emotions[c.id]?.emotion,
        sync: vm?.sync,
        captionsOnly: vm ? vm.captionsOnly : false,
        isDemo: creature.isDemo,
      })
    }
    return out
  }, [session.creatures, session.status, cryptCreatures, cryptProducts, stage, awake, voiceMuted])

  const dirty = session.transcript.length > 0 && !exported
  const markExported = useCallback(() => setExported(true), [])

  return {
    ready: ctrl !== null,
    session,
    stage,
    seats,
    speech,
    roundEnd,
    notes,
    srLog,
    ritualKey,
    begun: begunRef.current,
    dirty,
    markExported,
    maxSeats: MAX_SEANCE_CREATURES,
    canAdd: canAddCreature(session),
    actions: { begin, pause, resume, end, interject, setTopic, setConfig, cue, hush, muteVoice, move, add, remove },
  }
}
