import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { SpeakRequest } from '@shared/schemas'
import { buildSpeakRequest, chooseIntent, chooseUserIntent, intentWeights } from './intents'
import { pickReactions, REACTION_EMOTION } from './reactions'
import { commitLine, createSeance, interject } from './session'
import { decideNextTurn } from './turns'
import { ALL_PERSONALITIES, entryFor, makeCreature, makeSession, simulate } from './testkit'
import { INTENTS, REACTION_KINDS } from './types'
import { makeRng } from '@shared/offline/rng'

const pair = (a: (typeof ALL_PERSONALITIES)[number], b: (typeof ALL_PERSONALITIES)[number], config = {}) =>
  createSeance({ creatures: [makeCreature('a', a, { sass: 50, drama: 50, energy: 50 }), makeCreature('b', b)], config })

const top = (w: Record<string, number>) => Object.entries(w).sort((x, y) => y[1] - x[1])[0]![0]

describe('intents', () => {
  it('personality pairings drive the intent', () => {
    const s1 = pair('savage-critic', 'dramatic-diva')
    expect(top(intentWeights({ session: s1, speaker: s1.creatures[0]!, target: s1.creatures[1]! }))).toBe('roast')
    const s2 = pair('bollywood-hero', 'dramatic-diva')
    expect(top(intentWeights({ session: s2, speaker: s2.creatures[0]!, target: s2.creatures[1]! }))).toBe('flirt')
    const s3 = pair('grumpy-pirate', 'royal-snob')
    expect(top(intentWeights({ session: s3, speaker: s3.creatures[0]!, target: s3.creatures[1]! }))).toBe('argue')
    const s4 = pair('nervous-intern', 'savage-critic')
    expect(top(intentWeights({ session: s4, speaker: s4.creatures[0]!, target: s4.creatures[1]! }))).toBe('agree')
    const s5 = pair('sleepy-grandpa', 'hype-monster')
    expect(top(intentWeights({ session: s5, speaker: s5.creatures[0]!, target: s5.creatures[1]! }))).toBe('derail')
  })

  it('sass sliders and roast mode shift the mix; being roasted invites a roast back', () => {
    const calm = createSeance({ creatures: [makeCreature('a', 'gym-bro', { sass: 0 }), makeCreature('b', 'shy-ghost')] })
    const spicy = createSeance({ creatures: [makeCreature('a', 'gym-bro', { sass: 100 }), makeCreature('b', 'shy-ghost')] })
    const w = (s: typeof calm) => intentWeights({ session: s, speaker: s.creatures[0]!, target: s.creatures[1]! })
    expect(w(spicy).roast).toBeGreaterThan(w(calm).roast * 2)
    const roastTable = createSeance({ creatures: calm.creatures, config: { mode: 'roast' } })
    expect(top(w(roastTable))).toBe('roast')
    const incoming = intentWeights({ session: calm, speaker: calm.creatures[0]!, target: calm.creatures[1]!, incoming: 'roast' })
    expect(incoming.roast).toBeGreaterThan(w(calm).roast)
  })

  it('always picks a valid intent; the user is never flirted with, and roasted only on request', () => {
    fc.assert(
      fc.property(fc.constantFrom(...ALL_PERSONALITIES), fc.constantFrom(...ALL_PERSONALITIES), fc.string({ maxLength: 6 }), (a, b, seed) => {
        const s = createSeance({ creatures: [makeCreature('a', a), makeCreature('b', b)], seed })
        const rng = makeRng('t', seed)
        expect(INTENTS).toContain(chooseIntent({ session: s, speaker: s.creatures[0]!, target: s.creatures[1]! }, rng))
        for (let i = 0; i < 20; i++) {
          const ui = chooseUserIntent(s.creatures[0]!, 'tell me a story', rng)
          expect(['answer', 'agree', 'argue', 'derail']).toContain(ui)
        }
        expect(chooseUserIntent(s.creatures[0]!, 'please roast me', rng)).toBe('roast')
      }),
      { numRuns: 100 },
    )
  })
})

