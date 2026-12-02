/**
 * Portmanteau generator (moved out of fuse.ts so fuseNames.ts can use it without a cycle). fuse.ts re-exports every
 * name here, so existing imports from './fuse' keep working.
 */
import type { Rng } from './rng'
import { capitalize } from './text'

const GENERIC_WORDS = new Set([
  'bottle', 'can', 'packet', 'pack', 'box', 'the', 'of', 'and', 'for', 'with', 'new', 'old', 'big', 'small', 'mini', 'pro',
  'max', 'plus', 'original', 'classic', 'product', 'item', 'thing', 'object', 'everyday', 'canned', 'packaged',
])
const VOWELS = 'aeiou'
const isVowel = (c: string | undefined) => !!c && VOWELS.includes(c)

/** most "name-like" alphabetic word of a product label */
export function signatureWord(label: string): string {
  const words = (label.toLowerCase().match(/[a-z]{3,}/g) ?? []).filter((w) => !GENERIC_WORDS.has(w))
  if (words.length === 0) return (label.toLowerCase().match(/[a-z]{3,}/g) ?? ['thing'])[0] ?? 'thing'
  return words.reduce((a, b) => (b.length > a.length ? b : a))
}

/**
 * Fragments a generated name must never contain. A blend of two innocent words ("Wisp"/"Nightlight", "molasses") can
 * land on one, and a shelf label must not read as an insult. Matching is on the lower-cased candidate.
 */
export const CRUDE_FRAGMENTS: readonly string[] = [
  'ass', 'nig', 'dick', 'uck', 'shit', 'fuk', 'cum', 'tit', 'porn', 'sex', 'rape', 'anus', 'cunt', 'twat', 'slut', 'whor',
  'piss', 'fag', 'coon', 'kike', 'spic', 'paki', 'nazi', 'dyke', 'tard',
]
export const isCrude = (name: string): boolean => {
  // "night" is an innocent word that happens to hold "nig" (Nightcap, Midnight Snack); every other overlap still counts
  const n = name.toLowerCase().replaceAll('night', 'nyt')
  return CRUDE_FRAGMENTS.some((f) => n.includes(f))
}

/** last resort when no clean blend survives (both parent words hold a crude fragment): neutral heads + "ling", else a safe constant */
function safeFallbackName(wa: string, wb: string): string {
  const tries = [wa.slice(0, 5) + 'ling', wb.slice(0, 5) + 'ling', wa.slice(0, 4) + 'ling', wb.slice(0, 4) + 'ling', wa.slice(0, 3) + wb.slice(-3), wa.slice(0, 2) + wb.slice(-4)]
  return tries.find((t) => t.length >= 5 && !isCrude(t)) ?? 'hexling'
}

function pronounceable(s: string): boolean {
  if (/(.)\1\1/.test(s)) return false
  if (/[^aeiou]{4,}/.test(s)) return false
  return /[aeiou]/.test(s)
}

/** one directional blend: head of `wa` + tail of `wb`. Returns '' when no clean, pronounceable candidate exists. */
function blend(wa: string, wb: string, rng: Rng): string {
  let best = ''
  let bestScore = -Infinity
  for (let i = 2; i <= Math.min(6, wa.length - 1); i++) {
    for (let j = 1; j <= wb.length - 3; j++) {
      const suffix = wb.slice(j)
      if (suffix.length < 3 || suffix.length > 7) continue
      const name = wa.slice(0, i) + suffix
      if (name === wa || name === wb) continue
      if (name.length < 5 || name.length > 11 || !pronounceable(name) || /[^aeiouy]{3}$/.test(name)) continue
      // smooth join: one side of the seam is a vowel, the other a consonant
      const joinScore = isVowel(wa[i - 1]) !== isVowel(suffix[0]) ? 2 : 0
      const score = joinScore - Math.abs(name.length - 8) * 0.6 + (i >= 3 ? 0.5 : 0) + rng.next() * 0.9
      // the draw above always happens, so the names of every other pair stay the same; only crude blends are skipped
      if (score > bestScore && !isCrude(name)) {
        bestScore = score
        best = name
      }
    }
  }
  return best
}

/**
 * Blend two words into one pronounceable name (e.g. ketchup + energy -> "Ketchergy"). Deterministic for a given rng.
 * A parent word that itself holds a crude fragment ("molasses", "stuck") is never used for the tail: the blend is
 * turned around (head of b + tail of a) instead, and only then do the plain head + tail fallbacks apply.
 */
export function portmanteau(a: string, b: string, rng: Rng): string {
  const wa = a.toLowerCase().replace(/[^a-z]/g, '') || 'thing'
  const wb = b.toLowerCase().replace(/[^a-z]/g, '') || 'thing'
  const best = (isCrude(wb) ? '' : blend(wa, wb, rng)) || (isCrude(wa) ? '' : blend(wb, wa, rng)) || safeFallbackName(wa, wb)
  return capitalize(best)
}
