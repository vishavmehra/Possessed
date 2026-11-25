import { describe, expect, it } from 'vitest'
import { DEMO_CREATURES, DEMO_PRODUCTS } from '@/data/demoCrypt'
import { getPersonality } from '@shared/personalities'
import { allCopy } from './copy'
import { HERO, LOST_SLUG, POSSESS_SLUGS, SHELF_SLUGS, STITCH_PAIR, SUMMON_SPECIMEN, UNLEASH_SLUG, creatureIdFor, demoCutout, productIdFor } from './heroSpecimen'
import { DOORWAY, GLB_DOORWAY, doorCamera } from './door/doorNodes'

describe('entrance copy', () => {
  it('has no em or en dashes (DESIGN_DIRECTION §8)', () => {
    const offenders = allCopy().filter((s) => /[–—]/.test(s))
    expect(offenders).toEqual([])
  })
})

describe('hero specimen constants (first paint) match the Demo Crypt', () => {
  const creature = DEMO_CREATURES.find((c) => c.id === HERO.creatureId)
  const product = DEMO_PRODUCTS.find((p) => p.id === HERO.productId)

  it('exists and belongs together', () => {
    expect(creature?.productId).toBe(HERO.productId)
  })
  it('name, personality, product, cutout and pixel size have not drifted', () => {
    expect(creature?.name).toBe(HERO.name)
    expect(getPersonality(creature!.personalityCardId).name).toBe(HERO.personality)
    expect(product?.name).toBe(HERO.productName)
    expect(product?.cutout).toEqual({ kind: 'url', url: HERO.cutout })
    expect(product?.cutoutSize).toEqual(HERO.size)
  })
  it('every demo slug used on the page resolves to a creature + product + cutout', () => {
    const slugs = new Set<string>([HERO.slug, SUMMON_SPECIMEN.slug, UNLEASH_SLUG, ...POSSESS_SLUGS, ...STITCH_PAIR, ...SHELF_SLUGS, LOST_SLUG])
    for (const slug of slugs) {
      const c = DEMO_CREATURES.find((x) => x.id === creatureIdFor(slug))
      const p = DEMO_PRODUCTS.find((x) => x.id === productIdFor(slug))
      expect(c, slug).toBeTruthy()
      expect(p?.cutout, slug).toEqual({ kind: 'url', url: demoCutout(slug) })
      expect(c?.isDemo && p?.isDemo, slug).toBe(true)
    }
  })
  it('the Summon and Unleash exhibits do not repeat the hero vessel', () => {
    expect(SUMMON_SPECIMEN.slug).not.toBe(HERO.slug)
    expect(UNLEASH_SLUG).not.toBe(HERO.slug)
  })
  it('Summon specimen name, product, cutout and pixel size have not drifted', () => {
    const c = DEMO_CREATURES.find((x) => x.id === creatureIdFor(SUMMON_SPECIMEN.slug))
    const p = DEMO_PRODUCTS.find((x) => x.id === productIdFor(SUMMON_SPECIMEN.slug))
    expect(c?.name).toBe(SUMMON_SPECIMEN.name)
    expect(p?.name).toBe(SUMMON_SPECIMEN.productName)
    expect(p?.cutout).toEqual({ kind: 'url', url: SUMMON_SPECIMEN.cutout })
    expect(SUMMON_SPECIMEN.cutout).toBe(demoCutout(SUMMON_SPECIMEN.slug))
    expect(p?.cutoutSize).toEqual(SUMMON_SPECIMEN.size)
  })
})

describe('door camera', () => {
  it('maps the GLB doorway (threshold..apex) onto the CSS doorway box', () => {
    const cam = doorCamera()
    const span = 2 * Math.hypot(cam.position[2] - cam.target[2]) * Math.tan((cam.fov * Math.PI) / 360)
    const frac = (y: number) => 0.5 + (y - cam.position[1]) / span
    expect(frac(GLB_DOORWAY.bottomY)).toBeCloseTo(DOORWAY.bottom, 6)
    expect(frac(GLB_DOORWAY.apexY)).toBeCloseTo(DOORWAY.bottom + DOORWAY.height, 6)
  })
})
