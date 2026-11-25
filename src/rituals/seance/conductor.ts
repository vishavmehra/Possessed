/**
 * The conductor: pulls Séance engine events, turns each line into captioned speech, and never lets two voices overlap.
 *
 *   speaking-start -> thinking     line -> voice made, bubble shown, play() NOT awaited (reactions land during playback)
 *   turn-end       -> await playback, then a short breath, then the engine may start the next line
 *
 * DOM-free and React-free: the voice factory, the UI sink, the clock and the scheduler are injected so the pacing rules
 * are unit-testable (conductor.test.ts). The engine itself is pull-based, so awaiting here is what paces the table.
 */
import {
  runSeance,
  visibleText,
  type Reaction,
  type RoundEndReason,
  type SeanceController,
  type SeanceCreature,
  type SeanceDeps,
  type SeanceEvent,
  type TranscriptEntry,
} from '@/engine/seance'

/** The slice of a VoiceHandle the conductor needs (a real VoiceHandle satisfies it). */
export interface PlayableVoice {
  play(): Promise<void>
  stop(): void
  dispose?(): void
}

export type SpeakingStart = Extract<SeanceEvent, { type: 'speaking-start' }>
export type SeanceNoteCode = 'no-voice' | 'voice-failed' | 'moderation' | (string & {})

export interface ConductorUi<H extends PlayableVoice> {
  started?(round: number): void
  userLine?(entry: TranscriptEntry): void
  thinking(id: string, ev: SpeakingStart): void
  cleared(id: string): void
  /** `handle` is null when no voice could be made: the line runs as a captioned dwell. */
  speaking(id: string, entry: TranscriptEntry, handle: H | null, text: string): void
  spoke(id: string, entryId: string): void
  reacted(reaction: Reaction): void
  moderated?(entryId: string, action: 'rewritten' | 'replaced'): void
  /** one per code per round: errors, missing voice */
  note(code: SeanceNoteCode, message: string, speakerId?: string): void
  paused?(): void
  resumed?(): void
}

export interface ConductArgs<H extends PlayableVoice> {
  ctrl: SeanceController
  speak: SeanceDeps['speak']
  makeVoice: (creature: SeanceCreature, text: string, entry: TranscriptEntry) => Promise<H>
  ui: ConductorUi<H>
  signal: AbortSignal
  maxTurns?: number
  prefetch?: boolean
  /** gap between a finished line and the next speaker (default 120 ms) */
  breathMs?: number
  /** the next speaker is shown thinking for at least this long before its line appears (default 380 ms; skipped for interruptions) */
  thinkMs?: number
  /** how long a line with no voice stays up (default max(1200, 55 ms x chars)) */
  dwellMs?: (text: string) => number
  schedule?: (fn: () => void, ms: number) => () => void
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>
  /** first round of a table: hold this long (abortable) on the first `start` event, before anything is shown thinking. 0 or unset = no opening. */
  openingMs?: number
  /** fake-able clock for the engine */
  now?: () => number
}

/** How long the begin ritual (dimmer, rune ring, candle) holds the table before the first creature starts thinking. */
export const RITUAL_MS = 1300

export const defaultDwell = (text: string): number => Math.max(1200, 55 * Array.from(text).length)

const defaultSchedule = (fn: () => void, ms: number): (() => void) => {
  const t = setTimeout(fn, ms)
  return () => clearTimeout(t)
}

export const abortableSleep = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise<void>((resolve) => {
    if (signal.aborted || ms <= 0) return resolve()
    const done = () => {
      clearTimeout(t)
      signal.removeEventListener('abort', done)
      resolve()
    }
    const t = setTimeout(done, ms)
    signal.addEventListener('abort', done, { once: true })
  })

/** Resolves with `p`, or as soon as the signal aborts. */
const untilAbort = (p: Promise<void>, signal: AbortSignal): Promise<void> =>
  new Promise<void>((resolve) => {
    if (signal.aborted) return resolve()
    const done = () => resolve()
    signal.addEventListener('abort', done, { once: true })
    p.then(
      () => {
        signal.removeEventListener('abort', done)
        resolve()
      },
      () => {
        signal.removeEventListener('abort', done)
        resolve()
      },
    )
  })

