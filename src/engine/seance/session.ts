/**
 * Séance session model + pure reducers. Every function returns a NEW session (or the same object when nothing
 * changed, so `useSyncExternalStore` selectors stay stable). No I/O, no clocks, no randomness — the caller passes `now`.
 */
import type { BrandProfile, Creature, Language, Product } from '@shared/schemas'
import { seedFrom } from '@shared/offline/rng'
import {
  MAX_INTERJECTION_CHARS,
  MAX_SEANCE_CREATURES,
  MAX_TOPIC_CHARS,
  USER_SPEAKER,
  type PendingUser,
  type Reaction,
  type Reduction,
  type SeanceConfig,
  type SeanceCreature,
  type SeanceCreatureInit,
  type SeanceSession,
  type SeanceStatus,
  type TranscriptEntry,
} from './types'
import { mentionsName } from './text'
import { moderateUserText, moderationMessage } from './moderation'

export const DEFAULT_CONFIG: SeanceConfig = {
  mode: 'free',
  orderMode: 'dynamic',
  maxTurnsPerRound: 8,
  maxTotalTurns: 60,
  maxLineChars: 240,
  maxSpeaksPerMinute: 24,
  interruptions: true,
  maxReactionsPerLine: 2,
}

export class SeanceError extends Error {
  constructor(
    readonly code: 'TOO_MANY_CREATURES' | 'DUPLICATE_CREATURE',
    message: string,
  ) {
    super(message)
    this.name = 'SeanceError'
  }
}

/* ───────────────────────── creation ───────────────────────── */

export function seatCreature(init: SeanceCreatureInit): SeanceCreature {
  return { ...init, muted: init.muted ?? false }
}

/**
 * Build a seat from the app's saved records. `brand` (optional) is the creature's BrandProfile: it is passed to
 * every Spirit request and to the guardrails for that creature's lines.
 */
export function toSeanceCreature(creature: Creature, product: Product, brand?: BrandProfile): SeanceCreatureInit {
  const ident = product.identity
  return {
    id: creature.id,
    name: creature.name,
    personality: creature.personalityCardId,
    sliders: creature.sliders,
    language: creature.voiceConfig.language as Language,
    ...(creature.catchphrase ? { catchphrase: creature.catchphrase } : {}),
    identity: {
      category: ident.category,
      ...(ident.productName ? { productName: ident.productName } : {}),
      ...(ident.brandGuess ? { brandGuess: ident.brandGuess } : {}),
      likelyUse: ident.likelyUse,
      // user-confirmed facts on the Product take precedence over the identity's own list
      productFacts: product.facts.length ? product.facts : ident.productFacts,
    },
    ...(brand ? { brand } : {}),
  }
}

export interface SeanceInit {
  creatures: readonly SeanceCreatureInit[]
  topic?: string
  /** Any string/number. Default derives from creature ids + topic (same inputs => same session); pass a fresh value for variety. */
  seed?: string | number
  id?: string
  config?: Partial<SeanceConfig>
  /** ms timestamp for `createdAt` (default 0 — pure) */
  now?: number
}

/**
 * Create a session. Throws SeanceError for > 4 creatures or duplicate ids (a programmer error: the UI disables "add" at 4).
 * 0..3 creatures are allowed so the Séance screen can show its empty state; `decideNextTurn` needs two unmuted ones.
 */
