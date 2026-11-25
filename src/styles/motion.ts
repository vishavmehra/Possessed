/**
 * Motion vocabulary for JS animation (Motion, GSAP, WAAPI). Mirrors the CSS tokens in tokens.css.
 * Law: docs/DESIGN_DIRECTION.md §Motion. GSAP = cinematic timelines; Motion = component interaction;
 * never both on the same element property. Always gate with useReducedMotion() from '@/state/session'.
 */

/** Durations in SECONDS (Motion + GSAP take seconds). */
export const duration = {
  instant: 0.09,
  micro: 0.14, // hover, press, toggles
  card: 0.24, // card select, chip, popover
  panel: 0.3, // sheet, panel, dialog
  section: 0.45, // section reveal, route change
  glitch: 0.3, // possession glitch (RGB split + scan jitter)
  cinematic: 1.1, // summon lift, eye-open reveal
  major: 1.8, // fusion, transformation beats
} as const

/** Same durations in milliseconds (WAAPI, setTimeout). */
export const durationMs = Object.fromEntries(
  Object.entries(duration).map(([k, v]) => [k, Math.round(v * 1000)]),
) as { readonly [K in keyof typeof duration]: number }

export type Bezier = readonly [number, number, number, number]

/** Cubic-bezier control points (Motion `ease: ease.out`, WAAPI via `cssEase.out`). */
export const ease = {
  /** entrances + UI feedback: starts fast, settles softly */
  out: [0.23, 1, 0.32, 1],
  /** exits only (never for entrances) */
  in: [0.64, 0, 0.78, 0],
  /** things moving/morphing while on screen */
  inOut: [0.77, 0, 0.175, 1],
  /** sheets and drawers */
  drawer: [0.32, 0.72, 0, 1],
} as const satisfies Record<string, Bezier>

export const cssEase = {
  out: 'cubic-bezier(0.23, 1, 0.32, 1)',
  in: 'cubic-bezier(0.64, 0, 0.78, 0)',
  inOut: 'cubic-bezier(0.77, 0, 0.175, 1)',
  drawer: 'cubic-bezier(0.32, 0.72, 0, 1)',
  spring: 'var(--ease-spring)',
  snap: 'var(--ease-snap)',
} as const

/** Closest built-in GSAP eases (no CustomEase registration needed). */
export const gsapEase = {
  out: 'expo.out',
  in: 'power3.in',
  inOut: 'power4.inOut',
  drawer: 'power3.out',
  /** creature reactions: controlled overshoot, never rubbery */
  overshoot: 'back.out(1.6)',
  /** lightning, glitches, flicker */
  flicker: 'steps(5)',
  linear: 'none',
} as const

/** Motion spring presets ({ type: 'spring', ... }). Keep bounce 0.1–0.35. */
export const spring = {
  /** buttons, toggles, chips: crisp, no visible wobble */
  snappy: { type: 'spring', stiffness: 520, damping: 38, mass: 0.7 },
  /** magnetic hover pull */
  magnetic: { type: 'spring', stiffness: 240, damping: 18, mass: 0.45 },
  /** holo card tilt follow */
  tilt: { type: 'spring', stiffness: 170, damping: 20, mass: 0.6 },
  /** panels, sheets, layout shifts */
  panel: { type: 'spring', duration: 0.45, bounce: 0.12 },
  /** creature squash/stretch + reactions (alive, slightly playful) */
  creature: { type: 'spring', duration: 0.6, bounce: 0.32 },
} as const

/** Stagger steps (seconds) between items entering together. Keep 30–80 ms. */
export const stagger = { tight: 0.03, base: 0.05, loose: 0.08 } as const

/**
 * The motion vocabulary from docs/15 §10.2 — one meaning per motion. Use the name in code comments
 * so reviewers can check intent.
 */
export const vocabulary = {
  lift: 'Summon / discovery',
  wake: 'Possession (eyes open)',
  blink: 'Character life',
  breathe: 'Idle character state',
  squash: 'Character expression',
  glitch: 'Supernatural transition (~300 ms)',
  stitch: 'Fusion',
  burst: 'Completion or reveal',
  fanOut: 'Batch content reveal',
  track: 'AR attachment',
  fade: 'Quiet transition (reduced-motion default)',
  shake: 'Warning or impact',
} as const

/** Pick the full or reduced variant of a value: `calm(reduced, { y: 24 }, { y: 0 })`. */
export function calm<T>(reduced: boolean, full: T, reducedValue: T): T {
  return reduced ? reducedValue : full
}
