/**
 * Animator invariants: determinism (same seed + inputs ⇒ same pose), documented ranges, seeded blink schedule,
 * speech stops with the audio, sleep closes the eyes, pokes squash, reduced motion never bounces,
 * viseme interpolation stays inside the 9 shapes (CLAUDE.md §15.2, docs/06 §5.9).
 */
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { VISEME_IDS, type VisemeKey, type VisemeTimeline } from '../contracts'
import { EMOTIONS, PERSONALITY_IDS } from '@shared/schemas'
import { blinkInterval, createAnimator, visemeShapeAt, type AnimatorInputs, type RigPose } from './animator'
import { FACE_RANGES, VISEME_SHAPES } from './face'
import { motionFor, resolveMotion } from './motion'

const T = 60_000
function ok(cond: boolean, msg: () => string): void {
  if (!cond) throw new Error(msg())
}

const stepArb = fc.record({
  dt: fc.integer({ min: 0, max: 120 }),
  emotion: fc.option(fc.constantFrom(...EMOTIONS), { nil: undefined }),
  pointer: fc.option(fc.record({ x: fc.double({ min: -2, max: 2, noNaN: true }), y: fc.double({ min: -2, max: 2, noNaN: true }) }), { nil: null }),
  poke: fc.boolean().map((b) => (b ? 1 : undefined)),
  awake: fc.option(fc.boolean(), { nil: undefined }),
  cursed: fc.boolean(),
  speak: fc.option(fc.record({ viseme: fc.constantFrom(...VISEME_IDS), open: fc.double({ min: 0, max: 1, noNaN: true }) }), { nil: null }),
})

type Step = typeof stepArb extends fc.Arbitrary<infer T> ? T : never

const runSeq = (seed: number, personality: (typeof PERSONALITY_IDS)[number], steps: Step[], reduced = false): RigPose[] => {
  const a = createAnimator({ seed, motion: motionFor(personality), reducedMotion: reduced })
  let t = 0
  return steps.map((s, i) => {
    t += s.dt
    const inputs: AnimatorInputs = {
      emotion: s.emotion,
      pointer: s.pointer,
      poke: s.poke,
      awake: s.awake,
      cursed: s.cursed,
      speech: s.speak ? { elapsedMs: i * 16, sample: { viseme: s.speak.viseme, mouthOpen: s.speak.open, wordIndex: i % 5 } } : null,
    }
    return a.update(t, inputs)
  })
}

const seqArb = fc.record({
  seed: fc.integer(),
  personality: fc.constantFrom(...PERSONALITY_IDS),
  steps: fc.array(stepArb, { minLength: 1, maxLength: 60 }),
})