export function createSeance(init: SeanceInit): SeanceSession {
  if (init.creatures.length > MAX_SEANCE_CREATURES) {
    throw new SeanceError('TOO_MANY_CREATURES', `A séance seats at most ${MAX_SEANCE_CREATURES} creatures.`)
  }
  const ids = new Set(init.creatures.map((c) => c.id))
  if (ids.size !== init.creatures.length) throw new SeanceError('DUPLICATE_CREATURE', 'Creature ids must be unique.')

  const creatures = init.creatures.map(seatCreature)
  const config: SeanceConfig = { ...DEFAULT_CONFIG, ...stripUndefined(init.config ?? {}) }
  const topicVerdict = init.topic ? moderateUserText(init.topic, { maxChars: MAX_TOPIC_CHARS, knownNames: namesOf(creatures) }) : undefined
  const topic = topicVerdict?.ok ? topicVerdict.text : ''
  const seed = String(init.seed ?? seedFrom('seance', topic, ...creatures.map((c) => c.id)))
  const id = init.id ?? `seance-${seedFrom('id', seed).toString(36)}`
  return {
    id,
    seed,
    topic,
    creatures,
    transcript: [],
    status: 'idle',
    round: 0,
    turnsInRound: 0,
    epoch: 0,
    config,
    moderation: { blockedLines: 0, rewrittenLines: 0, rejectedInputs: topicVerdict && !topicVerdict.ok ? 1 : 0, lastReasons: topicVerdict && !topicVerdict.ok ? topicVerdict.reasons : [] },
    speakTimes: [],
    consecutiveErrors: 0,
    createdAt: init.now ?? 0,
  }
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>
}

/* ───────────────────────── queries ───────────────────────── */

export const namesOf = (creatures: readonly SeanceCreature[]): string[] =>
  creatures.flatMap((c) => [c.name, c.identity.productName ?? ''].filter((n) => n.length > 0))

export const getCreature = (s: SeanceSession, id: string | undefined): SeanceCreature | undefined =>
  id === undefined ? undefined : s.creatures.find((c) => c.id === id)

/** Unmuted creatures in speaking order. */
export const activeCreatures = (s: SeanceSession): SeanceCreature[] => s.creatures.filter((c) => !c.muted)

export const creatureEntries = (s: SeanceSession): TranscriptEntry[] => s.transcript.filter((e) => e.speaker !== USER_SPEAKER)

export const canAddCreature = (s: SeanceSession): boolean => s.status !== 'ended' && s.creatures.length < MAX_SEANCE_CREATURES

/** Does the table have at least two unmuted creatures (i.e. can a conversation run)? */
export const canConverse = (s: SeanceSession): boolean => s.status !== 'ended' && activeCreatures(s).length >= 2

/** Current run of consecutive creature lines by one speaker (user lines do not break a streak). */
export function speakerStreak(s: SeanceSession): { id: string; length: number } | undefined {
  const lines = creatureEntries(s)
  const last = lines[lines.length - 1]
  if (!last) return undefined
  let n = 0
  for (let i = lines.length - 1; i >= 0 && lines[i]!.speaker === last.speaker; i--) n++
  return { id: last.speaker, length: n }
}

/* ───────────────────────── seating & moderator controls ───────────────────────── */

const bump = (s: SeanceSession, patch: Partial<SeanceSession>, epoch = false): SeanceSession => ({
  ...s,
  ...patch,
  epoch: epoch ? s.epoch + 1 : s.epoch,
})

const reject = (s: SeanceSession, reason: Extract<Reduction, { ok: false }>['reason'], extra: { reasons?: string[]; message?: string } = {}): Reduction<never> =>
  ({ ok: false, session: s, reason, ...extra })

export function addCreature(s: SeanceSession, init: SeanceCreatureInit): Reduction {
  if (s.status === 'ended') return reject(s, 'ended')
  if (s.creatures.length >= MAX_SEANCE_CREATURES) return reject(s, 'full')
  if (s.creatures.some((c) => c.id === init.id)) return reject(s, 'duplicate')
  return { ok: true, session: bump(s, { creatures: [...s.creatures, seatCreature(init)] }, true) }
}

export function removeCreature(s: SeanceSession, id: string): Reduction {
  if (s.status === 'ended') return reject(s, 'ended')
  if (!getCreature(s, id)) return reject(s, 'unknown-creature')
  const patch: Partial<SeanceSession> = { creatures: s.creatures.filter((c) => c.id !== id) }
  if (s.cue === id) patch.cue = undefined
  if (s.pendingUser?.to === id) patch.pendingUser = { ...s.pendingUser, to: undefined }
  return { ok: true, session: bump(s, patch, true) }
}