export async function conduct<H extends PlayableVoice>(a: ConductArgs<H>): Promise<RoundEndReason> {
  const { ctrl, ui, signal } = a
  const schedule = a.schedule ?? defaultSchedule
  const sleep = a.sleep ?? abortableSleep
  const dwell = a.dwellMs ?? defaultDwell
  const breath = a.breathMs ?? 120
  const thinkMs = a.thinkMs ?? 380
  let opened = false
  let thinkingAt = 0
  let thinkingInterrupts = false
  const timers = new Set<() => void>()
  const noted = new Set<string>()
  const note = (code: SeanceNoteCode, message: string, speakerId?: string) => {
    if (noted.has(code)) return
    noted.add(code)
    ui.note(code, message, speakerId)
  }

  let active: H | null = null
  let playback: Promise<void> = Promise.resolve()
  let reason: RoundEndReason = 'cancelled'

  const drop = (h: H | null) => {
    if (!h) return
    try {
      h.stop()
      h.dispose?.()
    } catch {
      /* a failing handle must not break the run */
    }
  }

  const gen = runSeance(ctrl, { speak: a.speak, ...(a.now ? { now: a.now } : {}) }, { signal, prefetch: a.prefetch ?? true, ...(a.maxTurns ? { maxTurns: a.maxTurns } : {}) })
  try {
    for await (const ev of gen) {
      if (signal.aborted && ev.type !== 'round-end') continue
      switch (ev.type) {
        case 'start':
          noted.clear()
          ui.started?.(ev.round)
          if (!opened) {
            opened = true
            // the generator is pull-based: holding here keeps the first speaker from being planned or shown thinking
            if (a.openingMs !== undefined && a.openingMs > 0) await sleep(a.openingMs, signal)
          }
          break
        case 'user-line':
          ui.userLine?.(ev.entry)
          break
        case 'speaking-start':
          thinkingAt = Date.now()
          thinkingInterrupts = ev.interrupts !== undefined
          ui.thinking(ev.speakerId, ev)
          break
        case 'line-discarded':
          ui.cleared(ev.speakerId)
          break
        case 'moderation': {
          ui.moderated?.(ev.entryId, ev.action)
          break
        }
        case 'error':
          if (ev.code !== 'RATE_LIMITED') note(ev.code, ev.message, ev.speakerId)
          break
        case 'paused':
          ui.paused?.()
          break
        case 'resumed':
          ui.resumed?.()
          break
        case 'line': {
          const entry = ev.entry
          const creature = ctrl.getSnapshot().creatures.find((c) => c.id === entry.speaker)
          if (!creature) break
          const text = visibleText(entry)
          // a beat of visible "thinking": the answer may be instant (offline), but the table should not blink between speakers
          if (!thinkingInterrupts) await sleep(thinkMs - (Date.now() - thinkingAt), signal)
          if (signal.aborted) break
          let handle: H | null = null
          try {
            handle = await a.makeVoice(creature, text, entry)
          } catch {
            handle = null
            note('no-voice', 'No voice is available here. Lines are shown as captions only.', creature.id)
          }
          if (signal.aborted || ctrl.getSnapshot().status === 'ended') {
            drop(handle)
            break
          }
          active = handle
          ui.speaking(creature.id, entry, handle, text)
          const dwellThenResolve = () => sleep(dwell(text), signal)
          playback = handle
            ? handle.play().catch(() => {
                note('voice-failed', 'The voice stopped. The line continues as a caption.', creature.id)
                return dwellThenResolve()
              })
            : dwellThenResolve()
          break
        }
        case 'reaction': {
          const r = ev.reaction
          let cancel: () => void = () => {}
          cancel = schedule(() => {
            timers.delete(cancel)
            if (!signal.aborted) ui.reacted(r)
          }, r.delayMs)
          timers.add(cancel)
          break
        }
        case 'turn-end': {
          await untilAbort(playback, signal)
          const finished = active
          active = null
          drop(finished)
          ui.spoke(ev.entry.speaker, ev.entry.id)
          // an interrupter starts at once; otherwise a short breath so the next line never overlaps this one
          await sleep(ev.entry.cutAt !== undefined ? 0 : breath, signal)
          break
        }
        case 'round-end':
          reason = ev.reason
          break
      }
    }
  } finally {
    for (const cancel of timers) cancel()
    timers.clear()
    drop(active)
    active = null
  }
  return reason
}
