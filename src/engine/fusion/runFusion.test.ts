import { describe, expect, it, vi } from 'vitest'
import fc from 'fast-check'
import type { FuseRequest, FuseResponse, FusionCutPlan } from '@shared/schemas'
import { Creature as CreatureSchema, Fusion as FusionSchema, Product as ProductSchema } from '@shared/schemas'
import { buildCutPlan, defaultCutHint, fuseSeed, offlineFuse } from '@shared/offline/fuse'
import { DEMO_CREATURES, DEMO_PRODUCTS } from '@/data/demoCrypt'
import type { SpiritResult } from '@/services/spirit'
import { FusionError, sourceSize, type ComposeResult, type FusionSource, type composeFusion } from './compose'
import { defaultCutPlan, planToRegions, resolveCutPlan, validateCutPlan, type Affine } from './cutPlan'
import { area, isClosedPolygon, pointInPolygon, resample, selfIntersects, type Pt } from './geometry'
import { traceOutline } from './outline'
import { stitchMarks } from './seams'
import { FusionRunError, checkFusionPair, runFusion, type FusionDeps, type FusionProgress, type FusionSide } from './runFusion'

/* ───────────── fixtures ───────────── */

const deepFreeze = <T>(o: T): T => {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o)
    Object.values(o as object).forEach(deepFreeze)
  }
  return o
}
const fakeImg = (w: number, h: number) => ({ width: w, height: h }) as unknown as FusionSource

/** a frozen copy of demo creature `i` + its product: any write by the engine throws (ESM is strict) */
function side(i: number, w = 400, h = 900): FusionSide {
  const creature = DEMO_CREATURES[i]
  const product = DEMO_PRODUCTS.find((p) => p.id === creature.productId)!
  return { creature: deepFreeze(structuredClone(creature)), product: deepFreeze(structuredClone(product)), cutout: fakeImg(w, h) }
}
const snapshot = (s: FusionSide) => JSON.stringify([s.creature, s.product])

/** deterministic ids + clock per run */
function det(): Pick<FusionDeps, 'now' | 'newId'> {
  let n = 0
  return { now: () => '2026-11-25T00:00:00.000Z', newId: (p) => `${p}_${String(++n).padStart(4, '0')}` }
}

/** pure-node stand-in for composeFusion: the REAL layout geometry, rasterised from opaque rectangles, then the real outline tracer */
const fakeCompose: typeof composeFusion = async (imgA, imgB, plan, opts = {}) => {
  const sizeA = sourceSize(imgA)
  const sizeB = sourceSize(imgB)
  const resolved = resolveCutPlan(plan, { name: opts.names?.a, size: sizeA }, { name: opts.names?.b, size: sizeB }, { forceFallback: opts.forceCollage, torn: true })
  const collage = resolved.fallback
  const layout = planToRegions(resolved.plan, sizeA, sizeB, collage ? { smooth: 0, samples: 96 } : {})
  const { w: W, h: H } = layout.size
  const k = Math.min(1, 80 / Math.max(W, H))
  const gw = Math.max(2, Math.round(W * k))
  const gh = Math.max(2, Math.round(H * k))
  const inv = (t: Affine) => {
    const det = t.a * t.d - t.b * t.c
    return (p: Pt): Pt => ({ x: (t.d * (p.x - t.e) - t.c * (p.y - t.f)) / det, y: (-t.b * (p.x - t.e) + t.a * (p.y - t.f)) / det })
  }
  const layers = layout.layers.map((l) => ({ clip: l.clip, back: inv(l.transform), size: l.src === 'A' ? sizeA : sizeB }))
  const alpha = new Uint8Array(gw * gh)
  for (let y = 0; y < gh; y++)
    for (let x = 0; x < gw; x++) {
      const p = { x: ((x + 0.5) / gw) * W, y: ((y + 0.5) / gh) * H }
      if (layers.some((l) => pointInPolygon(p, l.clip) && ((s) => s.x >= 0 && s.y >= 0 && s.x < l.size.w && s.y < l.size.h)(l.back(p)))) alpha[y * gw + x] = 255
    }
  const polygon = traceOutline(alpha, gw, gh)
  const seamPath = resample(layout.seamNorm, 48).map((p) => ({ x: Math.min(1, Math.max(0, p.x)), y: Math.min(1, Math.max(0, p.y)) }))
  const out: ComposeResult = {
    canvas: {} as ComposeResult['canvas'],
    cutoutBlob: new Blob(['cutout'], { type: 'image/png' }),
    maskBlob: new Blob(['mask'], { type: 'image/png' }),
    size: { w: W, h: H },
    faceAnchor: { x: 0.5, y: 0.4, scale: 0.3, rotation: 0, width: 0.3, height: 0.24, confidence: 0.6 },
    seamPath,
    polygon,
    stitches: stitchMarks(seamPath, { w: W, h: H }),
    regions: { a: [], b: [] },
    colors: ['#B6FF3B', '#8B5CF6'],
    plan: resolved.plan,
    style: collage ? 'collage' : 'stitched',
    fallback: { used: collage, reasons: resolved.errors },
  }
  return out
}

