/**
 * Séance engine types (docs/06 §9.2, CLAUDE.md §4.1 / §11.2).
 *
 * The engine is pure TypeScript: no DOM, no React, no network. The only outside world it touches is injected
 * through `SeanceDeps` (speak / check / now), so every behaviour is unit-testable and reproducible from a seed.
 */
import type { BrandProfile, Emotion, Language, PersonalityId, Sliders, SpeakRequest, SpeakResponse } from '@shared/schemas'
import type { GuardrailContext, GuardrailResult } from '@shared/guardrails'

/* ───────────────────────── limits ───────────────────────── */

/** docs/06 §9.2: "No more than four creatures participate." */
export const MAX_SEANCE_CREATURES = 4
/** A conversation needs two unmuted creatures. */
export const MIN_ACTIVE_SPEAKERS = 2
/** `TranscriptEntry.speaker` of the human moderator. */
export const USER_SPEAKER = 'user'
export const MAX_INTERJECTION_CHARS = 280
export const MAX_TOPIC_CHARS = 140

/* ───────────────────────── intents ───────────────────────── */

/** How a creature treats another creature (docs/06 §9.2: argue, flirt, roast, agree, disagree, react). */
export const INTENTS = ['argue', 'flirt', 'roast', 'agree', 'derail'] as const
export type Intent = (typeof INTENTS)[number]
/** `open` = the first line on the topic; `answer` = replying to the human moderator. */
export type TurnIntent = Intent | 'open' | 'answer'

/* ───────────────────────── creatures ───────────────────────── */

export type SeanceIdentity = SpeakRequest['identity']

export interface SeanceCreature {
  id: string
  name: string
  personality: PersonalityId
  sliders: Sliders
  language: Language
  catchphrase?: string
  /** category / productName / brandGuess / likelyUse / productFacts — the SpeakRequest identity slice */
  identity: SeanceIdentity
  brand?: BrandProfile
  /**
   * Moderator mute. A muted creature takes no speaking turns (no API cost) but stays seated, can still be
   * addressed in other creatures' lines and still emits non-verbal reactions. For an AUDIO-only mute, the UI
   * simply skips playback for that creature's lines.
   */
  muted: boolean
}
export type SeanceCreatureInit = Omit<SeanceCreature, 'muted'> & { muted?: boolean }

/* ───────────────────────── reactions ───────────────────────── */

export const REACTION_KINDS = ['gasp', 'laugh', 'eye-roll', 'cheer', 'cringe', 'sigh', 'smirk', 'shudder', 'glare', 'swoon', 'nod'] as const
export type ReactionKind = (typeof REACTION_KINDS)[number]

export interface Reaction {
  id: string
  /** transcript entry being reacted to */
  entryId: string
  creatureId: string
  creatureName: string
  kind: ReactionKind
  /** drives the creature's face / pose (EMOTIONS in shared/schemas) */
  emotion: Emotion
  /** emoji-free label for bubbles and screen readers, e.g. "gasps" (read as "<name> gasps") */
  label: string
  /** ms after the line appears at which the UI should play it */
  delayMs: number
  at: number
}

/* ───────────────────────── transcript ───────────────────────── */

/**
 * `live`/`cache`/`offline` = the Spirit Router mode that produced the line (offline = deterministic local spirit);
 * `fallback` = the Spirit call failed and a canned persona line was used; `refusal` = moderation replaced the line;
 * `user` = the human moderator.
 */
export type LineSource = 'user' | 'live' | 'cache' | 'offline' | 'fallback' | 'refusal'

export interface LineModeration {
  action: 'rewritten' | 'replaced'
  reasons: string[]
}

export interface TranscriptEntry {
  /** `${sessionId}:${index}` — deterministic */
  id: string
  index: number
  /** creature id, or USER_SPEAKER */
  speaker: string
  speakerName: string
  text: string
  emotion: Emotion
  /** the entry this line answers */
  replyTo?: string
  intent?: TurnIntent
  /** creature id addressed by this line, or USER_SPEAKER; undefined = the whole table */
  targetId?: string
  /** this line cut in on the entry with this id (a drama-driven interruption) */
  interrupts?: string
  /** set on the INTERRUPTED entry: char index at which its text is cut off (see visibleText) */
  cutAt?: number
  /** set on the INTERRUPTED entry: the creature that cut in. Advisory: it normally speaks next. */
  interruptedBy?: string
  reactions: Reaction[]
  source: LineSource
  moderation?: LineModeration
  language?: Language
  /** 0-based creature-turn number (creature lines only) */
  turn?: number
  /** deps.now() when the line was committed */
  at: number
}

/* ───────────────────────── session ───────────────────────── */

export type SeanceStatus = 'idle' | 'running' | 'paused' | 'ended'
export type SeanceMode = 'free' | 'roast'
export type OrderMode = 'dynamic' | 'round-robin'

export interface SeanceConfig {
  /** `roast` = roast battle table: roasts dominate, flirting and agreement are rare */
  mode: SeanceMode
  /** `round-robin` = strictly the seating order; `dynamic` = personality-weighted (seating order only opens + breaks ties) */
  orderMode: OrderMode
  /** creature turns per runSeance() call ("round"); the UI continues by running another round */
  maxTurnsPerRound: number
  /** hard cap on creature turns per session (cost guard) */
  maxTotalTurns: number
  maxLineChars: number
  /** rate limit on Spirit calls (sliding 60 s window) */
  maxSpeaksPerMinute: number
  interruptions: boolean
  maxReactionsPerLine: number
  /** force every creature to speak this language (otherwise each uses its own) */
  languageOverride?: Language
}

