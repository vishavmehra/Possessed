/**
 * Fusion Birth in the reel engine: the cast rule (parents on the table, then the newborn alone), the end card, the
 * timeline of the offline script in every language, and the guarantee that preview and export draw the same picture.
 */
import { describe, expect, it, vi } from 'vitest'
import fc from 'fast-check'
import { HOOK_STYLES, LANGUAGES, ScriptRequest, type HookStyle, type Language, type ReelScript } from '@shared/schemas'
import { newbornBrief, offlineScript } from '@shared/offline/script'
import { makeSampleScript } from '@/rituals/lab/reel/sampleScripts'
import { castFor, castIndices, endCardIndices, hasFusionCast, NEWBORN_SLOT, newbornOnStage } from './cast'
import { makeFakeCtx } from './__fixtures__/fakeCtx'
import { buildReelPlan } from './plan'
import { creatureRect, renderFrame } from './renderer'
import { planAudio } from './audioPlan'
import { FUSION_STITCH_MS, TRANSITION_BASE_MS } from './timing'
import type { ReelCreatureSlot, ReelPlan } from './types'

const identity = (category: string, productName: string) => ({
  category,
  productName,
  colors: ['#cc2200'],
  likelyUse: 'sauce',
  visualDescription: 'a bottle',
  productFacts: [],
  confidence: 0.8,
  faceAnchor: { x: 0.5, y: 0.4, scale: 0.3, rotation: 0 },
  defaultPersonality: 'dramatic-diva',
})
const parents = [
  { name: 'Rouge', personality: 'dramatic-diva', identity: identity('ketchup bottle', 'Ketchup') },
  { name: 'Volt', personality: 'hype-monster', identity: identity('energy drink', 'Volt Can') },
]
const newborn = { name: 'Ketch-Up', tagline: 'Ketchup with a jolt.', pitch: 'A sauce bottle that thinks it is a battery.' }

const script = (hookStyle: HookStyle = 'joke', language: Language = 'en', solo = false): ReelScript =>
  offlineScript(
    ScriptRequest.parse({
      format: 'fusion_birth',
      hookStyle,
      language,
      creatures: solo ? [{ name: 'Ketch-Up', personality: 'dramatic-diva', identity: identity('ketchup bottle + energy drink', 'Ketch-Up') }] : parents,
      brief: newbornBrief(newborn),
    }),
  )

/** slots whose renderers only count their draws */
const spySlots = (n: number) => {
  const draws: number[][] = Array.from({ length: n }, () => [])
  const slots: ReelCreatureSlot[] = Array.from({ length: n }, (_, i) => ({
    id: `slot${i}`,
    name: ['Rouge', 'Volt', 'Ketch-Up'][i] ?? `c${i}`,
    accent: ['#FF2E63', '#FF7A1A', '#B6FF3B'][i] ?? '#8B5CF6',
    renderer: { draw: (_c, rect) => draws[i]!.push(rect.x), dispose: () => undefined },
  }))
  return { slots, draws }
}

const planOf = (s: ReelScript, n: number) => buildReelPlan(s, spySlots(n).slots, { brand: { name: 'Ketch-Up', tagline: 'A fictional fusion concept' } })

