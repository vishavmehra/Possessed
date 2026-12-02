import { describe, expect, it } from 'vitest'
import { makeSampleScript } from '@/rituals/lab/reel/sampleScripts'
import { makeFakeCtx } from './__fixtures__/fakeCtx'
import { TEST_CREATURES } from './__fixtures__/plan'
import { buildReelPlan } from './plan'
import { renderFrame } from './renderer'
import type { Ctx2D } from './draw'
import type { ReelBrand, ReelLogo, ReelPlan } from './types'

const LOGO: ReelLogo = { image: { tag: 'logo' } as unknown as CanvasImageSource, width: 400, height: 160, plate: 'bone' }
const SECONDARY = '#12AB34'
const SECONDARY_RGB = '18,171,52'

const planWith = (brand: Partial<ReelBrand>): ReelPlan =>
  buildReelPlan(makeSampleScript('roast_battle', 'question'), TEST_CREATURES, { brand: { name: 'Sauce Boss', tagline: 'Fictional', cta: 'Scan the pack', ...brand } })

const frame = (plan: ReelPlan, t: number, wrap?: (ctx: Ctx2D) => Ctx2D) => {
  const f = makeFakeCtx()
  renderFrame(wrap ? wrap(f.ctx) : f.ctx, t, plan)
  return f.log
}
const images = (log: string[]) => log.filter((l) => l.startsWith('drawImage('))
const endMs = (plan: ReelPlan) => plan.timeline.endCard.startMs + 1500
const sceneMs = (plan: ReelPlan) => plan.timeline.hook.endMs + 800
const wordmark = (log: string[]) => log.some((l) => l.startsWith('fillText(SAUCE BOSS,'))

describe('brand logo: end card plate and corner bug', () => {
  it('draws the logo once on the end card and once as the corner bug in a scene', () => {
    const plan = planWith({ logo: LOGO, accent: '#FF7A1A', secondary: SECONDARY })
    const end = images(frame(plan, endMs(plan)))
    expect(end).toEqual(['drawImage([obj],-180,-72,360,144)']) // 400:160 fitted into the 360 x 180 box, aspect kept
    const scene = images(frame(plan, sceneMs(plan)))
    expect(scene).toHaveLength(1)
    expect(scene[0]).toMatch(/^drawImage\(\[obj\],[\d.]+,[\d.]+,100,40\)$/)
  })

  it('without a logo (absent, or it failed to load) nothing is drawn as an image and the wordmark stays', () => {
    const plan = planWith({ accent: '#FF7A1A', secondary: SECONDARY })
    for (const t of [0, sceneMs(plan), endMs(plan), plan.timeline.totalMs - 1]) expect(images(frame(plan, t))).toEqual([])
    expect(wordmark(frame(plan, endMs(plan)))).toBe(true)
  })

  it('with a logo the wordmark still draws, moved below the logo plate', () => {
    const plan = planWith({ logo: LOGO })
    const log = frame(plan, endMs(plan))
    expect(wordmark(log)).toBe(true)
    expect(log).toContain('translate(540,600)')
    expect(frame(planWith({}), endMs(plan))).toContain('translate(540,560)')
  })

  it('a bitmap that throws on draw leaves the frame intact', () => {
    const plan = planWith({ logo: LOGO, secondary: SECONDARY })
    const broken = (ctx: Ctx2D) =>
      new Proxy(ctx, {
        get: (t, p, r) =>
          p === 'drawImage'
            ? () => {
                throw new Error('closed bitmap')
              }
            : Reflect.get(t, p, r),
        set: (t, p, v) => Reflect.set(t, p, v),
      })
    for (const t of [sceneMs(plan), endMs(plan)]) {
      const log = frame(plan, t, broken)
      expect(log.length).toBeGreaterThan(50)
    }
    expect(wordmark(frame(plan, endMs(plan), broken))).toBe(true)
  })

  it('is deterministic: same t, same calls, whatever was rendered before; a preview-size canvas differs only by the scale', () => {
    const plan = planWith({ logo: LOGO, accent: '#FF7A1A', secondary: SECONDARY })
    const times = [0, sceneMs(plan), endMs(plan), plan.timeline.totalMs - 1]
    const first = times.map((t) => frame(plan, t))
    const second = [...times].reverse().map((t) => frame(plan, t)).reverse()
    times.forEach((_, i) => expect(second[i]).toEqual(first[i]))
    const small = makeFakeCtx(540, 960)
    renderFrame(small.ctx, endMs(plan), plan)
    const big = first[2]!
    expect([...small.log.slice(0, 1), ...small.log.slice(2)]).toEqual([...big.slice(0, 1), ...big.slice(2)])
  })
})

describe('brand secondary colour and the colour guard', () => {
  it('paints the secondary on the rule, CTA shadow and sunburst gaps, and not at all when none is given', () => {
    const plan = planWith({ accent: '#FF7A1A', secondary: SECONDARY })
    const log = frame(plan, endMs(plan))
    expect(log).toContain(`fillStyle=${SECONDARY}`) // rule half, and the CTA pill's hard shadow
    expect(log).toContain(`fillStyle=rgba(${SECONDARY_RGB},0.070)`) // sunburst gaps
    const none = planWith({ accent: '#FF7A1A' })
    const noLog = frame(none, endMs(none)).join('\n')
    expect(noLog).not.toContain(SECONDARY)
    expect(noLog).not.toContain(`rgba(${SECONDARY_RGB}`)
  })

  it('the corner bug carries the secondary as its hard shadow', () => {
    const plan = planWith({ logo: LOGO, secondary: SECONDARY })
    expect(frame(plan, sceneMs(plan))).toContain(`fillStyle=${SECONDARY}`)
  })

  it('the CTA pill takes the brand primary and picks Void or Bone ink for contrast', () => {
    // fill colours used from the pill outline on: [shadow, pill fill, label ink, ...]
    const fills = (accent?: string) => {
      const plan = planWith(accent ? { accent } : {})
      const log = frame(plan, endMs(plan))
      const at = log.findIndex((l) => /^roundRect\(-[\d.]+,-58,/.test(l))
      expect(at).toBeGreaterThan(-1)
      return log.slice(at).filter((l) => l.startsWith('fillStyle=')).slice(0, 3)
    }
    expect(fills('#FF7A1A')).toEqual(['fillStyle=#0B0A10', 'fillStyle=#FF7A1A', 'fillStyle=#0B0A10']) // light primary: Void ink
    expect(fills('#6D28D9')[2]).toBe('fillStyle=#F4EFE6') // violet-ish primary: Bone ink
    expect(fills()).toEqual(['fillStyle=#0B0A10', 'fillStyle=#B6FF3B', 'fillStyle=#0B0A10']) // no brand colour: Ectoplasm, as before
  })

  it('invalid colours never reach the canvas and never produce NaN', () => {
    const plan = planWith({ accent: 'not-a-colour', secondary: 'rgb(1,2,3)', logo: LOGO })
    for (const t of [0, sceneMs(plan), endMs(plan)]) {
      const log = frame(plan, t).join('\n')
      expect(log).not.toContain('not-a-colour')
      expect(log).not.toContain('rgb(1,2,3)')
      expect(log).not.toContain('NaN')
    }
  })

  it('colours too dark to stand off Void are lightened before they are drawn', () => {
    const plan = planWith({ accent: '#1E1B4B', secondary: '#0C0C0C' })
    const log = frame(plan, endMs(plan)).join('\n')
    for (const raw of ['#1E1B4B', '#0C0C0C', 'rgba(12,12,12', 'rgba(30,27,75']) expect(log).not.toContain(raw)
  })
})
