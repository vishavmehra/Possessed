/**
 * runSeance: the conversation loop, as an async generator of SeanceEvents.
 *
 *   for await (const ev of runSeance(ctrl, { speak }, { signal })) { ... }
 *
 * Event order per turn:
 *   [user-line]  speaking-start  [line-discarded | (error) (moderation) line  reaction*  turn-end]
 * Pacing: the generator is pull-based. The engine never starts the next line until the consumer pulls past `turn-end`, so a UI
 * that awaits speech playback inside its loop (ideally on `turn-end`) gets perfect turn-taking for free. `opts.prefetch` lets
 * the NEXT line generate while the current one plays (discarded if the moderator interjects).
 * Cancellation: `opts.signal`, `ctrl.end()` or breaking out of the loop stop the run promptly — an in-flight Spirit call is
 * raced against the abort, never awaited to completion.
 * Offline: the Spirit client already degrades to its offline spirit (surfaced as `source: 'offline'`). If the call still
 * throws, a canned persona line is used (`source: 'fallback'`) and an `error` event is emitted; three in a row end the round.
 */
import { checkText } from '@shared/guardrails'
import { getPersonality, pickSampleLine } from '@shared/personalities'
import { seedFrom } from '@shared/offline/rng'
import { SpeakResponse as SpeakResponseSchema, type Emotion, type Language } from '@shared/schemas'
import type { GuardrailContext, GuardrailResult } from '@shared/guardrails'
import type {
  LineModeration,
  LineSource,
  RoundEndReason,
  RunOptions,
  SeanceCreature,
  SeanceDeps,
  SeanceEvent,
  SeanceSession,
  SpeakResult,
  TranscriptEntry,
  TurnDecision,
} from './types'
import { SeanceController } from './controller'
import { creatureEntries, getCreature } from './session'
import { decideNextTurn } from './turns'
import { INTENT_EMOTION, buildSpeakRequest } from './intents'
import { pickReactions } from './reactions'
import { playfulCheck, refusalLine } from './moderation'
import { cleanLine } from './text'

const DEFAULT_TURN_TIMEOUT_MS = 15_000
const MAX_CONSECUTIVE_ERRORS = 3

class AbortedError extends Error {
  constructor() {
    super('aborted')
    this.name = 'AbortedError'
  }
}
class TimeoutError extends Error {
  constructor() {
    super('The spirit took too long to answer.')
    this.name = 'TimeoutError'
  }
}

/** Resolve with `p`, or reject early on abort / timeout. */
function raceAbort<T>(p: Promise<T>, signal: AbortSignal, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal.aborted) {
      reject(new AbortedError())
      return
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    const cleanup = () => {
      if (timer !== undefined) clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
    }
    const onAbort = () => {
      cleanup()
      reject(new AbortedError())
    }
    signal.addEventListener('abort', onAbort, { once: true })
    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        cleanup()
        reject(new TimeoutError())
      }, timeoutMs)
    }
    p.then(
      (v) => {
        cleanup()
        resolve(v)
      },
      (e: unknown) => {
        cleanup()
        reject(e)
      },
    )
  })
}

/** Resolves on the next controller change or on abort. */
function waitForChange(ctrl: SeanceController, signal: AbortSignal): Promise<void> {
  return new Promise<void>((resolve) => {
    if (signal.aborted) {
      resolve()
      return
    }
    const done = () => {
      unsub()
      signal.removeEventListener('abort', done)
      resolve()
    }
    const unsub = ctrl.subscribe(done)
    signal.addEventListener('abort', done, { once: true })
  })
}

const describeError = (e: unknown): { code: string; message: string } => {
  if (e instanceof TimeoutError) return { code: 'TIMEOUT', message: e.message }
  const code = typeof (e as { code?: unknown } | null)?.code === 'string' ? (e as { code: string }).code : 'SPIRIT_ERROR'
  const message = e instanceof Error && e.message ? e.message.slice(0, 200) : 'The spirit could not answer.'
  return { code, message }
}

interface Moderated {
  text: string
  emotion: Emotion
  source: LineSource
  moderation?: LineModeration
}

