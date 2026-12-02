/**
 * Whisper Back (F51), shopper side: the creature remembers the last question asked about THIS product on THIS device.
 * The store is shared/whispers/whisperBack.ts (scrubbed text, product id and time; no identity). Nothing here is ever
 * uploaded. Remembering is an explicit opt-in switch that starts off (CLAUDE.md 4.14, haunt requirement 4.7), and every
 * storage call fails quietly: with storage blocked the feature never shows itself and the page behaves as if it did
 * not exist.
 */
import { useCallback, useState } from 'react'
import {
  DEFAULT_MAX_AGE_DAYS,
  LocalStorageAdapter,
  forgetAll,
  recallQuestion,
  rememberQuestion,
  type RememberedQuestion,
  type WhisperBackAdapter,
} from '@shared/whispers/whisperBack'

/** The one honest sentence shown beside every control that touches this memory. */
export const MEMORY_NOTE = `Kept in this browser on this device only, for up to ${DEFAULT_MAX_AGE_DAYS} days, and never uploaded.`

const OPT_IN_KEY = 'possessed.haunt.whisperBack'
const adapter = new LocalStorageAdapter()

/** Real write probe (private modes and blocked storage throw), so the switch is never offered when nothing can be kept. */
export function storageWorks(): boolean {
  try {
    localStorage.setItem('__wb_probe__', '1')
    localStorage.removeItem('__wb_probe__')
    return true
  } catch {
    return false
  }
}

function readOptIn(): boolean {
  try {
    return localStorage.getItem(OPT_IN_KEY) === 'on'
  } catch {
    return false
  }
}

function writeOptIn(on: boolean): void {
  try {
    localStorage.setItem(OPT_IN_KEY, on ? 'on' : 'off')
  } catch {
    /* blocked: the choice lasts for this page only */
  }
}

/** A question worth greeting with: scrubbing can leave only placeholders such as "[email]", which says nothing. */
export function isGreetable(q: string): boolean {
  return q.replace(/\[[a-z]+\]/g, '').replace(/[^\p{L}\p{N}]/gu, '').length >= 3
}

/** The remembered question for a product, only when the shopper opted in and it is still fresh and meaningful. */
export function recallForGreeting(store: WhisperBackAdapter, productId: string, optedIn: boolean, now: Date = new Date()): RememberedQuestion | null {
  if (!optedIn) return null
  const hit = recallQuestion(store, productId, now)
  return hit && isGreetable(hit.question) ? hit : null
}

/** The newest question the shopper actually asked in this visit (a cancelled one does not count). */
export const lastAsked = (lines: ReadonlyArray<{ who: string; text: string; cancelled?: boolean }>): string | undefined =>
  [...lines].reverse().find((l) => l.who === 'shopper' && !l.cancelled)?.text

export function useWhisperBack(productId: string, enabled: boolean) {
  // read once per visit: the greeting is about the PREVIOUS visit, so it must not change as new questions are asked
  const [available] = useState(() => enabled && storageWorks())
  const [on, setOnState] = useState(() => available && readOptIn())
  const [last, setLast] = useState<RememberedQuestion | null>(() => (available ? recallForGreeting(adapter, productId, readOptIn()) : null))
  const [forgotten, setForgotten] = useState(false)
  const [kept, setKept] = useState(() => available && adapter.load().length > 0)

  const store = useCallback(
    (q: string) => {
      rememberQuestion(adapter, productId, q, new Date())
      setKept(true)
    },
    [productId],
  )

  const clear = useCallback(() => {
    forgetAll(adapter)
    setLast(null)
    setKept(false)
  }, [])

  /** Called with every question the shopper sends; stores it only while the switch is on. */
  const remember = useCallback(
    (q: string) => {
      if (available && on) store(q)
    },
    [available, on, store],
  )

  /** "Forget my questions": everything kept on this device, with a confirmation the page can show. */
  const forget = useCallback(() => {
    clear()
    setForgotten(true)
  }, [clear])

  /** Switch on (keeping the question just asked, when there is one) or off (which also forgets what was kept). */
  const setOn = useCallback(
    (next: boolean, justAsked?: string) => {
      setOnState(next)
      writeOptIn(next)
      if (next && justAsked) store(justAsked)
      if (!next) clear()
    },
    [store, clear],
  )

  return { available, on, last, kept, forgotten, remember, forget, setOn }
}

export type WhisperBack = ReturnType<typeof useWhisperBack>
