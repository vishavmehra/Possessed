/**
 * Fusion names. The twelve Demo Crypt kinds have a hand-written pun for every pair (66 of them); any other pair of
 * known kinds is blended from the kinds' pun fragments, and unknown products fall back to a plain portmanteau of the
 * product labels. Curated names are symmetric: the same two kinds always give the same child, whichever slot they fill.
 */
import type { Kind } from './kinds'
import { portmanteau, signatureWord } from './portmanteau'
import type { Rng } from './rng'
import { capitalize } from './text'

/** key = the two kind ids sorted alphabetically, joined with "+" */
export const PAIR_NAMES: Readonly<Record<string, string>> = {
  'cooker+energy': 'Fizzwhistle',
  'cooker+ketchup': 'Ketchupressure',
  'cooker+lamp': 'Steamlight',
  'cooker+memo': 'Memopress',
  'cooker+mug': 'Steamug',
  'cooker+perfume': 'Pressfume',
  'cooker+phone': 'Hotline',
  'cooker+planter': 'Potboiler',
  'cooker+sneaker': 'Hotfoot',
  'cooker+snack': 'Crispressure',
  'cooker+syrup': 'Simmerup',
  'energy+ketchup': 'Ketch-Up',
  'energy+lamp': 'Zaplight',
  'energy+memo': 'Jolt-It',
  'energy+mug': 'Zapspresso',
  'energy+perfume': 'Perfizz',
  'energy+phone': 'Jolt Tone',
  'energy+planter': 'Sparkplant',
  'energy+sneaker': 'High-Volt',
  'energy+snack': 'Zapcrunch',
  'energy+syrup': 'Zyrup',
  'ketchup+lamp': 'Ketchlight',
  'ketchup+memo': 'Stickchup',
  'ketchup+mug': 'Ketchuppuccino',
  'ketchup+perfume': 'Eau de Ketchup',
  'ketchup+phone': 'Ketch-Up Call',
  'ketchup+planter': 'Ketchupot',
  'ketchup+sneaker': 'Squeakchup',
  'ketchup+snack': 'Crunchup',
  'ketchup+syrup': 'Ketchrup',
  'lamp+memo': 'Bright Idea',
  'lamp+mug': 'Nightcap',
  'lamp+perfume': 'Lumiscent',
  'lamp+phone': 'Ringlight',
  'lamp+planter': 'Growlight',
  'lamp+sneaker': 'Lightfoot',
  'lamp+snack': 'Midnight Snack',
  'lamp+syrup': 'Amberlight',
  'memo+mug': 'Memug',
  'memo+perfume': 'Scentnote',
  'memo+phone': 'Voicenote',
  'memo+planter': 'Leaflet',
  'memo+sneaker': 'Notekicks',
  'memo+snack': 'Snackit',
  'memo+syrup': 'Stickier Note',
  'mug+perfume': 'Eau de Brew',
  'mug+phone': 'Brewphone',
  'mug+planter': 'Mugwort',
  'mug+sneaker': 'Kickbrew',
  'mug+snack': 'Dunkpack',
  'mug+syrup': 'Drizzlemug',
  'perfume+phone': 'Scentphone',
  'perfume+planter': 'Potpourri',
  'perfume+sneaker': 'Sneakscent',
  'perfume+snack': 'Eau de Crunch',
  'perfume+syrup': 'Scentrup',
  'phone+planter': 'Plantline',
  'phone+sneaker': 'Walkie-Talkie',
  'phone+snack': 'Snackline',
  'phone+syrup': 'Dripline',
  'planter+sneaker': 'Kickplant',
  'planter+snack': 'Sproutsnack',
  'planter+syrup': 'Sapling',
  'snack+sneaker': 'Sneaksnack',
  'sneaker+syrup': 'Drizzlekick',
  'snack+syrup': 'Drizzlecrisp',
}

export const pairKey = (a: Kind, b: Kind): string => [a.id, b.id].sort().join('+')

export function curatedName(a: Kind, b: Kind): string | undefined {
  return PAIR_NAMES[pairKey(a, b)]
}

const TWIN_WORDS = ['Double', 'Twin', 'Encore']

/**
 * A name for a pair that has no hand-written pun. Kinds that are known contribute their pun fragments ("zap", "ketch"),
 * unknown ones contribute the signature word of the product label. Deterministic for a given rng.
 */
export function generatedName(a: Kind, b: Kind, labelA: string, labelB: string, rng: Rng): string {
  const wa = signatureWord(labelA)
  const wb = signatureWord(labelB)
  if (a.id === b.id && a.id !== 'thing') {
    const stem = rng.pick(a.stems.filter((s) => s.length >= 4))
    return `${rng.pick(TWIN_WORDS)} ${capitalize(stem)}`
  }
  const sideA = a.stems.length ? [...a.stems, wa] : [wa]
  const sideB = b.stems.length ? [...b.stems, wb] : [wb]
  // a few draws, keep the best-scoring blend: 6 to 9 letters reads best on a shelf label
  let best = ''
  let bestScore = -Infinity
  for (let i = 0; i < 6; i++) {
    const cand = portmanteau(rng.pick(sideA), rng.pick(sideB), rng)
    const score = -Math.abs(cand.length - 8) + rng.next() * 0.5
    if (score > bestScore) {
      bestScore = score
      best = cand
    }
  }
  return best
}