type PlanVariant = 'offline' | 'garbage' | 'broken-seam' | 'missing' | 'skew-b' | 'skew-a'
const BROKEN_SEAM = [{ x: 0, y: 0.3 }, { x: 0.8, y: 0.3 }, { x: 0.8, y: 0.6 }, { x: 0.2, y: 0.6 }, { x: 0.2, y: 0.45 }, { x: 1, y: 0.45 }]

/** fake Spirit /fuse: the offline spirit's concept + a plan of the requested quality */
const fakeFuse =
  (variant: PlanVariant = 'offline', seed?: string): NonNullable<FusionDeps['fuse']> =>
  async (req: FuseRequest) => {
    const base = offlineFuse(req)
    let cutPlan: unknown = base.cutPlan
    if (seed !== undefined) cutPlan = buildCutPlan(defaultCutHint(seed), seed)
    // outside the 1/3..2/3 middle zone one parent dominates the blend (the path where a naive blend aliases parent arrays)
    if (variant === 'skew-b') cutPlan = buildCutPlan({ aRegion: 'top', proportionA: 0.3 }, 'skew')
    if (variant === 'skew-a') cutPlan = buildCutPlan({ aRegion: 'top', proportionA: 0.7 }, 'skew')
    if (variant === 'garbage') cutPlan = { version: 7, hello: 'world' }
    if (variant === 'missing') cutPlan = undefined
    if (variant === 'broken-seam') cutPlan = { ...base.cutPlan, seamPath: BROKEN_SEAM }
    return { data: { concept: base.concept, cutPlan } as FuseResponse, mode: 'offline', latencyMs: 1, fallbackReason: 'fake' } satisfies SpiritResult<FuseResponse>
  }

const baseDeps = (over: Partial<FusionDeps> = {}): FusionDeps => ({ fuse: fakeFuse(), compose: fakeCompose, ...det(), ...over })

const inUnit = (p: { x: number; y: number }) => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1
const pair = fc.record({ i: fc.integer({ min: 0, max: 11 }), j: fc.integer({ min: 0, max: 11 }) }).filter(({ i, j }) => i !== j)
const dims = fc.record({ aw: fc.integer({ min: 80, max: 900 }), ah: fc.integer({ min: 80, max: 1100 }), bw: fc.integer({ min: 80, max: 900 }), bh: fc.integer({ min: 80, max: 1100 }) })
const variant = fc.constantFrom<PlanVariant>('offline', 'garbage', 'broken-seam', 'missing', 'skew-b', 'skew-a')

/* ───────────── properties ───────────── */

