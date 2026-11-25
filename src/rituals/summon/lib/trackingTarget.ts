/**
 * After a creature is saved, prepare its packaging tracking target (.mind) in the background so Haunt can track
 * the real pack later (docs/_handoff/AR.md 1.3). The compile takes 12-27 s and partly runs on the main thread, so it
 * starts after a short delay (the Possess screen opens first) and never blocks or fails the save.
 * The product is re-read right before writing so edits made meanwhile (for example in Possess) are kept.
 */
import type { ImageRef, Product } from '@shared/schemas'

export type TrackingOutcome =
  | { status: 'attached'; ref: ImageRef; level?: string; warnings: string[] }
  | { status: 'reused' }
  | { status: 'skipped'; reason: 'product-gone' }
  | { status: 'failed'; message: string }

export interface TrackingDeps {
  ensure: (product: Pick<Product, 'original' | 'cutout' | 'trackingTarget'>) => Promise<{
    ref: ImageRef
    reused: boolean
    compiled?: { quality: { level: string; warnings: { message: string }[] } }
  }>
  getProduct: (id: string) => Product | undefined
  upsert: (p: Product) => Promise<void>
}

export async function attachTrackingTarget(productId: string, deps: TrackingDeps): Promise<TrackingOutcome> {
  const start = deps.getProduct(productId)
  if (!start) return { status: 'skipped', reason: 'product-gone' }
  try {
    const res = await deps.ensure(start)
    if (res.reused && start.trackingTarget) return { status: 'reused' }
    const latest = deps.getProduct(productId)
    if (!latest) return { status: 'skipped', reason: 'product-gone' }
    await deps.upsert({ ...latest, trackingTarget: res.ref })
    return {
      status: 'attached',
      ref: res.ref,
      level: res.compiled?.quality.level,
      warnings: res.compiled?.quality.warnings.map((w) => w.message) ?? [],
    }
  } catch (e) {
    return { status: 'failed', message: e instanceof Error && e.message ? e.message : 'unknown error' }
  }
}

/** Delay before the background compile starts, so the next screen's entrance is not janked. */
export const TRACKING_DELAY_MS = 4000
