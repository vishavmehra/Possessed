/**
 * 2D dissolve for the Exorcism ritual (F43), used only when WebGL is unavailable: the cutout burns away
 * from the bottom to the top behind a CSS mask edge driven by the ritual timeline's progress (no own rAF).
 */

/** Fraction of the progress the burning edge needs to cross the whole image; the rest is the tail. */
export const BURN_SPAN = 0.72

/** Burnt fraction of the image height at progress p (drives the CSS mask edge). */
export const burnAt = (p: number) => Math.min(1, Math.max(0, p / BURN_SPAN))