describe('runFusion: output invariants (fakes)', () => {
  it('always yields a closed, non-empty, simple silhouette, a valid seam, valid records and a valid rendered plan', async () => {
    await fc.assert(
      fc.asyncProperty(pair, dims, variant, fc.string({ maxLength: 12 }), async ({ i, j }, d, v, seed) => {
        const a = side(i, d.aw, d.ah)
        const b = side(j, d.bw, d.bh)
        const r = await runFusion(a, b, baseDeps({ fuse: fakeFuse(v, v === 'offline' ? seed : undefined) }))
        const poly = r.polygon
        expect(poly.length).toBeGreaterThanOrEqual(3)
        expect(isClosedPolygon(poly)).toBe(true)
        expect(selfIntersects(poly)).toBe(false)
        expect(area(poly)).toBeGreaterThan(0)
        expect(poly.every(inUnit)).toBe(true)
        expect(r.seamPath.length).toBeGreaterThanOrEqual(2)
        expect(r.seamPath.length).toBeLessThanOrEqual(64)
        expect(r.seamPath.every(inUnit)).toBe(true)
        expect(validateCutPlan(r.cutPlan).ok).toBe(true)
        expect(ProductSchema.safeParse(r.product).success).toBe(true)
        expect(CreatureSchema.safeParse(r.creature).success).toBe(true)
        expect(FusionSchema.safeParse(r.fusion).success).toBe(true)
        // the records point at each other and at both parents
        expect(r.creature.isFusion).toBe(true)
        expect(r.creature.parentCreatureIds).toEqual([a.creature.id, b.creature.id])
        expect(r.creature.productId).toBe(r.product.id)
        expect(r.fusion).toMatchObject({ creatureAId: a.creature.id, creatureBId: b.creature.id, resultingCreatureId: r.creature.id })
        expect(r.product.cutout).toEqual({ kind: 'blob', blobId: r.cutoutBlobId })
        expect(r.creature.personalityCardId).toBe(r.concept.personalityCardId)
        // F19: an unusable plan is replaced by the deterministic default (and says so)
        if (v === 'garbage' || v === 'broken-seam' || v === 'missing') {
          expect(r.fallback.used).toBe(true)
          expect(r.style).toBe('collage')
          expect(r.cutPlan).toEqual(defaultCutPlan({ name: a.creature.name, size: sourceSize(a.cutout!) }, { name: b.creature.name, size: sourceSize(b.cutout!) }, { torn: true }))
        }
      }),
      { numRuns: 60 },
    )
  }, 60_000)

  it('never mutates or aliases the parents (they are deep-frozen: any write would throw) and the child owns its data', async () => {
    await fc.assert(
      fc.asyncProperty(pair, variant, async ({ i, j }, v) => {
        const a = side(i)
        const b = side(j)
        const before = [snapshot(a), snapshot(b)]
        const r = await runFusion(a, b, baseDeps({ fuse: fakeFuse(v) }))
        expect([snapshot(a), snapshot(b)]).toEqual(before)
        // would throw TypeError if the child shared an array/object with a frozen parent
        expect(() => r.creature.appearance.accessories.push('x')).not.toThrow()
        expect(() => (r.creature.sliders.drama = 1)).not.toThrow()
        expect(() => (r.creature.voiceConfig.rate = 1)).not.toThrow()
        expect(r.creature.id).not.toBe(a.creature.id)
        expect(r.creature.id).not.toBe(b.creature.id)
      }),
      { numRuns: 40 },
    )
  }, 60_000)

  it('is deterministic: same inputs, seed, clock and ids give identical records, plan, seam and polygon', async () => {
    await fc.assert(
      fc.asyncProperty(pair, dims, variant, fc.string({ maxLength: 12 }), async ({ i, j }, d, v, seed) => {
        const run = async () => {
          const r = await runFusion(side(i, d.aw, d.ah), side(j, d.bw, d.bh), baseDeps({ fuse: fakeFuse(v, v === 'offline' ? seed : undefined) }))
          const { canvas: _c, cutoutBlob: _cb, maskBlob: _mb, ...rest } = r
          return JSON.stringify(rest)
        }
        expect(await run()).toBe(await run())
      }),
      { numRuns: 25 },
    )
  }, 60_000)

  it('outside the middle zone the dominant parent drives the card: skewed plans give weight 0.7 / 0.3', async () => {
    const hi = await runFusion(side(0), side(1), baseDeps({ fuse: fakeFuse('skew-b') }))
    const lo = await runFusion(side(0), side(1), baseDeps({ fuse: fakeFuse('skew-a') }))
    expect(hi.blend).toMatchObject({ weight: 0.7, dominant: 'b' })
    expect(lo.blend).toMatchObject({ weight: 0.3, dominant: 'a' })
    expect(hi.creature.voiceConfig.language).toBe(side(1).creature.voiceConfig.language)
  })

  it('the blend weight follows the rendered plan (B share) and the result card is the concept card', async () => {
    const fuse = fakeFuse('offline')
    const r = await runFusion(side(0), side(1), baseDeps({ fuse }))
    const { sourceA, sourceB } = r.cutPlan
    expect(r.blend.weight).toBeCloseTo(sourceB.proportion / (sourceA.proportion + sourceB.proportion), 10)
    expect(r.blend.weight).toBeGreaterThanOrEqual(0)
    expect(r.blend.weight).toBeLessThanOrEqual(1)
    expect(r.creature.personalityCardId).toBe(r.concept.personalityCardId)
    expect(r.creature.name).toBe(r.concept.name)
  })
})

