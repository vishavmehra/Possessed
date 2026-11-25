import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { PERSONALITY_IDS } from '@shared/schemas'
import { addCreature, createSeance, interject, removeCreature, reorder, setCue, setMuted, SeanceError } from './session'
import { decideNextTurn, silenceOf } from './turns'
import { creatureEntries } from './session'
import { ALL_PERSONALITIES, makeCreature, makeSession, simulate } from './testkit'
import { USER_SPEAKER } from './types'

const sliderArb = fc.integer({ min: 0, max: 100 })
const creatureArb = (id: string) =>
  fc.record({ p: fc.constantFrom(...PERSONALITY_IDS), drama: sliderArb, sass: sliderArb, energy: sliderArb }).map((r) =>
    makeCreature(id, r.p, { drama: r.drama, sass: r.sass, energy: r.energy }),
  )
const sessionArb = fc
  .tuple(fc.integer({ min: 2, max: 4 }), fc.string({ minLength: 1, maxLength: 8 }), fc.constantFrom('dynamic' as const, 'round-robin' as const))
  .chain(([n, seed, orderMode]) =>
    fc.tuple(...Array.from({ length: n }, (_, i) => creatureArb(String.fromCharCode(97 + i)))).map((creatures) =>
      createSeance({ creatures, seed, topic: 'haunted shelves', config: { orderMode } }),
    ),
  )

const maxRun = (speakers: string[]): number => {
  let best = 0
  let run = 0
  speakers.forEach((id, i) => {
    run = i > 0 && speakers[i - 1] === id ? run + 1 : 1
    best = Math.max(best, run)
  })
  return best
}

describe('limits', () => {
  it('refuses a fifth creature (create + add)', () => {
    const five = Array.from({ length: 5 }, (_, i) => makeCreature(`c${i}`, 'gym-bro'))
    expect(() => createSeance({ creatures: five })).toThrow(SeanceError)
    const s = makeSession(4)
    const r = addCreature(s, makeCreature('zz', 'gym-bro'))
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toBe('full')
  })
  it('rejects duplicate ids and bad reorders', () => {
    expect(() => createSeance({ creatures: [makeCreature('a', 'gym-bro'), makeCreature('a', 'shy-ghost')] })).toThrow(SeanceError)
    const s = makeSession(3)
    expect(reorder(s, ['a', 'b']).ok).toBe(false)
    expect(reorder(s, ['c', 'a', 'b']).ok).toBe(true)
  })
  it('needs two unmuted creatures', () => {
    expect(decideNextTurn(makeSession(1))).toBeNull()
    const s = makeSession(2)
    expect(decideNextTurn(s)).not.toBeNull()
    expect(decideNextTurn(setMuted(s, 'a', true).session)).toBeNull()
  })
})

describe('fairness invariants (property)', () => {
  it('nobody speaks 3 times in a row, even with random moderator interjections', () => {
    fc.assert(
      fc.property(
        sessionArb,
        fc.array(fc.tuple(fc.integer({ min: 0, max: 39 }), fc.option(fc.constantFrom('a', 'b', 'c', 'd', 'zz'), { nil: undefined })), { maxLength: 12 }),
        (s, ij) => {
          const interjections: Record<number, { text: string; to?: string }> = {}
          for (const [at, to] of ij) interjections[at] = { text: 'what do you all think?', ...(to ? { to } : {}) }
          const sim = simulate(s, 40, interjections)
          expect(maxRun(sim.speakers)).toBeLessThanOrEqual(2)
        },
      ),
      { numRuns: 150 },
    )
  })

  it('every unmuted creature speaks within any window of 2N turns', () => {
    fc.assert(
      fc.property(sessionArb, (s) => {
        const n = s.creatures.length
        const sim = simulate(s, 48)
        expect(sim.speakers.length).toBe(48)
        for (let start = 0; start + 2 * n <= sim.speakers.length; start++) {
          const window = new Set(sim.speakers.slice(start, start + 2 * n))
          for (const c of s.creatures) expect(window.has(c.id)).toBe(true)
        }
      }),
      { numRuns: 150 },
    )
  })

  it('is deterministic for a seed, and the seed matters', () => {
    fc.assert(
      fc.property(sessionArb, (s) => {
        const a = simulate(s, 25)
        const b = simulate(s, 25)
        expect(b.decisions).toEqual(a.decisions)
      }),
      { numRuns: 60 },
    )
    const base = (seed: string) => simulate(makeSession(4, { seed }), 30).speakers.join('')
    const outcomes = new Set(['s1', 's2', 's3', 's4', 's5', 's6'].map(base))
    expect(outcomes.size).toBeGreaterThan(1)
  })

  it('muted / removed creatures never speak', () => {
    fc.assert(
      fc.property(sessionArb, fc.integer({ min: 0, max: 3 }), (s0, k) => {
        if (s0.creatures.length < 3) return
        const victim = s0.creatures[k % s0.creatures.length]!.id
        const muted = simulate(setMuted(s0, victim, true).session, 24)
        expect(muted.speakers).not.toContain(victim)
        const removed = simulate(removeCreature(s0, victim).session, 24)
        expect(removed.speakers).not.toContain(victim)
      }),
      { numRuns: 80 },
    )
  })

  it('unmuting a long-silent creature brings it in promptly', () => {
    let s = makeSession(3)
    s = setMuted(s, 'c', true).session
    s = simulate(s, 10).session
    s = setMuted(s, 'c', false).session
    const sim = simulate(s, 3)
    expect(sim.speakers).toContain('c')
  })
})