/** Playful filter, then brand-safety guardrails. Blocked lines become an in-character refusal; a throwing check fails closed. */
function moderateLine(
  check: (text: string, ctx: GuardrailContext) => GuardrailResult,
  speaker: SeanceCreature,
  language: Language,
  text: string,
  emotion: Emotion,
  source: LineSource,
): Moderated {
  const refusal = (reasons: string[]): Moderated => ({
    text: refusalLine(speaker.personality, language),
    emotion: 'recoil',
    source: 'refusal',
    moderation: { action: 'replaced', reasons },
  })
  const playful = playfulCheck(text)
  if (!playful.ok) return refusal(playful.reasons)
  try {
    const res = check(text, {
      facts: speaker.identity.productFacts,
      language,
      mode: 'reply',
      ...(speaker.brand ? { brand: speaker.brand } : {}),
    })
    if (res.ok) return { text, emotion, source }
    if (res.blocked || res.safeText.trim().length === 0) return refusal(res.reasons)
    return { text: res.safeText, emotion, source, moderation: { action: 'rewritten', reasons: res.reasons } }
  } catch {
    return refusal(['check_failed']) // fail closed
  }
}

interface Produced {
  text: string
  emotion: Emotion
  source: LineSource
  latencyMs: number
  language: Language
  moderation?: LineModeration
  error?: { code: string; message: string }
}

interface Prefetch {
  decision: TurnDecision
  epoch: number
  len: number
  promise: Promise<Produced | null>
  abort: () => void
}

const sameDecision = (a: TurnDecision, b: TurnDecision): boolean =>
  a.kind === b.kind && a.speakerId === b.speakerId && a.intent === b.intent && a.targetId === b.targetId && a.replyTo === b.replyTo && a.interrupt === b.interrupt