/* ───────────── blocking, cancellation, failure ───────────── */

describe('runFusion: guards', () => {
  it('blocks the same creature twice before doing any work', async () => {
    const fuse = vi.fn(fakeFuse())
    const a = side(3)
    await expect(runFusion(a, { ...a, product: a.product }, baseDeps({ fuse }))).rejects.toMatchObject({ name: 'FusionRunError', code: 'same_creature' })
    expect(fuse).not.toHaveBeenCalled()
  })

  it('checkFusionPair explains every disabled state and is pure', () => {
    expect(checkFusionPair(side(0), side(1))).toEqual({ ok: true, reasons: [] })
    expect(checkFusionPair(side(2), side(2))).toMatchObject({ ok: false, code: 'same_creature' })
    expect(checkFusionPair(side(0), null)).toMatchObject({ ok: false, code: 'missing_asset' })
    expect(checkFusionPair(side(0), { ...side(1), cutout: undefined })).toMatchObject({ ok: false, code: 'missing_asset' })
    expect(checkFusionPair(side(0), { ...side(1), cutout: fakeImg(0, 10) })).toMatchObject({ ok: false, code: 'missing_asset' })
    const wrong = { ...side(1), product: side(2).product }
    const c = checkFusionPair(side(0), wrong)
    expect(c).toMatchObject({ ok: false, code: 'mismatch' })
    expect(c.reasons[0]).toMatch(/Slot B/)
  })

  it('rejects before the spirit is called when an asset is missing or mismatched', async () => {
    const fuse = vi.fn(fakeFuse())
    await expect(runFusion(side(0), { ...side(1), cutout: undefined }, baseDeps({ fuse }))).rejects.toMatchObject({ code: 'missing_asset' })
    await expect(runFusion(side(0), { ...side(1), product: side(2).product }, baseDeps({ fuse }))).rejects.toMatchObject({ code: 'mismatch' })
    expect(fuse).not.toHaveBeenCalled()
  })

  it('cancellation: before start, while the spirit is thinking, and while composing — always code "cancelled", parents intact', async () => {
    const a = side(0)
    const b = side(1)
    const before = [snapshot(a), snapshot(b)]

    const pre = new AbortController()
    pre.abort()
    const fuse1 = vi.fn(fakeFuse())
    await expect(runFusion(a, b, baseDeps({ fuse: fuse1 }), pre.signal)).rejects.toMatchObject({ code: 'cancelled' })
    expect(fuse1).not.toHaveBeenCalled()

    const mid = new AbortController()
    const slowFuse: NonNullable<FusionDeps['fuse']> = async (req, o) => {
      const r = await fakeFuse()(req, o)
      mid.abort() // the user pressed cancel while the answer was in flight
      return r
    }
    const compose2 = vi.fn(fakeCompose)
    await expect(runFusion(a, b, baseDeps({ fuse: slowFuse, compose: compose2 }), mid.signal)).rejects.toMatchObject({ code: 'cancelled' })
    expect(compose2).not.toHaveBeenCalled()

    const late = new AbortController()
    const abortingCompose: typeof composeFusion = async (...args) => {
      const r = await fakeCompose(...args)
      late.abort()
      return r
    }
    const events: string[] = []
    await expect(runFusion(a, b, baseDeps({ compose: abortingCompose, onProgress: (e) => events.push(e.stage) }), late.signal)).rejects.toMatchObject({ code: 'cancelled' })
    expect(events).not.toContain('creature')

    // spirit rejecting with its own ABORTED error is also a cancellation
    const abortedFuse: NonNullable<FusionDeps['fuse']> = async () => {
      throw Object.assign(new Error('Request was cancelled'), { code: 'ABORTED' })
    }
    await expect(runFusion(a, b, baseDeps({ fuse: abortedFuse }))).rejects.toMatchObject({ code: 'cancelled' })

    expect([snapshot(a), snapshot(b)]).toEqual(before)
  })

  it('failures leave both parents intact and surface a typed error', async () => {
    const a = side(4)
    const b = side(5)
    const before = [snapshot(a), snapshot(b)]
    const boom: NonNullable<FusionDeps['fuse']> = async () => {
      throw new Error('network on fire')
    }
    await expect(runFusion(a, b, baseDeps({ fuse: boom }))).rejects.toMatchObject({ code: 'concept_failed' })

    const junkConcept: NonNullable<FusionDeps['fuse']> = async () => ({ data: { concept: { name: '' }, cutPlan: {} } as unknown as FuseResponse, mode: 'live', latencyMs: 1 })
    await expect(runFusion(a, b, baseDeps({ fuse: junkConcept }))).rejects.toMatchObject({ code: 'concept_failed' })

    const alwaysEmpty: typeof composeFusion = async () => {
      throw new FusionError('The fused result is empty')
    }
    const e = await runFusion(a, b, baseDeps({ compose: alwaysEmpty })).catch((x) => x)
    expect(e).toBeInstanceOf(FusionRunError)
    expect(e.code).toBe('compose_failed')

    const badSeam: typeof composeFusion = async (...args) => ({ ...(await fakeCompose(...args)), seamPath: [{ x: 0.5, y: 0.5 }] })
    await expect(runFusion(a, b, baseDeps({ compose: badSeam }))).rejects.toMatchObject({ code: 'invalid_result' })

    expect([snapshot(a), snapshot(b)]).toEqual(before)
  })

  it('a valid plan that renders nothing is retried ONCE with the deterministic default split (F19), and reported', async () => {
    const calls: Array<{ forced: boolean | undefined }> = []
    const flaky: typeof composeFusion = async (iA, iB, plan, opts) => {
      calls.push({ forced: opts?.forceCollage })
      if (!opts?.forceCollage) throw new FusionError('The fused result is empty: both sources are fully transparent in the kept regions')
      return fakeCompose(iA, iB, plan, opts)
    }
    const validates: Array<Extract<FusionProgress, { stage: 'validate' }>> = []
    const r = await runFusion(side(0), side(1), baseDeps({ compose: flaky, onProgress: (e) => e.stage === 'validate' && validates.push(e) }))
    expect(calls).toEqual([{ forced: false }, { forced: true }])
    expect(r.fallback.used).toBe(true)
    expect(r.fallback.reasons.join(' ')).toMatch(/could not be rendered/)
    expect(r.style).toBe('collage')
    expect(validates.map((v) => v.usedDefault)).toEqual([false, true])
  })
})

