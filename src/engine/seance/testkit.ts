/** Test helpers for the Séance engine (not exported from index.ts; imported by *.test.ts only). */
import type { GuardrailResult } from '@shared/guardrails'
import type { Emotion, PersonalityId, Sliders, SpeakRequest } from '@shared/schemas'
import { PERSONALITY_IDS } from '@shared/schemas'
import { commitLine, createSeance, interject, type SeanceInit } from './session'
import { decideNextTurn } from './turns'
import type { SeanceCreatureInit, SeanceDeps, SeanceSession, SpeakResult, TranscriptEntry, TurnDecision } from './types'

export const ALL_PERSONALITIES: readonly PersonalityId[] = PERSONALITY_IDS

export function makeCreature(id: string, personality: PersonalityId, sliders?: Partial<Sliders>, extra: Partial<SeanceCreatureInit> = {}): SeanceCreatureInit {
  return {
    id,
    name: `Spook${id.toUpperCase()}`,
    personality,
    sliders: { drama: 60, sass: 60, energy: 60, spookiness: 40, ...sliders },
    language: 'en',
    identity: {
      category: 'snack packet',
      productName: `Thing ${id}`,
      likelyUse: 'being a snack',
      productFacts: [{ key: 'colour', value: 'red', source: 'user_provided', confidence: 1, verified: true }],
    },
    ...extra,
  }
}

export function makeSession(n: number, init: Partial<SeanceInit> = {}, personalities: readonly PersonalityId[] = ALL_PERSONALITIES): SeanceSession {
  const creatures = Array.from({ length: n }, (_, i) => makeCreature(String.fromCharCode(97 + i), personalities[i % personalities.length]!))
  return createSeance({ creatures, topic: 'who is the scariest product', seed: 'test-seed', ...init })
}

/** A creature line long enough (>= 70 chars) to be interruptible. Deterministic in (name, n). */
export const lineText = (name: string, n: number): string =>
  `${name} has strong opinions about moment ${n} and will now share them at considerable length.`

export const passCheck = (text: string): GuardrailResult => ({ ok: true, blocked: false, reasons: [], safeText: text })

export interface MockSpeak {
  speak: SeanceDeps['speak']
  calls: SpeakRequest[]
}

/** Deterministic speak mock: text depends only on the speaker's name and how many calls this creature has answered. */
export function mockSpeak(opts: { emotion?: Emotion; mode?: SpeakResult['mode']; text?: (req: SpeakRequest, n: number) => string; delayMs?: number } = {}): MockSpeak {
  const calls: SpeakRequest[] = []
  const perCreature = new Map<string, number>()
  const speak: SeanceDeps['speak'] = async (req) => {
    calls.push(req)
    const n = (perCreature.get(req.creature.name) ?? 0) + 1
    perCreature.set(req.creature.name, n)
    if (opts.delayMs) await new Promise((r) => setTimeout(r, opts.delayMs))
    return {
      data: { text: opts.text ? opts.text(req, n) : lineText(req.creature.name, n), emotion: opts.emotion ?? 'happy', language: req.creature.language },
      mode: opts.mode ?? 'offline',
      latencyMs: 1,
    }
  }
  return { speak, calls }
}

/** Fake monotonic clock. */
export const fakeClock = (start = 1_000_000, step = 10) => {
  let t = start
  return () => (t += step)
}

/** Synthetic creature line for a decision (pure-simulation tests: no runner). */
export function entryFor(s: SeanceSession, d: TurnDecision): TranscriptEntry {
  const c = s.creatures.find((x) => x.id === d.speakerId)!
  const index = s.transcript.length
  return {
    id: `${s.id}:${index}`,
    index,
    speaker: c.id,
    speakerName: c.name,
    text: lineText(c.name, index),
    emotion: 'happy',
    intent: d.intent,
    ...(d.targetId ? { targetId: d.targetId } : {}),
    ...(d.replyTo ? { replyTo: d.replyTo } : {}),
    ...(d.interrupt && d.replyTo ? { interrupts: d.replyTo } : {}),
    reactions: [],
    source: 'offline',
    language: 'en',
    turn: index,
    at: index,
  }
}

export interface Simulated {
  session: SeanceSession
  decisions: TurnDecision[]
  /** speaker ids of creature lines, in order */
  speakers: string[]
}

/** Run the turn manager for `turns` creature turns. `interjections[i] = {text, to?}` fires BEFORE creature turn i. */
export function simulate(s0: SeanceSession, turns: number, interjections: Record<number, { text: string; to?: string }> = {}): Simulated {
  let s = s0
  const decisions: TurnDecision[] = []
  for (let i = 0; i < turns; i++) {
    const ij = interjections[i]
    if (ij) {
      const r = interject(s, ij.text, { ...(ij.to ? { to: ij.to } : {}), now: i })
      s = r.session
    }
    const d = decideNextTurn(s)
    if (!d) break
    decisions.push(d)
    s = commitLine(s, entryFor(s, d))
  }
  return { session: s, decisions, speakers: decisions.map((d) => d.speakerId) }
}