export async function* runSeance(
  source: SeanceController | SeanceSession,
  deps: SeanceDeps,
  opts: RunOptions = {},
): AsyncGenerator<SeanceEvent, SeanceSession, undefined> {
  const now = deps.now ?? Date.now
  const check = deps.check ?? checkText
  const ctrl = source instanceof SeanceController ? source : new SeanceController(source, { now })
  const timeoutMs = opts.turnTimeoutMs ?? DEFAULT_TURN_TIMEOUT_MS

  const run = new AbortController()
  const abortRun = () => run.abort()
  opts.signal?.addEventListener('abort', abortRun, { once: true })
  if (opts.signal?.aborted) run.abort()
  const unsubEnd = ctrl.subscribe(() => {
    if (ctrl.getSnapshot().status === 'ended') run.abort()
  })

  /* ── one Spirit round-trip + moderation; never rejects; null = aborted ── */
  async function produceLine(s: SeanceSession, d: TurnDecision, ac: AbortController): Promise<Produced | null> {
    const speaker = getCreature(s, d.speakerId)
    if (!speaker) return null
    const language = s.config.languageOverride ?? speaker.language
    const product = speaker.identity.productName ?? speaker.identity.category
    const t0 = now()

    let line: { text: string; emotion: Emotion; source: LineSource; latencyMs: number } | undefined
    let error: { code: string; message: string } | undefined
    try {
      const req = buildSpeakRequest(s, d)
      const res = await raceAbort(
        new Promise<SpeakResult>((resolve) => resolve(deps.speak(req, { signal: ac.signal }))),
        ac.signal,
        timeoutMs,
      )
      const parsed = SpeakResponseSchema.safeParse(res?.data)
      const text = parsed.success ? cleanLine(parsed.data.text, speaker.name, s.config.maxLineChars) : ''
      if (parsed.success && text) {
        line = { text, emotion: parsed.data.emotion, source: res.mode, latencyMs: Number.isFinite(res.latencyMs) ? res.latencyMs : now() - t0 }
      } else {
        error = { code: 'INVALID_RESPONSE', message: 'The spirit sent back something unreadable.' }
      }
    } catch (e) {
      if (e instanceof AbortedError || ac.signal.aborted) return null
      error = describeError(e)
      if (e instanceof TimeoutError) ac.abort() // cancel the dangling request
    }

    if (!line) {
      const verified = speaker.identity.productFacts.filter((f) => f.verified)
      const seed = seedFrom('fallback', s.seed, s.transcript.length)
      const fact = verified.length ? verified[seed % verified.length] : undefined
      const text = pickSampleLine(getPersonality(speaker.personality), language, { name: speaker.name, product, ...(fact ? { fact: `${fact.key}: ${fact.value}` } : {}) }, seed)
      line = { text: cleanLine(text, speaker.name, s.config.maxLineChars), emotion: INTENT_EMOTION[d.intent], source: 'fallback', latencyMs: now() - t0 }
    }

    const moderated = moderateLine(check, speaker, language, line.text, line.emotion, line.source)
    return { ...moderated, latencyMs: line.latencyMs, language, ...(error ? { error } : {}) }
  }

  function startTurn(s: SeanceSession, d: TurnDecision): Prefetch {
    const ac = new AbortController()
    const link = () => ac.abort()
    run.signal.addEventListener('abort', link, { once: true })
    if (run.signal.aborted) ac.abort()
    const promise = produceLine(s, d, ac).finally(() => run.signal.removeEventListener('abort', link))
    return { decision: d, epoch: s.epoch, len: s.transcript.length, promise, abort: () => ac.abort() }
  }

  let turnsRun = 0
  let started = false
  let reason: RoundEndReason = 'max-turns'
  let prefetch: Prefetch | undefined

  try {
    const began = ctrl.beginRound()
    if (!began.ok) {
      yield { type: 'round-end', reason: began.reason === 'ended' ? 'ended' : 'busy', turnsRun: 0 }
      return ctrl.getSnapshot()
    }
    started = true
    const s0 = ctrl.getSnapshot()
    const cap = Math.max(1, Math.floor(opts.maxTurns ?? s0.config.maxTurnsPerRound))
    yield { type: 'start', sessionId: s0.id, round: s0.round, topic: s0.topic, creatureIds: s0.creatures.map((c) => c.id) }

    for (;;) {
      if (run.signal.aborted) {
        reason = ctrl.getSnapshot().status === 'ended' ? 'ended' : 'cancelled'
        break
      }

      if (ctrl.getSnapshot().status === 'paused') {
        yield { type: 'paused' }
        while (ctrl.getSnapshot().status === 'paused' && !run.signal.aborted) await waitForChange(ctrl, run.signal)
        if (run.signal.aborted) continue
        yield { type: 'resumed' }
      }

      let s = ctrl.getSnapshot()

      if (s.pendingUser && !s.pendingUser.announced) {
        const ue = s.transcript.find((e) => e.id === s.pendingUser!.entryId)
        ctrl.markAnnounced()
        if (ue) yield { type: 'user-line', entry: ue }
        continue // re-run the abort / pause checks: the world may have changed while the consumer handled the event
      }

      if (s.turnsInRound >= cap) {
        reason = 'max-turns'
        break
      }
      if (creatureEntries(s).length >= s.config.maxTotalTurns) {
        reason = 'transcript-full'
        break
      }
      const decision = decideNextTurn(s)
      if (!decision) {
        reason = 'not-enough-speakers'
        break
      }

      let pending: Prefetch | undefined
      if (prefetch) {
        if (prefetch.epoch === s.epoch && prefetch.len === s.transcript.length && sameDecision(prefetch.decision, decision)) pending = prefetch
        else prefetch.abort()
        prefetch = undefined
      }
      if (!pending) {
        if (!ctrl.noteSpeak(now())) {
          reason = 'rate-limited'
          yield { type: 'error', code: 'RATE_LIMITED', message: 'The creatures need a breather. Try again in a moment.', recoverable: true }
          break
        }
        s = ctrl.getSnapshot()
        pending = startTurn(s, decision)
      }

      const turn = creatureEntries(s).length
      const entryId = `${s.id}:${s.transcript.length}`
      yield {
        type: 'speaking-start',
        turn,
        entryId,
        speakerId: decision.speakerId,
        intent: decision.intent,
        ...(decision.targetId ? { targetId: decision.targetId } : {}),
        ...(decision.replyTo ? { replyTo: decision.replyTo } : {}),
        ...(decision.interrupt && decision.replyTo ? { interrupts: decision.replyTo } : {}),
      }

      const produced = await pending.promise
      if (produced === null || run.signal.aborted) continue // aborted: handled at the top

      // the table changed while the Spirit was thinking (moderator interjected / creature muted or removed): drop the line
      const cur = ctrl.getSnapshot()
      if (cur.epoch !== pending.epoch || cur.transcript.length !== pending.len) {
        yield { type: 'line-discarded', entryId, speakerId: decision.speakerId, reason: 'table-changed' }
        continue
      }
      const speaker = getCreature(cur, decision.speakerId)
      if (!speaker) continue

      const entry: TranscriptEntry = {
        id: entryId,
        index: cur.transcript.length,
        speaker: speaker.id,
        speakerName: speaker.name,
        text: produced.text,
        emotion: produced.emotion,
        ...(decision.replyTo ? { replyTo: decision.replyTo } : {}),
        intent: decision.intent,
        ...(decision.targetId ? { targetId: decision.targetId } : {}),
        ...(decision.interrupt && decision.replyTo ? { interrupts: decision.replyTo } : {}),
        reactions: [],
        source: produced.source,
        ...(produced.moderation ? { moderation: produced.moderation } : {}),
        language: produced.language,
        turn,
        at: now(),
      }
      ctrl.commitLine(entry)
      turnsRun++

      // plan the next turn now: if it is an interruption, the line just spoken is cut off where the interrupter lands
      const after = ctrl.getSnapshot()
      const plan = decideNextTurn(after)
      if (plan?.interrupt && plan.cutAt !== undefined && plan.replyTo === entry.id) ctrl.markCut(entry.id, plan.cutAt, plan.speakerId)

      if (
        opts.prefetch &&
        plan &&
        !run.signal.aborted &&
        after.status === 'running' &&
        after.turnsInRound < cap &&
        creatureEntries(after).length < after.config.maxTotalTurns &&
        after.consecutiveErrors === 0 &&
        ctrl.noteSpeak(now())
      ) {
        prefetch = startTurn(ctrl.getSnapshot(), plan)
      }

      if (produced.error) {
        yield { type: 'error', code: produced.error.code, message: produced.error.message, speakerId: speaker.id, turn, recoverable: true }
      }
      if (produced.moderation) {
        yield { type: 'moderation', entryId, speakerId: speaker.id, action: produced.moderation.action, reasons: produced.moderation.reasons }
      }
      const withCut = ctrl.getSnapshot().transcript.find((e) => e.id === entryId) ?? entry
      yield { type: 'line', entry: withCut, source: produced.source, latencyMs: produced.latencyMs }

      for (const r of pickReactions(ctrl.getSnapshot(), withCut, now())) {
        ctrl.addReaction(r)
        yield { type: 'reaction', entryId, reaction: r }
      }
      const final = ctrl.getSnapshot().transcript.find((e) => e.id === entryId) ?? withCut
      yield { type: 'turn-end', turn, entry: final }

      if (ctrl.getSnapshot().consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
        reason = 'errors'
        break
      }
    }

    prefetch?.abort()
    prefetch = undefined
    ctrl.finishRound()
    yield { type: 'round-end', reason, turnsRun }
    return ctrl.getSnapshot()
  } finally {
    prefetch?.abort()
    opts.signal?.removeEventListener('abort', abortRun)
    unsubEnd()
    if (started) ctrl.finishRound() // never touch a round another run owns
    run.abort()
  }
}

/**
 * Callback-style driver for non-`for await` consumers (event-emitter style). Awaits `onEvent` for every event, which gives the
 * same pacing guarantee: return a promise that resolves when speech playback ends and the next line waits for it.
 * Resolves with the final session snapshot.
 */
export async function driveSeance(
  source: SeanceController | SeanceSession,
  deps: SeanceDeps,
  onEvent: (event: SeanceEvent) => void | Promise<void>,
  opts: RunOptions = {},
): Promise<SeanceSession> {
  const gen = runSeance(source, deps, opts)
  for (;;) {
    const r = await gen.next()
    if (r.done) return r.value
    await onEvent(r.value)
  }
}