describe('the Fusion Birth script, on the clock', () => {
  it('fits every line in its scene for every hook and language, with and without the parents (no sped-up speech)', () => {
    for (const solo of [false, true]) {
      for (const h of HOOK_STYLES) {
        for (const l of LANGUAGES) {
          const plan = planOf(script(h, l, solo), solo ? 1 : 3)
          expect(plan.timeline.warnings, `${solo ? 'solo' : 'trio'} ${h} ${l}`).toEqual([])
          expect(plan.timeline.totalMs).toBeGreaterThanOrEqual(15_000)
          expect(plan.timeline.totalMs).toBeLessThanOrEqual(30_000)
        }
      }
    }
  })

  it('enters the newborn through the stitch, with lightning (flash) before it', () => {
    const plan = planOf(script(), 3)
    const first = plan.timeline.scenes.findIndex((s) => s.speaker === NEWBORN_SLOT)
    expect(first).toBeGreaterThan(0)
    expect(plan.timeline.scenes[first]!.transition).toBe('stitch')
    expect(plan.timeline.transitions.find((t) => t.toIndex === first)!.ms).toBeGreaterThan(0)
    expect(plan.timeline.scenes.slice(0, first).some((s) => s.transition === 'flash')).toBe(true)
    expect(plan.timeline.scenes.slice(first).every((s) => s.speaker === NEWBORN_SLOT)).toBe(true)
  })

  it('the music bed and sound effects are the Fusion Birth ones, and the stitch ticks land on the reveal', () => {
    const plan = planOf(script(), 3)
    const audio = planAudio(plan)
    expect(plan.theme.backdrop).toBe('lab')
    expect(audio.sfx.filter((e) => e.kind === 'stitch-tick').length).toBeGreaterThanOrEqual(6)
    expect(audio.sfx.some((e) => e.kind === 'zap')).toBe(true)
    expect(audio.music.some((e) => e.voice === 'pad')).toBe(true)
  })
})

describe('the stitch is the climax', () => {
  it('a Fusion Birth stitch runs longer than the quick wipe other formats use, and the stitch ticks stretch with it', () => {
    const plan = planOf(script(), 3)
    const into = plan.timeline.transitions.find((t) => t.kind === 'stitch')!
    expect(into.ms).toBe(FUSION_STITCH_MS)
    expect(FUSION_STITCH_MS).toBeGreaterThan(TRANSITION_BASE_MS.stitch)
    const ticks = planAudio(plan).sfx.filter((e) => e.kind === 'stitch-tick')
    expect(ticks[ticks.length - 1]!.tMs - ticks[0]!.tMs).toBeGreaterThan(TRANSITION_BASE_MS.stitch * 0.7)
    // the lab's roast sample also stitches (scene 5): it keeps the quick wipe
    const roast = planOf(makeSampleScript('roast_battle', 'joke'), 2)
    const quick = roast.timeline.transitions.filter((t) => t.kind === 'stitch')
    expect(quick.length).toBeGreaterThan(0)
    expect(quick.every((t) => t.ms <= TRANSITION_BASE_MS.stitch)).toBe(true)
  })

  it('the seam is drawn with sparks in the lab and only there, the same for the same time', () => {
    const fusion = planOf(script(), 3)
    const tr = fusion.timeline.transitions.find((t) => t.kind === 'stitch')!
    const at = tr.startMs + tr.ms * 0.5
    const lab = makeFakeCtx()
    renderFrame(lab.ctx, at, fusion)
    const again = makeFakeCtx()
    renderFrame(again.ctx, at, fusion)
    expect(again.log).toEqual(lab.log)
    const sparks = (log: string[]) => log.filter((l) => l.startsWith('lineWidth=3.5')).length
    expect(sparks(lab.log)).toBeGreaterThan(8)
    const roast = planOf(makeSampleScript('roast_battle', 'joke'), 2)
    const rt = roast.timeline.transitions.find((t) => t.kind === 'stitch')!
    const arena = makeFakeCtx()
    renderFrame(arena.ctx, rt.startMs + rt.ms * 0.5, roast)
    expect(sparks(arena.log)).toBeLessThan(sparks(lab.log))
  })

  it('the lab lets the newborn rise taller than a creature in any other backdrop', () => {
    const fusion = planOf(script(), 3)
    const alone = castFor(fusion, fusion.timeline.scenes.find((s) => s.speaker === NEWBORN_SLOT)!).plan
    const roastSolo = planOf(offlineScript(ScriptRequest.parse({ format: 'product_confession', hookStyle: 'joke', language: 'en', creatures: [parents[0]] })), 1)
    expect(creatureRect(alone, 0, 1).h).toBeGreaterThan(creatureRect(roastSolo, 0, 1).h)
  })
})

