/**
 * Exorcise session: ONE module-level resurrection window shared by every screen (F39/F43).
 * Built on the pure `exorciseReducer` (INVARIANTS.md). Lives outside React on purpose: the toast Undo, the
 * in-page Undo and a route change must neither lose the window nor commit it twice.
 *
 *   begin({ id, mode, name, commit }) -> window opens (5 s) -> undo() restores | commit() runs exactly once
 *
 * Nothing is written while the window is open: `commit` (archive or delete) runs only when it closes without
 * undo. Closing the tab mid-window therefore keeps the creature (safe by design).
 */
import type { Creature, Language } from '@shared/schemas'
import { getPersonality, hashString } from '@shared/personalities'
import { exorciseReducer, IDLE, RESURRECTION_MS, type ExorciseState } from '@/engine/possession/exorcise'

export type ExorciseMode = 'sleep' | 'banish'

/**
 * Gentle "going to sleep" lines for Send to sleep. Personality-neutral on purpose (and gender-neutral in Hindi):
 * nothing here mentions deletion, the product or any claim. Per-personality lines belong in
 * `shared/personalities.ts` as `sleepPlea` (copywriter request); when a preset carries one it wins.
 */
export const SLEEP_PLEAS: Record<Language, readonly string[]> = {
  en: [
    'Is it bedtime already? Fine. Leave a light on for me.',
    'I will just rest my eyes for a while. Wake me when you need me.',
    'Going quiet now. Keep my place on the shelf.',
  ],
  hi: [
    'क्या सोने का समय हो गया? ठीक है, बस जगाना मत भूलना।',
    'थोड़ी देर आराम करना है। जब ज़रूरत हो, जगा लेना।',
    'अब थोड़ी देर की नींद। मेरी जगह सँभालकर रखना।',
  ],
  hinglish: [
    'Bedtime ho gaya kya? Theek hai, bas jagana mat bhoolna.',
    'Thodi der aankhein band. Jab chaho, jaga lena.',
    'Ab thodi neend. Meri jagah shelf par rakhna.',
  ],
}

/** A preset's own `sleepPlea` (a Language record), if the shared data ever carries one. Validated, never cast. */
function presetSleepPlea(preset: object, language: Language): string | null {
  if (!('sleepPlea' in preset)) return null
  const v = preset.sleepPlea
  if (typeof v === 'string') return v.trim() || null
  if (typeof v !== 'object' || v === null) return null
  const entries = new Map<string, unknown>(Object.entries(v))
  for (const k of [language, 'en']) {
    const s = entries.get(k)
    if (typeof s === 'string' && s.trim()) return s
  }
  return null
}

/**
 * The creature's in-character plea for its own language (PERSONA F43). `banish` pleads for its life;
 * `sleep` never mentions deletion. Deterministic: the same creature always says the same line.
 */
export function pleaFor(creature: Pick<Creature, 'personalityCardId' | 'voiceConfig'> & Partial<Pick<Creature, 'id'>>, mode: ExorciseMode = 'banish'): string {
  const preset = getPersonality(creature.personalityCardId)
  const language = creature.voiceConfig.language
  if (mode === 'sleep') {
    const own = presetSleepPlea(preset, language)
    if (own) return own
    const lines = SLEEP_PLEAS[language] ?? SLEEP_PLEAS.en
    return lines[hashString(creature.id ?? creature.personalityCardId) % lines.length] ?? SLEEP_PLEAS.en[0]
  }
  const p = preset.exorcismPlea
  return p[language] ?? p.en
}

export interface ExorciseBegin {
  id: string
  mode: ExorciseMode
  name: string
  /** the real write (archive or permanent delete). Called once, only after the window closes. */
  commit: () => Promise<void> | void
  onCommitted?: () => void
  /** commit threw/rejected: nothing changed, the session is idle again */
  onFailed?: (err: unknown) => void
  onResurrected?: () => void
}

export interface ExorciseSnapshot {
  state: ExorciseState
  id: string | null
  mode: ExorciseMode | null
  name: string | null
}

const IDLE_SNAP: ExorciseSnapshot = { state: IDLE, id: null, mode: null, name: null }

let snap: ExorciseSnapshot = IDLE_SNAP
let job: ExorciseBegin | null = null
let endTimer: ReturnType<typeof setTimeout> | null = null
let tickTimer: ReturnType<typeof setInterval> | null = null
const listeners = new Set<() => void>()

const emit = () => listeners.forEach((l) => l())
const clearTimers = () => {
  if (endTimer) clearTimeout(endTimer)
  if (tickTimer) clearInterval(tickTimer)
  endTimer = tickTimer = null
}
const settle = () => {
  clearTimers()
  job = null
  snap = IDLE_SNAP
  emit()
}

function step(now: number) {
  if (!job) return
  const next = exorciseReducer(snap.state, { type: 'tick', now })
  if (next === snap.state) return
  if (next.phase === 'committed') return void commitNow()
  snap = { ...snap, state: next }
  emit()
}

function commitNow() {
  const j = job
  if (!j) return
  clearTimers()
  job = null // terminal: a second tick/undo can never reach this job again
  snap = { ...snap, state: { phase: 'committed', at: Date.now() } }
  emit()
  Promise.resolve()
    .then(() => j.commit())
    .then(
      () => {
        settle()
        j.onCommitted?.()
      },
      (err: unknown) => {
        settle()
        j.onFailed?.(err)
      },
    )
}

export const exorciseSession = {
  /** Opens the window. Returns false (and does nothing) when another session is still running. */
  begin(b: ExorciseBegin, windowMs = RESURRECTION_MS): boolean {
    if (job || snap.state.phase !== 'idle') return false
    const now = Date.now()
    job = b
    snap = { state: exorciseReducer(IDLE, { type: 'start', now, windowMs }), id: b.id, mode: b.mode, name: b.name }
    emit()
    endTimer = setTimeout(() => step(Date.now()), windowMs)
    tickTimer = setInterval(() => step(Date.now()), 200)
    return true
  },

  /** 'resurrected' inside the window, 'too-late' at/after it, 'idle' when nothing is running. */
  undo(now = Date.now()): 'resurrected' | 'too-late' | 'idle' {
    const j = job
    if (!j) return snap.state.phase === 'committed' ? 'too-late' : 'idle'
    const next = exorciseReducer(snap.state, { type: 'undo', now })
    if (next.phase === 'committed') {
      commitNow()
      return 'too-late'
    }
    if (next.phase !== 'resurrected') return 'idle'
    settle()
    j.onResurrected?.()
    return 'resurrected'
  },

  /** Abandon the window WITHOUT writing anything (the creature stays exactly as it was). */
  abort() {
    if (job) settle()
  },

  get: (): ExorciseSnapshot => snap,
  subscribe(fn: () => void): () => void {
    listeners.add(fn)
    return () => listeners.delete(fn)
  },
}