export function setMuted(s: SeanceSession, id: string, muted: boolean): Reduction {
  if (s.status === 'ended') return reject(s, 'ended')
  const c = getCreature(s, id)
  if (!c) return reject(s, 'unknown-creature')
  if (c.muted === muted) return { ok: true, session: s }
  const patch: Partial<SeanceSession> = { creatures: s.creatures.map((x) => (x.id === id ? { ...x, muted } : x)) }
  if (muted && s.cue === id) patch.cue = undefined
  if (muted && s.pendingUser?.to === id) patch.pendingUser = { ...s.pendingUser, to: undefined }
  return { ok: true, session: bump(s, patch, true) }
}

/** "Change the speaking order": `ids` must be a permutation of the seated creature ids. */
export function reorder(s: SeanceSession, ids: readonly string[]): Reduction {
  if (s.status === 'ended') return reject(s, 'ended')
  const same = ids.length === s.creatures.length && new Set(ids).size === ids.length && ids.every((id) => getCreature(s, id))
  if (!same) return reject(s, 'invalid-order')
  const byId = new Map(s.creatures.map((c) => [c.id, c]))
  return { ok: true, session: bump(s, { creatures: ids.map((id) => byId.get(id)!) }) }
}

/** "You're up": this creature speaks next. Rejected for muted creatures and when it would break the 2-in-a-row rule. */
export function setCue(s: SeanceSession, id: string | undefined): Reduction {
  if (s.status === 'ended') return reject(s, 'ended')
  if (id === undefined) return { ok: true, session: s.cue === undefined ? s : bump(s, { cue: undefined }) }
  const c = getCreature(s, id)
  if (!c || c.muted) return reject(s, 'unknown-creature')
  const streak = speakerStreak(s)
  if (streak && streak.id === id && streak.length >= 2) return reject(s, 'streak')
  return { ok: true, session: bump(s, { cue: id }) }
}

export function setTopic(s: SeanceSession, raw: string): Reduction<{ topic: string }> {
  if (s.status === 'ended') return reject(s, 'ended')
  const v = moderateUserText(raw, { maxChars: MAX_TOPIC_CHARS, knownNames: namesOf(s.creatures) })
  if (!v.ok) {
    return reject(bumpRejected(s, v.reasons), 'moderated', { reasons: v.reasons, message: moderationMessage(v.reasons) })
  }
  return { ok: true, topic: v.text, session: bump(s, { topic: v.text }, true) }
}

export function setConfig(s: SeanceSession, patch: Partial<SeanceConfig>): SeanceSession {
  const next = { ...s.config, ...stripUndefined(patch) }
  return JSON.stringify(next) === JSON.stringify(s.config) ? s : bump(s, { config: next })
}

export function setStatus(s: SeanceSession, status: SeanceStatus): SeanceSession {
  return s.status === status ? s : { ...s, status }
}

const bumpRejected = (s: SeanceSession, reasons: readonly string[]): SeanceSession => ({
  ...s,
  moderation: { ...s.moderation, rejectedInputs: s.moderation.rejectedInputs + 1, lastReasons: [...reasons] },
})

/* ───────────────────────── human interjection ───────────────────────── */

/**
 * The moderator speaks. The text is moderated + sanitised; on success a `user` entry is appended, `pendingUser` is set
 * (the next creature line replies to it) and the epoch is bumped so any in-flight line is discarded.
 * `to` (a creature id) addresses one creature; otherwise a creature named in the text is addressed; otherwise the
 * turn manager picks the most responsive creature.
 */
export function interject(s: SeanceSession, raw: string, opts: { to?: string; now: number }): Reduction<{ entry: TranscriptEntry }> {
  if (s.status === 'ended') return reject(s, 'ended')
  const v = moderateUserText(raw, { maxChars: MAX_INTERJECTION_CHARS, knownNames: namesOf(s.creatures) })
  if (!v.ok) {
    return reject(bumpRejected(s, v.reasons), 'moderated', { reasons: v.reasons, message: moderationMessage(v.reasons) })
  }
  const explicit = getCreature(s, opts.to)
  const named = explicit ?? s.creatures.find((c) => !c.muted && mentionsName(v.text, c.name))
  const to = named && !named.muted ? named.id : undefined
  const index = s.transcript.length
  const entry: TranscriptEntry = {
    id: `${s.id}:${index}`,
    index,
    speaker: USER_SPEAKER,
    speakerName: 'You',
    text: v.text,
    emotion: 'idle',
    ...(to ? { targetId: to } : {}),
    reactions: [],
    source: 'user',
    at: opts.now,
  }
  const pendingUser: PendingUser = { entryId: entry.id, ...(to ? { to } : {}), announced: false }
  return { ok: true, entry, session: bump(s, { transcript: [...s.transcript, entry], pendingUser }, true) }
}

