import fc from 'fast-check'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { POSSESSION_EVENTS } from '@/engine/possession/meter'
import {
  RITES,
  RITE_EVENT,
  initialJourney,
  isComplete,
  isFinished,
  nextHref,
  nextRite,
  parseJourneyState,
  reduceJourney,
  riteForEvent,
  riteHref,
  riteState,
  type JourneyAction,
  type JourneyState,
} from './journey'

const started = (creatureId?: string) => reduceJourney(initialJourney(), { type: 'start', creatureId })
const run = (s: JourneyState, actions: JourneyAction[]) => actions.reduce(reduceJourney, s)
const ev = (kind: string, creatureId?: string): JourneyAction => ({ type: 'event', kind, creatureId })

/** Every route the app registers that a rite link may point at (src/app/routes.tsx). */
const VALID_ROUTE = /^\/(summon|crypt|stitch(\?a=[^&/?#]+)?|unleash(\?creature=[^&/?#]+)?|possess\/[^/?#]+|haunt\/[^/?#]+)$/

const arbId = fc.oneof(fc.string({ maxLength: 40 }), fc.constantFrom('demo-sauce', 'a b/c?d', '  ', ''))
const arbAction: fc.Arbitrary<JourneyAction> = fc.oneof(
  fc.record({ type: fc.constant('event' as const), kind: fc.oneof(fc.constantFrom(...POSSESSION_EVENTS), fc.string()), creatureId: fc.option(arbId, { nil: undefined }) }),
  fc.constant({ type: 'skip' as const }),
  fc.record({ type: fc.constant('setCreature' as const), creatureId: fc.option(arbId, { nil: null }) }),
)

describe('journey step model (examples)', () => {
  it('starts off and ignores events until started', () => {
    const s = reduceJourney(initialJourney(), ev('summon'))
    expect(s.done).toEqual([])
    expect(nextHref(s)).toBeNull()
  })

  it('ticks each rite only from its matching event', () => {
    let s = started()
    s = run(s, [ev('poke'), ev('chat'), ev('voiceReply'), ev('seance'), ev('arena'), ev('scream'), ev('exorcise')])
    expect(s.done).toEqual([])
    s = run(s, [ev('summon', 'cr-1'), ev('personality'), ev('fusion'), ev('reelExport')])
    expect(s.done).toEqual(['summon', 'possess', 'stitch', 'unleash'])
    expect(isComplete(s)).toBe(false)
    expect(nextHref(s)).toBe('/haunt/cr-1')
    s = reduceJourney(s, ev('haunt'))
    expect(isComplete(s)).toBe(true)
    expect(nextHref(s)).toBeNull()
  })

  it('carries the creature from the rite event to the next link', () => {
    let s = started()
    expect(nextHref(s)).toBe('/summon')
    s = reduceJourney(s, ev('summon', 'new one'))
    expect(nextHref(s)).toBe('/possess/new%20one')
    s = reduceJourney(s, ev('personality'))
    expect(nextHref(s)).toBe('/stitch?a=new%20one')
    s = reduceJourney(s, ev('fusion'))
    expect(nextHref(s)).toBe('/unleash?creature=new%20one')
  })

  it('non-rite events never change the carried creature', () => {
    const s = reduceJourney(started('cr-1'), ev('poke', 'cr-2'))
    expect(s.creatureId).toBe('cr-1')
  })

  it('rites that need a creature fall back to the Crypt', () => {
    expect(riteHref('possess', null)).toBe('/crypt')
    expect(riteHref('haunt', '   ')).toBe('/crypt')
    expect(riteHref('stitch', null)).toBe('/stitch')
  })

  it('skip records the next rite as skipped (not done), and a later real event still ticks it', () => {
    let s = reduceJourney(started('cr-1'), { type: 'skip' })
    expect(s.skipped).toEqual(['summon'])
    expect(s.done).toEqual([])
    expect(riteState(s, 'summon')).toBe('skipped')
    expect(riteState(s, 'possess')).toBe('next')
    expect(riteState(s, 'stitch')).toBe('later')
    expect(nextHref(s)).toBe('/possess/cr-1')
    s = reduceJourney(s, ev('summon'))
    expect(s.skipped).toEqual([])
    expect(riteState(s, 'summon')).toBe('done')
  })

  it('skipping everything finishes the path without completing it', () => {
    const s = run(started(), RITES.map(() => ({ type: 'skip' as const })))
    expect(isFinished(s)).toBe(true)
    expect(isComplete(s)).toBe(false)
    expect(nextHref(s)).toBeNull()
  })

  it('end turns the journey off and keeps the ticks; start begins a fresh run', () => {
    let s = run(started('cr-1'), [ev('summon'), { type: 'end' }])
    expect(s.status).toBe('off')
    expect(s.done).toEqual(['summon'])
    expect(reduceJourney(s, ev('personality')).done).toEqual(['summon'])
    s = reduceJourney(s, { type: 'start' })
    expect(s).toEqual({ status: 'active', done: [], skipped: [], creatureId: 'cr-1' })
  })

  it('parseJourneyState repairs malformed input', () => {
    expect(parseJourneyState(null)).toEqual(initialJourney())
    expect(parseJourneyState('x')).toEqual(initialJourney())
    expect(
      parseJourneyState({ status: 'active', done: ['haunt', 'nope', 'summon', 'summon'], skipped: ['summon', 'stitch', 3], creatureId: 42 }),
    ).toEqual({ status: 'active', done: ['summon', 'haunt'], skipped: ['stitch'], creatureId: null })
  })

  it('every rite has exactly one distinct event and it maps back', () => {
    const events = RITES.map((r) => RITE_EVENT[r])
    expect(new Set(events).size).toBe(RITES.length)
    for (const r of RITES) expect(riteForEvent(RITE_EVENT[r])).toBe(r)
  })
})

describe('journey step model (properties)', () => {
  it('a rite ticks only on its matching real event', () => {
    fc.assert(
      fc.property(fc.array(arbAction, { maxLength: 60 }), (actions) => {
        let s = started()
        for (const a of actions) {
          const next = reduceJourney(s, a)
          const added = next.done.filter((r) => !s.done.includes(r))
          if (a.type === 'event') {
            const rite = riteForEvent(a.kind)
            expect(added).toEqual(rite && !s.done.includes(rite) ? [rite] : [])
          } else {
            expect(added).toEqual([])
          }
          s = next
        }
      }),
    )
  })

  it('done rites never untick (except an explicit start), and done and skipped stay disjoint', () => {
    fc.assert(
      fc.property(fc.array(fc.oneof(arbAction, fc.constant({ type: 'end' as const })), { maxLength: 60 }), (actions) => {
        let s = started()
        for (const a of actions) {
          const next = reduceJourney(s, a)
          for (const r of s.done) expect(next.done).toContain(r)
          for (const r of next.skipped) expect(next.done).not.toContain(r)
          expect(next.done).toEqual(RITES.filter((r) => next.done.includes(r)))
          s = next
        }
      }),
    )
  })

  it('completion depends on which events happened, not their order', () => {
    fc.assert(
      fc.property(
        fc.array(fc.oneof(fc.constantFrom(...POSSESSION_EVENTS), fc.string()), { maxLength: 40 }),
        fc.integer(),
        (kinds, seed) => {
          const shuffled = [...kinds]
          let x = seed >>> 0
          for (let i = shuffled.length - 1; i > 0; i--) {
            x = (Math.imul(x, 1664525) + 1013904223) >>> 0
            const j = x % (i + 1)
            ;[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
          }
          const a = run(started(), kinds.map((k) => ev(k)))
          const b = run(started(), shuffled.map((k) => ev(k)))
          expect(b.done).toEqual(a.done)
          expect(isComplete(b)).toBe(isComplete(a))
          expect(isComplete(a)).toBe(RITES.every((r) => kinds.includes(RITE_EVENT[r])))
        },
      ),
    )
  })

  it('unknown events are ignored entirely', () => {
    const known = new Set<string>(POSSESSION_EVENTS)
    fc.assert(
      fc.property(fc.array(arbAction, { maxLength: 30 }), fc.string().filter((k) => !known.has(k)), arbId, (actions, kind, id) => {
        const s = run(started(), actions)
        expect(reduceJourney(s, ev(kind, id))).toBe(s)
      }),
    )
  })

  it('nextHref is always a valid route or null when nothing is left', () => {
    fc.assert(
      fc.property(fc.option(arbId, { nil: undefined }), fc.array(arbAction, { maxLength: 40 }), (start, actions) => {
        const s = run(started(start), actions)
        const href = nextHref(s)
        if (href === null) expect(nextRite(s)).toBeNull()
        else expect(href).toMatch(VALID_ROUTE)
      }),
    )
  })

  it('parseJourneyState round-trips any reachable state', () => {
    fc.assert(
      fc.property(fc.array(fc.oneof(arbAction, fc.constant({ type: 'end' as const })), { maxLength: 40 }), (actions) => {
        const s = run(started(), actions)
        expect(parseJourneyState(JSON.parse(JSON.stringify(s)))).toEqual(s)
      }),
    )
  })
})

// --- store wiring ---------------------------------------------------------------------------------
class FakeStorage {
  data = new Map<string, string>()
  getItem = (k: string) => this.data.get(k) ?? null
  setItem = (k: string, v: string) => void this.data.set(k, v)
}

async function freshModules() {
  vi.resetModules()
  const possession = await import('./possession')
  const journey = await import('./journey')
  return { ...possession, ...journey }
}

describe('useJourney store', () => {
  let storage: FakeStorage
  beforeEach(() => {
    storage = new FakeStorage()
    vi.stubGlobal('sessionStorage', storage)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('ticks from real possession bumps, carries the creature, and persists per session', async () => {
    const first = await freshModules()
    first.bumpPossession('summon', { creatureId: 'early' }) // journey off: ignored
    expect(first.useJourney.getState().done).toEqual([])
    first.useJourney.getState().start()
    first.bumpPossession('poke')
    first.bumpPossession('summon', { creatureId: 'cr-9' })
    first.bumpPossession('personality')
    const s = first.useJourney.getState()
    expect(s.done).toEqual(['summon', 'possess'])
    expect(nextHref(s)).toBe('/stitch?a=cr-9')

    const second = await freshModules() // reload, same session
    expect(second.useJourney.getState()).toMatchObject({ status: 'active', done: ['summon', 'possess'], creatureId: 'cr-9' })
    second.useJourney.getState().skip()
    second.bumpPossession('reelExport')
    expect(second.useJourney.getState()).toMatchObject({ done: ['summon', 'possess', 'unleash'], skipped: ['stitch'] })
    second.useJourney.getState().end()
    expect(JSON.parse(storage.data.get('possessed.journey') ?? '{}').status).toBe('off')
  })

  it('a showcase bump (Entrance demo spirit) moves the meter but never ticks a rite', async () => {
    const m = await freshModules()
    m.useJourney.getState().start('cr-1')
    const before = m.usePossession.getState().value
    m.bumpPossession('personality', { demo: true })
    expect(m.usePossession.getState().value).toBeGreaterThan(before)
    expect(m.useJourney.getState().done).toEqual([])
    m.bumpPossession('personality')
    expect(m.useJourney.getState().done).toEqual(['possess'])
  })

  it('still ticks when the possession meter is already full', async () => {
    const m = await freshModules()
    for (let i = 0; i < 12; i++) m.bumpPossession('fusion') // meter at 100
    expect(m.usePossession.getState().value).toBe(100)
    m.useJourney.getState().start('cr-1')
    m.bumpPossession('haunt')
    expect(m.useJourney.getState().done).toEqual(['haunt'])
  })

  it('survives corrupt or unavailable storage', async () => {
    storage.data.set('possessed.journey', '{nope')
    expect((await freshModules()).useJourney.getState()).toMatchObject(initialJourney())
    vi.stubGlobal('sessionStorage', {
      getItem: () => {
        throw new Error('denied')
      },
      setItem: () => {
        throw new Error('denied')
      },
    })
    const m = await freshModules()
    m.useJourney.getState().start()
    m.bumpPossession('summon')
    expect(m.useJourney.getState().done).toEqual(['summon'])
  })
})
