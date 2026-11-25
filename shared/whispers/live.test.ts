import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import type { Whisper } from '../schemas'
import {
  applyLivePoll,
  createLiveWhispers,
  demoIdCollisions,
  liveCounts,
  LIVE_MAX_BACKOFF_MS,
  LIVE_POLL_MS,
  mergeWhispers,
  nextPollDelay,
  sanitizeLiveRows,
  startLiveSession,
  type LiveEvent,
  type LiveFetchResult,
  type LiveTimers,
} from './live'

const T0 = Date.parse('2026-11-30T12:00:00Z')
const iso = (ms: number) => new Date(ms).toISOString()
const row = (id: string, over: Partial<Whisper> = {}): Whisper => ({
  id,
  productId: 'p1',
  question: `question ${id}`,
  language: 'en',
  isDemo: false,
  createdAt: iso(T0),
  ...over,
})

/* ── arbitraries: small id pool so duplicates and demo/live id clashes are common ── */
const arbRow: fc.Arbitrary<Whisper> = fc.record({
  id: fc.constantFrom('a', 'b', 'c', 'd', 'e', 'f'),
  productId: fc.constantFrom('p1', 'p2'),
  question: fc.constantFrom('is it vegan?', 'how big is it', 'price?', 'kya yeh spicy hai'),
  language: fc.constantFrom('en', 'hi'),
  isDemo: fc.boolean(),
  createdAt: fc.integer({ min: 0, max: 5 }).map((h) => iso(T0 + h * 3_600_000)),
  answer: fc.option(fc.constantFrom('Check the label.', 'Yes.'), { nil: undefined }),
  topicId: fc.option(fc.constantFrom('vegan', 'size'), { nil: undefined }),
})
const arbList = fc.array(arbRow, { maxLength: 12 })
const ids = (rows: readonly { id: string }[]) => rows.map((r) => r.id)

describe('mergeWhispers', () => {
  it('de-duplicates by id, keeps demo apart and sorts newest first', () => {
    const m = mergeWhispers(
      [row('a', { createdAt: iso(T0) }), row('b', { createdAt: iso(T0 + 1000) }), row('d1', { isDemo: true })],
      [row('a', { topicId: 'vegan' }), row('d1', { isDemo: true })],
    )
    expect(ids(m.live)).toEqual(['b', 'a'])
    expect(m.live.find((w) => w.id === 'a')?.topicId).toBe('vegan')
    expect(ids(m.demo)).toEqual(['d1'])
    expect(liveCounts(m)).toEqual({ live: 2, demo: 1, arrived: 0 })
  })

  it('treats a missing isDemo as live (same rule as the dashboard)', () => {
    const { isDemo: _drop, ...noFlag } = row('x')
    expect(ids(mergeWhispers([noFlag]).live)).toEqual(['x'])
  })

  it('reports ids that exist as both demo and live', () => {
    expect(demoIdCollisions(mergeWhispers([row('a'), row('a', { isDemo: true }), row('b')]))).toEqual(['a'])
  })

  it('property: idempotent', () => {
    fc.assert(
      fc.property(arbList, arbList, (a, b) => {
        const once = mergeWhispers(a, b)
        expect(mergeWhispers(once.live, once.demo)).toEqual(once)
        expect(mergeWhispers(a, b, a, b)).toEqual(once)
      }),
    )
  })

  it('property: order-independent (list order and row order)', () => {
    fc.assert(
      fc.property(arbList, arbList, fc.integer(), (a, b, seed) => {
        const shuffled = fc.sample(fc.shuffledSubarray([...a, ...b], { minLength: a.length + b.length }), { seed, numRuns: 1 })[0]!
        const ref = mergeWhispers(a, b)
        expect(mergeWhispers(b, a)).toEqual(ref)
        expect(mergeWhispers(shuffled)).toEqual(ref)
      }),
    )
  })

  it('property: never duplicates ids, never mixes demo with live, counts equal unique ids', () => {
    fc.assert(
      fc.property(arbList, arbList, (a, b) => {
        const m = mergeWhispers(a, b)
        const all = [...a, ...b]
        expect(new Set(ids(m.live)).size).toBe(m.live.length)
        expect(new Set(ids(m.demo)).size).toBe(m.demo.length)
        expect(m.live.every((w) => w.isDemo !== true)).toBe(true)
        expect(m.demo.every((w) => w.isDemo === true)).toBe(true)
        expect(new Set(ids(m.live))).toEqual(new Set(all.filter((w) => w.isDemo !== true).map((w) => w.id)))
        expect(new Set(ids(m.demo))).toEqual(new Set(all.filter((w) => w.isDemo === true).map((w) => w.id)))
        // every output row is an input row of the same partition (nothing invented or relabelled)
        for (const w of [...m.live, ...m.demo]) expect(all).toContainEqual(w)
      }),
    )
  })
})