export interface ModerationState {
  /** lines replaced by an in-character refusal */
  blockedLines: number
  /** lines rewritten by the guardrail (unsupported sentence swapped for a hedge) */
  rewrittenLines: number
  /** human input (interjection / topic) that was rejected */
  rejectedInputs: number
  /** reason codes of the most recent moderation action */
  lastReasons: string[]
}

export interface PendingUser {
  entryId: string
  /** creature the moderator addressed (explicitly or by name) */
  to?: string
  /** a `user-line` event has been emitted for it */
  announced: boolean
}

export interface SeanceSession {
  id: string
  /** seeds every random decision; same seed + same inputs => same conversation */
  seed: string
  /** sanitised topic ('' = none) */
  topic: string
  /** seated creatures in speaking order */
  creatures: SeanceCreature[]
  transcript: TranscriptEntry[]
  status: SeanceStatus
  round: number
  turnsInRound: number
  /** bumped by anything that invalidates an in-flight line (interjection, mute/remove, topic) */
  epoch: number
  pendingUser?: PendingUser
  /** moderator "you're up": this creature speaks next */
  cue?: string
  config: SeanceConfig
  moderation: ModerationState
  /** timestamps of recent Spirit calls (rate limiting) */
  speakTimes: number[]
  consecutiveErrors: number
  createdAt: number
}

/* ───────────────────────── turn decisions ───────────────────────── */

export type DecisionReason = 'cue' | 'user-addressed' | 'opener' | 'starvation' | 'round-robin' | 'weighted'

/** Output of the turn manager (src/engine/seance/turns.ts): who speaks next, to whom, and how. Pure + seeded. */
export interface TurnDecision {
  /** `user` = replying to a moderator interjection; `opener` = the first line on the topic */
  kind: 'opener' | 'creature' | 'user'
  speakerId: string
  intent: TurnIntent
  /** creature id addressed, or USER_SPEAKER; undefined = the whole table */
  targetId?: string
  /** transcript entry id being answered */
  replyTo?: string
  /** this speaker cuts in on the previous creature line */
  interrupt: boolean
  /** char index in the previous line's text where the cut lands (only with `interrupt`) */
  cutAt?: number
  /** why this speaker was chosen (debug / tests) */
  reason: DecisionReason
}

/* ───────────────────────── actions ───────────────────────── */

export type Rejection =
  | 'full'
  | 'duplicate'
  | 'unknown-creature'
  | 'ended'
  | 'invalid-order'
  | 'streak'
  | 'moderated'
  | 'cannot-start'

export type Reduction<T extends object = object> =
  | ({ ok: true; session: SeanceSession } & T)
  | { ok: false; session: SeanceSession; reason: Rejection; reasons?: string[]; message?: string }

/* ───────────────────────── runner ───────────────────────── */

export type SpeakMode = 'live' | 'cache' | 'offline'
export interface SpeakResult {
  data: SpeakResponse
  mode: SpeakMode
  latencyMs: number
}

export interface SeanceDeps {
  /** `(req) => spirit.speak(req)` — see src/services/spirit.ts. `opts.signal` is advisory (the engine also races it). */
  speak: (req: SpeakRequest, opts?: { signal?: AbortSignal }) => Promise<SpeakResult>
  /** guardrails; defaults to shared/guardrails `checkText`. Called with mode 'reply'. */
  check?: (text: string, ctx: GuardrailContext) => GuardrailResult
  /** clock (ms). Defaults to Date.now. */
  now?: () => number
}

export interface RunOptions {
  signal?: AbortSignal
  /** override config.maxTurnsPerRound for this round */
  maxTurns?: number
  /** start generating the next line while the UI plays the current one (discarded if the moderator interjects) */
  prefetch?: boolean
  /** per-line Spirit timeout in ms; 0 disables. Default 15000 (> SPIRIT_TASK_BUDGET_MS.speak.total). */
  turnTimeoutMs?: number
}

export type RoundEndReason =
  | 'max-turns'
  | 'cancelled'
  | 'ended'
  | 'not-enough-speakers'
  | 'rate-limited'
  | 'errors'
  | 'transcript-full'
  | 'busy'

export type SeanceEvent =
  | { type: 'start'; sessionId: string; round: number; topic: string; creatureIds: string[] }
  | { type: 'user-line'; entry: TranscriptEntry }
  | { type: 'speaking-start'; turn: number; entryId: string; speakerId: string; intent: TurnIntent; targetId?: string; replyTo?: string; interrupts?: string }
  /** an in-flight line was thrown away (the moderator interjected or the table changed); the UI should drop that creature's thinking state */
  | { type: 'line-discarded'; entryId: string; speakerId: string; reason: 'table-changed' }
  | { type: 'moderation'; entryId: string; speakerId: string; action: LineModeration['action']; reasons: string[] }
  | { type: 'line'; entry: TranscriptEntry; source: LineSource; latencyMs: number }
  | { type: 'reaction'; entryId: string; reaction: Reaction }
  /** the pacing point: the engine does not start the next line until the consumer pulls past this event */
  | { type: 'turn-end'; turn: number; entry: TranscriptEntry }
  | { type: 'error'; code: string; message: string; speakerId?: string; turn?: number; recoverable: boolean }
  | { type: 'paused' }
  | { type: 'resumed' }
  | { type: 'round-end'; reason: RoundEndReason; turnsRun: number }

export type SeanceEventType = SeanceEvent['type']
