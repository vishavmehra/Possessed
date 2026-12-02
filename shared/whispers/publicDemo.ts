/**
 * The products whose Whispers anyone may READ without the router key: the twelve bundled Demo Crypt products
 * (src/data/demoCrypt.ts). Shared by the Spirit Router (GET /whispers) and the Whispers screen (Live wall), so the
 * two can never disagree about what is public.
 *
 * An exact list, not a `demo_` prefix: a prefix would make any id a visitor can invent readable, and a real brand's
 * whispers must stay private. A test in src/rituals/whispers keeps this list equal to the Demo Crypt.
 */
export const PUBLIC_DEMO_PRODUCT_IDS: readonly string[] = [
  'demo_sauce-boss',
  'demo_zap-can',
  'demo_grandpa-mug',
  'demo_gravehopper-sneaker',
  'demo_maison-spectre',
  'demo_dhamaka-cooker',
  'demo_telebrick-phone',
  'demo_moonwell-pot',
  'demo_gloomies-snack',
  'demo_dimly-lamp',
  'demo_captain-grudge',
  'demo_stuckup-memo',
]

const PUBLIC = new Set<string>(PUBLIC_DEMO_PRODUCT_IDS)

/** true when `productId` is a Demo Crypt product: its stored questions are public to read */
export const isPublicDemoProductId = (productId: string): boolean => PUBLIC.has(productId)

/** the Haunt route id of a Demo Crypt creature (`demo_creature_<slug>` for product `demo_<slug>`), or null for any other product */
export const demoCreatureIdFor = (productId: string): string | null => (PUBLIC.has(productId) ? `demo_creature_${productId.slice('demo_'.length)}` : null)