describe('sanitizeLiveRows', () => {
  it('validates, re-scrubs, strips answers and rejects demo, invalid and blank rows', () => {
    const r = sanitizeLiveRows([
      row('a', { question: 'mail me at someone@example.com is it vegan', answer: 'Yes, certified.' }),
      row('a'),
      row('d', { isDemo: true }),
      { id: 'bad' },
      row('blank', { question: '   ' }),
    ])
    expect(r.rejected).toEqual({ invalid: 1, demo: 1, blank: 1 })
    expect(ids(r.rows)).toEqual(['a'])
    expect(r.rows[0]!.question).not.toContain('someone@example.com')
    expect(r.rows[0]!.answer).toBeUndefined()
    expect(r.rows[0]!.isDemo).toBe(false)
  })

  it('property: output is never demo and never repeats an id', () => {
    fc.assert(
      fc.property(arbList, (a) => {
        const r = sanitizeLiveRows(a)
        expect(r.rows.every((w) => w.isDemo === false && w.answer === undefined)).toBe(true)
        expect(new Set(ids(r.rows)).size).toBe(r.rows.length)
        expect(r.rejected.demo).toBe(a.filter((w) => w.isDemo).length)
      }),
    )
  })
})

describe('live session arrivals', () => {
  it('first poll is a baseline: only rows created after the session start arrive', () => {
    const s0 = startLiveSession(T0, ['known'])
    const { session, arrivals } = applyLivePoll(
      s0,
      [row('old', { createdAt: iso(T0 - 60_000) }), row('known', { createdAt: iso(T0 + 1) }), row('new', { createdAt: iso(T0 + 2000) })],
      T0 + 5000,
    )
    expect(ids(arrivals)).toEqual(['new'])
    expect(arrivals[0]).toMatchObject({ poll: 1, arrivedAtMs: T0 + 5000, productId: 'p1' })
    // later polls: any unseen id arrives, even with an old createdAt (KV lag)
    const next = applyLivePoll(session, [row('old'), row('late', { createdAt: iso(T0 - 30_000) }), row('n2', { createdAt: iso(T0 + 9000) })], T0 + 10_000)
    expect(ids(next.arrivals)).toEqual(['late', 'n2'])
    expect(next.session.polls).toBe(2)
    expect(liveCounts(mergeWhispers([row('new'), row('late'), row('old')]), next.session)).toEqual({ live: 3, demo: 0, arrived: 2 })
  })

  it('property: demo rows never arrive and an id never arrives twice', () => {
    fc.assert(
      fc.property(fc.array(arbList, { maxLength: 5 }), (polls) => {
        let s = startLiveSession(T0)
        const seen: string[] = []
        polls.forEach((p, i) => {
          const r = applyLivePoll(s, p, T0 + i * LIVE_POLL_MS)
          s = r.session
          for (const a of r.arrivals) expect(p.some((w) => w.id === a.id && w.isDemo !== true)).toBe(true)
          seen.push(...ids(r.arrivals))
        })
        expect(new Set(seen).size).toBe(seen.length)
        expect(s.arrived.size).toBe(seen.length)
      }),
    )
  })
})

