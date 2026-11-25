/**
 * Static constants for the first paint of the Entrance hero. The live layer loads the real demo records
 * (src/data/demoCrypt.ts) later; entrance.test.ts guards these values against drift.
 */
export const HERO = {
  slug: 'sauce-boss',
  creatureId: 'demo_creature_sauce-boss',
  productId: 'demo_sauce-boss',
  name: 'Madame Squeez',
  personality: 'Dramatic Diva',
  productName: 'Sauce Boss Tomato Ketchup',
  cutout: '/assets/demo/sauce-boss.png',
  size: { w: 454, h: 1029 },
} as const

export const demoCutout = (slug: string) => `/assets/demo/${slug}.png`

/** Possess exhibit: three spirits, three vessels. */
export const POSSESS_SLUGS = ['sauce-boss', 'grandpa-mug', 'gravehopper-sneaker'] as const
/** Stitch exhibit pair. */
export const STITCH_PAIR = ['sauce-boss', 'zap-can'] as const
/** Summon exhibit: a different vessel than the hero, so the bottle is not repeated down the page. */
export const SUMMON_SPECIMEN = {
  slug: 'zap-can',
  name: 'Zapzilla',
  productName: 'Zap Can Volt Berry Energy Drink',
  cutout: '/assets/demo/zap-can.png',
  size: { w: 451, h: 1029 },
} as const
/** Unleash exhibit reel star. */
export const UNLEASH_SLUG = 'gravehopper-sneaker'
/** Final band shelf. */
export const SHELF_SLUGS = ['grandpa-mug', 'gravehopper-sneaker', 'dimly-lamp', 'moonwell-pot'] as const
/** Lost page resident. */
export const LOST_SLUG = 'dimly-lamp'

export const creatureIdFor = (slug: string) => `demo_creature_${slug}`
export const productIdFor = (slug: string) => `demo_${slug}`
