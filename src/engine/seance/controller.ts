/**
 * SeanceController: the one mutable handle around the immutable session snapshots.
 *
 * - React: `useSyncExternalStore(ctrl.subscribe, ctrl.getSnapshot)` (getSnapshot is referentially stable between changes).
 * - Moderator actions (the UI buttons): interject / addCreature / removeCreature / setMuted / reorder / cue / setTopic /
 *   setConfig / pause / resume / end — each returns a Reduction (`ok`, or `reason` + user-facing `message`).
 * - The runner (runner.ts) uses the `@internal` methods at the bottom.
 */
import type { Reduction, SeanceConfig, SeanceCreatureInit, SeanceSession, TranscriptEntry, Reaction } from './types'
import {
  addCreature,
  addReaction,
  beginRound,
  commitLine,
  finishRound,
  interject,
  markAnnounced,
  markCut,
  recordSpeak,
  removeCreature,
  reorder,
  setConfig,
  setCue,
  setMuted,
  setStatus,
  setTopic,
} from './session'

export class SeanceController {
  private state: SeanceSession
  private readonly listeners = new Set<() => void>()
  private readonly nowFn: () => number

  constructor(initial: SeanceSession, opts: { now?: () => number } = {}) {
    this.state = initial
    this.nowFn = opts.now ?? Date.now
  }

  /** `useSyncExternalStore` getSnapshot. */
  getSnapshot = (): SeanceSession => this.state

  /** `useSyncExternalStore` subscribe. Returns the unsubscribe function. */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private set(next: SeanceSession): void {
    if (next === this.state) return
    this.state = next
    for (const l of [...this.listeners]) l()
  }

  private apply<R extends Reduction>(r: R): R {
    this.set(r.session)
    return r
  }

  /* ── moderator actions ── */

  /** The human speaks. The next creature line replies to it (an in-flight line is discarded). */
  interject(text: string, opts: { to?: string } = {}): Reduction<{ entry: TranscriptEntry }> {
    return this.apply(interject(this.state, text, { ...opts, now: this.nowFn() }))
  }
  addCreature(init: SeanceCreatureInit): Reduction {
    return this.apply(addCreature(this.state, init))
  }
  removeCreature(id: string): Reduction {
    return this.apply(removeCreature(this.state, id))
  }
  setMuted(id: string, muted: boolean): Reduction {
    return this.apply(setMuted(this.state, id, muted))
  }
  /** Change the speaking order: `ids` is a permutation of the seated creature ids. */
  reorder(ids: readonly string[]): Reduction {
    return this.apply(reorder(this.state, ids))
  }
  /** "You're up": this creature speaks next (pass undefined to clear). */
  cue(id: string | undefined): Reduction {
    return this.apply(setCue(this.state, id))
  }
  setTopic(text: string): Reduction<{ topic: string }> {
    return this.apply(setTopic(this.state, text))
  }
  setConfig(patch: Partial<SeanceConfig>): void {
    this.set(setConfig(this.state, patch))
  }
  /** Pause after the in-flight line (the runner waits at the next turn boundary). */
  pause(): void {
    if (this.state.status === 'running') this.set(setStatus(this.state, 'paused'))
  }
  resume(): void {
    if (this.state.status === 'paused') this.set(setStatus(this.state, 'running'))
  }
  /** End the session for good: aborts any in-flight line, rejects further input. */
  end(): void {
    if (this.state.status !== 'ended') this.set({ ...this.state, status: 'ended', epoch: this.state.epoch + 1 })
  }

  /* ── @internal: used by runSeance ── */

  /** @internal */ beginRound(): Reduction {
    return this.apply(beginRound(this.state))
  }
  /** @internal */ finishRound(): void {
    this.set(finishRound(this.state))
  }
  /** @internal */ commitLine(entry: TranscriptEntry): void {
    this.set(commitLine(this.state, entry))
  }
  /** @internal */ markCut(entryId: string, cutAt: number, by: string): void {
    this.set(markCut(this.state, entryId, cutAt, by))
  }
  /** @internal */ addReaction(reaction: Reaction): void {
    this.set(addReaction(this.state, reaction))
  }
  /** @internal */ markAnnounced(): void {
    this.set(markAnnounced(this.state))
  }
  /** @internal records a Spirit call; false when the per-minute budget is spent */
  noteSpeak(now: number): boolean {
    const r = recordSpeak(this.state, now)
    this.set(r.session)
    return r.allowed
  }
}
