import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { actionsFor, applyReview, cleared, lastReason, parseReview, startReview, type ReelReview, type ReviewAction } from './review'
import { learnFromStats, stateFromStats } from './learn'
import { COMBINATIONS } from '@shared/reelsLearn'
import type { ReelStats } from '@shared/schemas'

const at = '2026-12-02T10:00:00.000Z'
const step = (r: ReelReview, a: ReviewAction, reason?: string) => {
  const res = applyReview(r, a, { at, reason })
  if (!res.ok) throw new Error(res.error)
  return res.review
}

describe('approval workflow (F55)', () => {
  it('draft -> pending -> approved clears the file; nothing else does', () => {
    const d = startReview(at)
    expect(cleared(d, true)).toBe(false)
    const p = step(d, 'submit')
    expect(p.status).toBe('pending_review')
    expect(cleared(p, true)).toBe(false)
    const a = step(p, 'approve')
    expect(a.status).toBe('approved')
    expect(cleared(a, true)).toBe(true)
    expect(parseReview(a)).toEqual(a)
  })

  it('a revision needs a reason and is kept', () => {
    const p = step(startReview(at), 'submit')
    expect(applyReview(p, 'request_revision', { at })).toMatchObject({ ok: false })
    expect(applyReview(p, 'request_revision', { at, reason: '  ' })).toMatchObject({ ok: false })
    const r = step(p, 'request_revision', '  Say  "fresh" instead of "new". ')
    expect(r.status).toBe('revision_requested')
    expect(lastReason(r)).toBe('Say "fresh" instead of "new".')
    expect(cleared(r, true)).toBe(false)
  })

  it('cannot skip review: a draft cannot be approved and final states take no action', () => {
    expect(applyReview(startReview(at), 'approve', { at })).toMatchObject({ ok: false })
    const rej = step(step(startReview(at), 'submit'), 'reject')
    for (const a of ['submit', 'approve', 'reject', 'request_revision'] as const) expect(applyReview(rej, a, { at, reason: 'because' })).toMatchObject({ ok: false })
    expect(actionsFor('approved')).toEqual([])
  })

  it('rejected is never treated as approved, for any sequence of actions, even with approval switched off', () => {
    const action = fc.constantFrom<ReviewAction>('submit', 'approve', 'reject', 'request_revision')
    fc.assert(
      fc.property(fc.array(action, { maxLength: 8 }), fc.boolean(), (actions, required) => {
        let r = startReview(at)
        for (const a of actions) {
          const res = applyReview(r, a, { at, reason: 'needs a fix' })
          if (res.ok) r = res.review
        }
        expect(parseReview(r)).not.toBeNull()
        expect(cleared(r, required)).toBe(r.status === 'approved')
        if (r.history.some((e) => e.status === 'rejected')) expect(r.status).toBe('rejected')
      }),
      { numRuns: 300 },
    )
  })

  it('no review on record: cleared only when approval is not required', () => {
    expect(cleared(null, false)).toBe(true)
    expect(cleared(null, true)).toBe(false)
  })

  it('parseReview refuses tampered records (approved without review, revision without reason)', () => {
    expect(parseReview({ v: 1, status: 'approved', history: [{ status: 'draft', at }, { status: 'approved', at }] })).toBeNull()
    expect(parseReview({ v: 1, status: 'revision_requested', history: [{ status: 'draft', at }, { status: 'pending_review', at }, { status: 'revision_requested', at }] })).toBeNull()
    expect(parseReview({ v: 1, status: 'approved', history: [{ status: 'approved', at }] })).toBeNull()
    expect(parseReview('approved')).toBeNull()
  })
})

const stats = (rows: Partial<Record<string, [number, number]>>): ReelStats => ({
  combos: COMBINATIONS.map((c) => {
    const [impressions, plays] = rows[`${c.format}:${c.hookStyle}`] ?? [0, 0]
    return { ...c, impressions, plays }
  }),
  note: '',
})
const ready = (f: string) => f === 'roast_battle' || f === 'product_confession'

describe('Reels That Learn view (F53)', () => {
  it('says insufficient data until a makeable pairing has the minimum impressions', () => {
    const v = learnFromStats(stats({ 'roast_battle:shock': [99, 40], 'launch_teaser:joke': [500, 400] }), ready, 1)
    expect(v).toEqual({ kind: 'insufficient', total: 599, best: 99, min: 100 })
  })

  it('recommends only pairings the deck can make, deterministically per seed', () => {
    const s = stats({ 'roast_battle:shock': [400, 120], 'product_confession:joke': [300, 10], 'launch_teaser:joke': [500, 450] })
    for (let seed = 0; seed < 40; seed++) {
      const v = learnFromStats(s, ready, seed)
      expect(v?.kind).toBe('pick')
      if (v?.kind === 'pick') expect(ready(v.format)).toBe(true)
      expect(learnFromStats(s, ready, seed)).toEqual(v)
    }
  })

  it('maps plays to the posterior and clamps plays above impressions', () => {
    const st = stateFromStats(stats({ 'roast_battle:question': [10, 25] }))
    expect(st.arms['roast_battle:question']).toEqual({ server: { impressions: 10, clicks: 10 } })
    const v = learnFromStats(stats({ 'roast_battle:question': [200, 150] }), (f) => f === 'roast_battle', 3)
    // an untested hook may win the draw (exploration); it is then reported as unproven with its own zero counts
    if (v?.kind !== 'pick') throw new Error('expected a pick')
    expect(v.format).toBe('roast_battle')
    expect(v).toMatchObject(v.hookStyle === 'question' ? { impressions: 200, plays: 150, proven: true } : { impressions: 0, plays: 0, proven: false })
  })

  it('returns null when the deck can make nothing', () => {
    expect(learnFromStats(stats({}), () => false, 1)).toBeNull()
  })
})