describe('the end card call to action', () => {
  const endLog = (cta: string) => {
    const base = script()
    const plan = buildReelPlan({ ...base, callToAction: cta }, spySlots(3).slots, { brand: { name: 'Ketch-Up', cta } })
    const f = makeFakeCtx()
    renderFrame(f.ctx, plan.timeline.endCard.startMs + 1500, plan)
    return f.log.filter((l) => l.startsWith('fillText('))
  }
  it('a short one stays on one line', () => {
    expect(endLog('Scan the pack.').filter((l) => l.includes('SCAN THE PACK.'))).toHaveLength(1)
  })
  it('a long one takes two lines and every word is still on the card', () => {
    const cta = 'Comment which two products we should stitch next, then scan the pack'
    const drawn = endLog(cta).join(' ')
    for (const w of ['COMMENT', 'STITCH', 'NEXT,', 'PACK']) expect(drawn).toContain(w)
  })
})

describe('who is on stage', () => {
  it('only a three-creature Fusion Birth has a cast rule', () => {
    expect(hasFusionCast(planOf(script(), 3))).toBe(true)
    expect(hasFusionCast(planOf(script('joke', 'en', true), 1))).toBe(false)
    expect(hasFusionCast(planOf(script(), 2))).toBe(false)
  })

  it('other formats and two-creature reels draw every creature, through the very same objects', () => {
    const roast = planOf(offlineScript(ScriptRequest.parse({ format: 'roast_battle', hookStyle: 'joke', language: 'en', creatures: parents })), 2)
    for (const scene of roast.timeline.scenes) {
      const c = castFor(roast, scene)
      expect(c.plan).toBe(roast)
      expect(c.scene).toBe(scene)
    }
    expect(endCardIndices(roast)).toEqual([0, 1])
    const solo = planOf(script('joke', 'en', true), 1)
    expect(endCardIndices(solo)).toEqual([0])
  })

  it('the parents share the table until the newborn speaks, then the newborn is alone, also on the end card', () => {
    const plan = planOf(script(), 3)
    for (const scene of plan.timeline.scenes) {
      const idx = castIndices(plan, scene)
      if (scene.speaker === NEWBORN_SLOT) {
        expect(idx).toEqual([NEWBORN_SLOT])
        expect(newbornOnStage(plan, scene)).toBe(true)
        const c = castFor(plan, scene)
        expect(c.plan.creatures.map((x) => x.name)).toEqual(['Ketch-Up'])
        expect(c.scene.speaker).toBe(0)
      } else {
        expect(idx).toEqual([0, 1])
        const c = castFor(plan, scene)
        expect(c.plan.creatures.map((x) => x.name)).toEqual(['Rouge', 'Volt'])
        expect(c.scene.speaker).toBe(scene.speaker)
      }
    }
    expect(endCardIndices(plan)).toEqual([NEWBORN_SLOT])
  })

  it('what the renderer actually draws: parents (two bodies) before the reveal, the newborn (one body) after, never all three', () => {
    const { slots, draws } = spySlots(3)
    const plan = buildReelPlan(script(), slots, { brand: { name: 'Ketch-Up' } })
    const reveal = plan.timeline.scenes.find((s) => s.speaker === NEWBORN_SLOT)!
    const before = plan.timeline.scenes[reveal.index - 1]!
    const count = () => draws.map((d) => d.length)

    renderFrame(makeFakeCtx().ctx, before.startMs + before.durationMs / 2, plan)
    expect(count()).toEqual([1, 1, 0])
    renderFrame(makeFakeCtx().ctx, reveal.startMs + reveal.durationMs / 2, plan)
    expect(count()).toEqual([1, 1, 1])
    renderFrame(makeFakeCtx().ctx, plan.timeline.endCard.startMs + 900, plan)
    expect(count()).toEqual([1, 1, 2])
  })

  it('the newborn stands where one creature stands, the parents where two stand', () => {
    const plan = planOf(script(), 3)
    const alone = castFor(plan, plan.timeline.scenes.find((s) => s.speaker === NEWBORN_SLOT)!).plan
    expect(creatureRect(alone, 0, alone.creatures.length).w).toBe(780)
    const pair = castFor(plan, plan.timeline.scenes[0]!).plan
    expect(creatureRect(pair, 0, pair.creatures.length).w).toBe(520)
  })
})

