import { afterEach, describe, expect, it, vi } from 'vitest'
import { HOOK_STYLES } from '@shared/schemas'
import { SAMPLE_FORMATS } from '@/rituals/lab/reel/sampleScripts'
import { makeFakeCtx } from './__fixtures__/fakeCtx'
import { makeTestPlan, TEST_CREATURES } from './__fixtures__/plan'
import { buildReelPlan } from './plan'
import { makeSampleScript } from '@/rituals/lab/reel/sampleScripts'
import { layoutCaptionGroup, CAPTION_MAX_W } from './captions'
import { renderFrame } from './renderer'
import { REEL_W } from './types'

afterEach(() => vi.restoreAllMocks())

const frameLog = (plan: ReturnType<typeof makeTestPlan>, t: number, w = 1080) => {
  const f = makeFakeCtx(w, Math.round((w * 16) / 9))
  renderFrame(f.ctx, t, plan)
  return f.log
}

describe('renderFrame determinism (preview == export)', () => {
  it('draws the identical call sequence for the same t, regardless of history', () => {
    const plan = makeTestPlan('roast_battle', 'shock')
    const times = [0, 400, 1800, 4150, 7700, 11_000, 15_333, 19_000, 21_500, plan.timeline.totalMs - 1]
    const first = times.map((t) => frameLog(plan, t))
    // render in a different order, with unrelated frames in between
    const second = [...times].reverse().map((t) => frameLog(plan, t)).reverse()
    times.forEach((_, i) => expect(second[i]).toEqual(first[i]))
  })

  it('never touches Math.random or Date.now', () => {
    const rnd = vi.spyOn(Math, 'random')
    const now = vi.spyOn(Date, 'now')
    const plan = makeTestPlan('fusion_birth', 'joke')
    for (let t = 0; t < plan.timeline.totalMs; t += 997) frameLog(plan, t)
    expect(rnd).not.toHaveBeenCalled()
    expect(now).not.toHaveBeenCalled()
  })

  it('different times draw different pictures', () => {
    const plan = makeTestPlan()
    expect(frameLog(plan, 1000)).not.toEqual(frameLog(plan, 9000))
  })

  it('preview-size and export-size canvases only differ by the scale transform', () => {
    const plan = makeTestPlan()
    const big = frameLog(plan, 5000, 1080)
    const small = frameLog(plan, 5000, 540)
    expect(small.length).toBe(big.length)
    // call #1 is save(), call #2 sets the scale; everything after it is identical
    expect(big[1]).toBe('setTransform(1,0,0,1,0,0)')
    expect(small[1]).toBe('setTransform(0.5,0,0,0.5,0,0)')
    expect([...small.slice(0, 1), ...small.slice(2)]).toEqual([...big.slice(0, 1), ...big.slice(2)])
  })
})

describe('renderFrame smoke: every format × hook style × (scene, transition, end card) runs without throwing', () => {
  for (const f of SAMPLE_FORMATS) {
    for (const hook of HOOK_STYLES) {
      it(`${f.id} / ${hook}`, () => {
        const creatures = f.creatures === 1 ? TEST_CREATURES.slice(0, 1) : TEST_CREATURES
        const plan = buildReelPlan(makeSampleScript(f.id, hook), creatures, { brand: { name: 'Test Brand', tagline: 'A tagline', cta: 'Go' } })
        const tl = plan.timeline
        const probe = new Set<number>([0, 1, 2399, 2400, tl.totalMs - 1, tl.totalMs])
        for (const s of tl.scenes) {
          probe.add(s.startMs + 1)
          probe.add(s.speechStartMs + 200)
          probe.add(s.endMs - 1)
        }
        for (const tr of tl.transitions) for (const p of [0.01, 0.25, 0.5, 0.75, 0.99]) probe.add(tr.startMs + tr.ms * p)
        for (const t of probe) {
          const log = frameLog(plan, t)
          expect(log.length).toBeGreaterThan(20)
          // a NaN anywhere in the draw stream means a broken layout
          expect(log.filter((l) => l.includes('NaN'))).toEqual([])
        }
      })
    }
  }
})

describe('caption words never fuse', () => {
  it('neighbouring words on a line keep a gap wider than their 0.22em outline', () => {
    for (const f of SAMPLE_FORMATS) {
      const plan = makeTestPlan(f.id, 'shock')
      const { ctx } = makeFakeCtx()
      for (const s of plan.timeline.scenes) {
        for (const g of s.groups) {
          const lay = layoutCaptionGroup(ctx, g)
          lay.words.forEach((w, i) => {
            const next = lay.words[i + 1]
            if (!next || next.y !== w.y) return // different line
            expect(next.x - next.w / 2 - (w.x + w.w / 2)).toBeGreaterThan(lay.fontSize * 0.22)
          })
        }
      }
    }
  })
})

describe('captions never clip', () => {
  it('every caption page fits the safe width at the chosen font size', () => {
    for (const f of SAMPLE_FORMATS) {
      const plan = makeTestPlan(f.id, 'question')
      const { ctx } = makeFakeCtx()
      for (const s of plan.timeline.scenes) {
        for (const g of s.groups) {
          const lay = layoutCaptionGroup(ctx, g)
          for (const w of lay.words) {
            expect(w.x - w.w / 2).toBeGreaterThanOrEqual((REEL_W - CAPTION_MAX_W) / 2 - 1)
            expect(w.x + w.w / 2).toBeLessThanOrEqual((REEL_W + CAPTION_MAX_W) / 2 + 1)
          }
        }
      }
    }
  })
})