describe('nextPollDelay', () => {
  it('5 s while visible, null when hidden or off, backs off to 30 s', () => {
    const on = { enabled: true, visible: true }
    expect(nextPollDelay({ ...on, failures: 0 })).toBe(5000)
    expect(nextPollDelay({ ...on, visible: false, failures: 0 })).toBeNull()
    expect(nextPollDelay({ ...on, enabled: false, failures: 0 })).toBeNull()
    expect([1, 2, 3, 4, 50].map((failures) => nextPollDelay({ ...on, failures }))).toEqual([10_000, 20_000, 30_000, 30_000, 30_000])
  })

  it('property: bounded and non-decreasing in failures', () => {
    fc.assert(
      fc.property(fc.nat(1000), (f) => {
        const a = nextPollDelay({ enabled: true, visible: true, failures: f })!
        const b = nextPollDelay({ enabled: true, visible: true, failures: f + 1 })!
        expect(a).toBeGreaterThanOrEqual(LIVE_POLL_MS)
        expect(b).toBeLessThanOrEqual(LIVE_MAX_BACKOFF_MS)
        expect(b).toBeGreaterThanOrEqual(a)
      }),
    )
  })
})

/* ── poller with a fake clock ── */
function fakeTimers() {
  let now = T0
  let seq = 0
  const pending = new Map<number, { at: number; fn: () => void }>()
  const timers: LiveTimers = {
    setTimeout: (fn, ms) => {
      const id = ++seq
      pending.set(id, { at: now + ms, fn })
      return id
    },
    clearTimeout: (h) => {
      pending.delete(h as number)
    },
  }
  const flush = () => new Promise<void>((r) => setTimeout(r, 0))
  /** advance the clock, firing due timers in order and letting their promises settle */
  const advance = async (ms: number) => {
    const end = now + ms
    for (;;) {
      const due = [...pending.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0]
      if (!due) break
      pending.delete(due[0])
      now = due[1].at
      due[1].fn()
      await flush()
    }
    now = end
    await flush()
  }
  return { timers, now: () => now, advance, pendingCount: () => pending.size }
}

function harness(results: Array<LiveFetchResult | Error>, opts: { known?: string[]; visible?: boolean } = {}) {
  const clock = fakeTimers()
  let calls = 0
  const events: LiveEvent[] = []
  const live = createLiveWhispers({
    fetch: async () => {
      const r = results[Math.min(calls++, results.length - 1)]!
      if (r instanceof Error) throw r
      return r
    },
    timers: clock.timers,
    now: clock.now,
    knownLiveIds: opts.known,
    visible: opts.visible,
  })
  live.subscribe((e) => events.push(e))
  return { live, clock, events, calls: () => calls, polls: () => events.filter((e) => e.type === 'poll') }
}