describe('turn decisions', () => {
  it('opens with the first seat and honours reorder', () => {
    const s = makeSession(3)
    expect(decideNextTurn(s)).toMatchObject({ kind: 'opener', speakerId: 'a', intent: 'open', reason: 'opener' })
    const r = reorder(s, ['c', 'a', 'b']).session
    expect(decideNextTurn(r)?.speakerId).toBe('c')
  })

  it('round-robin follows the seating order', () => {
    const s = makeSession(3, { config: { orderMode: 'round-robin' } })
    expect(simulate(s, 6).speakers.join('')).toBe('abcabc')
  })

  it('a moderator cue wins, unless it would be a third turn in a row', () => {
    const s0 = simulate(makeSession(3), 1).session
    const cued = setCue(s0, 'c')
    expect(cued.ok).toBe(true)
    expect(decideNextTurn(cued.session)).toMatchObject({ speakerId: 'c', reason: 'cue' })
    expect(setCue(s0, 'zz').ok).toBe(false)
    // 'a' has spoken the opener; force a second 'a' turn then a cue for 'a' must be refused
    const twice = simulate(setCue(s0, 'a').session, 1).session
    const r = setCue(twice, 'a')
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toBe('streak')
  })

  it('the next reply after a moderator interjection answers it, from the addressed creature', () => {
    fc.assert(
      fc.property(sessionArb, fc.integer({ min: 0, max: 8 }), fc.integer({ min: 0, max: 3 }), (s0, warm, pick) => {
        const s = simulate(s0, warm).session
        const to = s.creatures[pick % s.creatures.length]!.id
        const r = interject(s, 'hello table, who wants to go first?', { to, now: 5 })
        expect(r.ok).toBe(true)
        if (!r.ok) return
        const d = decideNextTurn(r.session)!
        expect(d.kind).toBe('user')
        expect(d.replyTo).toBe(r.entry.id)
        expect(d.targetId).toBe(USER_SPEAKER)
        const streak = maxRun(creatureEntries(s).map((e) => e.speaker).concat(to))
        // addressed creature answers unless that would be its third line in a row
        if (streak <= 2) expect(d.speakerId).toBe(to)
        else expect(d.speakerId).not.toBe(to)
      }),
      { numRuns: 120 },
    )
  })

  it('a creature named in the interjection is addressed', () => {
    const s = simulate(makeSession(3), 2).session
    const name = s.creatures[2]!.name
    const r = interject(s, `${name}, settle this for us`, { now: 1 })
    expect(r.ok && r.session.pendingUser?.to).toBe('c')
  })

  it('high-drama creatures interrupt sometimes; low-drama never do; cooldown holds', () => {
    const loud = Array.from({ length: 4 }, (_, i) => makeCreature(String.fromCharCode(97 + i), 'dramatic-diva', { drama: 100, energy: 100, sass: 80 }))
    const calm = Array.from({ length: 4 }, (_, i) => makeCreature(String.fromCharCode(97 + i), 'sleepy-grandpa', { drama: 20, energy: 20 }))
    let loudInterrupts = 0
    let calmInterrupts = 0
    for (let k = 0; k < 40; k++) {
      const a = simulate(createSeance({ creatures: loud, seed: `L${k}` }), 24)
      const b = simulate(createSeance({ creatures: calm, seed: `C${k}` }), 24)
      loudInterrupts += a.decisions.filter((d) => d.interrupt).length
      calmInterrupts += b.decisions.filter((d) => d.interrupt).length
      // cooldown: no two interruptions within 3 consecutive turns
      const idx = a.decisions.flatMap((d, i) => (d.interrupt ? [i] : []))
      for (let i = 1; i < idx.length; i++) expect(idx[i]! - idx[i - 1]!).toBeGreaterThanOrEqual(4)
    }
    expect(loudInterrupts).toBeGreaterThan(10)
    expect(calmInterrupts).toBe(0)
    expect(ALL_PERSONALITIES.length).toBe(12)
  })

  it('silenceOf counts turns since last speech', () => {
    const sim = simulate(makeSession(2, { config: { orderMode: 'round-robin' } }), 4)
    const lines = creatureEntries(sim.session)
    expect(silenceOf(lines, 'b')).toBe(0)
    expect(silenceOf(lines, 'a')).toBe(1)
    expect(silenceOf([], 'a')).toBe(0)
  })
})