describe('buildSpeakRequest', () => {
  it('encodes the intent, quotes the line being answered, and always satisfies the SpeakRequest schema', () => {
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 4 }), fc.string({ maxLength: 5 }), fc.integer({ min: 1, max: 14 }), (n, seed, warm) => {
        const s0 = makeSession(n, { seed, topic: 'which of us would survive a haunted warehouse overnight' })
        const s = interject(simulate(s0, warm).session, 'hmm "what" about <b>this</b> {{x}}?', { now: 1, to: 'a' }).session
        for (const base of [simulate(s0, warm).session, s]) {
          const d = decideNextTurn(base)!
          const req = buildSpeakRequest(base, d)
          expect(SpeakRequest.safeParse(req).success).toBe(true)
          expect(req.message.length).toBeLessThanOrEqual(500)
          expect(req.history.length).toBeLessThanOrEqual(12)
          expect(req.message).not.toMatch(/[<>{}]/)
          expect(req.creature.name).toBe(base.creatures.find((c) => c.id === d.speakerId)!.name)
        }
      }),
      { numRuns: 80 },
    )
  })

  it('wording follows the intent and keeps the quote', () => {
    let s = makeSession(2, { seed: 'wording' })
    s = commitLine(s, entryFor(s, decideNextTurn(s)!))
    const base = { ...decideNextTurn(s)!, kind: 'creature' as const, speakerId: 'b', targetId: 'a', replyTo: s.transcript[0]!.id }
    for (const [intent, phrase] of [['roast', /Roast them/], ['flirt', /Flirt with them/], ['argue', /Disagree/], ['agree', /Agree with them/], ['derail', /derail/]] as const) {
      const req = buildSpeakRequest(s, { ...base, intent })
      expect(req.message).toMatch(phrase)
      expect(req.message).toContain(`${s.creatures[0]!.name}, a Thing a said: "`)
    }
    // history is from the speaker's point of view: the quoted line is not repeated there
    expect(buildSpeakRequest(s, base).history).toEqual([])
  })

  it('uses each creature own language unless overridden', () => {
    const s = createSeance({ creatures: [makeCreature('a', 'gym-bro', {}, { language: 'hinglish' }), makeCreature('b', 'shy-ghost')], config: { languageOverride: 'hi' } })
    expect(buildSpeakRequest(s, decideNextTurn(s)!).creature.language).toBe('hi')
    const t = createSeance({ creatures: s.creatures })
    expect(buildSpeakRequest(t, decideNextTurn(t)!).creature.language).toBe('hinglish')
  })

  it('shrinks to fit when names and topic are huge', () => {
    const long = 'x'.repeat(60)
    const creatures = Array.from({ length: 4 }, (_, i) => makeCreature(String.fromCharCode(97 + i), 'gym-bro', {}, { name: `${long}${i}` }))
    let s = createSeance({ creatures, topic: 'y'.repeat(140) })
    s = commitLine(s, { ...entryFor(s, decideNextTurn(s)!), text: 'z'.repeat(240) })
    const req = buildSpeakRequest(s, decideNextTurn(s)!)
    expect(req.message.length).toBeLessThanOrEqual(500)
  })
})

describe('reactions', () => {
  it('are valid, capped, from other creatures, include the addressee, and are deterministic', () => {
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 4 }), fc.string({ maxLength: 5 }), fc.integer({ min: 1, max: 3 }), (n, seed, cap) => {
        const s0 = makeSession(n, { seed, config: { maxReactionsPerLine: cap } })
        let s = simulate(s0, 6).session
        const entry = creatureEntriesLast(s)
        const r1 = pickReactions(s, entry, 99)
        const r2 = pickReactions(s, entry, 99)
        expect(r2).toEqual(r1)
        expect(r1.length).toBeLessThanOrEqual(cap)
        for (const r of r1) {
          expect(r.creatureId).not.toBe(entry.speaker)
          expect(REACTION_KINDS).toContain(r.kind)
          expect(r.emotion).toBe(REACTION_EMOTION[r.kind])
          expect(r.label).toMatch(/^[a-z ]+$/)
        }
        if (entry.targetId && s.creatures.some((c) => c.id === entry.targetId)) expect(r1[0]?.creatureId).toBe(entry.targetId)
        s = { ...s, config: { ...s.config, maxReactionsPerLine: 0 } }
        expect(pickReactions(s, entry, 1)).toEqual([])
      }),
      { numRuns: 80 },
    )
  })

  it('a roasted diva gasps or glares more than she nods', () => {
    const counts: Record<string, number> = {}
    for (let i = 0; i < 200; i++) {
      const s = createSeance({ creatures: [makeCreature('a', 'savage-critic'), makeCreature('b', 'dramatic-diva')], seed: `r${i}` })
      const entry = { ...entryFor(s, { kind: 'creature', speakerId: 'a', intent: 'roast', targetId: 'b', interrupt: false, reason: 'weighted' }), index: i }
      const r = pickReactions(s, entry, 0)[0]!
      counts[r.kind] = (counts[r.kind] ?? 0) + 1
    }
    expect((counts.gasp ?? 0) + (counts.glare ?? 0)).toBeGreaterThan((counts.nod ?? 0) + (counts.cheer ?? 0))
  })
})

function creatureEntriesLast(s: ReturnType<typeof makeSession>) {
  const e = [...s.transcript].reverse().find((x) => x.speaker !== 'user')!
  return e
}