describe('createLiveWhispers', () => {
  it('does nothing until enabled, then polls now and every 5 s', async () => {
    const h = harness([{ ok: true, rows: [] }])
    await h.clock.advance(60_000)
    expect(h.calls()).toBe(0)
    h.live.setEnabled(true)
    await h.clock.advance(0)
    expect(h.calls()).toBe(1)
    await h.clock.advance(LIVE_POLL_MS)
    expect(h.calls()).toBe(2)
    expect(h.live.getStatus()).toMatchObject({ phase: 'waiting', source: 'live', failures: 0, nextPollInMs: LIVE_POLL_MS })
  })

  it('emits arrivals for new questions and never for known or demo rows', async () => {
    const later = iso(T0 + 3000)
    const h = harness(
      [
        { ok: true, rows: [row('known', { createdAt: later }), row('backlog', { createdAt: iso(T0 - 1) })] },
        { ok: true, rows: [row('fresh', { createdAt: later }), row('demo1', { isDemo: true, createdAt: later }), row('known')] },
      ],
      { known: ['known'] },
    )
    h.live.setEnabled(true)
    await h.clock.advance(0)
    await h.clock.advance(LIVE_POLL_MS)
    const [p1, p2] = h.polls() as Extract<LiveEvent, { type: 'poll' }>[]
    expect(p1!.arrivals).toEqual([])
    expect(ids(p2!.arrivals)).toEqual(['fresh'])
    expect(p2!.rejected.demo).toBe(1)
    expect(ids(p2!.rows).sort()).toEqual(['fresh', 'known'])
  })

  it('pauses while hidden (no timer) and polls again when visible', async () => {
    const h = harness([{ ok: true, rows: [] }])
    h.live.setEnabled(true)
    await h.clock.advance(0)
    h.live.setVisible(false)
    expect(h.clock.pendingCount()).toBe(0)
    expect(h.live.getStatus().phase).toBe('hidden')
    await h.clock.advance(120_000)
    expect(h.calls()).toBe(1)
    h.live.setVisible(true)
    await h.clock.advance(0)
    expect(h.calls()).toBe(2)
  })

  it('starts hidden without polling when the tab is hidden', async () => {
    const h = harness([{ ok: true, rows: [] }], { visible: false })
    h.live.setEnabled(true)
    await h.clock.advance(30_000)
    expect(h.calls()).toBe(0)
  })

  it('backs off on errors (10, 20, 30 s), reports offline, recovers to 5 s', async () => {
    const fail: LiveFetchResult = { ok: false, reason: 'router_unreachable' }
    const h = harness([fail, new Error('boom'), fail, fail, { ok: true, rows: [] }])
    h.live.setEnabled(true)
    await h.clock.advance(0)
    expect(h.live.getStatus()).toMatchObject({ source: 'offline', failures: 1, nextPollInMs: 10_000, lastError: 'router_unreachable' })
    await h.clock.advance(10_000)
    expect(h.live.getStatus()).toMatchObject({ failures: 2, nextPollInMs: 20_000, lastError: 'boom' })
    await h.clock.advance(20_000)
    expect(h.live.getStatus()).toMatchObject({ failures: 3, nextPollInMs: 30_000 })
    await h.clock.advance(30_000)
    expect(h.live.getStatus().nextPollInMs).toBe(30_000)
    await h.clock.advance(30_000)
    expect(h.live.getStatus()).toMatchObject({ source: 'live', failures: 0, nextPollInMs: LIVE_POLL_MS, lastError: null })
    expect(h.polls()).toHaveLength(1)
  })

  it('a fatal failure (bad token) blocks polling until re-enabled', async () => {
    const h = harness([{ ok: false, reason: 'http_401', fatal: true }, { ok: true, rows: [] }])
    h.live.setEnabled(true)
    await h.clock.advance(0)
    expect(h.live.getStatus().phase).toBe('blocked')
    await h.clock.advance(120_000)
    expect(h.calls()).toBe(1)
    h.live.setEnabled(false)
    h.live.setEnabled(true)
    await h.clock.advance(0)
    expect(h.calls()).toBe(2)
    expect(h.live.getStatus().source).toBe('live')
  })

  it('never overlaps polls and ignores results after stop()', async () => {
    const clock = fakeTimers()
    let resolve: ((r: LiveFetchResult) => void) | null = null
    let calls = 0
    const events: LiveEvent[] = []
    const live = createLiveWhispers({
      fetch: () => {
        calls++
        return new Promise((r) => (resolve = r))
      },
      timers: clock.timers,
      now: clock.now,
    })
    live.subscribe((e) => events.push(e))
    live.setEnabled(true)
    await clock.advance(0)
    live.setVisible(false)
    live.setVisible(true)
    await clock.advance(60_000)
    expect(calls).toBe(1)
    expect(live.getStatus().phase).toBe('polling')
    live.stop()
    resolve!({ ok: true, rows: [row('a', { createdAt: iso(T0 + 1) })] })
    await clock.advance(0)
    expect(events.some((e) => e.type === 'poll')).toBe(false)
    expect(clock.pendingCount()).toBe(0)
    expect(live.getStatus().phase).toBe('stopped')
  })
})