describe('createAnimator', () => {
  it('is deterministic: same seed + same input sequence ⇒ identical poses', () => {
    fc.assert(
      fc.property(seqArb, ({ seed, personality, steps }) => {
        const a = runSeq(seed, personality, steps)
        const b = runSeq(seed, personality, steps)
        expect(JSON.stringify(a)).toBe(JSON.stringify(b))
      }),
      { numRuns: 80 },
    )
  }, T)

  it('keeps every pose channel finite and inside its documented range', () => {
    fc.assert(
      fc.property(seqArb, fc.boolean(), ({ seed, personality, steps }, reduced) => {
        for (const p of runSeq(seed, personality, steps, reduced)) {
          for (const [k, v, lo, hi] of [
            ['squash', p.squash, -1, 1],
            ['lean', p.lean, -1, 1],
            ['breath', p.breath, 0, 1],
            ['blink', p.blink, 0, 1],
            ['awake', p.awake, 0, 1],
            ['mouthOpen', p.mouthOpen, 0, 1],
            ['wobble', p.wobble, -1, 1],
            ['hop', p.hop, 0, 0.12],
            ['turn', p.turn, -1, 1],
            ['cursedLevel', p.cursedLevel, 0, 1],
          ] as const)
            ok(Number.isFinite(v) && v >= lo - 1e-9 && v <= hi + 1e-9, () => `${k}=${v}`)
          ok(Math.hypot(p.lookAt.x, p.lookAt.y) <= 1 + 1e-9, () => 'lookAt outside unit disk')
          ok(Number.isFinite(p.wobblePhase), () => 'wobblePhase')
          for (const e of p.face.eyes) ok(e.open >= 0 && e.open <= 1 && e.scale <= FACE_RANGES.eye.scale[1] + 1e-9, () => 'eye range')
          ok(p.face.mouth.width >= FACE_RANGES.mouth.width[0] - 1e-9 && p.face.mouth.width <= FACE_RANGES.mouth.width[1] + 1e-9, () => 'mouth width')
        }
      }),
      { numRuns: 80 },
    )
  }, T)

  it('different seeds blink at different times', () => {
    const blinks = (seed: number) => {
      const a = createAnimator({ seed })
      const out: number[] = []
      for (let t = 0; t <= 20000; t += 20) out.push(a.update(t).blink > 0.5 ? 1 : 0)
      return out.join('')
    }
    expect(blinks(1)).not.toBe(blinks(2))
    expect(blinks(1)).toBe(blinks(1))
  })

  it('blinks with intervals inside the personality range (scaled by blinkScale)', () => {
    fc.assert(
      fc.property(fc.integer(), fc.integer({ min: 0, max: 5000 }), fc.constantFrom(...PERSONALITY_IDS), (seed, k, id) => {
        const m = motionFor(id)
        const i = blinkInterval(seed >>> 0, k, m)
        expect(i).toBeGreaterThanOrEqual(m.blinkIntervalMs[0] / m.blinkScale - 1e-6)
        expect(i).toBeLessThanOrEqual(m.blinkIntervalMs[1] / m.blinkScale + 1e-6)
      }),
      { numRuns: 300 },
    )
    // and it actually blinks: within 12 s there are several closed frames
    const a = createAnimator({ seed: 7, motion: motionFor('nervous-intern') })
    let closed = 0
    for (let t = 0; t <= 12000; t += 10) if (a.update(t).face.eyes[0].open < 0.05) closed++
    expect(closed).toBeGreaterThan(3)
  })

  it('stops speaking when the audio stops (mouth back to rest within 200 ms)', () => {
    const a = createAnimator({ seed: 3, motion: resolveMotion({}) })
    let t = 0
    const speaking = (t: number) => ({ speech: { elapsedMs: t, sample: { viseme: 'open' as const, mouthOpen: 1, wordIndex: 0 } } })
    for (; t < 600; t += 16) a.update(t, speaking(t))
    expect(a.update(t, speaking(t)).face.mouth.open).toBeGreaterThan(0.5)
    t += 16
    const stopAt = t
    let p = a.update(t, { speech: null })
    for (; t < stopAt + 200; t += 16) p = a.update(t, { speech: null })
    expect(p.face.mouth.open).toBeLessThan(0.05)
    expect(p.viseme).toBe('rest')
  })

  it('closes the eyes when put to sleep and opens them again on wake', () => {
    const a = createAnimator({ seed: 5 })
    let p = a.update(0)
    for (let t = 0; t <= 2500; t += 16) p = a.update(t, { awake: false })
    expect(p.awake).toBeLessThan(0.02)
    expect(p.face.eyes[0].open).toBe(0)
    for (let t = 2500; t <= 4500; t += 16) p = a.update(t, { awake: true })
    expect(p.awake).toBeGreaterThan(0.98)
  })

  it('squashes right after a poke, and never bounces with reduced motion', () => {
    const quiet = resolveMotion({ idleSway: 0, jitter: 0, bounce: 0, float: 0, breathAmp: 0 })
    const a = createAnimator({ seed: 9, motion: quiet })
    a.update(0)
    a.update(1000, { poke: 1 })
    const dip = a.update(1080).squash
    expect(dip).toBeLessThan(-0.3)
    // springy: rebounds into a stretch later
    let maxAfter = -1
    for (let t = 1100; t < 1800; t += 10) maxAfter = Math.max(maxAfter, a.update(t).squash)
    expect(maxAfter).toBeGreaterThan(0.05)

    const r = createAnimator({ seed: 9, motion: quiet, reducedMotion: true })
    r.update(0)
    r.update(1000, { poke: 1 })
    let maxR = -1
    let minR = 1
    for (let t = 1000; t < 3000; t += 10) {
      const s = r.update(t).squash
      maxR = Math.max(maxR, s)
      minR = Math.min(minR, s)
    }
    expect(maxR).toBeLessThanOrEqual(1e-9)
    expect(minR).toBeGreaterThan(-0.4)
  })

  it('survives time going backwards (reel scrubbing)', () => {
    const a = createAnimator({ seed: 11 })
    a.update(5000)
    const p = a.update(100)
    expect(Number.isFinite(p.squash)).toBe(true)
    expect(p.tMs).toBe(100)
  })
})

/* ───────── viseme interpolation bounds ───────── */

const timelineArb: fc.Arbitrary<VisemeTimeline> = fc
  .array(fc.record({ viseme: fc.constantFrom(...VISEME_IDS), ms: fc.integer({ min: 30, max: 300 }) }), { minLength: 1, maxLength: 30 })
  .map((segs) => {
    let t = 0
    return segs.map((s, i): VisemeKey => {
      const k = { viseme: s.viseme, startMs: t, endMs: t + s.ms, wordIndex: i }
      t += s.ms
      return k
    })
  })

describe('visemeShapeAt', () => {
  const keys = ['open', 'width', 'smile', 'round', 'teeth', 'tongue'] as const
  const lo = Object.fromEntries(keys.map((k) => [k, Math.min(...VISEME_IDS.map((v) => VISEME_SHAPES[v][k]))]))
  const hi = Object.fromEntries(keys.map((k) => [k, Math.max(...VISEME_IDS.map((v) => VISEME_SHAPES[v][k]))]))

  it('stays inside the convex hull of the 9 shapes and lands exactly on the target after 40 ms', () => {
    fc.assert(
      fc.property(timelineArb, fc.double({ min: -100, max: 10000, noNaN: true }), (tl, t) => {
        const { shape } = visemeShapeAt(tl, t)
        for (const k of keys) ok(shape[k] >= lo[k]! - 1e-9 && shape[k] <= hi[k]! + 1e-9, () => `${k}=${shape[k]}`)
        for (const seg of tl) {
          if (seg.endMs - seg.startMs <= 45) continue
          const mid = visemeShapeAt(tl, seg.startMs + 41).shape
          for (const k of keys) ok(Math.abs(mid[k] - VISEME_SHAPES[seg.viseme][k]) < 1e-9, () => `not settled on ${seg.viseme}.${k}`)
        }
      }),
      { numRuns: 200 },
    )
  }, T)

  it('is rest outside the timeline', () => {
    const tl: VisemeTimeline = [{ viseme: 'open', startMs: 0, endMs: 100, wordIndex: 0 }]
    expect(visemeShapeAt(tl, 150).viseme).toBe('rest')
    expect(visemeShapeAt(tl, -5).viseme).toBe('rest')
  })
})
