/**
 * Confirm / reject per product (docs/06 §12.2: "User can reject incorrect detections"). A pure reducer: the UI
 * keeps the array, this returns a new one plus a reason when an action was refused. Only `ready` products can be
 * confirmed; failed products stay visible with their reason and can only be dismissed.
 */
import { SHELF_MAX_PRODUCTS, type ShelfProduct, type ShelfProductReady } from './types'

export type ShelfReviewAction = { type: 'confirm'; id: string } | { type: 'reject'; id: string } | { type: 'reset'; id: string }

export type ReviewRefusal = 'unknown-product' | 'not-ready' | 'limit-reached'

export interface ReviewOutcome {
  products: ShelfProduct[]
  /** set when the action was refused; `products` is then the unchanged input (copied) */
  refused?: { reason: ReviewRefusal; message: string }
}

const REFUSALS: Record<ReviewRefusal, string> = {
  'unknown-product': 'That product is no longer on the shelf.',
  'not-ready': 'This product could not be prepared, so it cannot be awakened. Dismiss it or tap it again.',
  'limit-reached': `Only ${SHELF_MAX_PRODUCTS} products can be awakened together.`,
}

export function reviewShelf(products: readonly ShelfProduct[], action: ShelfReviewAction): ReviewOutcome {
  const refuse = (reason: ReviewRefusal): ReviewOutcome => ({ products: products.slice(), refused: { reason, message: REFUSALS[reason] } })
  const target = products.find((p) => p.id === action.id)
  if (!target) return refuse('unknown-product')
  if (action.type === 'confirm') {
    if (target.status !== 'ready') return refuse('not-ready')
    const confirmed = products.filter((p) => p.review === 'confirmed' && p.id !== target.id).length
    if (confirmed >= SHELF_MAX_PRODUCTS) return refuse('limit-reached')
  }
  const review = action.type === 'confirm' ? 'confirmed' : action.type === 'reject' ? 'rejected' : 'pending'
  return { products: products.map((p) => (p.id === target.id ? { ...p, review } : p)) }
}

/** The products to awaken together: confirmed and ready, in shelf order, at most four. */
export function awakenable(products: readonly ShelfProduct[]): ShelfProductReady[] {
  return products
    .filter((p): p is ShelfProductReady => p.status === 'ready' && p.review === 'confirmed')
    .sort((a, b) => a.slot - b.slot)
    .slice(0, SHELF_MAX_PRODUCTS)
}

/** True once every product has a decision (confirmed or rejected), so the UI can enable "Awaken". */
export const reviewComplete = (products: readonly ShelfProduct[]) => products.every((p) => p.review !== 'pending')