describe('renderFrame stays deterministic for Fusion Birth (preview == export)', () => {
  const frames = (plan: ReelPlan) => {
    const t = plan.timeline
    const probe = new Set<number>([0, 1, t.totalMs - 1, t.totalMs])
    for (const s of t.scenes) [s.startMs + 1, s.speechStartMs + 200, s.endMs - 1].forEach((x) => probe.add(x))
    for (const tr of t.transitions) for (const p of [0.01, 0.25, 0.5, 0.75, 0.99]) probe.add(tr.startMs + tr.ms * p)
    return [...probe]
  }

  it('same time, same draw calls, in any order, with no NaN and no Math.random or Date.now', () => {
    const rnd = vi.spyOn(Math, 'random')
    const now = vi.spyOn(Date, 'now')
    for (const solo of [false, true]) {
      const plan = planOf(script('shock', 'hinglish', solo), solo ? 1 : 3)
      const times = frames(plan)
      const log = (t: number) => {
        const f = makeFakeCtx()
        renderFrame(f.ctx, t, plan)
        return f.log
      }
      const first = times.map(log)
      const second = [...times].reverse().map(log).reverse()
      times.forEach((_, i) => {
        expect(second[i]).toEqual(first[i])
        expect(first[i]!.length).toBeGreaterThan(20)
        expect(first[i]!.filter((l) => l.includes('NaN'))).toEqual([])
      })
    }
    expect(rnd).not.toHaveBeenCalled()
    expect(now).not.toHaveBeenCalled()
    vi.restoreAllMocks()
  })

  it('an export-size and a preview-size canvas differ only by the scale', () => {
    const plan = planOf(script(), 3)
    const at = plan.timeline.scenes[4]!.startMs + 800
    const big = makeFakeCtx(1080, 1920)
    const small = makeFakeCtx(540, 960)
    renderFrame(big.ctx, at, plan)
    renderFrame(small.ctx, at, plan)
    expect(small.log.length).toBe(big.log.length)
    expect([...small.log.slice(0, 1), ...small.log.slice(2)]).toEqual([...big.log.slice(0, 1), ...big.log.slice(2)])
  })
})

describe('cast rule (property)', () => {
  it('for any speaker pattern the drawn cast is a non-empty subset, the speaker is always on stage and the index is valid', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 3 }), { minLength: 2, maxLength: 8 }), (speakers) => {
        const base = script()
        const s: ReelScript = { ...base, scenes: speakers.map((speaker, i) => ({ ...base.scenes[i % base.scenes.length]!, sceneNumber: i + 1, speaker })) }
        const plan = planOf(s, 3)
        for (const scene of plan.timeline.scenes) {
          const c = castFor(plan, scene)
          expect(c.plan.creatures.length).toBeGreaterThan(0)
          expect(c.scene.speaker).toBeGreaterThanOrEqual(0)
          expect(c.scene.speaker).toBeLessThan(c.plan.creatures.length)
          // a speaker beyond the third slot falls back to creature 0, which stands with the parents
          const on = castIndices(plan, scene)
          const spoken = scene.speaker >= 0 && scene.speaker < 3 ? scene.speaker : 0
          expect(on).toContain(spoken)
        }
      }),
      { numRuns: 80 },
    )
  })
})