/* ───────────────────────── runner-facing reducers ───────────────────────── */

/** Append a creature line. Clears the pending user reply / cue it fulfils; resets the error streak when the line is not a fallback. */
export function commitLine(s: SeanceSession, entry: TranscriptEntry): SeanceSession {
  const fulfils = s.pendingUser && entry.replyTo === s.pendingUser.entryId
  const patch: Partial<SeanceSession> = {
    transcript: [...s.transcript, entry],
    turnsInRound: s.turnsInRound + 1,
    consecutiveErrors: entry.source === 'fallback' ? s.consecutiveErrors + 1 : 0,
  }
  if (fulfils) patch.pendingUser = undefined
  if (s.cue === entry.speaker) patch.cue = undefined
  if (entry.moderation) {
    patch.moderation = {
      ...s.moderation,
      blockedLines: s.moderation.blockedLines + (entry.moderation.action === 'replaced' ? 1 : 0),
      rewrittenLines: s.moderation.rewrittenLines + (entry.moderation.action === 'rewritten' ? 1 : 0),
      lastReasons: entry.moderation.reasons,
    }
  }
  return bump(s, patch)
}

const patchEntry = (s: SeanceSession, id: string, fn: (e: TranscriptEntry) => TranscriptEntry): SeanceSession => {
  const i = s.transcript.findIndex((e) => e.id === id)
  if (i < 0) return s
  const transcript = s.transcript.slice()
  transcript[i] = fn(transcript[i]!)
  return bump(s, { transcript })
}

export const markCut = (s: SeanceSession, entryId: string, cutAt: number, by: string): SeanceSession =>
  patchEntry(s, entryId, (e) => ({ ...e, cutAt, interruptedBy: by }))

export const addReaction = (s: SeanceSession, reaction: Reaction): SeanceSession =>
  patchEntry(s, reaction.entryId, (e) => ({ ...e, reactions: [...e.reactions, reaction] }))

export const markAnnounced = (s: SeanceSession): SeanceSession =>
  s.pendingUser && !s.pendingUser.announced ? bump(s, { pendingUser: { ...s.pendingUser, announced: true } }) : s

/** Start a round. Fails when the session is ended or another run is active. */
export function beginRound(s: SeanceSession): Reduction {
  if (s.status === 'ended') return reject(s, 'ended')
  if (s.status === 'running' || s.status === 'paused') return reject(s, 'cannot-start')
  return { ok: true, session: bump(s, { status: 'running', round: s.round + 1, turnsInRound: 0, consecutiveErrors: 0 }) }
}

/** Leave `running`/`paused` (never resurrects an ended session). */
export const finishRound = (s: SeanceSession): SeanceSession => (s.status === 'running' || s.status === 'paused' ? bump(s, { status: 'idle' }) : s)

const WINDOW_MS = 60_000
/** Record a Spirit call for rate limiting. `allowed` is false when the sliding window is already full (nothing recorded). */
export function recordSpeak(s: SeanceSession, now: number): { allowed: boolean; session: SeanceSession } {
  const recent = s.speakTimes.filter((t) => now - t < WINDOW_MS)
  if (recent.length >= s.config.maxSpeaksPerMinute) return { allowed: false, session: recent.length === s.speakTimes.length ? s : { ...s, speakTimes: recent } }
  return { allowed: true, session: { ...s, speakTimes: [...recent, now] } }
}

/** Would another Spirit call be allowed right now? (no state change) */
export const speakAllowed = (s: SeanceSession, now: number): boolean =>
  s.speakTimes.filter((t) => now - t < WINDOW_MS).length < s.config.maxSpeaksPerMinute