/* ───────────── events, deps wiring ───────────── */

describe('runFusion: progress events and injected deps', () => {
  it('emits concept -> cutPlan -> validate -> combine -> creature in order, with real data, and survives a throwing listener', async () => {
    const seen: FusionProgress[] = []
    const r = await runFusion(side(6), side(7), baseDeps({ onProgress: (e) => (seen.push(e), void (() => { throw new Error('ui bug') })()) }))
    expect(seen.map((e) => e.stage)).toEqual(['concept', 'cutPlan', 'validate', 'combine', 'creature'])
    const [concept, cut, validate, combine, creature] = seen
    expect(concept).toMatchObject({ stage: 'concept', spirit: { mode: 'offline', fallbackReason: 'fake' } })
    expect(cut.stage === 'cutPlan' && (cut.raw as FusionCutPlan).version).toBe(1)
    expect(validate).toMatchObject({ stage: 'validate', ok: true, usedDefault: false, errors: [] })
    expect(combine.stage === 'combine' && combine.seamPath).toEqual(r.seamPath)
    expect(combine.stage === 'combine' && combine.polygon).toEqual(r.polygon)
    expect(creature.stage === 'creature' && creature.creature).toEqual(r.creature)
    expect(r.spirit.mode).toBe('offline') // must stay labelled
  })

  it('invalid plans surface the validation errors in the validate event', async () => {
    const seen: FusionProgress[] = []
    await runFusion(side(0), side(1), baseDeps({ fuse: fakeFuse('broken-seam'), onProgress: (e) => seen.push(e) }))
    const v = seen.find((e) => e.stage === 'validate')
    expect(v).toMatchObject({ ok: false, usedDefault: true })
    expect(v?.stage === 'validate' && v.errors.length).toBeGreaterThan(0)
  })

  it('uses the injected blend (called with the parents, the B weight and the concept card) and the brand reaches /fuse', async () => {
    const blend = vi.fn(() => ({
      personalityCardId: 'shy-ghost' as const,
      sliders: { drama: 1, sass: 2, energy: 3, spookiness: 4 },
      voiceConfig: { engine: 'webspeech' as const, rate: 1.1, pitch: 0.9, language: 'en' as const },
      appearance: { eyeStyle: 'spiral' as const, mouthStyle: 'fangs' as const, accessories: ['crown'], accent: '#112233' },
      catchphrase: 'stitched!',
      cursedVariant: false,
      writingStyle: 'test style',
      animation: { blinkIntervalMs: [1, 2] as [number, number], breathRateHz: 1, breathAmp: 1, idleSway: 1, squashResponse: 1, gazeSpeed: 1, eyeStyle: 'spiral' as const, mouthStyle: 'fangs' as const },
      dominant: 'b' as const,
    }))
    const fuse = vi.fn(fakeFuse())
    const brand = { id: 'brand_1', name: 'Test Brand', tone: 'dry', rules: [], bannedWords: [], facts: [], restrictions: [], requireHumanApproval: false }
    const a = side(8)
    const b = side(9)
    const r = await runFusion(a, b, baseDeps({ blend: blend as never, fuse, brand }))
    expect(blend).toHaveBeenCalledTimes(1)
    const call = blend.mock.calls[0] as unknown as [{ id: string }, { id: string }, number, { personalityCardId: string }]
    expect(call[0].id).toBe(a.creature.id)
    expect(call[1].id).toBe(b.creature.id)
    expect(call[2]).toBe(r.blend.weight)
    expect(call[3]).toEqual({ personalityCardId: r.concept.personalityCardId })
    expect(r.creature).toMatchObject({ personalityCardId: 'shy-ghost', catchphrase: 'stitched!', sliders: { drama: 1, sass: 2, energy: 3, spookiness: 4 } })
    expect(r.blend.writingStyle).toBe('test style')
    const req = fuse.mock.calls[0][0]
    expect(req.brand?.id).toBe('brand_1')
    expect(req.a.name).toBe(a.creature.name)
    expect(req.b.identity.category).toBe(b.product.identity.category)
  })

  it('default deps: the real Spirit client answers (labelled offline when the router is unreachable) and the real blend runs', async () => {
    const r = await runFusion(side(0), side(1), { compose: fakeCompose, ...det() })
    expect(r.spirit.mode).toBe('offline')
    expect(r.spirit.fallbackReason).toBeTruthy()
    expect(r.concept.features).toHaveLength(3)
    expect(CreatureSchema.safeParse(r.creature).success).toBe(true)
    expect(fuseSeed({ a: { name: side(0).creature.name, personality: side(0).creature.personalityCardId, identity: side(0).product.identity }, b: { name: side(1).creature.name, personality: side(1).creature.personalityCardId, identity: side(1).product.identity } })).toBeTruthy()
  }, 20_000)
})
