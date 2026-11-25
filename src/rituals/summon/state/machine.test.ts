import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import type { LoadedImage, SummonResult } from '@/engine/vision'
import type { ProductIdentity } from '@shared/schemas'
import { canSave, FLAT_FRAME_STD, initialState, MIN_SPECIMEN_AREA, missingStep, primaryAction, reduce, unusableMask, type SummonEvent, type SummonState } from './machine'
import { applyIdentity, confirmAnchor, setName } from '../lib/draft'

const img = { width: 100, height: 100 } as LoadedImage
const anchor = { x: 0.5, y: 0.5, scale: 0.3, width: 0.3, height: 0.2 }
const result = { colors: ['#112233'], faceAnchor: anchor, areaFraction: 0.3 } as unknown as SummonResult
const identity: ProductIdentity = {
  category: 'mug',
  colors: ['#112233'],
  likelyUse: 'Drinking',
  visualDescription: 'A mug.',
  productFacts: [],
  confidence: 0.5,
  faceAnchor: anchor,
  defaultPersonality: 'sleepy-grandpa',
}
const all = () => true

const run = (events: SummonEvent[], s: SummonState = initialState) => events.reduce(reduce, s)

describe('summon machine', () => {
  it('walks the happy path and only then allows saving', () => {
    let s = run([{ type: 'source-loaded', img, kind: 'upload', name: 'a.png' }])
    expect(s.phase).toBe('review')
    expect(primaryAction(s)).toBe('use-photo')
    s = run([{ type: 'use-photo' }, { type: 'run-start', runId: 1, prompts: [{ x: 0.5, y: 0.5, kind: 'add' }] }], s)
    expect(s.phase).toBe('isolating')
    s = run([{ type: 'run-progress', runId: 1, step: 2 }, { type: 'run-done', runId: 1, result }], s)
    expect(s).toMatchObject({ phase: 'refine', activeStep: 2, result })
    s = run([{ type: 'accept' }, { type: 'lift-done' }], s)
    expect(s.phase).toBe('specimen')
    expect(canSave(s)).toBe(false)
    expect(missingStep(s)).toBe('category')
    s = run([{ type: 'draft', update: (d) => confirmAnchor(applyIdentity(d, identity, 'live'), all) }], s)
    expect(canSave(s)).toBe(true)
    expect(run([{ type: 'save-start' }], s).phase).toBe('saving')
    expect(run([{ type: 'draft', update: (d) => setName(d, '') }, { type: 'save-start' }], s).phase).toBe('specimen')
  })

  it('drops events from a superseded run', () => {
    let s = run([
      { type: 'source-loaded', img, kind: 'upload', name: 'a' },
      { type: 'use-photo' },
      { type: 'run-start', runId: 1, prompts: [{ x: 0.1, y: 0.1, kind: 'add' }] },
      { type: 'run-start', runId: 2, prompts: [{ x: 0.2, y: 0.2, kind: 'add' }] },
      { type: 'run-done', runId: 1, result },
    ])
    expect(s.phase).toBe('isolating')
    expect(s.result).toBeNull()
    s = run([{ type: 'run-done', runId: 2, result }], s)
    expect(s.result).toBe(result)
  })

  it('a failed run keeps the photo and taps, drops the result, and cannot be accepted', () => {
    const s = run([
      { type: 'source-loaded', img, kind: 'upload', name: 'a' },
      { type: 'use-photo' },
      { type: 'run-start', runId: 1, prompts: [{ x: 0.5, y: 0.5, kind: 'add' }] },
      { type: 'run-failed', runId: 1, code: 'bad-mask:empty', message: 'Nothing found.' },
      { type: 'accept' },
    ])
    expect(s.phase).toBe('select')
    expect(s.source?.img).toBe(img)
    expect(s.prompts).toHaveLength(1)
    expect(s.result).toBeNull()
    expect(s.error).toMatchObject({ where: 'isolate', code: 'bad-mask:empty' })
    expect(s.accepted).toBe(false)
  })

  it('rejects a sliver or a flat blank frame as a bad mask, keeping the photo and taps (AC12)', () => {
    const start: SummonEvent[] = [
      { type: 'source-loaded', img, kind: 'upload', name: 'a' },
      { type: 'use-photo' },
      { type: 'run-start', runId: 1, prompts: [{ x: 0.5, y: 0.5, kind: 'add' }] },
    ]
    const sliver = { ...result, areaFraction: 0.0217 } as SummonResult
    let s = run([...start, { type: 'run-done', runId: 1, result: sliver }, { type: 'accept' }])
    expect(s).toMatchObject({ phase: 'select', result: null, accepted: false, error: { where: 'isolate', code: 'bad-mask:too-small' } })
    expect(s.prompts).toHaveLength(1)
    const flat = { ...result, quality: { exposure: { stdDev: 0 } } } as unknown as SummonResult
    s = run([...start, { type: 'run-done', runId: 1, result: flat }])
    expect(s.error?.code).toBe('bad-mask:flat-frame')
    expect(unusableMask(result)).toBeNull()
  })

  it('property: the gate accepts exactly the masks at or above the area floor on a textured frame', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 128, noNaN: true }), (area, std) => {
        const bad = unusableMask({ areaFraction: area, quality: { exposure: { stdDev: std } } as SummonResult['quality'] })
        expect(bad === null).toBe(area >= MIN_SPECIMEN_AREA && std >= FLAT_FRAME_STD)
      }),
    )
  })

  it('property: no event stream reaches saving without an accepted result, a confirmed face and a name', () => {
    const ev = fc.oneof(
      fc.constant<SummonEvent>({ type: 'camera-open' }),
      fc.constant<SummonEvent>({ type: 'camera-close' }),
      fc.constant<SummonEvent>({ type: 'source-loaded', img, kind: 'upload', name: 'x' }),
      fc.constant<SummonEvent>({ type: 'source-cleared' }),
      fc.constant<SummonEvent>({ type: 'use-photo' }),
      fc.integer({ min: 1, max: 3 }).map<SummonEvent>((runId) => ({ type: 'run-start', runId, prompts: [{ x: 0.5, y: 0.5, kind: 'add' }] })),
      fc.integer({ min: 1, max: 3 }).map<SummonEvent>((runId) => ({ type: 'run-done', runId, result })),
      fc.integer({ min: 1, max: 3 }).map<SummonEvent>((runId) => ({ type: 'run-failed', runId, code: 'segment-failed', message: 'x' })),
      fc.constant<SummonEvent>({ type: 'prompts-reset' }),
      fc.constant<SummonEvent>({ type: 'accept' }),
      fc.constant<SummonEvent>({ type: 'lift-done' }),
      fc.constant<SummonEvent>({ type: 'back-to-refine' }),
      fc.constant<SummonEvent>({ type: 'identify-start' }),
      fc.constant<SummonEvent>({ type: 'identify-done' }),
      fc.constant<SummonEvent>({ type: 'draft', update: (d) => applyIdentity(d, identity, 'offline') }),
      fc.constant<SummonEvent>({ type: 'draft', update: (d) => confirmAnchor(d, all) }),
      fc.constant<SummonEvent>({ type: 'draft', update: (d) => setName(d, '') }),
      fc.constant<SummonEvent>({ type: 'save-start' }),
      fc.constant<SummonEvent>({ type: 'save-failed', message: 'x' }),
    )
    fc.assert(
      fc.property(fc.array(ev, { maxLength: 40 }), (events) => {
        let s = initialState
        for (const e of events) {
          const next = reduce(s, e)
          if (next.phase === 'saving' && s.phase !== 'saving') {
            expect(s.accepted && s.result).toBeTruthy()
            expect(s.draft?.anchorStatus).toBe('confirmed')
            expect(s.draft?.name.trim()).toBeTruthy()
            expect(s.identify.status).not.toBe('loading')
          }
          if (next.phase === 'refine' || next.phase === 'lifting') expect(next.source).not.toBeNull()
          s = next
        }
      }),
      { numRuns: 400 },
    )
  })
})
