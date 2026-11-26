/**
 * The memoir sequencer: one ghost, one line at a time. Pure and DOM-free: the speech engine, the timers and
 * the clock are injected, so the order of events is unit-testable. `useMemoir` wires it to `@/engine/voice`.
 *
 * Guarantees (property-tested in memoirController.test.ts):
 *  - at most one line is being spoken at any moment;
 *  - `index` is -1 or a valid line index, `heard` never exceeds the number of lines;
 *  - stop() and dispose() leave nothing playing and every handle disposed, even if speech was still being prepared;
 *  - when speech cannot be made, the line is shown as a caption and paced by `paceMs`, flagged `captionsOnly`.
 */

/** The slice of a VoiceHandle the controller needs. */
export interface LineSpeech {
  play(): Promise<void>
  stop(): void
  pause(): void
  resume(): void
  setMuted(muted: boolean): void
  dispose(): void
}

export type MemoirStatus = 'idle' | 'speaking' | 'paused' | 'done'

export interface MemoirSnapshot {
  status: MemoirStatus
  /** the line being told (or the last one, when done); -1 while idle */
  index: number
  /** lines told to the end */
  heard: number
  /** the current line has no speech behind it, only a caption on a timer */
  captionsOnly: boolean
}

export interface MemoirDeps {
  speak(text: string, index: number): Promise<LineSpeech>
  /** resolves after `ms`, or at once when `signal` aborts */
  sleep(ms: number, signal: AbortSignal): Promise<void>
  /** how long a caption-only line stays up */
  paceMs(text: string): number
  /** silence between two lines (default 450 ms) */
  gapMs?: number
}

export interface MemoirController {
  start(from?: number): void
  pause(): void
  resume(): void
  stop(): void
  /** tell the memoir again from line `index` */
  seek(index: number): void
  setMuted(muted: boolean): void
  snapshot(): MemoirSnapshot
  dispose(): void
}

export const IDLE_MEMOIR: MemoirSnapshot = { status: 'idle', index: -1, heard: 0, captionsOnly: false }

/** Caption-only pace: about 3 words a second, never shorter than 1.6 s. */
export const captionPaceMs = (text: string) => Math.max(1600, text.trim().split(/\s+/).length * 340)

const TICK_MS = 100

export function createMemoirController(lines: readonly string[], deps: MemoirDeps, onChange: (s: MemoirSnapshot) => void): MemoirController {
  let snap: MemoirSnapshot = IDLE_MEMOIR
  let token = 0
  let current: LineSpeech | null = null
  let abort = new AbortController()
  let muted = false
  let paused = false
  let disposed = false
  let gate: (() => void) | null = null

  const emit = (patch: Partial<MemoirSnapshot>) => {
    snap = { ...snap, ...patch }
    if (!disposed) onChange(snap)
  }
  const untilResumed = () =>
    paused
      ? new Promise<void>((resolve) => {
          gate = resolve
        })
      : Promise.resolve()
  const openGate = () => {
    const g = gate
    gate = null
    g?.()
  }

  const dropCurrent = () => {
    const c = current
    current = null
    if (c) {
      c.stop()
      c.dispose()
    }
  }

  /** Cancel whatever is running; every pending await observes the new token and bails out. */
  const cancel = () => {
    token += 1
    abort.abort()
    abort = new AbortController()
    paused = false
    dropCurrent()
    openGate()
  }

  /** A pause-aware caption timer. */
  async function waitCaption(ms: number, mine: number) {
    let left = ms
    while (left > 0 && mine === token) {
      await untilResumed()
      if (mine !== token) return
      const step = Math.min(TICK_MS, left)
      await deps.sleep(step, abort.signal)
      left -= step
    }
  }

  async function tell(i: number, mine: number) {
    let speech: LineSpeech | null
    try {
      speech = await deps.speak(lines[i], i)
    } catch {
      speech = null
    }
    if (mine !== token) {
      speech?.dispose()
      return
    }
    if (speech) {
      speech.setMuted(muted)
      current = speech
      await untilResumed()
      if (mine !== token) return // cancel() already stopped and disposed `current`
      try {
        await speech.play()
        if (mine !== token) return
        current = null
        speech.dispose()
        return
      } catch {
        if (mine !== token) return
        current = null
        speech.dispose()
        // fall through: the caption still gets its time on screen
      }
    }
    emit({ captionsOnly: true })
    await waitCaption(deps.paceMs(lines[i]), mine)
  }

  async function run(from: number, mine: number) {
    for (let i = from; i < lines.length; i++) {
      if (mine !== token) return
      emit({ index: i, captionsOnly: false })
      await tell(i, mine)
      if (mine !== token) return
      emit({ heard: i + 1 })
      if (i < lines.length - 1) await waitCaption(deps.gapMs ?? 450, mine)
    }
    if (mine === token) emit({ status: 'done' })
  }

  function start(from = 0) {
    if (disposed || lines.length === 0) return
    cancel()
    const first = Math.min(Math.max(0, Math.trunc(from)), lines.length - 1)
    emit({ status: 'speaking', index: first, heard: first, captionsOnly: false })
    void run(first, token)
  }

  return {
    start,
    pause() {
      if (disposed || snap.status !== 'speaking') return
      paused = true
      current?.pause()
      emit({ status: 'paused' })
    },
    resume() {
      if (disposed || snap.status !== 'paused') return
      paused = false
      current?.resume()
      openGate()
      emit({ status: 'speaking' })
    },
    stop() {
      if (disposed) return
      cancel()
      emit({ ...IDLE_MEMOIR })
    },
    seek: (index) => start(index),
    setMuted(m) {
      muted = m
      current?.setMuted(m)
    },
    snapshot: () => snap,
    dispose() {
      if (disposed) return
      cancel()
      disposed = true
    },
  }
}