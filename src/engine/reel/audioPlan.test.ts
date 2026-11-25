import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { REEL_FORMATS } from '@shared/schemas'
import { makeTestPlan } from './__fixtures__/plan'
import { describeAudio } from './plan'
import { planAudio, planMusic } from './audioPlan'

describe('planMusic', () => {
  it('is deterministic and ordered, with every note inside the reel', () => {
    fc.assert(
      fc.property(fc.constantFrom(...REEL_FORMATS), fc.integer({ min: 5000, max: 32_000 }), fc.integer(), (format, total, seed) => {
        const a = planMusic(format, total, seed)
        expect(planMusic(format, total, seed)).toEqual(a)
        expect(a.length).toBeGreaterThan(0)
        a.forEach((e, i) => {
          expect(e.tMs).toBeGreaterThanOrEqual(0)
          expect(e.tMs).toBeLessThan(total)
          expect(e.durMs).toBeGreaterThan(0)
          if (i > 0) expect(e.tMs).toBeGreaterThanOrEqual((a[i - 1] as { tMs: number }).tMs)
        })
      }),
    )
  })
})

describe('planAudio', () => {
  it('schedules SFX on every transition, a sting on the end card and no dialogue without buffers', () => {
    const plan = makeTestPlan('roast_battle', 'question')
    const s = planAudio(plan)
    expect(s.dialogue).toEqual([])
    expect(s.duck).toEqual([])
    expect(s.sfx.some((e) => e.kind === 'sting')).toBe(true)
    expect(s.sfx.some((e) => e.kind === 'glitch')).toBe(true) // sample scene 2 enters via glitch
    expect(s.sfx.some((e) => e.kind === 'stitch-tick')).toBe(true)
    for (const e of s.sfx) {
      expect(e.tMs).toBeGreaterThanOrEqual(0)
      expect(e.tMs).toBeLessThanOrEqual(s.totalMs)
    }
  })

  it('schedules and ducks dialogue only for scenes that actually have an AudioBuffer', () => {
    const plan = makeTestPlan('roast_battle', 'question')
    const fake = { duration: 2 } as AudioBuffer
    plan.dialogueBuffers[1] = fake
    plan.dialogueBuffers[3] = fake
    const s = planAudio(plan)
    expect(s.dialogue.map((d) => d.sceneIndex)).toEqual([1, 3])
    expect(s.duck).toHaveLength(2)
    for (const d of s.dialogue) {
      const sc = plan.timeline.scenes[d.sceneIndex]!
      expect(d.startMs).toBe(sc.speechStartMs)
      expect(d.stopMs).toBeLessThanOrEqual(sc.endMs)
    }
  })

  it('same plan twice gives the same schedule', () => {
    expect(planAudio(makeTestPlan('customer_qa', 'joke'))).toEqual(planAudio(makeTestPlan('customer_qa', 'joke')))
  })
})

describe('describeAudio (honest UI text)', () => {
  it('says plainly when there is no spoken audio', () => {
    const a = describeAudio(6, 0)
    expect(a.dialogueMode).toBe('none')
    expect(a.note).toMatch(/cannot be captured/i)
  })
  it('distinguishes partial and recorded', () => {
    expect(describeAudio(6, 3).dialogueMode).toBe('partial')
    expect(describeAudio(6, 6).dialogueMode).toBe('recorded')
    expect(describeAudio(0, 0).dialogueMode).toBe('none')
  })
})
